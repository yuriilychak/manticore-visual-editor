//! Versioned full-state request for an editor glyph and its size levels.

use crate::glyph_binary::{create_basic_glyph, validate_pattern, validate_raster};
use crate::glyph_effects::set_painted_outline;
use crate::glyph_effects::{
    build_glyph_level, parse_gradient_command, set_gradient_glyph, set_image_gradient_glyph,
    set_inner_shadow_payload, set_pattern_fill_glyph, set_shadow_glyph, GradientSettings,
    ShadowSettings,
};

const MAGIC: &[u8; 4] = b"GBRQ";
const VERSION: u16 = 1;
const HEADER_SIZE: usize = 20;
const ENTRY_SIZE: usize = 8;

const BASIC: u16 = 1;
const OUTLINE: u16 = 2;
const SHADOW: u16 = 3;
const GRADIENT: u16 = 4;
const INNER_SHADOW: u16 = 5;
const PATTERN: u16 = 6;
const IMAGE_GRADIENT: u16 = 7;
const TEXT_STROKE: u16 = 8;
const CANVAS_STROKE: u16 = 9;

pub fn build_glyph(request: &[u8]) -> Result<Vec<u8>, &'static str> {
    if request.len() < HEADER_SIZE || request.get(..4) != Some(MAGIC) {
        return Err("invalid glyph build request");
    }
    let read_u16 = |offset| u16::from_le_bytes(request[offset..offset + 2].try_into().unwrap());
    let read_u32 = |offset| u32::from_le_bytes(request[offset..offset + 4].try_into().unwrap());
    if read_u16(4) == 2 || read_u16(4) == 3 {
        return build_multi_level_glyph(request);
    }
    if read_u16(4) != VERSION {
        return Err("unsupported glyph build version");
    }
    if read_u16(6) != 0 {
        return Err("unsupported glyph build output mode");
    }
    let glyph_id = read_u32(8);
    if char::from_u32(glyph_id).is_none() || read_u32(12) as usize != request.len() {
        return Err("invalid glyph build ID or length");
    }
    let count = read_u16(16) as usize;
    if count == 0 || count > 7 || read_u16(18) != 0 {
        return Err("invalid glyph build record count");
    }
    let directory_end = HEADER_SIZE + count * ENTRY_SIZE;
    if directory_end > request.len() {
        return Err("truncated glyph build directory");
    }
    let mut cursor = directory_end;
    let mut prior_kind = 0;
    let mut records = Vec::with_capacity(count);
    for index in 0..count {
        let entry = HEADER_SIZE + index * ENTRY_SIZE;
        let kind = read_u16(entry);
        let level = read_u16(entry + 2);
        let length = read_u32(entry + 4) as usize;
        if kind <= prior_kind || kind > IMAGE_GRADIENT || level != 0 {
            return Err("invalid glyph build record kind or level");
        }
        prior_kind = kind;
        let end = cursor
            .checked_add(length)
            .ok_or("glyph build length overflow")?;
        let payload = request
            .get(cursor..end)
            .ok_or("truncated glyph build payload")?;
        records.push((kind, payload));
        cursor = end;
    }
    if cursor != request.len() || records[0].0 != BASIC {
        return Err("glyph build needs one basic raster and no trailing bytes");
    }
    validate_raster(records[0].1)?;
    if records.iter().any(|(kind, _)| *kind == PATTERN)
        && records
            .iter()
            .any(|(kind, _)| *kind == GRADIENT || *kind == IMAGE_GRADIENT)
    {
        return Err("pattern and gradient cannot share a glyph level");
    }
    if records.iter().any(|(kind, _)| *kind == GRADIENT)
        && records.iter().any(|(kind, _)| *kind == IMAGE_GRADIENT)
    {
        return Err("duplicate glyph gradient");
    }
    let mut binary = create_basic_glyph(glyph_id, records[0].1)?;
    for (kind, payload) in records.into_iter().skip(1) {
        binary = match kind {
            OUTLINE => {
                if payload.len() < 8 {
                    return Err("invalid glyph build outline length");
                }
                let width = f32::from_le_bytes(payload[..4].try_into().unwrap());
                if !width.is_finite() || width <= 0.0 || width > 1024.0 {
                    return Err("invalid glyph build outline width");
                }
                set_painted_outline(
                    &binary,
                    width,
                    payload[4..8].try_into().unwrap(),
                    (payload.len() > 8).then_some(&payload[8..]),
                )?
            }
            SHADOW => {
                if payload.len() != 20 {
                    return Err("invalid glyph build shadow length");
                }
                let scope = u32::from_le_bytes(payload[16..20].try_into().unwrap());
                if scope > 1 {
                    return Err("invalid glyph build shadow scope");
                }
                set_shadow_glyph(
                    &binary,
                    Some(ShadowSettings {
                        blur: f32::from_le_bytes(payload[..4].try_into().unwrap()),
                        offset_x: f32::from_le_bytes(payload[4..8].try_into().unwrap()),
                        offset_y: f32::from_le_bytes(payload[8..12].try_into().unwrap()),
                        color: payload[12..16].try_into().unwrap(),
                        base_only: scope == 1,
                    }),
                )?
            }
            GRADIENT | IMAGE_GRADIENT => {
                let gradient = parse_gradient_command(payload)?
                    .ok_or("glyph build gradient cannot be disabled")?;
                if kind == IMAGE_GRADIENT {
                    set_image_gradient_glyph(&binary, gradient)?
                } else {
                    set_gradient_glyph(&binary, Some(gradient))?
                }
            }
            INNER_SHADOW => set_inner_shadow_payload(&binary, Some(payload))?,
            PATTERN => {
                validate_pattern(payload)?;
                set_pattern_fill_glyph(&binary, Some(payload))?
            }
            _ => return Err("unknown glyph build record"),
        };
    }
    Ok(binary)
}

