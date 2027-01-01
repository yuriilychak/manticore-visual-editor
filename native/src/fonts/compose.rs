use super::Result;
use bitmap_font_compositor as core;
use rayon::prelude::*;
use std::io::Read;

const LIMIT: usize = 256 * 1024 * 1024;

pub fn compose(
    fonts: &mut super::Fonts,
    input: &mut impl Read,
    operation: &str,
    lengths: &[usize],
) -> Result<Vec<Vec<u8>>> {
    let limit = if matches!(operation, "previewSource" | "previewUpdate") {
        2 * LIMIT
    } else {
        LIMIT
    };
    if lengths.is_empty()
        || lengths.len() > 128
        || lengths
            .iter()
            .try_fold(0usize, |sum, len| sum.checked_add(*len))
            .is_none_or(|n| n > limit)
    {
        return Err("Invalid compositor batch");
    }
    // Consume the complete batch before parsing. A bad glyph cannot shift the next header.
    let mut requests = Vec::with_capacity(lengths.len());
    for &length in lengths {
        let mut bytes = vec![0; length];
        input
            .read_exact(&mut bytes)
            .map_err(|_| "Incomplete compositor input")?;
        requests.push(bytes);
    }
    if operation == "textBatch" {
        let [header, style] = requests.as_slice() else {
            return Err("Expected text header and style");
        };
        return fonts.text(header, style);
    }
    if matches!(operation, "previewSource" | "previewUpdate") {
        let previous = if operation == "previewUpdate" {
            if requests.len() < 3 || requests.remove(0) != fonts.generation.to_le_bytes() {
                return Err("Stale font preview");
            }
            Some(
                fonts
                    .preview
                    .as_mut()
                    .ok_or("Missing font preview snapshot")?,
            )
        } else {
            None
        };
        let directory = requests.remove(0);
        fonts.preview = Some(core::Preview::replace(directory, requests, previous)?);
        fonts.generation = fonts.generation.wrapping_add(1);
        return Ok(vec![fonts.generation.to_le_bytes().to_vec()]);
    }
    if lengths.len() > 1
        && !matches!(
            operation,
            "glyph" | "textGlyph" | "validateGlyph" | "outline" | "join"
        )
    {
        return Err("Expected one font request");
    }
    if operation == "preview" {
        let preview = fonts
            .preview
            .as_ref()
            .ok_or("Missing font preview snapshot")?;
        return Ok(vec![preview.frame(&requests[0])?]);
    }
    let output = requests
        .into_par_iter()
        .map(|mut request| {
            let data = request.as_slice();
            match operation {
                "basic" => {
                    let (id, pixels) = word(data)?;
                    core::glyph_binary::create_basic_glyph(id, pixels)
                }
                "drawLayers" | "bakedPreview" => {
                    let (level, binary) = word(data)?;
                    let level = u16::try_from(level).map_err(|_| "Invalid glyph level")?;
                    if operation == "drawLayers" {
                        core::glyph_binary::extract_composite_draw_layers(binary, level)
                    } else {
                        core::glyph_binary::extract_baked_preview(binary, level)
                    }
                }
                "textBounds" => {
                    let (left, rest) = word(data)?;
                    let (top, binary) = word(rest)?;
                    Ok(core::text_bounds(binary, left as i32, top as i32)?
                        .into_iter()
                        .flat_map(i32::to_le_bytes)
                        .collect())
                }
                "imageBounds" => Ok(image_bounds(data)?
                    .into_iter()
                    .flat_map(u32::to_le_bytes)
                    .collect()),
                "sourcePairs" => {
                    let (size, request) = word(data)?;
                    if size > 8 + 65536 * 12 {
                        return Err("Invalid kerning size");
                    }
                    let mut output = vec![0; size as usize];
                    if core::source_kerning(request, &mut output).is_none() {
                        output.clear();
                    }
                    Ok(output)
                }
                "bake" => {
                    let (size, input) = word(data)?;
                    if size as usize > LIMIT {
                        return Err("Invalid bake size");
                    }
                    let mut output = vec![0; size as usize];
                    core::bake(input, &mut output).map_err(|_| "Invalid glyph layers")?;
                    Ok(output)
                }
                "changes" => core::change_batch::apply_change_request(data),
                "encodeProject" => super::project::encode(data),
                "decodeProject" => super::project::decode(data),
                "editorFont" => core::font_binary::from_request(data),
                "validateMetrics" => core::validate_metrics(data).map(|_| Vec::new()),
                "validateKerning" => {
                    let (base, directory) = data
                        .split_first_chunk::<2>()
                        .ok_or("Missing kerning size")?;
                    core::validate_kerning(directory, u16::from_le_bytes(*base).into())
                        .map(|_| Vec::new())
                }
                "validateAtlas" => Ok(vec![core::validate_atlas(data).is_ok() as u8]),
                "validateGlyph" => {
                    let (header, binary) = data
                        .split_first_chunk::<6>()
                        .ok_or("Missing glyph identity")?;
                    let id = u32::from_le_bytes(header[..4].try_into().unwrap());
                    Ok(vec![
                        core::valid_glyph(binary, id, header[4].into(), header[5].into()) as u8,
                    ])
                }
                "layout" => {
                    let count = data.len().saturating_sub(40) / 56;
                    if count > 1_000_000 {
                        return Err("Preview text is too long");
                    }
                    let mut output = vec![0; 32 + count * 32];
                    core::layout_preview(data, &mut output)?;
                    Ok(output)
                }
                "metrics" => {
                    let mut output = vec![0; data.len() / 104 * 24];
                    core::calculate_metrics(data, &mut output)?;
                    Ok(output)
                }
                "kerning" => {
                    let header = data.first_chunk::<8>().ok_or("Missing kerning header")?;
                    let count = header
                        .as_chunks::<4>()
                        .0
                        .iter()
                        .map(|v| u32::from_le_bytes(*v) as usize)
                        .sum::<usize>();
                    if count > 1_000_000 {
                        return Err("Too many kerning pairs");
                    }
                    let mut output = vec![0; 4 + count * 16];
                    core::combine_kerning(data, &mut output)?;
                    Ok(output)
                }
                "bakedOrigins" | "compositeOrigins" => {
                    core::raster_origins(&mut request, operation == "bakedOrigins")?;
                    Ok(request)
                }
                "effects" => {
                    let (header, fields) = request
                        .split_first_chunk_mut::<12>()
                        .ok_or("Missing effects header")?;
                    let ratio = f64::from_le_bytes(header[..8].try_into().unwrap());
                    let flags = u32::from_le_bytes(header[8..].try_into().unwrap());
                    core::scale_effects(fields, ratio, flags)?;
                    Ok(request)
                }
                "mipMetrics" => {
                    let (header, records) = request
                        .split_first_chunk_mut::<4>()
                        .ok_or("Missing mip header")?;
                    let [base, size, lo, hi] = *header;
                    core::scale_mip(
                        records,
                        base.into(),
                        size.into(),
                        u16::from_le_bytes([lo, hi]) as usize,
                    )?;
                    Ok(request)
                }
                "grid" => core::extract_text_grid(data).ok_or("Invalid text grid"),
                "imageGlyph" => image_glyph(data),
                "textGlyph" => {
                    let (trim, request) =
                        data.split_first_chunk::<8>().ok_or("Missing text trim")?;
                    let left = i32::from_le_bytes(trim[..4].try_into().unwrap());
                    let top = i32::from_le_bytes(trim[4..].try_into().unwrap());
                    let mut binary = core::glyph_build::build_glyph(request)?;
                    let bounds = core::text_bounds(&binary, left, top)?;
                    binary.extend(bounds.into_iter().flat_map(i32::to_le_bytes));
                    Ok(binary)
                }
                "glyph" => core::glyph_build::build_glyph(data),
                "outline" => core::rasterize_outline(data),
                "join" => core::glyph_binary::join_preview_levels(data),
                "directory" => core::assemble_directory(data),
                "composite" => core::pack_composite(data),
                "baked" => match core::pack_baked_levels(data)? {
                    None => Ok(Vec::new()),
                    Some((mut pixels, side)) => {
                        pixels.extend_from_slice(&side.to_le_bytes());
                        Ok(pixels)
                    }
                },
                "runtime" => core::write_runtime(data).map_err(|_| "Invalid runtime font snapshot"),
                "scale" => {
                    let (factor, pixels) = data
                        .split_first_chunk::<8>()
                        .ok_or("Missing scale factor")?;
                    core::scale_image(pixels, f64::from_le_bytes(*factor))
                }
                "mips" => {
                    let ([base, min, max], []) = data.as_chunks::<8>() else {
                        return Err("Invalid bitmap font size range");
                    };
                    let sizes = core::font_mip_sizes(
                        f64::from_le_bytes(*base),
                        f64::from_le_bytes(*min),
                        f64::from_le_bytes(*max),
                    );
                    if sizes == 0 {
                        return Err("Invalid bitmap font size range");
                    }
                    Ok(sizes
                        .to_le_bytes()
                        .into_iter()
                        .take_while(|&size| size != 0)
                        .collect())
                }
                _ => Err("Unknown compositor operation"),
            }
        })
        .collect::<Result<Vec<_>>>()?;
    if output.iter().map(Vec::len).sum::<usize>() > LIMIT {
        return Err("Compositor output exceeds 256 MiB");
    }
    Ok(output)
}

