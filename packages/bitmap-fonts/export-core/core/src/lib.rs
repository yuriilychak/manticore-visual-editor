mod atlas_directory;
pub mod change_batch;
mod composite_atlas;
mod composite_bake;
pub mod font_binary;
pub mod glyph_binary;
pub mod glyph_build;
mod glyph_effects;
mod gradient;
mod image_scale;
mod outline;
mod pattern;
mod premultiply;
mod preview_layout;
mod preview_render;
mod runtime_binary;
mod runtime_kerning;
mod runtime_metrics;
mod shadow;
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod simd;
mod source_kerning;
mod text_grid;
mod vector_outline;

use glyph_binary::{
    create_basic_glyph, extract_baked_preview, extract_composite_draw_layers,
    extract_composite_effect_descriptor, extract_composite_fill_layers,
    extract_composite_gradient_layer, extract_composite_gradient_layers, extract_composite_layer,
    GlyphBinary, BAKED_RASTER,
};
use gradient::gradient_rgba;
use outline::outline_rgba;

#[derive(Clone, Copy)]
struct Crop {
    // Position of the crop origin relative to the original baked preview.
    dx: i32,
    dy: i32,
    preview_width: usize,
    preview_height: usize,
}

#[derive(Clone, Copy)]
struct Source<'a> {
    pixels: &'a [u8],
    crop: Option<Crop>,
    width: usize,
    height: usize,
}

struct BakedSource<'a> {
    glyph_id: u32,
    x_offset: i16,
    y_offset: i16,
    source: Source<'a>,
}

struct BakedLevelSource<'a> {
    level: u16,
    glyph_id: u32,
    x_offset: i16,
    y_offset: i16,
    source: Source<'a>,
}

const ATLAS_GAP: usize = 4;
const ATLAS_INSET: usize = ATLAS_GAP / 2;

fn read_u16(data: &[u8], offset: usize) -> Result<u16, &'static str> {
    let bytes: [u8; 2] = data
        .get(offset..offset + 2)
        .ok_or("truncated request")?
        .try_into()
        .unwrap();
    Ok(u16::from_le_bytes(bytes))
}

fn read_u32(data: &[u8], offset: usize) -> Result<usize, &'static str> {
    let bytes: [u8; 4] = data
        .get(offset..offset + 4)
        .ok_or("truncated request")?
        .try_into()
        .unwrap();
    Ok(u32::from_le_bytes(bytes) as usize)
}

fn parse_sources(data: &[u8]) -> Result<Vec<Source<'_>>, &'static str> {
    let count = read_u16(data, 0)? as usize;
    let descriptors_end = 2usize
        .checked_add(count.checked_mul(8).ok_or("too many sources")?)
        .ok_or("too many sources")?;
    let blob = data.get(descriptors_end..).ok_or("truncated request")?;
    let mut sources = Vec::with_capacity(count);
    for index in 0..count {
        let start = 2 + index * 8;
        let width = read_u16(data, start)? as usize;
        let height = read_u16(data, start + 2)? as usize;
        let offset = read_u32(data, start + 4)?;
        let length = width
            .checked_mul(height)
            .and_then(|n| n.checked_mul(4))
            .ok_or("source too large")?;
        let end = offset.checked_add(length).ok_or("source too large")?;
        sources.push(Source {
            crop: None,
            pixels: blob.get(offset..end).ok_or("source outside request")?,
            width,
            height,
        });
    }
    Ok(sources)
}

fn parse_baked_sources(data: &[u8]) -> Result<Vec<BakedSource<'_>>, &'static str> {
    let count = read_u16(data, 0)? as usize;
    let level = read_u16(data, 2)?;
    if count > 32768 {
        return Err("too many glyphs");
    }
    let directory_end = 4 + count * 4;
    if data.len() < directory_end {
        return Err("truncated glyph atlas request");
    }
    let mut cursor = directory_end;
    let mut ids = std::collections::HashSet::with_capacity(count);
    let mut sources = Vec::with_capacity(count);
    for index in 0..count {
        let length = read_u32(data, 4 + index * 4)?;
        let end = cursor
            .checked_add(length)
            .ok_or("glyph atlas request too large")?;
        let glyph = GlyphBinary::decode(
            data.get(cursor..end)
                .ok_or("truncated glyph atlas request")?,
        )?;
        if !ids.insert(glyph.glyph_id) {
            return Err("duplicate glyph ID in atlas request");
        }
        let baked = glyph
            .sections
            .iter()
            .find(|section| section.level == level && section.kind == BAKED_RASTER)
            .ok_or("glyph has no baked preview at requested level")?
            .payload;
        sources.push(BakedSource {
            glyph_id: glyph.glyph_id,
            x_offset: i16::from_le_bytes(baked[0..2].try_into().unwrap()),
            y_offset: i16::from_le_bytes(baked[2..4].try_into().unwrap()),
            source: Source {
                crop: None,
                width: u16::from_le_bytes(baked[4..6].try_into().unwrap()) as usize,
                height: u16::from_le_bytes(baked[6..8].try_into().unwrap()) as usize,
                pixels: &baked[8..],
            },
        });
        cursor = end;
    }
    if cursor != data.len() {
        return Err("trailing glyph atlas request bytes");
    }
    Ok(sources)
}

