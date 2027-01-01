//! Pack one page of retained, single-level glyphs in input order.
use crate::{
    glyph_binary::*, pack_and_compose_with_padding, read_u16, read_u32, Source, ATLAS_INSET,
};

fn number(data: &[u8], pos: usize) -> Result<f32, &'static str> {
    let value = f32::from_bits(read_u32(data, pos)? as u32);
    value
        .is_finite()
        .then_some(value)
        .ok_or("invalid layer origin")
}

fn effect(section: u16) -> Result<u16, &'static str> {
    match section {
        GRADIENT_FILL | IMAGE_GRADIENT_OVERLAY | PATTERN_LAYER => Ok(0),
        OUTLINE_LAYER => Ok(1),
        OUTLINE_SHADOW_LAYER | SHADOW_LAYER => Ok(2),
        INNER_SHADOW_LAYER => Ok(3),
        BASIC_RASTER => Ok(4),
        _ => Err("unknown composite layer"),
    }
}

/// CPK1: count, first sprite, then (x,y,length,MGLY) per glyph.
/// CPA1: count, layer count, per-glyph count and MATL quads, then packed RGBA.
pub fn pack(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.get(..4) != Some(b"CPK1") {
        return Err("invalid composite request");
    }
    let count = read_u32(input, 4)?;
    let first = read_u32(input, 8)?;
    if count > 32768 || first > 65536 {
        return Err("invalid composite page count");
    }
    let mut draws = Vec::with_capacity(count);
    let mut cursor = 12;
    let mut total = 0;
    for _ in 0..count {
        let x = number(input, cursor)?;
        let y = number(input, cursor + 4)?;
        let length = read_u32(input, cursor + 8)?;
        cursor += 12;
        let end = cursor.checked_add(length).ok_or("invalid glyph length")?;
        let binary = input.get(cursor..end).ok_or("truncated glyph")?;
        cursor = end;
        let draw = extract_composite_draw_layers(binary, 0)?;
        let layers = usize::from(read_u16(&draw, 0)?);
        total += layers;
        if layers == 0 || total > 32768 || first + total > 65536 {
            return Err("invalid sprite count");
        }
        draws.push((x, y, draw));
    }
    if cursor != input.len() {
        return Err("trailing composite request");
    }
    let mut sources = Vec::with_capacity(total);
    let mut records = Vec::with_capacity(total);
    let mut out = Vec::with_capacity(12 + count * 2 + total * 28);
    out.extend(b"CPA1");
    out.extend((count as u32).to_le_bytes());
    out.extend((total as u32).to_le_bytes());
    for (x, y, draw) in &draws {
        let layers = read_u16(draw, 0)?;
        out.extend(layers.to_le_bytes());
        let mut at = 4;
        for _ in 0..layers {
            let length = read_u32(draw, at + 20)?;
            let start = at + 24;
            let end = start.checked_add(length).ok_or("layer overflow")?;
            let raster = draw.get(start..end).ok_or("truncated draw layer")?;
            let w = read_u16(raster, 0)?;
            let h = read_u16(raster, 2)?;
            if w == 0
                || h == 0
                || w > 4096
                || h > 4096
                || length != 4 + usize::from(w) * usize::from(h) * 4
            {
                return Err("invalid layer dimensions");
            }
            let kind = effect(read_u16(draw, at + 2)?)?;
            let intrinsic = read_u32(draw, at + 16)?;
            if intrinsic > 1 {
                return Err("invalid layer mode");
            }
            let dx = x + number(draw, at + 8)?;
            let dy = y + number(draw, at + 12)?;
            if !dx.is_finite() || !dy.is_finite() {
                return Err("invalid translated layer origin");
            }
            out.extend(((first + sources.len()) as u32).to_le_bytes());
            out.extend(kind.to_le_bytes());
            out.extend(u16::from(intrinsic == 0).to_le_bytes());
            out.extend(draw[at + 4..at + 8].iter().rev());
            records.push(out.len());
            out.extend([0; 4]);
            out.extend(w.to_le_bytes());
            out.extend(h.to_le_bytes());
            out.extend(dx.to_le_bytes());
            out.extend(dy.to_le_bytes());
            sources.push(Source {
                crop: None,
                width: usize::from(w),
                height: usize::from(h),
                pixels: &raster[4..],
            });
            at = end;
        }
        if at != draw.len() {
            return Err("trailing composite layers");
        }
    }
    // Reserve both the variable-length quad directory and the two u16
    // page dimensions ahead of the pixels. Only metadata needs copying.
    let mut atlas = pack_and_compose_with_padding(&sources, ATLAS_INSET, out.len() + 4)?
        .ok_or("composite page cannot fit")?;
    let side = (atlas.size as u16).to_le_bytes();
    atlas.pixels[..out.len()].copy_from_slice(&out);
    atlas.pixels[out.len()..out.len() + 2].copy_from_slice(&side);
    atlas.pixels[out.len() + 2..out.len() + 4].copy_from_slice(&side);
    for (index, x, y) in atlas.positions {
        let pos = records[index];
        atlas.pixels[pos..pos + 2].copy_from_slice(&(x + ATLAS_INSET as u16).to_le_bytes());
        atlas.pixels[pos + 2..pos + 4].copy_from_slice(&(y + ATLAS_INSET as u16).to_le_bytes());
    }
    Ok(atlas.pixels)
}

#[test]
fn packs_retained_page_and_rejects_invalid_input() {
    let glyph = create_basic_glyph(0, &[1, 0, 1, 0, 90, 40, 17, 7]).unwrap();
    let mut input = b"CPK1".to_vec();
    input.extend(1u32.to_le_bytes());
    input.extend(17u32.to_le_bytes());
    input.extend(1.5f32.to_le_bytes());
    input.extend((-0.75f32).to_le_bytes());
    input.extend((glyph.len() as u32).to_le_bytes());
    input.extend(glyph);
    let page = pack(&input).unwrap();
    assert_eq!(&page[..4], b"CPA1");
    assert_eq!(read_u32(&page, 14), Ok(17));
    assert_eq!(read_u16(&page, 18), Ok(4));
    assert_eq!(number(&page, 34), Ok(1.5));
    assert_eq!(number(&page, 38), Ok(-0.75));
    let side = read_u16(&page, 42).unwrap();
    let pixel =
        46 + 4 * usize::from(side * read_u16(&page, 28).unwrap() + read_u16(&page, 26).unwrap());
    assert_eq!(&page[pixel..pixel + 4], &[90, 40, 17, 7]);
    for len in 0..input.len() {
        assert!(pack(&input[..len]).is_err());
    }
    input[12..16].copy_from_slice(&f32::NAN.to_le_bytes());
    assert!(pack(&input).is_err());
    assert_eq!(pack(b"CPK1\0\0\0\0\0\0\0\0").unwrap().len(), 20);
}
