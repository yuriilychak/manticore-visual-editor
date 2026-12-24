//! SKR1: start, end, scalar count and axis count (u32 LE), then tag/f32
//! coordinates, Unicode scalars and the original font. Amounts stay in font units.
use rustybuzz::ttf_parser::{kern, GlyphId, Tag};
use rustybuzz::{shape_with_plan, Face, ShapePlan, UnicodeBuffer, Variation};

// Some older fonts contain duplicate keys. Match the editor's inclusive
// midpoint search so the selected value stays stable across saved projects.
fn legacy_amount(table: &kern::Subtable, left: GlyphId, right: GlyphId) -> i16 {
    let kern::Format::Format0(data) = &table.format else {
        return table.glyphs_kerning(left, right).unwrap_or(0);
    };
    let key = (u32::from(left.0) << 16) | u32::from(right.0);
    let (mut lo, mut end) = (0, data.pairs.len());
    while lo < end {
        let mid = lo + (end - lo - 1) / 2;
        let Some(item) = data.pairs.get(mid) else {
            break;
        };
        match item.pair.cmp(&key) {
            std::cmp::Ordering::Equal => return item.value,
            std::cmp::Ordering::Less => lo = mid + 1,
            std::cmp::Ordering::Greater => end = mid,
        }
    }
    0
}

fn extract(input: &[u8], output: &mut [u8]) -> Option<()> {
    if input.get(..4)? != b"SKR1" {
        return None;
    }
    let field = |offset| crate::read_u32(input, offset).ok();
    let start = field(4)?;
    let end = field(8)?;
    let count = field(12)?;
    let axes = field(16)?;
    if count > 65536 || axes > 256 || start > end || end > count {
        return None;
    }
    let pairs = (end - start).checked_mul(count)?;
    if pairs > 65536 || output.len() != 8 + pairs * 12 {
        return None;
    }
    let at = 20 + axes * 8;
    let mut face = Face::from_slice(input.get(at + count * 4..)?, 0)?;
    for axis in input[20..at].chunks_exact(8) {
        let tag = Tag::from_bytes(axis[..4].try_into().ok()?);
        let value = f32::from_le_bytes(axis[4..].try_into().ok()?);
        if !value.is_finite() || !face.variation_axes().into_iter().any(|a| a.tag == tag) {
            return None;
        }
        face.set_variations(&[Variation { tag, value }]);
    }
    // Interpolated GPOS deltas can be fractional in fontkit. Rustybuzz
    // quantizes them to whole font units, before our hundredth-pixel scale.
    if face
        .variation_coordinates()
        .iter()
        .any(|c| !matches!(c.get(), -16384 | 0 | 16384))
    {
        return None;
    }
    let tables = face.tables();
    if tables.morx.is_some() || tables.kerx.is_some() {
        return None;
    }
    // A legacy kern value belongs entirely to the first advance. Shaping
    // engines may split it between glyphs. Mixed lookup policies need fontkit.
    let legacy = if let Some(table) = tables.kern {
        if tables.gpos.is_some() || tables.gsub.is_some() || table.subtables.len() != 1 {
            return None;
        }
        let sub = table.subtables.into_iter().next()?;
        if sub.variable || sub.has_cross_stream || sub.has_state_machine || !sub.horizontal {
            return None;
        }
        Some(sub)
    } else {
        None
    };
    let mut letters = Vec::with_capacity(count);
    for i in 0..count {
        let ch = char::from_u32(field(at + i * 4)? as u32)?;
        let glyph = face
            .glyph_index(ch)
            .filter(|id| id.0 != 0)
            .and_then(|id| Some((id, face.glyph_hor_advance(id)?)));
        // Shapers differ on spacing soft hyphens and contextual scripts.
        if let Some((_, width)) = glyph {
            if (ch == '\u{ad}' && width != 0)
                || matches!(ch, '\u{300}'..='\u{36f}' | '\u{590}'..='\u{109f}')
            {
                return None;
            }
        }
        letters.push((ch, glyph));
    }
    let mut plans = Vec::new();
    let mut buffer = UnicodeBuffer::new();
    let mut n = 0usize;
    for &(first, advance) in &letters[start..end] {
        let Some((left, advance)) = advance else {
            continue;
        };
        for &(second, right) in &letters {
            let Some((right, _)) = right else { continue };
            let amount = if let Some(sub) = &legacy {
                i32::from(legacy_amount(sub, left, right))
            } else {
                buffer.set_flags(rustybuzz::BufferFlags::PRESERVE_DEFAULT_IGNORABLES);
                buffer.add(first, 0);
                buffer.add(second, 1);
                buffer.guess_segment_properties();
                let key = (buffer.direction(), buffer.script());
                let index = plans
                    .iter()
                    .position(|(k, _)| *k == key)
                    .unwrap_or_else(|| {
                        plans.push((key, ShapePlan::new(&face, key.0, Some(key.1), None, &[])));
                        plans.len() - 1
                    });
                let run = shape_with_plan(&face, &plans[index].1, buffer);
                let delta = run
                    .glyph_positions()
                    .first()?
                    .x_advance
                    .checked_sub(i32::from(advance))?;
                buffer = run.clear();
                delta
            };
            if amount != 0 {
                let offset = 8 + n * 12;
                output[offset..offset + 4].copy_from_slice(&(first as u32).to_le_bytes());
                output[offset + 4..offset + 8].copy_from_slice(&(second as u32).to_le_bytes());
                output[offset + 8..offset + 12].copy_from_slice(&amount.to_le_bytes());
                n += 1;
            }
        }
    }
    output[..4].copy_from_slice(&(n as u32).to_le_bytes());
    output[4..8].copy_from_slice(&face.units_per_em().to_le_bytes());
    Some(())
}

/// Returns 1 when the input cannot be shaped, 0 for a valid sparse result.
/// # Safety
/// Both buffers must be valid for their declared lengths and disjoint.
#[no_mangle]
pub unsafe extern "C" fn source_kerning_packed(
    input: *const u8,
    len: usize,
    output: *mut u8,
    capacity: usize,
) -> i32 {
    if input.is_null() || output.is_null() {
        return 1;
    }
    let input = std::slice::from_raw_parts(input, len);
    let output = std::slice::from_raw_parts_mut(output, capacity);
    i32::from(extract(input, output).is_none())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_legacy_pairs_use_inclusive_midpoint() {
        let bytes = [0, 2, 0, 0, 0, 0, 0, 0, 0, 3, 0, 3, 0, 9, 0, 3, 0, 3, 0, 6];
        let data = kern::Subtable0::parse(&bytes).unwrap();
        let table = kern::Subtable {
            horizontal: true,
            variable: false,
            has_cross_stream: false,
            has_state_machine: false,
            format: kern::Format::Format0(data),
        };
        assert_eq!(legacy_amount(&table, GlyphId(3), GlyphId(3)), 9);
        assert_eq!(legacy_amount(&table, GlyphId(3), GlyphId(4)), 0);
    }

    #[test]
    fn rejects_invalid_ranges_and_truncated_fonts() {
        let mut request = b"SKR1".to_vec();
        for value in [0u32, 1, 1, 0, 65] {
            request.extend(value.to_le_bytes());
        }
        assert!(extract(&request, &mut [0; 20]).is_none());
        request[8] = 2;
        assert!(extract(&request, &mut [0; 32]).is_none());
        assert!(extract(&request[..12], &mut []).is_none());
    }
}