fn parse_baked_level_sources(data: &[u8]) -> Result<Vec<BakedLevelSource<'_>>, &'static str> {
    let count = read_u16(data, 0)? as usize;
    let flags = read_u16(data, 2)?;
    if count > 32768 {
        return Err("invalid glyph level atlas request");
    }
    let entry_size = match flags {
        0 => 8,
        1 => 16,
        3 => 20,
        _ => return Err("invalid glyph level atlas flags"),
    };
    let mut cropped_area = 0usize;
    let directory_end = 4usize
        .checked_add(
            count
                .checked_mul(entry_size)
                .ok_or("too many glyph levels")?,
        )
        .ok_or("too many glyph levels")?;
    if data.len() < directory_end {
        return Err("truncated glyph level atlas request");
    }
    let mut cursor = directory_end;
    let mut keys = std::collections::HashSet::with_capacity(count);
    let mut sources = Vec::with_capacity(count);
    for index in 0..count {
        let entry = 4 + index * entry_size;
        let level = read_u16(data, entry)?;
        if read_u16(data, entry + 2)? != 0 {
            return Err("nonzero glyph level flags");
        }
        let length = read_u32(data, entry + 4)?;
        let end = cursor
            .checked_add(length)
            .ok_or("glyph level request too large")?;
        let glyph = GlyphBinary::decode(
            data.get(cursor..end)
                .ok_or("truncated glyph level request")?,
        )?;
        // Cached previews carry only level zero. Image sources can be shared across letters.
        let (glyph_id, source_level) = if flags == 3 {
            let id = read_u32(data, entry + 16)? as u32;
            if char::from_u32(id).is_none()
                || level >= 64
                || (glyph.glyph_id != 0 && glyph.glyph_id != id)
                || glyph.sections.iter().any(|section| section.level != 0)
            {
                return Err("invalid retained glyph identity");
            }
            (id, 0)
        } else {
            (glyph.glyph_id, level)
        };
        if !keys.insert((glyph_id, level)) {
            return Err("duplicate glyph level in atlas request");
        }
        let baked = glyph
            .sections
            .iter()
            .find(|section| section.level == source_level && section.kind == BAKED_RASTER)
            .ok_or("glyph has no baked preview at requested level")?
            .payload;
        let preview_x = i16::from_le_bytes(baked[0..2].try_into().unwrap());
        let preview_y = i16::from_le_bytes(baked[2..4].try_into().unwrap());
        let preview_width = u16::from_le_bytes(baked[4..6].try_into().unwrap()) as usize;
        let preview_height = u16::from_le_bytes(baked[6..8].try_into().unwrap()) as usize;
        let (x_offset, y_offset, width, height, crop) = if flags != 0 {
            let crop_x = i16::from_le_bytes(data[entry + 8..entry + 10].try_into().unwrap()) as i32;
            let crop_y =
                i16::from_le_bytes(data[entry + 10..entry + 12].try_into().unwrap()) as i32;
            let width = read_u16(data, entry + 12)? as usize;
            let height = read_u16(data, entry + 14)? as usize;
            if width > 4096 || height > 4096 || (width == 0) != (height == 0) {
                return Err("invalid cropped glyph dimensions");
            }
            cropped_area += width * height;
            if cropped_area > 4096 * 4096 {
                return Err("cropped glyphs exceed atlas area");
            }
            (
                0,
                0,
                width,
                height,
                Some(Crop {
                    dx: crop_x - i32::from(preview_x),
                    dy: crop_y - i32::from(preview_y),
                    preview_width,
                    preview_height,
                }),
            )
        } else {
            (preview_x, preview_y, preview_width, preview_height, None)
        };
        sources.push(BakedLevelSource {
            level,
            glyph_id,
            x_offset,
            y_offset,
            source: Source {
                width,
                height,
                crop,
                pixels: &baked[8..],
            },
        });
        cursor = end;
    }
    if cursor != data.len() {
        return Err("trailing glyph level atlas bytes");
    }
    Ok(sources)
}

#[inline]
fn copy_atlas_row(dst: &mut [u8], src: &[u8]) {
    // One or two unaligned vectors cover short spans. Overlap within a
    // row is fine because the source and destination slices are disjoint.
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    if (16..=32).contains(&src.len()) {
        let last = src.len() - 16;
        simd::store(dst, simd::load(src));
        if last != 0 {
            simd::store(&mut dst[last..], simd::load(&src[last..]));
        }
        return;
    }
    dst.copy_from_slice(src);
}

impl Source<'_> {
    fn copy_into(&self, pixels: &mut [u8], side: usize, x: usize, y: usize) {
        // Clip once, then read directly from the MGLY payload. The page is
        // zero-initialized, so uncovered parts of the crop stay transparent.
        let Crop {
            dx,
            dy,
            preview_width,
            preview_height,
        } = self.crop.unwrap_or(Crop {
            dx: 0,
            dy: 0,
            preview_width: self.width,
            preview_height: self.height,
        });
        let x0 = (-dx).max(0) as usize;
        let x1 = self.width.min((preview_width as i32 - dx).max(0) as usize);
        let y0 = (-dy).max(0) as usize;
        let y1 = self
            .height
            .min((preview_height as i32 - dy).max(0) as usize);
        if x0 >= x1 {
            return;
        }
        let length = (x1 - x0) * 4;
        for row in y0..y1 {
            let src = ((row as i32 + dy) as usize * preview_width + (x0 as i32 + dx) as usize) * 4;
            let dst = ((y + row) * side + x + x0) * 4;
            copy_atlas_row(
                &mut pixels[dst..dst + length],
                &self.pixels[src..src + length],
            );
        }
    }
}

struct Atlas {
    size: usize,
    positions: Vec<(usize, u16, u16)>,
    pixels: Vec<u8>,
}

