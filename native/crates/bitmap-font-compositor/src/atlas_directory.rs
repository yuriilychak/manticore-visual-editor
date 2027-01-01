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

// MAQ1 combines page-local worker outputs with the level-major glyph list.
// Invisible glyphs have no placement. Composite sprite IDs are local to each page.
pub fn assemble(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.get(..4) != Some(b"MAQ1") {
        return Err("bad placement request");
    }
    let composite = read_u16(input, 4)?;
    let pages = usize::from(read_u16(input, 8)?);
    let levels = usize::from(read_u16(input, 10)?);
    let count = read_u32(input, 12)?;
    if composite > 1 || !(1..=65).contains(&pages) || !(1..=64).contains(&levels) || count > 65535 {
        return Err("bad placement counts");
    }
    let mut output = b"MATL".to_vec();
    output.extend(1u16.to_le_bytes());
    output.extend(&input[4..12]);
    output.extend([0, 0]);
    output.extend(&input[12..16]);
    struct Page<'a> {
        data: &'a [u8],
        base: usize,
        sprites: usize,
        used: usize,
        remaining: usize,
    }
    let mut sources = Vec::with_capacity(pages);
    let mut at = 16;
    let mut base = 0;
    for _ in 0..pages {
        let len = read_u32(input, at + 8)?;
        output.extend(&input[at..at + 8]);
        at += 12;
        if len > input.len() - at {
            return Err("short page");
        }
        let mut data = &input[at..at + len];
        at += len;
        let (remaining, sprites) = if composite == 1 {
            if data.get(..4) != Some(b"CPA1") {
                return Err("bad composite page");
            }
            let entries = read_u32(data, 4)?;
            let sprites = read_u32(data, 8)?;
            if sprites > 32768 || base + sprites > 65536 {
                return Err("bad sprite count");
            }
            data = &data[12..];
            (entries, sprites)
        } else {
            (len / 20, 0)
        };
        sources.push(Page {
            data,
            base,
            sprites,
            used: 0,
            remaining,
        });
        base += sprites;
    }
    if input.len() - at != levels * count * 18 {
        return Err("bad glyph table");
    }
    for level in 0..levels {
        for _ in 0..count {
            let page = sources
                .get_mut(usize::from(read_u16(input, at + 4)?))
                .ok_or("bad page")?;
            let visible = read_u16(input, at + 6)? != 0;
            output.extend(&input[at..at + 6]);
            let n = if !visible {
                0
            } else if composite == 1 {
                read_u16(page.data, 0)?
            } else {
                1
            };
            output.extend(n.to_le_bytes());
            output.extend(&input[at + 6..at + 18]);
            let identity = at;
            at += 18;
            if !visible {
                continue;
            }
            page.remaining = page.remaining.checked_sub(1).ok_or("missing placement")?;
            if composite == 0 {
                let row = page.data.get(..20).ok_or("short baked row")?;
                if usize::from(read_u16(row, 0)?) != level
                    || read_u16(row, 2)? != 0
                    || row[4..8] != input[identity..identity + 4]
                {
                    return Err("wrong baked identity");
                }
                output.extend([0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0]);
                output.extend(&row[8..12]);
                output.extend(&row[16..20]);
                output.extend([0; 8]);
                page.data = &page.data[20..];
            } else {
                page.data = &page.data[2..];
                for _ in 0..n {
                    let quad = page.data.get(..QUAD).ok_or("short composite row")?;
                    if read_u32(quad, 0)? != page.used || page.used >= page.sprites {
                        return Err("wrong local sprite");
                    }
                    output.extend(((page.base + page.used) as u32).to_le_bytes());
                    output.extend(&quad[4..]);
                    page.used += 1;
                    page.data = &page.data[QUAD..];
                }
            }
        }
    }
    if sources
        .iter()
        .any(|p| !p.data.is_empty() || p.remaining != 0 || p.used != p.sprites)
    {
        return Err("unused placements");
    }
    validate(&output)?;
    Ok(output)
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
    fn assemble_baked_checks_identity_and_lengths() {
        let expected = fixture();
        let mut request = b"MAQ1".to_vec();
        request.extend(&expected[6..14]);
        request.extend(&expected[16..28]);
        request.extend(20u32.to_le_bytes());
        for n in [0u16, 0, 65, 0, 2, 2, 0, 0, 1, 1] {
            request.extend(n.to_le_bytes());
        }
        request.extend(&expected[28..34]);
        request.extend(&expected[36..48]);
        assert_eq!(assemble(&request).unwrap(), expected);
        for i in 0..request.len() {
            assert!(assemble(&request[..i]).is_err());
        }
        request[32] = 66;
        assert!(assemble(&request).is_err());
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
