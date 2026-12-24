//! MATL v1 references the straight RGBA page buffers by their index in the project.
use crate::{read_u16, read_u32};
use std::collections::BTreeMap;

pub(crate) const HEADER: usize = 20;
pub(crate) const PAGE: usize = 8;
pub(crate) const GLYPH: usize = 20;
pub(crate) const QUAD: usize = 28;

fn finite(data: &[u8], at: usize) -> Result<(), &'static str> {
    if !f32::from_bits(read_u32(data, at)? as u32).is_finite() {
        return Err("non-finite atlas offset");
    }
    Ok(())
}

pub fn validate(data: &[u8]) -> Result<(), &'static str> {
    if data.len() < HEADER
        || &data[..4] != b"MATL"
        || read_u16(data, 4)? != 1
        || read_u16(data, 6)? > 1
        || read_u16(data, 14)? != 0
    {
        return Err("invalid atlas header");
    }
    let composite = read_u16(data, 6)? == 1;
    let padding = usize::from(read_u16(data, 8)?);
    let pages = usize::from(read_u16(data, 10)?);
    let levels = read_u16(data, 12)?;
    let count = read_u32(data, 16)?;
    if pages == 0 || !(1..=64).contains(&levels) || padding > 2048 || count > data.len() / GLYPH {
        return Err("invalid atlas counts");
    }
    let mut cursor = HEADER;
    for _ in 0..pages {
        let width = usize::from(read_u16(data, cursor)?);
        let height = usize::from(read_u16(data, cursor + 2)?);
        if !(1..=4096).contains(&width)
            || !(1..=4096).contains(&height)
            || read_u32(data, cursor + 4)? != width * height * 4
        {
            return Err("invalid atlas page");
        }
        cursor += PAGE;
    }
    let mut identities = BTreeMap::new();
    for level in 0..levels {
        for index in 0..count {
            let id = read_u32(data, cursor)? as u32;
            let page = usize::from(read_u16(data, cursor + 4)?);
            let quads = read_u16(data, cursor + 6)?;
            let width = read_u16(data, cursor + 8)?;
            let height = read_u16(data, cursor + 10)?;
            finite(data, cursor + 12)?;
            finite(data, cursor + 16)?;
            cursor += GLYPH;
            if char::from_u32(id).is_none()
                || page >= pages
                || (level == 0 && identities.insert(id, (index, page)).is_some())
                || identities.get(&id) != Some(&(index, page))
            {
                return Err("invalid atlas glyph identity");
            }
            if width > 4096
                || height > 4096
                || (width == 0) != (height == 0)
                || (width == 0) != (quads == 0)
                || (!composite && quads > 1)
            {
                return Err("invalid atlas glyph dimensions");
            }
            let page_width = usize::from(read_u16(data, HEADER + page * PAGE)?);
            let page_height = usize::from(read_u16(data, HEADER + page * PAGE + 2)?);
            for _ in 0..quads {
                let sprite = read_u32(data, cursor)?;
                let kind = read_u16(data, cursor + 4)?;
                let tinted = read_u16(data, cursor + 6)?;
                let tint = read_u32(data, cursor + 8)?;
                let x = usize::from(read_u16(data, cursor + 12)?);
                let y = usize::from(read_u16(data, cursor + 14)?);
                let w = read_u16(data, cursor + 16)?;
                let h = read_u16(data, cursor + 18)?;
                finite(data, cursor + 20)?;
                finite(data, cursor + 24)?;
                if tinted > 1
                    || (tinted == 0 && tint != 0)
                    || (composite && kind > 4)
                    || (!composite
                        && (sprite != 0
                            || kind != 5
                            || tinted != 0
                            || w != width
                            || h != height
                            || read_u32(data, cursor + 20)? != 0
                            || read_u32(data, cursor + 24)? != 0))
                {
                    return Err("invalid atlas layer");
                }
                if w == 0
                    || h == 0
                    || x < padding
                    || y < padding
                    || x + usize::from(w) + padding > page_width
                    || y + usize::from(h) + padding > page_height
                {
                    return Err("atlas quad outside padded bounds");
                }
                cursor += QUAD;
            }
        }
    }
    if cursor != data.len() {
        return Err("trailing atlas data");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture() -> Vec<u8> {
        let mut bytes = b"MATL".to_vec();
        for word in [
            1u16, 0, 2, 1, 1, 0, 1, 0, 8, 8, 256, 0, 65, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0, 5, 0, 0,
            0, 2, 2, 1, 1, 0, 0, 0, 0,
        ] {
            bytes.extend(word.to_le_bytes());
        }
        bytes
    }
    #[test]
    fn baked_atlas_requires_exact_bounds_and_lengths() {
        let b = fixture();
        assert_eq!(validate(&b), Ok(()));
        for n in 0..b.len() {
            assert!(validate(&b[..n]).is_err());
        }
        for (i, v) in [
            (0, 0),
            (4, 2),
            (6, 2),
            (14, 1),
            (24, 4),
            (32, 1),
            (34, 2),
            (52, 4),
            (60, 1),
            (62, 6),
            (64, 2),
            (68, 1),
        ] {
            let mut bad = b.clone();
            bad[i] = v;
            assert!(validate(&bad).is_err(), "byte {i}");
        }
        let mut bad = b;
        bad.push(0);
        assert!(validate(&bad).is_err());
    }
    #[test]
    fn composite_offsets_must_be_finite_and_levels_must_agree() {
        let mut b = fixture();
        b[6] = 1;
        b[52] = 2;
        b[54] = 1;
        b[56] = 255;
        b[68..72].copy_from_slice(&(-0.75f32).to_le_bytes());
        b[12] = 2;
        b.extend_from_within(28..);
        assert_eq!(validate(&b), Ok(()));
        b[76] = 66;
        assert!(validate(&b).is_err());
        b[76] = 65;
        b[68..72].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(validate(&b).is_err());
    }
    #[test]
    fn empty_glyph_has_no_quad() {
        let mut b = fixture();
        b.truncate(48);
        b[34..40].fill(0);
        assert_eq!(validate(&b), Ok(()));
        b[34] = 1;
        assert!(validate(&b).is_err());
    }
}