#[cfg(test)]
fn pack_and_compose(sources: &[Source<'_>]) -> Result<Option<Atlas>, &'static str> {
    pack_and_compose_with_padding(sources, ATLAS_INSET, 0)
}

fn pack_and_compose_with_padding(
    sources: &[Source<'_>],
    padding: usize,
    prefix: usize,
) -> Result<Option<Atlas>, &'static str> {
    if sources.len() > 32768 {
        return Err("too many sources");
    }
    let gap = padding.checked_mul(2).ok_or("invalid atlas padding")?;
    let dimensions: Option<Vec<(u16, u16)>> = sources
        .iter()
        .map(|source| {
            let width = source.width.checked_add(gap)?;
            let height = source.height.checked_add(gap)?;
            if width == 0 || height == 0 || width > 4096 || height > 4096 {
                return None;
            }
            Some((width as u16, height as u16))
        })
        .collect();
    let Some(dimensions) = dimensions else {
        return Ok(None);
    };
    let Some(positions) = maxrects_packer::atlas::pack_auto_positions(&dimensions) else {
        return Ok(None);
    };
    let side = positions
        .iter()
        .map(|&(index, x, y)| {
            (usize::from(x) + usize::from(dimensions[index].0))
                .max(usize::from(y) + usize::from(dimensions[index].1))
        })
        .max()
        .unwrap_or(1);
    let size = side.next_power_of_two();
    if size > 4096 {
        return Ok(None);
    }
    // Reserve the placement directory in the same allocation as the RGBA
    // page. The composite directory also includes per-glyph layer counts.
    let mut pixels = vec![0u8; prefix + size * size * 4];
    for &(index, x, y) in &positions {
        sources[index].copy_into(
            &mut pixels[prefix..],
            size,
            usize::from(x) + padding,
            usize::from(y) + padding,
        );
    }
    Ok(Some(Atlas {
        size,
        positions,
        pixels,
    }))
}

#[no_mangle]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    let mut bytes = vec![0u8; length].into_boxed_slice();
    let pointer = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    pointer
}

#[no_mangle]
/// # Safety
/// `pointer` must come from `alloc` with the same `length` and must not have been freed.
pub unsafe extern "C" fn dealloc(pointer: *mut u8, length: usize) {
    if !pointer.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
            pointer, length,
        )));
    }
}

/// Scales a packed basic RGBA raster and returns an owned packed RGBA buffer.
/// The eight-byte result holds its pointer and length as little-endian u32 values.
/// Returns 0 on success or 2 for malformed input or result length.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn scale_image_raster_packed(
    input_pointer: *const u8,
    input_length: usize,
    factor: f64,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(mut output) = image_scale::scale_by(input, factor).map(Vec::into_boxed_slice) else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let Ok(length) = u32::try_from(output.len()) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&length.to_le_bytes());
    std::mem::forget(output);
    0
}

/// Scale stroke width and two shadow triples (blur, x, y) for a font level.
/// # Safety
/// The pointer must address a uniquely borrowed buffer of the given length.
#[no_mangle]
pub unsafe extern "C" fn scale_effects_packed(
    pointer: *mut u8,
    length: usize,
    ratio: f64,
    flags: u32,
) -> i32 {
    if pointer.is_null() || length != 56 || !ratio.is_finite() || ratio <= 0.0 || flags > 7 {
        return 2;
    }
    let fields = std::slice::from_raw_parts_mut(pointer, length);
    for (index, field) in fields.as_chunks_mut::<8>().0.iter_mut().enumerate() {
        let flag = match index {
            0 => 1,
            1..=3 => 2,
            _ => 4,
        };
        let mut value = f64::from_le_bytes(*field);
        if flags & flag != 0 {
            value *= ratio;
        }
        if !value.is_finite() || (matches!(index, 0 | 1 | 4) && value < 0.0) {
            return 2;
        }
        field.copy_from_slice(&value.to_le_bytes());
    }
    0
}

#[test]
fn scales_only_selected_effects() {
    let mut fields = [1.5f64, 2.0, -1.0, 0.5, 3.0, -0.5, 1.0];
    let pointer = fields.as_mut_ptr().cast();
    unsafe {
        assert_eq!(scale_effects_packed(pointer, 55, 0.5, 5), 2);
        assert_eq!(scale_effects_packed(pointer, 56, f64::NAN, 5), 2);
        assert_eq!(scale_effects_packed(pointer, 56, 0.5, 8), 2);
        assert_eq!(scale_effects_packed(pointer, 56, 0.5, 5), 0);
    }
    assert_eq!(fields, [0.75, 2.0, -1.0, 0.5, 1.5, -0.25, 0.5]);
}

/// Scale image trims, line height and font metrics for one mip level.
/// # Safety
/// The pointer must address a uniquely borrowed buffer of the given length.
#[no_mangle]
pub unsafe extern "C" fn scale_mip_packed(
    pointer: *mut u8,
    length: usize,
    base: f64,
    size: f64,
    images: usize,
) -> i32 {
    if pointer.is_null() {
        return 2;
    }
    let records = std::slice::from_raw_parts_mut(pointer, length);
    if runtime_metrics::scale_mip(records, base, size, images).is_err() {
        2
    } else {
        0
    }
}

/// Calculate one origin per 48-byte input record in place.
/// # Safety
/// The pointer must address a uniquely borrowed buffer of the given length.
#[no_mangle]
pub unsafe extern "C" fn raster_origins_packed(pointer: *mut u8, length: usize, baked: u32) -> i32 {
    if pointer.is_null() || baked > 1 {
        return 2;
    }
    let records = std::slice::from_raw_parts_mut(pointer, length);
    if runtime_metrics::raster_origins(records, baked == 1).is_err() {
        2
    } else {
        0
    }
}

/// Calculates runtime glyph metrics from fixed 104-byte records into 24-byte records.
/// Returns 0 on success or 2 for malformed values or lengths.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn calculate_runtime_metrics_packed(
    input_pointer: *const u8,
    input_length: usize,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let output = std::slice::from_raw_parts_mut(output_pointer, output_length);
    if runtime_metrics::calculate(input, output).is_err() {
        2
    } else {
        0
    }
}

/// Combines manual and source-font kerning into a caller-owned result buffer.
/// Returns 0 on success or 2 for malformed values or lengths.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn combine_runtime_kerning_packed(
    input_pointer: *const u8,
    input_length: usize,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let output = std::slice::from_raw_parts_mut(output_pointer, output_length);
    if runtime_kerning::combine(input, output).is_err() {
        2
    } else {
        0
    }
}