// The 24-byte preflight header uses the same scalar widths as image_glyph_bounds.
// Return the preview range inside the binary so RGBA crosses IPC only once.
fn image_glyph(data: &[u8]) -> Result<Vec<u8>> {
    let (header, request) = data
        .split_first_chunk::<24>()
        .ok_or("Missing image settings")?;
    let [width, height, padding, _, _, retain] = image_bounds(header)?;
    if retain == 0 {
        return Err("Image glyph exceeds the supported effect or 4096 × 4096 raster bounds");
    }
    let mut binary = core::glyph_build::build_glyph(request)?;
    let preview = core::glyph_binary::baked_preview(&binary, 0)?;
    let offset = preview.as_ptr() as usize - binary.as_ptr() as usize;
    let fields = [width, height, padding, offset as u32, preview.len() as u32];
    binary.extend(fields.into_iter().flat_map(u32::to_le_bytes));
    Ok(binary)
}

fn word(data: &[u8]) -> Result<(u32, &[u8])> {
    let (header, rest) = data
        .split_first_chunk::<4>()
        .ok_or("Incomplete glyph request")?;
    Ok((u32::from_le_bytes(*header), rest))
}

fn image_bounds(header: &[u8]) -> Result<[u32; 6]> {
    if header.len() != 24 {
        return Err("Invalid image dimensions");
    }
    let [width, height, stroke, blur, x, y] =
        std::array::from_fn(|i| u32::from_le_bytes(header[i * 4..i * 4 + 4].try_into().unwrap()));
    core::image_bounds(
        width,
        height,
        f32::from_bits(stroke),
        f32::from_bits(blur),
        f32::from_bits(x),
        f32::from_bits(y),
    )
    .ok_or("Invalid image glyph bounds")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_each_glyph_identity_in_batch_order() {
        let mut fonts = super::super::Fonts::default();
        let request = [65, 0, 0, 0, 1, 0, 1, 0, 255, 0, 0, 255];
        let glyph = compose(
            &mut fonts,
            &mut request.as_slice(),
            "basic",
            &[request.len()],
        )
        .unwrap()
        .remove(0);
        let mut batch = Vec::new();
        for id in [65, 66] {
            batch.extend_from_slice(&[id, 0, 0, 0, 1, 0]);
            batch.extend_from_slice(&glyph);
        }
        assert_eq!(
            compose(
                &mut fonts,
                &mut batch.as_slice(),
                "validateGlyph",
                &[glyph.len() + 6; 2]
            )
            .unwrap(),
            [vec![1], vec![0]]
        );
    }

    #[test]
    fn malformed_request_preserves_next_message() {
        let mut fonts = super::super::Fonts::default();
        let mut input = &[1, 2, 3, 4, 5][..];
        assert!(compose(&mut fonts, &mut input, "validateGlyph", &[1, 2]).is_err());
        assert_eq!(input, &[4, 5]);
    }
}