/// Versions 2 and 3 order full-state records by (level, kind).
fn build_multi_level_glyph(request: &[u8]) -> Result<Vec<u8>, &'static str> {
    let read_u16 = |offset| u16::from_le_bytes(request[offset..offset + 2].try_into().unwrap());
    let read_u32 = |offset| u32::from_le_bytes(request[offset..offset + 4].try_into().unwrap());
    let version = read_u16(4);
    let mode = read_u16(6);
    let source_kind = read_u16(18);
    if (version == 2 && (mode != 0 || source_kind != 0))
        || (version == 3 && (mode > 1 || source_kind > 2 || (source_kind == 2 && mode != 1)))
    {
        return Err("unsupported multi-level glyph build flags");
    }
    let glyph_id = read_u32(8);
    if char::from_u32(glyph_id).is_none() || read_u32(12) as usize != request.len() {
        return Err("invalid multi-level glyph build ID or length");
    }
    let count = read_u16(16) as usize;
    if count == 0 || count > 448 {
        return Err("invalid multi-level glyph record count");
    }
    let directory_end = HEADER_SIZE + count * ENTRY_SIZE;
    if directory_end > request.len() {
        return Err("truncated multi-level glyph directory");
    }
    let mut cursor = directory_end;
    let mut previous = None;
    let mut records = Vec::with_capacity(count);
    for index in 0..count {
        let entry = HEADER_SIZE + index * ENTRY_SIZE;
        let kind = read_u16(entry);
        let level = read_u16(entry + 2);
        let length = read_u32(entry + 4) as usize;
        if kind == 0
            || kind > CANVAS_STROKE
            || (kind >= TEXT_STROKE && source_kind != 2)
            || level >= 64
            || previous.is_some_and(|key| (level, kind) <= key)
        {
            return Err("invalid multi-level glyph record order");
        }
        previous = Some((level, kind));
        let end = cursor
            .checked_add(length)
            .ok_or("multi-level glyph length overflow")?;
        let payload = request
            .get(cursor..end)
            .ok_or("truncated multi-level glyph payload")?;
        records.push((level, kind, payload));
        cursor = end;
    }
    if cursor != request.len() {
        return Err("trailing multi-level glyph bytes");
    }
    let mut binary: Option<Vec<u8>> = None;
    let mut index = 0;
    let mut expected_level = 0u16;
    while index < records.len() {
        let level = records[index].0;
        if level != expected_level || records[index].1 != BASIC {
            return Err("multi-level glyph needs a basic raster at each consecutive level");
        }
        let raster = records[index].2;
        validate_raster(raster)?;
        index += 1;
        let mut outline = None;
        let mut outline_paint = None;
        let mut text_stroke = None;
        let mut shadow = None;
        let mut gradient: Option<GradientSettings> = None;
        let mut inner_shadow = None;
        let mut pattern = None;
        while index < records.len() && records[index].0 == level {
            let (_, kind, payload) = records[index];
            match kind {
                OUTLINE => {
                    if payload.len() < 8 {
                        return Err("invalid multi-level outline length");
                    }
                    outline_paint = (payload.len() > 8).then_some(&payload[8..]);
                    let width = f32::from_le_bytes(payload[..4].try_into().unwrap());
                    if !width.is_finite() || width <= 0.0 || width > 1024.0 {
                        return Err("invalid multi-level outline width");
                    }
                    outline = Some((width, payload[4..8].try_into().unwrap()));
                }
                SHADOW => {
                    if payload.len() != 20 {
                        return Err("invalid multi-level shadow length");
                    }
                    let scope = u32::from_le_bytes(payload[16..20].try_into().unwrap());
                    if scope > 1 {
                        return Err("invalid multi-level shadow scope");
                    }
                    shadow = Some(ShadowSettings {
                        blur: f32::from_le_bytes(payload[..4].try_into().unwrap()),
                        offset_x: f32::from_le_bytes(payload[4..8].try_into().unwrap()),
                        offset_y: f32::from_le_bytes(payload[8..12].try_into().unwrap()),
                        color: payload[12..16].try_into().unwrap(),
                        base_only: scope == 1,
                    });
                }
                GRADIENT | IMAGE_GRADIENT => {
                    if gradient.is_some() {
                        return Err("duplicate multi-level gradient");
                    }
                    let mut settings = parse_gradient_command(payload)?
                        .ok_or("multi-level gradient cannot be disabled")?;
                    settings.image_overlay = kind == IMAGE_GRADIENT;
                    gradient = Some(settings);
                }
                INNER_SHADOW => inner_shadow = Some(payload),
                PATTERN => pattern = Some(payload),
                TEXT_STROKE | CANVAS_STROKE => {
                    if text_stroke.is_some() {
                        return Err("duplicate cropped stroke");
                    }
                    text_stroke = Some((payload, kind == CANVAS_STROKE));
                }
                _ => return Err("invalid multi-level glyph record"),
            }
            index += 1;
        }
        if pattern.is_some() && gradient.is_some() {
            return Err("pattern and gradient cannot share a glyph level");
        }
        if mode == 1
            && gradient
                .as_ref()
                .is_some_and(|settings| settings.image_overlay)
        {
            return Err("unsupported composite glyph effect request");
        }
        let base = if let Some(binary) = &binary {
            binary.as_slice()
        } else {
            // The level builder requires a valid initial level-zero MGLY.
            binary = Some(create_basic_glyph(glyph_id, raster)?);
            binary.as_ref().unwrap().as_slice()
        };
        binary = Some(build_glyph_level(
            base,
            level,
            raster,
            outline,
            shadow,
            gradient,
            inner_shadow,
            pattern,
            mode == 1 && source_kind != 0,
            outline_paint,
            source_kind == 2,
            text_stroke,
        )?);
        expected_level += 1;
    }
    binary.ok_or("empty multi-level glyph request")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glyph_binary::{
        extract_baked_preview, GlyphBinary, FILLED_OUTLINE, OUTLINE_SHADOW_LAYER, PATTERN_FILL,
    };

    fn request(glyph_id: u32, records: &[(u16, &[u8])]) -> Vec<u8> {
        let length = HEADER_SIZE
            + records.len() * ENTRY_SIZE
            + records.iter().map(|(_, p)| p.len()).sum::<usize>();
        let mut bytes = Vec::with_capacity(length);
        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&VERSION.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&glyph_id.to_le_bytes());
        bytes.extend_from_slice(&(length as u32).to_le_bytes());
        bytes.extend_from_slice(&(records.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        for (kind, payload) in records {
            bytes.extend_from_slice(&kind.to_le_bytes());
            bytes.extend_from_slice(&0u16.to_le_bytes());
            bytes.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        }
        for (_, payload) in records {
            bytes.extend_from_slice(payload);
        }
        bytes
    }

    fn multi_request(glyph_id: u32, records: &[(u16, u16, &[u8])]) -> Vec<u8> {
        let length = HEADER_SIZE
            + records.len() * ENTRY_SIZE
            + records
                .iter()
                .map(|(_, _, payload)| payload.len())
                .sum::<usize>();
        let mut bytes = Vec::with_capacity(length);
        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&2u16.to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        bytes.extend_from_slice(&glyph_id.to_le_bytes());
        bytes.extend_from_slice(&(length as u32).to_le_bytes());
        bytes.extend_from_slice(&(records.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&0u16.to_le_bytes());
        for (level, kind, payload) in records {
            bytes.extend_from_slice(&kind.to_le_bytes());
            bytes.extend_from_slice(&level.to_le_bytes());
            bytes.extend_from_slice(&(payload.len() as u32).to_le_bytes());
        }
        for (_, _, payload) in records {
            bytes.extend_from_slice(payload);
        }
        bytes
    }

    #[test]
    fn builds_independent_patterned_mip_levels() {
        let red = [1, 0, 1, 0, 255, 0, 0, 255];
        let translucent = [1, 0, 1, 0, 255, 255, 255, 128];
        let mut pattern = Vec::from(1.0f32.to_le_bytes());
        pattern.extend_from_slice(&0u32.to_le_bytes());
        pattern.extend_from_slice(&[1, 0, 1, 0, 20, 40, 60, 128]);
        let request = multi_request(
            'P' as u32,
            &[
                (0, BASIC, &red),
                (1, BASIC, &translucent),
                (1, PATTERN, &pattern),
                (2, BASIC, &red),
            ],
        );
        let binary = build_glyph(&request).unwrap();
        let glyph = GlyphBinary::decode(&binary).unwrap();
        assert!(glyph
            .sections
            .iter()
            .any(|s| s.level == 1 && s.kind == PATTERN_FILL));
        assert_eq!(
            &extract_baked_preview(&binary, 0).unwrap()[8..],
            &[255, 0, 0, 255]
        );
        assert_eq!(
            &extract_baked_preview(&binary, 1).unwrap()[8..],
            &[20, 40, 60, 64]
        );
        assert_eq!(
            &extract_baked_preview(&binary, 2).unwrap()[8..],
            &[255, 0, 0, 255]
        );
        assert!(build_glyph(&multi_request(
            'P' as u32,
            &[(0, BASIC, &red), (2, BASIC, &red)]
        ))
        .is_err());
        assert!(build_glyph(&multi_request(
            'P' as u32,
            &[(0, BASIC, &red), (1, PATTERN, &pattern)]
        ))
        .is_err());
    }

    #[test]
    fn composite_image_request_keeps_filled_outline_and_separate_shadow_at_level_zero() {
        let basic = [1, 0, 1, 0, 80, 100, 120, 128];
        let mut outline = Vec::from(1.0f32.to_le_bytes());
        outline.extend_from_slice(&[255, 0, 0, 255]);
        let mut shadow = Vec::new();
        shadow.extend_from_slice(&0.0f32.to_le_bytes());
        shadow.extend_from_slice(&1.0f32.to_le_bytes());
        shadow.extend_from_slice(&0.0f32.to_le_bytes());
        shadow.extend_from_slice(&[0, 0, 0, 255]);
        shadow.extend_from_slice(&0u32.to_le_bytes());
        let records = [
            (0, BASIC, basic.as_slice()),
            (0, OUTLINE, outline.as_slice()),
            (0, SHADOW, shadow.as_slice()),
            (1, BASIC, basic.as_slice()),
            (1, OUTLINE, outline.as_slice()),
            (1, SHADOW, shadow.as_slice()),
        ];
        let mut request = multi_request('I' as u32, &records);
        request[4] = 3;
        request[6] = 1;
        request[18] = 1;
        let binary = build_glyph(&request).unwrap();
        let glyph = GlyphBinary::decode(&binary).unwrap();
        for level in [0, 1] {
            assert!(glyph
                .sections
                .iter()
                .any(|s| s.level == level && s.kind == FILLED_OUTLINE));
            assert!(glyph
                .sections
                .iter()
                .any(|s| s.level == level && s.kind == OUTLINE_SHADOW_LAYER));
            assert!(!extract_baked_preview(&binary, level).unwrap().is_empty());
        }
        assert!(crate::glyph_effects::extract_preview_draw_list(&binary).is_err());
        request[18] = 0;
        let text_binary = build_glyph(&request).unwrap();
        let text = GlyphBinary::decode(&text_binary).unwrap();
        assert!(!text
            .sections
            .iter()
            .any(|s| s.kind == FILLED_OUTLINE || s.kind == OUTLINE_SHADOW_LAYER));
    }

    #[test]
    fn builds_patterned_glyph_from_one_request() {
        let basic = [1, 0, 1, 0, 255, 255, 255, 128];
        let mut pattern = Vec::from([0, 0, 128, 63, 0, 0, 0, 0]);
        pattern.extend_from_slice(&[1, 0, 1, 0, 20, 40, 60, 128]);
        let bytes = build_glyph(&request(
            'P' as u32,
            &[(BASIC, &basic), (PATTERN, &pattern)],
        ))
        .unwrap();
        let glyph = GlyphBinary::decode(&bytes).unwrap();
        assert!(glyph.sections.iter().any(|s| s.kind == PATTERN_FILL));
        assert_eq!(
            &extract_baked_preview(&bytes, 0).unwrap()[8..],
            &[20, 40, 60, 64]
        );
    }

    #[test]
    fn rejects_bad_directory_and_settings() {
        let basic = [0, 0, 0, 0];
        let valid = request('A' as u32, &[(BASIC, &basic)]);
        assert!(build_glyph(&valid).is_ok());
        let mut wrong_length = valid.clone();
        wrong_length[12] = 0;
        assert!(build_glyph(&wrong_length).is_err());
        let mut wrong_level = valid.clone();
        wrong_level[22] = 1;
        assert!(build_glyph(&wrong_level).is_err());
        let mut unsupported_mode = valid.clone();
        unsupported_mode[6] = 1;
        assert!(build_glyph(&unsupported_mode).is_err());
        let mut trailing = valid.clone();
        trailing.push(0);
        assert!(build_glyph(&trailing).is_err());
        assert!(build_glyph(&request('A' as u32, &[(BASIC, &basic), (BASIC, &basic)])).is_err());
        assert!(build_glyph(&request('A' as u32, &[(BASIC, &basic), (OUTLINE, &[0; 7])])).is_err());
        assert!(build_glyph(&request(
            'A' as u32,
            &[(BASIC, &basic), (PATTERN, &[0; 12])]
        ))
        .is_err());
        let mut bad_shadow = [0u8; 20];
        bad_shadow[..4].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(build_glyph(&request(
            'A' as u32,
            &[(BASIC, &basic), (SHADOW, &bad_shadow)]
        ))
        .is_err());
    }
}