fn encode_atlas_png(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    glyph_binary::validate_raster(input)?;
    let width = u16::from_le_bytes([input[0], input[1]]);
    let height = u16::from_le_bytes([input[2], input[3]]);
    if width == 0 {
        return Err("empty atlas");
    }
    let mut bytes = Vec::new();
    let mut encoder = png::Encoder::new(&mut bytes, width.into(), height.into());
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|_| "invalid PNG header")?;
    writer
        .write_image_data(&input[4..])
        .map_err(|_| "invalid PNG pixels")?;
    writer.finish().map_err(|_| "invalid PNG output")?;
    Ok(bytes)
}

#[test]
fn png_preserves_transparent_margin_rgb() {
    let source = [2, 0, 1, 0, 91, 52, 27, 0, 72, 42, 12, 61];
    let bytes = encode_atlas_png(&source).unwrap();
    let mut reader = png::Decoder::new(bytes.as_slice()).read_info().unwrap();
    let mut pixels = [0; 8];
    reader.next_frame(&mut pixels).unwrap();
    assert_eq!(pixels, source[4..]);
    assert!(encode_atlas_png(&source[..11]).is_err());
    assert!(encode_atlas_png(&[0; 4]).is_err());
}

/// Writes display dimensions, inset, outline and blur padding, and a retention flag.
/// # Safety
/// The output pointer must address the declared number of writable bytes.
#[no_mangle]
pub unsafe extern "C" fn image_glyph_bounds(
    width: u32,
    height: u32,
    stroke: f32,
    blur: f32,
    x: f32,
    y: f32,
    output: *mut u8,
    length: usize,
) -> i32 {
    if output.is_null() || length != 24 {
        return 2;
    }
    let Some(fields) = glyph_effects::image_bounds(width, height, stroke, blur, x, y) else {
        return 2;
    };
    for (target, field) in std::slice::from_raw_parts_mut(output, length)
        .chunks_exact_mut(4)
        .zip(fields)
    {
        target.copy_from_slice(&field.to_le_bytes());
    }
    0
}

/// Joins single-level previews into an editable glyph.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn join_preview_levels_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(mut output) = glyph_binary::join_preview_levels(input).map(Vec::into_boxed_slice) else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Packs retained MGLY layers and returns a CPA1 page.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn pack_composite_page_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(mut output) = composite_atlas::pack(input).map(Vec::into_boxed_slice) else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Encodes FBR1 metadata as a canonical MFNT directory.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn build_editor_font_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(mut output) = font_binary::from_request(input).map(Vec::into_boxed_slice) else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Builds MATL from checked worker placement buffers.
/// # Safety
/// Input and result must address distinct buffers of the specified sizes.
#[no_mangle]
pub unsafe extern "C" fn assemble_atlas_directory_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(mut output) = atlas_directory::assemble(input).map(Vec::into_boxed_slice) else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Fill RGB margins in the same packed allocation used by the PNG encoder.
///
/// # Safety
/// The page must be exclusively writable and the records readable for the
/// declared lengths. The two ranges must not overlap.
#[no_mangle]
pub unsafe extern "C" fn apply_sprite_margins(
    page: *mut u8,
    length: usize,
    records: *const u8,
    records_length: usize,
) -> i32 {
    if page.is_null() || records.is_null() || length < 4 {
        return 2;
    }
    let page = unsafe { std::slice::from_raw_parts_mut(page, length) };
    let records = unsafe { std::slice::from_raw_parts(records, records_length) };
    let width = u16::from_le_bytes([page[0], page[1]]);
    let height = u16::from_le_bytes([page[2], page[3]]);
    if texture_atlas_clusterizer_algo::apply_page_margins(&mut page[4..], width, height, records) {
        0
    } else {
        2
    }
}

/// Encodes packed straight-alpha RGBA without losing transparent color margins.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn encode_atlas_png_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(mut output) = encode_atlas_png(input).map(Vec::into_boxed_slice) else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Encodes complete main and side runtime MBF1 files from transient glyph records.
/// The owned result begins with a u32 main length and u32 lengths for each side,
/// followed by the files in the same order. Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn write_runtime_font_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(mut output) = runtime_binary::write(input).map(Vec::into_boxed_slice) else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Writes PLY1 preview bounds and float glyph placements.
/// Returns 0 on success or 2 for malformed input or output length.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn layout_preview_packed(
    input_pointer: *const u8,
    input_length: usize,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let output = std::slice::from_raw_parts_mut(output_pointer, output_length);
    if preview_layout::layout(input, output).is_err() {
        2
    } else {
        0
    }
}

/// Bakes ordered glyph layers into caller-owned straight-alpha RGBA buffers.
/// Returns 0 on success or 2 for malformed input or output length.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn bake_composite_glyphs_packed(
    input_pointer: *const u8,
    input_length: usize,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let output = std::slice::from_raw_parts_mut(output_pointer, output_length);
    if composite_bake::bake(input, output).is_err() {
        2
    } else {
        0
    }
}

/// Creates a versioned editor glyph binary from packed basic RGBA pixels.
/// Result header: output pointer and output length (u32 LE). Returns 0 or 2.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses `result_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn create_basic_glyph_binary_packed(
    input_pointer: *const u8,
    input_length: usize,
    glyph_id: u32,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = create_basic_glyph(glyph_id, input) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Builds one MGLY from a checked GBRQ full-state request.
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn build_glyph_binary_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = glyph_build::build_glyph(input) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Validates all sizes and scalar IDs in an MMET directory.
/// # Safety
/// `input_pointer` addresses `input_length` readable bytes.
#[no_mangle]
pub unsafe extern "C" fn validate_metric_directory_packed(
    input_pointer: *const u8,
    input_length: usize,
) -> i32 {
    if input_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    match runtime_metrics::validate_directory(input) {
        Ok(()) => 0,
        Err(_) => 2,
    }
}

