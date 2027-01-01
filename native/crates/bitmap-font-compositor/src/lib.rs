#![forbid(unsafe_code)]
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
pub mod pattern;
mod preview_layout;
mod preview_render;
mod runtime_binary;
mod runtime_kerning;
mod runtime_metrics;
pub mod shadow;
mod source_kerning;
mod text_grid;
mod vector_outline;

pub use atlas_directory::{assemble as assemble_directory, validate as validate_atlas};
pub use composite_atlas::pack as pack_composite;
pub use composite_bake::bake;
#[cfg(test)]
use glyph_binary::create_basic_glyph;
use glyph_binary::{GlyphBinary, BAKED_RASTER};
pub use glyph_effects::{extract_preview_draw_list, image_bounds};
pub use gradient::gradient_rgba;
pub use image_scale::scale_by as scale_image;
pub use outline::outline_rgba;
pub use preview_layout::layout as layout_preview;
pub use preview_render::Preview;
pub use runtime_binary::{font_mip_sizes, select_font_mip, write as write_runtime};
pub use runtime_kerning::combine as combine_kerning;
pub use runtime_kerning::validate_directory as validate_kerning;
pub use runtime_metrics::validate_directory as validate_metrics;
pub use runtime_metrics::{calculate as calculate_metrics, raster_origins, scale_mip};
pub use source_kerning::extract as source_kerning;
pub use text_grid::extract as extract_text_grid;
pub use vector_outline::rasterize as rasterize_text;
pub use vector_outline::{rasterize_auto as rasterize_outline, stroke_path};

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

#[cfg(test)]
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

#[cfg(test)]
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
pub fn scale_effects(fields: &mut [u8], ratio: f64, flags: u32) -> Result<(), &'static str> {
    if fields.len() != 56 || !ratio.is_finite() || ratio <= 0.0 || flags > 7 {
        return Err("Invalid glyph effect settings");
    }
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
            return Err("Invalid glyph effect dimensions");
        }
        field.copy_from_slice(&value.to_le_bytes());
    }
    Ok(())
}

#[test]
fn scales_only_selected_effects() {
    let mut fields: Vec<u8> = [1.5, 2.0, -1.0, 0.5, 3.0, -0.5, 1.0]
        .into_iter()
        .flat_map(f64::to_le_bytes)
        .collect();
    assert!(scale_effects(&mut fields[..55], 0.5, 5).is_err());
    assert!(scale_effects(&mut fields, f64::NAN, 5).is_err());
    assert!(scale_effects(&mut fields, 0.5, 8).is_err());
    scale_effects(&mut fields, 0.5, 5).unwrap();
    assert_eq!(
        fields,
        [0.75, 2.0, -1.0, 0.5, 1.5, -0.25, 0.5]
            .into_iter()
            .flat_map(f64::to_le_bytes)
            .collect::<Vec<_>>()
    );
}
pub fn valid_glyph(input: &[u8], glyph_id: u32, levels: u32, source: u32) -> bool {
    let Ok(glyph) = GlyphBinary::decode(input) else {
        return false;
    };
    if glyph_id != u32::MAX && glyph_id != glyph.glyph_id {
        return false;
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
            return false;
        }
    }
    if levels != 0 {
        if levels > 64
            || glyph
                .sections
                .iter()
                .any(|section| u32::from(section.level) >= levels)
        {
            return false;
        }
        for kind in [glyph_binary::BASIC_RASTER, BAKED_RASTER] {
            if glyph
                .sections
                .iter()
                .filter(|section| section.kind == kind)
                .count()
                != levels as usize
            {
                return false;
            }
        }
    }
    true
}
pub fn text_bounds(binary: &[u8], left: i32, top: i32) -> Result<[i32; 4], &'static str> {
    let bytes = glyph_binary::baked_preview(binary, 0)?;
    let x = i16::from_le_bytes([bytes[0], bytes[1]]);
    let y = i16::from_le_bytes([bytes[2], bytes[3]]);
    let width = u16::from_le_bytes([bytes[4], bytes[5]]);
    let height = u16::from_le_bytes([bytes[6], bytes[7]]);
    Ok([
        left.checked_sub(x.into()).ok_or("invalid glyph trim")?,
        top.checked_sub(y.into()).ok_or("invalid glyph trim")?,
        width.into(),
        height.into(),
    ])
}
pub fn pack_baked_levels(input: &[u8]) -> Result<Option<(Vec<u8>, u32)>, &'static str> {
    let glyphs = parse_baked_level_sources(input)?;
    let sources: Vec<Source<'_>> = glyphs.iter().map(|glyph| glyph.source).collect();
    let Some(atlas) = pack_and_compose_with_padding(&sources, ATLAS_INSET, sources.len() * 20)?
    else {
        return Ok(None);
    };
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
    Ok(Some((output, atlas.size as u32)))
}

/// Packs baked previews selected by (glyph ID, level) into one atlas.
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