/// Validates an MKRN directory for the project's base font size.
/// # Safety
/// `input_pointer` addresses `input_length` readable bytes.
#[no_mangle]
pub unsafe extern "C" fn validate_kerning_directory_packed(
    input_pointer: *const u8,
    input_length: usize,
    base: u32,
) -> i32 {
    if input_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    match runtime_kerning::validate_directory(input, base) {
        Ok(()) => 0,
        Err(_) => 2,
    }
}

/// Checks the complete MATL placement directory in one call.
/// # Safety
/// `input_pointer` addresses `input_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn validate_atlas_directory_packed(
    input_pointer: *const u8,
    input_length: usize,
) -> i32 {
    if input_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    match atlas_directory::validate(input) {
        Ok(()) => 0,
        Err(_) => 2,
    }
}

/// Returns 0 for a valid editor glyph binary or 2 for malformed data.
/// # Safety
/// `input_pointer` addresses `input_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn validate_glyph_binary_packed(
    input_pointer: *const u8,
    input_length: usize,
    glyph_id: u32,
    levels: u32,
    source: u32,
) -> i32 {
    if input_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(glyph) = GlyphBinary::decode(input) else {
        return 2;
    };
    if glyph_id != u32::MAX && glyph_id != glyph.glyph_id {
        return 2;
    }
    // Source 0 is an unconstrained editor binary. Typed cache entries cover every level.
    if source != 0 {
        let masks = glyph
            .sections
            .iter()
            .filter(|s| s.kind == glyph_binary::TEXT_MASK)
            .count();
        if levels == 0
            || match source {
                1 => masks != 0,
                2 => masks != levels as usize,
                _ => true,
            }
        {
            return 2;
        }
    }
    if levels != 0 {
        if levels > 64
            || glyph
                .sections
                .iter()
                .any(|section| u32::from(section.level) >= levels)
        {
            return 2;
        }
        for kind in [glyph_binary::BASIC_RASTER, BAKED_RASTER] {
            if glyph
                .sections
                .iter()
                .filter(|section| section.kind == kind)
                .count()
                != levels as usize
            {
                return 2;
            }
        }
    }
    0
}

/// Computes text trims and dimensions from the retained level-zero preview.
/// # Safety
/// Input and output must address disjoint buffers of the declared lengths.
#[no_mangle]
pub unsafe extern "C" fn text_glyph_bounds(
    input: *const u8,
    length: usize,
    left: i32,
    top: i32,
    output: *mut u8,
    capacity: usize,
) -> i32 {
    if input.is_null() || output.is_null() || capacity < 16 {
        return 2;
    }
    let Ok(glyph) = glyph_binary::GlyphBinary::decode(std::slice::from_raw_parts(input, length))
    else {
        return 2;
    };
    let Some(preview) = glyph
        .sections
        .iter()
        .find(|s| s.level == 0 && s.kind == glyph_binary::BAKED_RASTER)
    else {
        return 2;
    };
    let bytes = preview.payload;
    let x = i16::from_le_bytes([bytes[0], bytes[1]]);
    let y = i16::from_le_bytes([bytes[2], bytes[3]]);
    let (Some(left), Some(top)) = (left.checked_sub(x.into()), top.checked_sub(y.into())) else {
        return 2;
    };
    let width = u16::from_le_bytes([bytes[4], bytes[5]]);
    let height = u16::from_le_bytes([bytes[6], bytes[7]]);
    let out = std::slice::from_raw_parts_mut(output, 16);
    for (slot, value) in
        out.as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip([left, top, width.into(), height.into()])
    {
        slot.copy_from_slice(&value.to_le_bytes());
    }
    0
}

/// Extracts a baked preview payload: signed x/y offsets (i16 LE), then packed RGBA pixels.
/// Result header: output pointer and output length (u32 LE). Returns 0 or 2.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses `result_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn extract_baked_glyph_packed(
    input_pointer: *const u8,
    input_length: usize,
    level: u16,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = extract_baked_preview(input, level) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Extracts one packed, straight-alpha composite effect layer (kind 2, 4, 12, or 13).
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn extract_composite_layer_packed(
    input_pointer: *const u8,
    input_length: usize,
    level: u16,
    kind: u16,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = extract_composite_layer(input, level, kind) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Extracts a checked composite outline, shadow, pattern, or inner-shadow draw descriptor from an MGLY level.
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn extract_composite_effect_descriptor_packed(
    input_pointer: *const u8,
    input_length: usize,
    level: u16,
    kind: u16,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = extract_composite_effect_descriptor(input, level, kind) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Rasterizes a checked GPTH v1 path into packed, straight-alpha white pixels.
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn rasterize_text_outline_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = vector_outline::rasterize(input) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Rasterizes and crops a checked GPTH v2 path. Returns i32 x/y path origin
/// followed by packed straight-alpha white pixels via the result header.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn rasterize_text_outline_auto_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = vector_outline::rasterize_auto(input) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Extracts one checked packed mask from a composite gradient stop.
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn extract_composite_gradient_layer_packed(
    input_pointer: *const u8,
    input_length: usize,
    level: u16,
    index: u16,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = extract_composite_gradient_layer(input, level, index) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Extracts all checked composite gradient masks in Rust preview draw order.
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn extract_composite_gradient_layers_packed(
    input_pointer: *const u8,
    input_length: usize,
    level: u16,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = extract_composite_gradient_layers(input, level) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Extracts checked gradient, image-overlay, or pattern fill layers in draw order.
/// Each 24-byte record tags its MGLY section kind in bytes 2..4.
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn extract_composite_fill_layers_packed(
    input_pointer: *const u8,
    input_length: usize,
    level: u16,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = extract_composite_fill_layers(input, level) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Extracts all retained composite layers in Rust bake order as tagged 24-byte records.
/// Result header: output pointer and length (u32 LE). Returns 0 or 2.
/// # Safety
/// Input and result pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn extract_composite_draw_layers_packed(
    input_pointer: *const u8,
    input_length: usize,
    level: u16,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = extract_composite_draw_layers(input, level) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Extracts GLDR v1 ordered preview draw commands with floating-point positions.
/// Result header: output pointer and output length (u32 LE). Returns 0 or 2.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses `result_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn extract_preview_draw_list_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = glyph_effects::extract_preview_draw_list(input) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Applies a versioned MREQ batch and returns an owned MRSP binary.
/// Result header: output pointer and output length (u32 LE). Returns 0 or 2.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses `result_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn apply_glyph_changes_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 8 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(output) = change_batch::apply_change_request(input) else {
        return 2;
    };
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Packs and composes in one call. Result header: output pointer, output length, atlas size (u32 LE).
/// Output: index/x/y u16 triples in packing order, then RGBA atlas pixels.
/// Returns 0 on success, 1 if the rectangles do not fit, or 2 for invalid input.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses at least 12 bytes.
#[no_mangle]
pub unsafe extern "C" fn pack_compose_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    pack_compose_with_padding_packed(
        input_pointer,
        input_length,
        ATLAS_INSET as u32,
        result_pointer,
        result_length,
    )
}

/// Packs raw RGBA sources using the requested padding on every side.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses at least 12 bytes.
#[no_mangle]
pub unsafe extern "C" fn pack_compose_with_padding_packed(
    input_pointer: *const u8,
    input_length: usize,
    padding: u32,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 12 || padding > 4096 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(sources) = parse_sources(input) else {
        return 2;
    };
    let Ok(result) = pack_and_compose_with_padding(&sources, padding as usize, sources.len() * 6)
    else {
        return 2;
    };
    let Some(atlas) = result else { return 1 };
    let mut output = atlas.pixels;
    for (position, (index, x, y)) in atlas.positions.into_iter().enumerate() {
        let start = position * 6;
        output[start..start + 2].copy_from_slice(&(index as u16).to_le_bytes());
        output[start + 2..start + 4].copy_from_slice(&x.to_le_bytes());
        output[start + 4..start + 6].copy_from_slice(&y.to_le_bytes());
    }
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    result[0..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    result[8..12].copy_from_slice(&(atlas.size as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Packs baked glyph previews without exposing glyph sections to the caller.
/// Input: glyph count and level (u16 LE), glyph lengths (u32 LE), then complete MGLY binaries.
/// Output: 16-byte placements (glyph ID, x/y, origin x/y, width/height), then RGBA atlas pixels.
/// Result header: output pointer, length, and atlas side (u32 LE). Returns 0, 1 if too large, or 2.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses `result_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn pack_baked_glyphs_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 12 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(glyphs) = parse_baked_sources(input) else {
        return 2;
    };
    let sources: Vec<Source<'_>> = glyphs.iter().map(|glyph| glyph.source).collect();
    let Ok(atlas) = pack_and_compose_with_padding(&sources, ATLAS_INSET, sources.len() * 16) else {
        return 2;
    };
    let Some(atlas) = atlas else { return 1 };
    let mut output = atlas.pixels;
    for (index, x, y) in atlas.positions {
        let glyph = &glyphs[index];
        let start = index * 16;
        output[start..start + 4].copy_from_slice(&glyph.glyph_id.to_le_bytes());
        output[start + 4..start + 6].copy_from_slice(&(x + ATLAS_INSET as u16).to_le_bytes());
        output[start + 6..start + 8].copy_from_slice(&(y + ATLAS_INSET as u16).to_le_bytes());
        output[start + 8..start + 10].copy_from_slice(&glyph.x_offset.to_le_bytes());
        output[start + 10..start + 12].copy_from_slice(&glyph.y_offset.to_le_bytes());
        output[start + 12..start + 14].copy_from_slice(&(glyph.source.width as u16).to_le_bytes());
        output[start + 14..start + 16].copy_from_slice(&(glyph.source.height as u16).to_le_bytes());
    }
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    result[8..12].copy_from_slice(&(atlas.size as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Packs baked previews selected by (glyph ID, level) into one atlas.
/// Input: count/flags u16, then level/reserved u16, binary length u32, optional crop and identity,
/// followed by complete MGLY binaries. Output has 20-byte placements and atlas RGBA.
/// Result header: output pointer, length, atlas side (u32 LE). Returns 0, 1, or 2.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses `result_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn pack_baked_glyph_levels_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 12 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(glyphs) = parse_baked_level_sources(input) else {
        return 2;
    };
    let sources: Vec<Source<'_>> = glyphs.iter().map(|glyph| glyph.source).collect();
    let Ok(atlas) = pack_and_compose_with_padding(&sources, ATLAS_INSET, sources.len() * 20) else {
        return 2;
    };
    let Some(atlas) = atlas else { return 1 };
    let mut output = atlas.pixels;
    for (index, x, y) in atlas.positions {
        let item = &glyphs[index];
        let start = index * 20;
        output[start..start + 2].copy_from_slice(&item.level.to_le_bytes());
        output[start + 4..start + 8].copy_from_slice(&item.glyph_id.to_le_bytes());
        output[start + 8..start + 10].copy_from_slice(&(x + ATLAS_INSET as u16).to_le_bytes());
        output[start + 10..start + 12].copy_from_slice(&(y + ATLAS_INSET as u16).to_le_bytes());
        output[start + 12..start + 14].copy_from_slice(&item.x_offset.to_le_bytes());
        output[start + 14..start + 16].copy_from_slice(&item.y_offset.to_le_bytes());
        output[start + 16..start + 18].copy_from_slice(&(item.source.width as u16).to_le_bytes());
        output[start + 18..start + 20].copy_from_slice(&(item.source.height as u16).to_le_bytes());
    }
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    result[8..12].copy_from_slice(&(atlas.size as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Renders a separate RGBA outline from glyph pixels into a caller-owned output buffer.
/// The source is placed at ceil(outline_width) pixels from each edge.
/// Returns 0 on success or 2 for invalid dimensions, style, or buffers.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `output_pointer` addresses `output_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn outline_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    outline_width: f32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Some(outline) = outline_rgba(input, width, height, outline_width) else {
        return 2;
    };
    if outline.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&outline);
    0
}

/// Blurs source alpha into a caller-owned, padded RGBA buffer.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn blur_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    blur: f32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let output = std::slice::from_raw_parts_mut(output_pointer, output_length);
    if shadow::blur_into(input, width, height, blur, output).is_none() {
        return 2;
    }
    0
}

/// Blurs source alpha into an untinted white composite mask with transparent padding.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn blur_composite_mask_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    blur: f32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let output = std::slice::from_raw_parts_mut(output_pointer, output_length);
    if shadow::blur_into(input, width, height, blur, output).is_none() {
        return 2;
    }
    shadow::whiten(output);
    0
}

/// Creates an untinted inner-shadow mask in the original basic raster bounds.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn inner_shadow_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    blur: f32,
    offset_x: f32,
    offset_y: f32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Some(mask) = shadow::inner_shadow_rgba(input, width, height, blur, offset_x, offset_y)
    else {
        return 2;
    };
    if mask.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&mask);
    0
}

/// Applies a colored inner shadow to straight-alpha basic RGBA pixels.
/// The packed color is RRGGBBAA.
/// # Safety
/// Input and output pointers address their declared lengths and do not overlap.
#[no_mangle]
pub unsafe extern "C" fn apply_inner_shadow_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    blur: f32,
    offset_x: f32,
    offset_y: f32,
    color: u32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let tint = [
        (color >> 24) as u8,
        (color >> 16) as u8,
        (color >> 8) as u8,
        color as u8,
    ];
    let Some(pixels) =
        shadow::apply_inner_shadow_rgba(input, width, height, blur, offset_x, offset_y, tint)
    else {
        return 2;
    };
    if pixels.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&pixels);
    0
}

/// Applies a decoded pattern raster to an untinted glyph mask.
/// Repetition: 0 repeat, 1 repeat-x, 2 repeat-y, 3 no-repeat.
/// # Safety
/// All pointers address their declared lengths and output does not overlap either input.
#[no_mangle]
pub unsafe extern "C" fn fill_pattern_rgba_packed(
    mask_pointer: *const u8,
    mask_length: usize,
    width: usize,
    height: usize,
    pattern_pointer: *const u8,
    pattern_length: usize,
    pattern_width: usize,
    pattern_height: usize,
    scale: f32,
    repetition: u32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if mask_pointer.is_null() || pattern_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let mask = std::slice::from_raw_parts(mask_pointer, mask_length);
    let pattern = std::slice::from_raw_parts(pattern_pointer, pattern_length);
    let Some(pixels) = pattern::fill(
        mask,
        width,
        height,
        pattern,
        pattern_width,
        pattern_height,
        scale,
        repetition,
    ) else {
        return 2;
    };
    if pixels.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&pixels);
    0
}

/// Renders one composite gradient level into a caller-owned RGBA buffer.
/// # Safety
/// The input, stop, and output pointers address their declared lengths.
#[no_mangle]
pub unsafe extern "C" fn gradient_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    kind: u32,
    angle: f32,
    offsets_pointer: *const u8,
    offsets_length: usize,
    index: usize,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || offsets_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    if !(1..=256).contains(&offsets_length) {
        return 2;
    }
    let offset_bytes = std::slice::from_raw_parts(offsets_pointer, offsets_length * 4);
    let offsets: Vec<f32> = offset_bytes
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
        .collect();
    let Some(gradient) = gradient_rgba(input, width, height, kind, angle, &offsets, index) else {
        return 2;
    };
    if gradient.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&gradient);
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glyph_binary::{Section, BASIC_RASTER};

    #[test]
    fn packs_and_composes_cropped_sources_with_padding() {
        let red = [255, 0, 0, 255];
        let blue = [0, 0, 255, 255];
        let sources = [
            Source {
                crop: None,
                pixels: &red,
                width: 1,
                height: 1,
            },
            Source {
                crop: None,
                pixels: &blue,
                width: 1,
                height: 1,
            },
        ];
        let atlas = pack_and_compose(&sources).unwrap().unwrap();
        assert_eq!(atlas.size, 16);
        for (index, x, y) in atlas.positions {
            let pixel =
                ((usize::from(y) + ATLAS_INSET) * atlas.size + usize::from(x) + ATLAS_INSET) * 4;
            assert_eq!(&atlas.pixels[pixel..pixel + 4], sources[index].pixels);
            let padding = (usize::from(y) * atlas.size + usize::from(x)) * 4;
            assert_eq!(&atlas.pixels[padding..padding + 4], &[0, 0, 0, 0]);
        }
    }

    #[test]
    fn packs_with_editor_padding() {
        let pixel = [7, 8, 9, 255];
        let atlas = pack_and_compose_with_padding(
            &[Source {
                crop: None,
                pixels: &pixel,
                width: 1,
                height: 1,
            }],
            1,
            0,
        )
        .unwrap()
        .unwrap();
        let (_, x, y) = atlas.positions[0];
        let interior = ((usize::from(y) + 1) * atlas.size + usize::from(x) + 1) * 4;
        assert_eq!(&atlas.pixels[interior..interior + 4], &pixel);
    }

    #[test]
    fn rejects_rectangles_larger_than_atlas() {
        let sources = [Source {
            crop: None,
            pixels: &[],
            width: 4096,
            height: 1,
        }];
        assert!(pack_and_compose(&sources).unwrap().is_none());
    }

    #[test]
    fn packs_baked_glyphs_with_origins_and_colored_pixels() {
        let raster = [1, 0, 1, 0, 20, 40, 60, 128];
        let glyph = create_basic_glyph(65, &raster).unwrap();
        let mut request = Vec::new();
        request.extend_from_slice(&1u16.to_le_bytes());
        request.extend_from_slice(&0u16.to_le_bytes());
        request.extend_from_slice(&(glyph.len() as u32).to_le_bytes());
        request.extend_from_slice(&glyph);
        let parsed = parse_baked_sources(&request).unwrap();
        assert_eq!(parsed[0].glyph_id, 65);
        assert_eq!((parsed[0].x_offset, parsed[0].y_offset), (0, 0));
        let atlas = pack_and_compose(&[parsed[0].source]).unwrap().unwrap();
        let (_, x, y) = atlas.positions[0];
        let pixel =
            ((usize::from(y) + ATLAS_INSET) * atlas.size + usize::from(x) + ATLAS_INSET) * 4;
        assert_eq!(&atlas.pixels[pixel..pixel + 4], &[20, 40, 60, 128]);
    }

    #[test]
    fn rejects_duplicate_or_missing_baked_glyphs() {
        let glyph = create_basic_glyph(65, &[0, 0, 0, 0]).unwrap();
        let mut request = Vec::new();
        request.extend_from_slice(&2u16.to_le_bytes());
        request.extend_from_slice(&0u16.to_le_bytes());
        request.extend_from_slice(&(glyph.len() as u32).to_le_bytes());
        request.extend_from_slice(&(glyph.len() as u32).to_le_bytes());
        request.extend_from_slice(&glyph);
        request.extend_from_slice(&glyph);
        assert!(parse_baked_sources(&request).is_err());
        request[0] = 1;
        request.drain(8..12);
        request.truncate(request.len() - glyph.len());
        request[2] = 1;
        assert!(parse_baked_sources(&request).is_err());
    }

    #[test]
    fn packs_requested_mip_level_pixels_and_offsets() {
        let base = [1, 0, 1, 0, 255, 0, 0, 255];
        let base_baked = [0, 0, 0, 0, 1, 0, 1, 0, 255, 0, 0, 255];
        let mip = [1, 0, 1, 0, 0, 0, 255, 128];
        let mip_baked = [255, 255, 2, 0, 1, 0, 1, 0, 0, 0, 255, 128];
        let glyph = GlyphBinary {
            glyph_id: 65,
            sections: vec![
                Section {
                    kind: BASIC_RASTER,
                    level: 0,
                    payload: &base,
                },
                Section {
                    kind: BAKED_RASTER,
                    level: 0,
                    payload: &base_baked,
                },
                Section {
                    kind: BASIC_RASTER,
                    level: 1,
                    payload: &mip,
                },
                Section {
                    kind: BAKED_RASTER,
                    level: 1,
                    payload: &mip_baked,
                },
            ],
        }
        .encode()
        .unwrap();
        let mut request = Vec::new();
        request.extend_from_slice(&1u16.to_le_bytes());
        request.extend_from_slice(&1u16.to_le_bytes());
        request.extend_from_slice(&(glyph.len() as u32).to_le_bytes());
        request.extend_from_slice(&glyph);
        let sources = parse_baked_sources(&request).unwrap();
        assert_eq!((sources[0].x_offset, sources[0].y_offset), (-1, 2));
        assert_eq!(sources[0].source.pixels, &[0, 0, 255, 128]);
        request[2] = 2;
        assert!(parse_baked_sources(&request).is_err());
    }

    #[test]
    fn clips_baked_level_to_glyph_bounds() {
        let base = [1, 0, 1, 0, 0, 0, 0, 255];
        let base_baked = [0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 255];
        let mip = [2, 0, 1, 0, 20, 0, 0, 255, 30, 0, 0, 255];
        let mip_baked = [
            255, 255, 0, 0, 3, 0, 1, 0, 10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255,
        ];
        let glyph = GlyphBinary {
            glyph_id: 65,
            sections: vec![
                Section {
                    kind: BASIC_RASTER,
                    level: 0,
                    payload: &base,
                },
                Section {
                    kind: BAKED_RASTER,
                    level: 0,
                    payload: &base_baked,
                },
                Section {
                    kind: BASIC_RASTER,
                    level: 1,
                    payload: &mip,
                },
                Section {
                    kind: BAKED_RASTER,
                    level: 1,
                    payload: &mip_baked,
                },
            ],
        }
        .encode()
        .unwrap();
        let mut request = Vec::new();
        request.extend_from_slice(&1u16.to_le_bytes());
        request.extend_from_slice(&1u16.to_le_bytes());
        request.extend_from_slice(&1u16.to_le_bytes());
        request.extend_from_slice(&0u16.to_le_bytes());
        request.extend_from_slice(&(glyph.len() as u32).to_le_bytes());
        request.extend_from_slice(&0i16.to_le_bytes());
        request.extend_from_slice(&0i16.to_le_bytes());
        request.extend_from_slice(&2u16.to_le_bytes());
        request.extend_from_slice(&1u16.to_le_bytes());
        request.extend_from_slice(&glyph);
        let sources = parse_baked_level_sources(&request).unwrap();
        assert_eq!((sources[0].x_offset, sources[0].y_offset), (0, 0));
        assert_eq!((sources[0].source.width, sources[0].source.height), (2, 1));
        let mut result = [0; 8];
        sources[0].source.copy_into(&mut result, 2, 0, 0);
        assert_eq!(result, [20, 0, 0, 255, 30, 0, 0, 255]);
        assert!(request
            .as_ptr_range()
            .contains(&sources[0].source.pixels.as_ptr()));
        let mut source = sources[0].source;
        source.crop.as_mut().unwrap().dy = -10;
        let mut blank = [0; 8];
        source.copy_into(&mut blank, 2, 0, 0);
        assert_eq!(blank, [0; 8]);
        request[2] = 2;
        assert!(parse_baked_level_sources(&request).is_err());
    }
}
