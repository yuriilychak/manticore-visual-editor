//! Versioned editor glyph container. This is distinct from the runtime .mbf format.

const MAGIC: &[u8; 4] = b"MGLY";
const VERSION: u16 = 1;
const HEADER_SIZE: usize = 20;
const ENTRY_SIZE: usize = 12;
const MAX_SECTIONS: usize = 4096;

pub const BASIC_RASTER: u16 = 1;
pub const OUTLINE_LAYER: u16 = 2;
pub const BAKED_RASTER: u16 = 3;
pub const SHADOW_LAYER: u16 = 4;
pub const GRADIENT_FILL: u16 = 5;
pub const SHADOW_SCOPE: u16 = 6;
pub const IMAGE_GRADIENT_OVERLAY: u16 = 7;
pub const FILLED_OUTLINE: u16 = 8;
pub const OUTLINE_SHADOW_LAYER: u16 = 9;
pub const INNER_SHADOW: u16 = 10;
pub const PATTERN_FILL: u16 = 11;
pub const PATTERN_IMAGE_OVERLAY: u32 = 1 << 8;
pub const PATTERN_LAYER: u16 = 12;
pub const INNER_SHADOW_LAYER: u16 = 13;
pub const OUTLINE_PAINT: u16 = 14;
pub const TEXT_MASK: u16 = 15;

#[derive(Debug, PartialEq, Eq)]
pub struct Section<'a> {
    pub kind: u16,
    pub level: u16,
    pub payload: &'a [u8],
}

#[derive(Debug, PartialEq, Eq)]
pub struct GlyphBinary<'a> {
    pub glyph_id: u32,
    pub sections: Vec<Section<'a>>,
}

fn read_u16(bytes: &[u8], offset: usize) -> Result<u16, &'static str> {
    Ok(u16::from_le_bytes(
        bytes
            .get(offset..offset + 2)
            .ok_or("truncated glyph binary")?
            .try_into()
            .unwrap(),
    ))
}

fn read_u32(bytes: &[u8], offset: usize) -> Result<u32, &'static str> {
    Ok(u32::from_le_bytes(
        bytes
            .get(offset..offset + 4)
            .ok_or("truncated glyph binary")?
            .try_into()
            .unwrap(),
    ))
}

pub(crate) fn validate_raster(payload: &[u8]) -> Result<(), &'static str> {
    let width = read_u16(payload, 0)? as usize;
    let height = read_u16(payload, 2)? as usize;
    if width > 4096 || height > 4096 || (width == 0) != (height == 0) {
        return Err("invalid glyph raster dimensions");
    }
    let length = width
        .checked_mul(height)
        .and_then(|count| count.checked_mul(4))
        .and_then(|count| count.checked_add(4))
        .ok_or("glyph raster too large")?;
    if payload.len() != length {
        return Err("glyph raster length does not match dimensions");
    }
    Ok(())
}

fn validate_gradient(payload: &[u8]) -> Result<(), &'static str> {
    if payload.len() < 12 {
        return Err("truncated gradient fill");
    }
    if read_u32(payload, 0)? > 1 {
        return Err("invalid gradient kind");
    }
    let angle = f32::from_le_bytes(payload[4..8].try_into().unwrap());
    let count = read_u16(payload, 8)? as usize;
    if !angle.is_finite()
        || !(1..=crate::gradient::MAX_STOPS).contains(&count)
        || read_u16(payload, 10)? != 0
    {
        return Err("invalid gradient settings");
    }
    let table_end = 12 + count * 8;
    if payload.len() < table_end {
        return Err("truncated gradient stops");
    }
    let mut previous = 0.0;
    for index in 0..count {
        let offset =
            f32::from_le_bytes(payload[12 + index * 8..16 + index * 8].try_into().unwrap());
        if !offset.is_finite() || !(0.0..=1.0).contains(&offset) || offset < previous {
            return Err("invalid gradient stop offset");
        }
        previous = offset;
    }
    let mut cursor = table_end;
    let mut dimensions = None;
    for _ in 0..count {
        let width = read_u16(payload, cursor)? as usize;
        let height = read_u16(payload, cursor + 2)? as usize;
        let length = width
            .checked_mul(height)
            .and_then(|n| n.checked_mul(4))
            .and_then(|n| n.checked_add(4))
            .ok_or("gradient mask too large")?;
        let end = cursor
            .checked_add(length)
            .ok_or("gradient mask too large")?;
        validate_raster(payload.get(cursor..end).ok_or("truncated gradient mask")?)?;
        if dimensions.is_some_and(|prior| prior != (width, height)) {
            return Err("gradient mask dimensions differ");
        }
        dimensions = Some((width, height));
        cursor = end;
    }
    if cursor != payload.len() {
        return Err("trailing gradient bytes");
    }
    Ok(())
}

fn validate_sections(sections: &[Section<'_>]) -> Result<(), &'static str> {
    if sections.is_empty() || sections.len() > MAX_SECTIONS {
        return Err("invalid glyph section count");
    }
    let mut previous = None;
    let mut has_source = false;
    let mut has_baked = false;
    for section in sections {
        if section.kind == 0 {
            return Err("invalid glyph section kind");
        }
        let key = (section.level, section.kind);
        if previous.is_some_and(|prior| key <= prior) {
            return Err("glyph sections must be unique and ordered");
        }
        previous = Some(key);
        if section.kind == BASIC_RASTER && section.level == 0 {
            has_source = true;
        } else if section.kind == BAKED_RASTER && section.level == 0 {
            has_baked = true;
        }
        if section.kind == BASIC_RASTER {
            validate_raster(section.payload)?;
        } else if section.kind == BAKED_RASTER {
            validate_raster(section.payload.get(4..).ok_or("truncated baked raster")?)?;
        } else if section.kind == OUTLINE_LAYER {
            if section.payload.len() < 16 {
                return Err("truncated outline layer");
            }
            let width = f32::from_le_bytes(section.payload[..4].try_into().unwrap());
            if !width.is_finite() || !(0.0..=1024.0).contains(&width) {
                return Err("invalid outline width");
            }
            validate_raster(&section.payload[12..])?;
        } else if section.kind == SHADOW_LAYER || section.kind == OUTLINE_SHADOW_LAYER {
            if section.payload.len() < 24 {
                return Err("truncated shadow layer");
            }
            let blur = f32::from_le_bytes(section.payload[..4].try_into().unwrap());
            let offset_x = f32::from_le_bytes(section.payload[4..8].try_into().unwrap());
            let offset_y = f32::from_le_bytes(section.payload[8..12].try_into().unwrap());
            if !blur.is_finite()
                || !(0.0..=1024.0).contains(&blur)
                || !offset_x.is_finite()
                || !(-2048.0..=2048.0).contains(&offset_x)
                || !offset_y.is_finite()
                || !(-2048.0..=2048.0).contains(&offset_y)
            {
                return Err("invalid shadow settings");
            }
            validate_raster(&section.payload[20..])?;
        } else if section.kind == GRADIENT_FILL {
            validate_gradient(section.payload)?;
        } else if section.kind == SHADOW_SCOPE {
            if section.payload != 1u32.to_le_bytes() {
                return Err("invalid shadow scope");
            }
        } else if section.kind == IMAGE_GRADIENT_OVERLAY {
            if section.payload != 1u32.to_le_bytes() {
                return Err("invalid image gradient overlay");
            }
        } else if section.kind == FILLED_OUTLINE && section.payload != 1u32.to_le_bytes() {
            return Err("invalid filled outline marker");
        } else if section.kind == TEXT_MASK {
            let at_level = |kind| {
                sections
                    .iter()
                    .find(|s| s.level == section.level && s.kind == kind)
            };
            if section.payload != 1u32.to_le_bytes()
                || at_level(BASIC_RASTER).is_none()
                || at_level(BAKED_RASTER).is_none()
                || at_level(GRADIENT_FILL).is_some() == at_level(PATTERN_LAYER).is_some()
                || at_level(IMAGE_GRADIENT_OVERLAY).is_some()
                || at_level(PATTERN_FILL).is_some_and(|s| s.payload.get(5) != Some(&0))
                || at_level(INNER_SHADOW).is_some_and(|s| s.payload.len() != 16)
            {
                return Err("invalid text mask settings");
            }
        } else if section.kind == OUTLINE_PAINT {
            crate::glyph_effects::validate_outline_paint(section.payload)?;
            if !sections
                .iter()
                .any(|other| other.level == section.level && other.kind == OUTLINE_LAYER)
            {
                return Err("outline paint needs an outline");
            }
        } else if section.kind == INNER_SHADOW {
            validate_inner_shadow(section.payload)?;
        } else if section.kind == PATTERN_FILL {
            validate_pattern(section.payload)?;
        } else if section.kind == PATTERN_LAYER || section.kind == INNER_SHADOW_LAYER {
            validate_raster(section.payload)?;
        }
    }
    if !has_source || !has_baked {
        return Err("glyph has no basic raster or baked preview at level zero");
    }
    for section in sections.iter().filter(|section| {
        section.kind == SHADOW_SCOPE
            || section.kind == IMAGE_GRADIENT_OVERLAY
            || section.kind == FILLED_OUTLINE
    }) {
        let required = if section.kind == SHADOW_SCOPE {
            SHADOW_LAYER
        } else if section.kind == IMAGE_GRADIENT_OVERLAY {
            GRADIENT_FILL
        } else {
            OUTLINE_LAYER
        };
        if !sections
            .iter()
            .any(|other| other.level == section.level && other.kind == required)
        {
            return Err("effect marker has no matching layer");
        }
    }
    for section in sections
        .iter()
        .filter(|section| section.kind == GRADIENT_FILL)
    {
        let source = sections
            .iter()
            .find(|source| source.level == section.level && source.kind == BASIC_RASTER)
            .ok_or("gradient has no source raster")?;
        let count = read_u16(section.payload, 8)? as usize;
        let mask = 12 + count * 8;
        if read_u16(source.payload, 0)? != read_u16(section.payload, mask)?
            || read_u16(source.payload, 2)? != read_u16(section.payload, mask + 2)?
        {
            return Err("gradient mask does not match source dimensions");
        }
    }
    for section in sections
        .iter()
        .filter(|section| section.kind == PATTERN_FILL)
    {
        if !sections
            .iter()
            .any(|other| other.level == section.level && other.kind == BASIC_RASTER)
            || sections
                .iter()
                .any(|other| other.level == section.level && other.kind == GRADIENT_FILL)
        {
            return Err("pattern requires a basic raster without gradient fill");
        }
    }
    for section in sections
        .iter()
        .filter(|section| section.kind == PATTERN_LAYER || section.kind == INNER_SHADOW_LAYER)
    {
        let section_at_level = |kind| {
            sections
                .iter()
                .find(|other| other.level == section.level && other.kind == kind)
        };
        let composed = if section.kind == INNER_SHADOW_LAYER {
            section_at_level(INNER_SHADOW)
                .ok_or("missing inner shadow settings")?
                .payload
                .len()
                == 20
        } else {
            section_at_level(PATTERN_FILL).ok_or("missing pattern settings")?;
            false
        };
        let dimensions = if composed {
            &section_at_level(BAKED_RASTER)
                .ok_or("missing composed raster")?
                .payload[4..8]
        } else {
            &section_at_level(BASIC_RASTER)
                .ok_or("missing basic raster")?
                .payload[..4]
        };
        if &section.payload[..4] != dimensions {
            return Err("composite effect layer dimensions differ");
        }
    }
    for section in sections
        .iter()
        .filter(|section| section.kind == OUTLINE_SHADOW_LAYER)
    {
        let shadow = sections
            .iter()
            .find(|other| other.level == section.level && other.kind == SHADOW_LAYER)
            .ok_or("outline shadow has no base shadow")?;
        if !sections
            .iter()
            .any(|other| other.level == section.level && other.kind == FILLED_OUTLINE)
            || section.payload[..16] != shadow.payload[..16]
        {
            return Err("invalid outline shadow layer");
        }
    }
    Ok(())
}

pub(crate) fn validate_inner_shadow(payload: &[u8]) -> Result<(), &'static str> {
    if payload.len() != 16 && !(payload.len() == 20 && payload[16..] == 1u32.to_le_bytes()) {
        return Err("invalid inner shadow settings length");
    }
    let blur = f32::from_le_bytes(payload[..4].try_into().unwrap());
    let offset_x = f32::from_le_bytes(payload[4..8].try_into().unwrap());
    let offset_y = f32::from_le_bytes(payload[8..12].try_into().unwrap());
    if !blur.is_finite()
        || !(0.0..=1024.0).contains(&blur)
        || !offset_x.is_finite()
        || !(-2048.0..=2048.0).contains(&offset_x)
        || !offset_y.is_finite()
        || !(-2048.0..=2048.0).contains(&offset_y)
    {
        return Err("invalid inner shadow settings");
    }
    Ok(())
}

pub(crate) fn validate_pattern(payload: &[u8]) -> Result<(), &'static str> {
    if payload.len() < 12 {
        return Err("truncated pattern fill");
    }
    let scale = f32::from_le_bytes(payload[..4].try_into().unwrap());
    if !scale.is_finite()
        || scale <= 0.0
        || scale > 4096.0
        || read_u32(payload, 4)? & !PATTERN_IMAGE_OVERLAY > 3
    {
        return Err("invalid pattern settings");
    }
    validate_raster(&payload[8..])?;
    if read_u16(payload, 8)? == 0 {
        return Err("empty pattern source");
    }
    Ok(())
}

impl<'a> GlyphBinary<'a> {
    pub fn decode(bytes: &'a [u8]) -> Result<Self, &'static str> {
        if bytes.get(..4) != Some(MAGIC) {
            return Err("invalid glyph magic");
        }
        if read_u16(bytes, 4)? != VERSION {
            return Err("unsupported glyph version");
        }
        let count = read_u16(bytes, 6)? as usize;
        if count > MAX_SECTIONS {
            return Err("too many glyph sections");
        }
        if read_u32(bytes, 8)? as usize != bytes.len() {
            return Err("glyph length mismatch");
        }
        let glyph_id = read_u32(bytes, 12)?;
        if char::from_u32(glyph_id).is_none() {
            return Err("invalid glyph ID");
        }
        if read_u32(bytes, 16)? != 0 {
            return Err("nonzero glyph reserved field");
        }
        let directory_end = HEADER_SIZE
            .checked_add(
                count
                    .checked_mul(ENTRY_SIZE)
                    .ok_or("glyph directory too large")?,
            )
            .ok_or("glyph directory too large")?;
        if directory_end > bytes.len() {
            return Err("truncated glyph directory");
        }
        let mut next_offset = directory_end;
        let mut sections = Vec::with_capacity(count);
        for index in 0..count {
            let entry = HEADER_SIZE + index * ENTRY_SIZE;
            let kind = read_u16(bytes, entry)?;
            let level = read_u16(bytes, entry + 2)?;
            let offset = read_u32(bytes, entry + 4)? as usize;
            let length = read_u32(bytes, entry + 8)? as usize;
            if offset != next_offset {
                return Err("glyph sections must be contiguous");
            }
            next_offset = offset
                .checked_add(length)
                .ok_or("glyph section too large")?;
            let payload = bytes
                .get(offset..next_offset)
                .ok_or("glyph section outside binary")?;
            sections.push(Section {
                kind,
                level,
                payload,
            });
        }
        if next_offset != bytes.len() {
            return Err("trailing glyph bytes");
        }
        validate_sections(&sections)?;
        Ok(Self { glyph_id, sections })
    }

    pub fn encode(&self) -> Result<Vec<u8>, &'static str> {
        if char::from_u32(self.glyph_id).is_none() {
            return Err("invalid glyph ID");
        }
        validate_sections(&self.sections)?;
        let directory_end = HEADER_SIZE
            .checked_add(
                self.sections
                    .len()
                    .checked_mul(ENTRY_SIZE)
                    .ok_or("glyph directory too large")?,
            )
            .ok_or("glyph directory too large")?;
        let total = self
            .sections
            .iter()
            .try_fold(directory_end, |length, section| {
                length.checked_add(section.payload.len())
            })
            .ok_or("glyph binary too large")?;
        let total_u32 = u32::try_from(total).map_err(|_| "glyph binary too large")?;
        let mut bytes = Vec::with_capacity(total);
        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&VERSION.to_le_bytes());
        bytes.extend_from_slice(&(self.sections.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&total_u32.to_le_bytes());
        bytes.extend_from_slice(&self.glyph_id.to_le_bytes());
        bytes.extend_from_slice(&0u32.to_le_bytes());
        let mut offset = directory_end;
        for section in &self.sections {
            bytes.extend_from_slice(&section.kind.to_le_bytes());
            bytes.extend_from_slice(&section.level.to_le_bytes());
            bytes.extend_from_slice(&(offset as u32).to_le_bytes());
            bytes.extend_from_slice(&(section.payload.len() as u32).to_le_bytes());
            offset += section.payload.len();
        }
        for section in &self.sections {
            bytes.extend_from_slice(section.payload);
        }
        Ok(bytes)
    }
}

/// Assign the real scalar ID to cached single-level image previews and join their sections.
pub fn join_preview_levels(request: &[u8]) -> Result<Vec<u8>, &'static str> {
    if request.get(..4) != Some(b"JGL1") {
        return Err("invalid preview join header");
    }
    let glyph_id = read_u32(request, 4)?;
    let mut cursor = 8usize;
    let mut level = 0u16;
    let mut sections = Vec::new();
    while cursor < request.len() {
        if level >= 64 {
            return Err("too many preview levels");
        }
        let length = read_u32(request, cursor)? as usize;
        cursor += 4;
        let end = cursor
            .checked_add(length)
            .ok_or("preview length overflow")?;
        let glyph = GlyphBinary::decode(request.get(cursor..end).ok_or("truncated preview")?)?;
        if glyph.glyph_id != 0 && glyph.glyph_id != glyph_id {
            return Err("mismatched preview ID");
        }
        for section in glyph.sections {
            if section.level != 0 {
                return Err("expected a single preview level");
            }
            sections.push(Section { level, ..section });
        }
        cursor = end;
        level += 1;
    }
    GlyphBinary { glyph_id, sections }.encode()
}

pub fn create_basic_glyph(glyph_id: u32, raster: &[u8]) -> Result<Vec<u8>, &'static str> {
    validate_raster(raster)?;
    let mut baked = vec![0u8; 4];
    baked.extend_from_slice(raster);
    GlyphBinary {
        glyph_id,
        sections: vec![
            Section {
                kind: BASIC_RASTER,
                level: 0,
                payload: raster,
            },
            Section {
                kind: BAKED_RASTER,
                level: 0,
                payload: &baked,
            },
        ],
    }
    .encode()
}

/// Returns the origin offsets and packed RGBA preview for one size level.
pub fn extract_baked_preview(binary: &[u8], level: u16) -> Result<Vec<u8>, &'static str> {
    baked_preview(binary, level).map(<[u8]>::to_vec)
}

pub fn baked_preview(binary: &[u8], level: u16) -> Result<&[u8], &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == BAKED_RASTER)
        .map(|section| section.payload)
        .ok_or("glyph has no baked preview at requested level")
}

// The image preview stores an outer ring for baking. Composite strokes need
// coverage under the original image before any paint is applied.
fn composite_outline_mask<'a>(
    glyph: &GlyphBinary<'_>,
    level: u16,
    outline: &'a [u8],
) -> Result<std::borrow::Cow<'a, [u8]>, &'static str> {
    let mask = &outline[12..];
    let width = read_u16(mask, 0)? as usize;
    let height = read_u16(mask, 2)? as usize;
    if width == 0
        || height == 0
        || glyph
            .sections
            .iter()
            .any(|s| s.level == level && matches!(s.kind, FILLED_OUTLINE | TEXT_MASK))
    {
        return Ok(std::borrow::Cow::Borrowed(mask));
    }
    let source = glyph
        .sections
        .iter()
        .find(|s| s.level == level && s.kind == BASIC_RASTER)
        .ok_or("image outline has no source raster")?
        .payload;
    let mut filled = mask.to_vec();
    let x = -i32::from(read_u16(outline, 8)? as i16);
    let y = -i32::from(read_u16(outline, 10)? as i16);
    crate::glyph_effects::fill_outline_interior(
        &mut filled[4..],
        width,
        height,
        &source[4..],
        read_u16(source, 0)? as usize,
        read_u16(source, 2)? as usize,
        (x, y),
    );
    Ok(std::borrow::Cow::Owned(filled))
}

/// Returns a packed, straight-alpha composite effect layer for one level.
pub fn extract_composite_layer(
    binary: &[u8],
    level: u16,
    kind: u16,
) -> Result<Vec<u8>, &'static str> {
    if kind != OUTLINE_LAYER
        && kind != SHADOW_LAYER
        && kind != PATTERN_LAYER
        && kind != INNER_SHADOW_LAYER
    {
        return Err("unsupported composite effect layer kind");
    }
    let glyph = GlyphBinary::decode(binary)?;
    let payload = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == kind)
        .map(|section| section.payload)
        .ok_or("glyph has no requested composite effect layer")?;
    if kind == OUTLINE_LAYER || kind == SHADOW_LAYER {
        let mut packed = if kind == OUTLINE_LAYER {
            composite_outline_mask(&glyph, level, payload)?.into_owned()
        } else {
            payload[20..].to_vec()
        };
        for pixel in packed[4..].chunks_exact_mut(4) {
            if pixel[3] > 0 {
                pixel[..3].fill(255);
            }
        }
        Ok(packed)
    } else {
        Ok(payload.to_vec())
    }
}

/// Returns relative float placement, RGBA tint, composition mode, and packed pixels.
/// Mode 0 tints a white mask; mode 1 preserves intrinsically colored pixels.
pub fn extract_composite_effect_descriptor(
    binary: &[u8],
    level: u16,
    kind: u16,
) -> Result<Vec<u8>, &'static str> {
    if kind != OUTLINE_LAYER
        && kind != SHADOW_LAYER
        && kind != OUTLINE_SHADOW_LAYER
        && kind != IMAGE_GRADIENT_OVERLAY
        && kind != PATTERN_LAYER
        && kind != INNER_SHADOW_LAYER
    {
        return Err("unsupported composite effect descriptor kind");
    }
    let glyph = GlyphBinary::decode(binary)?;
    let section = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == kind)
        .map(|section| section.payload)
        .ok_or("glyph has no requested composite effect")?;
    let paint = glyph
        .sections
        .iter()
        .find(|s| kind == OUTLINE_LAYER && s.kind == OUTLINE_PAINT && s.level == level);
    let (x, y, color, mut mask) = if kind == OUTLINE_LAYER {
        let x = i16::from_le_bytes(section[8..10].try_into().unwrap()) as f32;
        let y = i16::from_le_bytes(section[10..12].try_into().unwrap()) as f32;
        let mask = composite_outline_mask(&glyph, level, section)?;
        if let Some(paint) = paint {
            let pixels = crate::glyph_effects::paint_outline(&mask, paint.payload)?;
            (x, y, &[0u8; 4][..], pixels)
        } else {
            let mut mask = mask.into_owned();
            for pixel in mask[4..].chunks_exact_mut(4) {
                if pixel[3] > 0 {
                    pixel[..3].fill(255);
                }
            }
            (x, y, &section[4..8], mask)
        }
    } else if kind == SHADOW_LAYER || kind == OUTLINE_SHADOW_LAYER {
        let offset_x = f32::from_le_bytes(section[4..8].try_into().unwrap());
        let offset_y = f32::from_le_bytes(section[8..12].try_into().unwrap());
        let mask_x = i16::from_le_bytes(section[16..18].try_into().unwrap()) as f32;
        let mask_y = i16::from_le_bytes(section[18..20].try_into().unwrap()) as f32;
        let x = mask_x + offset_x - (offset_x + 0.5).floor();
        let y = mask_y + offset_y - (offset_y + 0.5).floor();
        let mut mask = section[20..].to_vec();
        for pixel in mask[4..].chunks_exact_mut(4) {
            if pixel[3] > 0 {
                pixel[..3].fill(255);
            }
        }
        (x, y, &section[12..16], mask)
    } else if kind == IMAGE_GRADIENT_OVERLAY {
        (
            0.0,
            0.0,
            &[0u8; 4][..],
            crate::glyph_effects::image_gradient_overlay_from_glyph(&glyph, level)?,
        )
    } else if kind == PATTERN_LAYER {
        (0.0, 0.0, &[0u8; 4][..], section.to_vec())
    } else {
        let settings = glyph
            .sections
            .iter()
            .find(|section| section.level == level && section.kind == INNER_SHADOW)
            .ok_or("inner shadow layer has no settings")?;
        let (x, y) = if settings.payload.len() == 20 {
            let baked = glyph
                .sections
                .iter()
                .find(|s| s.level == level && s.kind == BAKED_RASTER)
                .ok_or("missing composed raster")?
                .payload;
            (
                i16::from_le_bytes(baked[..2].try_into().unwrap()) as f32,
                i16::from_le_bytes(baked[2..4].try_into().unwrap()) as f32,
            )
        } else {
            (0.0, 0.0)
        };
        (x, y, &settings.payload[12..16], section.to_vec())
    };
    let mut output = Vec::with_capacity(16 + mask.len());
    output.extend_from_slice(&x.to_le_bytes());
    output.extend_from_slice(&y.to_le_bytes());
    output.extend_from_slice(color);
    output.extend_from_slice(
        &u32::from(paint.is_some() || kind == PATTERN_LAYER || kind == IMAGE_GRADIENT_OVERLAY)
            .to_le_bytes(),
    );
    output.append(&mut mask);
    Ok(output)
}

/// Returns one packed mask from a checked composite gradient section.
pub fn extract_composite_gradient_layer(
    binary: &[u8],
    level: u16,
    index: u16,
) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    let payload = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == GRADIENT_FILL)
        .map(|section| section.payload)
        .ok_or("glyph has no requested composite gradient")?;
    let count = read_u16(payload, 8)?;
    if index >= count {
        return Err("composite gradient index is out of range");
    }
    let mut cursor = 12 + count as usize * 8;
    for current in 0..=index {
        let width = read_u16(payload, cursor)? as usize;
        let height = read_u16(payload, cursor + 2)? as usize;
        let length = width
            .checked_mul(height)
            .and_then(|size| size.checked_mul(4))
            .and_then(|size| size.checked_add(4))
            .ok_or("composite gradient mask is too large")?;
        if current == index {
            return Ok(payload[cursor..cursor + length].to_vec());
        }
        cursor += length;
    }
    Err("glyph has no requested composite gradient layer")
}

/// Returns all checked composite gradient layers in their preview draw order.
/// Each record is index:u16, reserved:u16, color:u8[4], x:f32, y:f32,
/// mode:u32 (zero for tinted masks, one for a colored image overlay), length:u32, packed bytes.
pub fn extract_composite_gradient_layers(
    binary: &[u8],
    level: u16,
) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    if glyph
        .sections
        .iter()
        .any(|section| section.level == level && section.kind == IMAGE_GRADIENT_OVERLAY)
    {
        let overlay = crate::glyph_effects::image_gradient_overlay_from_glyph(&glyph, level)?;
        let mut output = Vec::with_capacity(28 + overlay.len());
        output.extend_from_slice(&1u16.to_le_bytes());
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&[0u8; 4]);
        output.extend_from_slice(&0f32.to_le_bytes());
        output.extend_from_slice(&0f32.to_le_bytes());
        output.extend_from_slice(&1u32.to_le_bytes());
        output.extend_from_slice(&(overlay.len() as u32).to_le_bytes());
        output.extend_from_slice(&overlay);
        return Ok(output);
    }
    let payload = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == GRADIENT_FILL)
        .map(|section| section.payload)
        .ok_or("glyph has no requested composite gradient")?;
    let count = read_u16(payload, 8)? as usize;
    let mut cursor = 12 + count * 8;
    let mut masks = Vec::with_capacity(count);
    for _ in 0..count {
        let width = read_u16(payload, cursor)? as usize;
        let height = read_u16(payload, cursor + 2)? as usize;
        let length = width
            .checked_mul(height)
            .and_then(|size| size.checked_mul(4))
            .and_then(|size| size.checked_add(4))
            .ok_or("composite gradient mask is too large")?;
        masks.push(&payload[cursor..cursor + length]);
        cursor += length;
    }
    let order = crate::glyph_effects::gradient_draw_order(count);
    let mut output =
        Vec::with_capacity(4 + count * 24 + masks.iter().map(|mask| mask.len()).sum::<usize>());
    output.extend_from_slice(&(count as u16).to_le_bytes());
    output.extend_from_slice(&0u16.to_le_bytes());
    for index in order {
        output.extend_from_slice(&(index as u16).to_le_bytes());
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&payload[12 + index * 8 + 4..12 + index * 8 + 8]);
        output.extend_from_slice(&0f32.to_le_bytes());
        output.extend_from_slice(&0f32.to_le_bytes());
        output.extend_from_slice(&0u32.to_le_bytes());
        output.extend_from_slice(&(masks[index].len() as u32).to_le_bytes());
        output.extend_from_slice(masks[index]);
    }
    Ok(output)
}

/// Returns ordered fill layers with each record's section kind in the former reserved field.
/// Kinds 5 and 7 reuse the checked gradient result; kind 12 is one colored pattern layer.
pub fn extract_composite_fill_layers(binary: &[u8], level: u16) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    if let Some(pattern) = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == PATTERN_LAYER)
    {
        let pixels = pattern.payload;
        let length = u32::try_from(pixels.len()).map_err(|_| "composite pattern is too large")?;
        let mut output = Vec::with_capacity(28 + pixels.len());
        output.extend_from_slice(&1u16.to_le_bytes());
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&PATTERN_LAYER.to_le_bytes());
        output.extend_from_slice(&[0u8; 4]);
        output.extend_from_slice(&0f32.to_le_bytes());
        output.extend_from_slice(&0f32.to_le_bytes());
        output.extend_from_slice(&1u32.to_le_bytes());
        output.extend_from_slice(&length.to_le_bytes());
        output.extend_from_slice(pixels);
        return Ok(output);
    }
    let kind = if glyph
        .sections
        .iter()
        .any(|section| section.level == level && section.kind == IMAGE_GRADIENT_OVERLAY)
    {
        IMAGE_GRADIENT_OVERLAY
    } else {
        GRADIENT_FILL
    };
    let mut output = extract_composite_gradient_layers(binary, level)?;
    let count = u16::from_le_bytes([output[0], output[1]]) as usize;
    let mut cursor = 4;
    for _ in 0..count {
        output[cursor + 2..cursor + 4].copy_from_slice(&kind.to_le_bytes());
        let length =
            u32::from_le_bytes(output[cursor + 20..cursor + 24].try_into().unwrap()) as usize;
        cursor += 24 + length;
    }
    Ok(output)
}

/// Fill the reserved raster of a newly encoded level without copying the other levels.
pub(crate) fn baked_pixels_mut(bytes: &mut [u8], level: u16) -> Result<&mut [u8], &'static str> {
    let index = GlyphBinary::decode(bytes)?
        .sections
        .iter()
        .position(|section| section.level == level && section.kind == BAKED_RASTER)
        .ok_or("missing baked raster")?;
    let entry = HEADER_SIZE + index * ENTRY_SIZE;
    let start = read_u32(bytes, entry + 4)? as usize;
    let len = read_u32(bytes, entry + 8)? as usize;
    Ok(&mut bytes[start + 8..start + len])
}

// The outline stores its own cropped coverage and paint command. Generate masks in
// that coordinate system, then place every stop at the same origin as a solid stroke.
fn append_outline_gradient(
    records: &mut Vec<u8>,
    outline: &[u8],
    mask: &[u8],
    command: &[u8],
) -> Result<(), &'static str> {
    let gradient =
        crate::glyph_effects::parse_gradient_command(command)?.ok_or("missing outline gradient")?;
    let layers = crate::glyph_effects::gradient_layers(
        mask,
        read_u16(mask, 0)? as usize,
        read_u16(mask, 2)? as usize,
        &gradient,
    )?;
    let x = i16::from_le_bytes(outline[8..10].try_into().unwrap()) as f32;
    let y = i16::from_le_bytes(outline[10..12].try_into().unwrap()) as f32;
    for index in crate::glyph_effects::gradient_draw_order(layers.len()) {
        let layer = &layers[index];
        records.extend_from_slice(&(index as u16).to_le_bytes());
        records.extend_from_slice(&OUTLINE_LAYER.to_le_bytes());
        records.extend_from_slice(&layer.color);
        records.extend_from_slice(&x.to_le_bytes());
        records.extend_from_slice(&y.to_le_bytes());
        records.extend_from_slice(&0u32.to_le_bytes());
        records.extend_from_slice(&((4 + layer.pixels.len()) as u32).to_le_bytes());
        records.extend_from_slice(&mask[..4]);
        records.extend_from_slice(&layer.pixels);
    }
    Ok(())
}

/// Returns retained layers in draw order. Fill and outline gradients each use
/// their own stop indices in the tagged 24-byte records.
pub fn extract_composite_draw_layers(binary: &[u8], level: u16) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    let payload = |kind| {
        glyph
            .sections
            .iter()
            .find(|section| section.level == level && section.kind == kind)
            .map(|section| section.payload)
    };
    let has = |kind| payload(kind).is_some();
    if !has(BASIC_RASTER) {
        return Err("glyph has no basic raster at requested level");
    }
    let mut records = Vec::new();
    for kind in [OUTLINE_SHADOW_LAYER, SHADOW_LAYER, OUTLINE_LAYER] {
        if let Some(section) = payload(kind) {
            if kind == OUTLINE_LAYER {
                if let Some([1, command @ ..]) = payload(OUTLINE_PAINT) {
                    let mask = composite_outline_mask(&glyph, level, section)?;
                    append_outline_gradient(&mut records, section, &mask, command)?;
                    continue;
                }
            }
            let descriptor = extract_composite_effect_descriptor(binary, level, kind)?;
            append_composite_draw_record(&mut records, kind, 0, &descriptor)?;
        }
    }
    if !has(TEXT_MASK) {
        let basic = glyph
            .sections
            .iter()
            .find(|section| section.level == level && section.kind == BASIC_RASTER)
            .unwrap();
        let mut basic_descriptor = vec![0u8; 16];
        basic_descriptor[12..16].copy_from_slice(&1u32.to_le_bytes());
        basic_descriptor.extend_from_slice(basic.payload);
        append_composite_draw_record(&mut records, BASIC_RASTER, 0, &basic_descriptor)?;
    }
    if has(GRADIENT_FILL) || has(PATTERN_LAYER) {
        let fill = extract_composite_fill_layers(binary, level)?;
        records.extend_from_slice(&fill[4..]);
    }
    if has(INNER_SHADOW_LAYER) {
        let descriptor = extract_composite_effect_descriptor(binary, level, INNER_SHADOW_LAYER)?;
        append_composite_draw_record(&mut records, INNER_SHADOW_LAYER, 0, &descriptor)?;
    }
    let mut count = 0u16;
    let mut cursor = 0usize;
    while cursor < records.len() {
        let length = read_u32(&records, cursor + 20)? as usize;
        cursor = cursor
            .checked_add(24)
            .and_then(|value| value.checked_add(length))
            .ok_or("composite draw list is too large")?;
        count = count
            .checked_add(1)
            .ok_or("too many composite draw layers")?;
    }
    let mut output = Vec::with_capacity(4 + records.len());
    output.extend_from_slice(&count.to_le_bytes());
    output.extend_from_slice(&u16::from(has(TEXT_MASK)).to_le_bytes());
    output.extend_from_slice(&records);
    Ok(output)
}

fn append_composite_draw_record(
    output: &mut Vec<u8>,
    kind: u16,
    index: u16,
    descriptor: &[u8],
) -> Result<(), &'static str> {
    let pixels = descriptor
        .get(16..)
        .ok_or("truncated composite effect descriptor")?;
    let length = u32::try_from(pixels.len()).map_err(|_| "composite layer is too large")?;
    output.extend_from_slice(&index.to_le_bytes());
    output.extend_from_slice(&kind.to_le_bytes());
    output.extend_from_slice(&descriptor[8..12]);
    output.extend_from_slice(&descriptor[0..8]);
    output.extend_from_slice(&descriptor[12..16]);
    output.extend_from_slice(&length.to_le_bytes());
    output.extend_from_slice(pixels);
    Ok(())
}

/// Rebuilds the base-level outline and baked preview from the stored basic raster.
pub fn set_outline_glyph(
    binary: &[u8],
    width: f32,
    color: [u8; 4],
) -> Result<Vec<u8>, &'static str> {
    crate::glyph_effects::set_outline_glyph(binary, width, color)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glyph_effects::{
        set_gradient_glyph, set_image_gradient_glyph, set_inner_shadow_glyph,
        set_pattern_fill_glyph, set_shadow_glyph, GradientSettings, GradientStop, ShadowSettings,
    };

    #[test]
    fn rejects_text_mask_without_fill_or_with_invalid_marker() {
        let basic = create_basic_glyph(65, &[1, 0, 1, 0, 255, 255, 255, 128]).unwrap();
        let mut glyph = GlyphBinary::decode(&basic).unwrap();
        glyph.sections.push(Section {
            kind: TEXT_MASK,
            level: 0,
            payload: &[1, 0, 0, 0],
        });
        assert_eq!(glyph.encode().unwrap_err(), "invalid text mask settings");
        let filled = set_gradient_glyph(
            &basic,
            Some(GradientSettings {
                kind: 0,
                angle: 0.0,
                image_overlay: false,
                stops: vec![GradientStop {
                    offset: 0.0,
                    color: [255, 0, 0, 128],
                }],
            }),
        )
        .unwrap();
        let mut glyph = GlyphBinary::decode(&filled).unwrap();
        glyph.sections.push(Section {
            kind: TEXT_MASK,
            level: 0,
            payload: &[2, 0, 0, 0],
        });
        assert_eq!(glyph.encode().unwrap_err(), "invalid text mask settings");
    }

    #[test]
    fn composite_draw_layers_keep_effect_order_and_pixels() {
        let basic = create_basic_glyph('A' as u32, &[1, 0, 1, 0, 70, 80, 90, 128]).unwrap();
        let outlined = set_outline_glyph(&basic, 1.0, [10, 20, 30, 255]).unwrap();
        let shadowed = set_shadow_glyph(
            &outlined,
            Some(ShadowSettings {
                blur: 0.0,
                offset_x: 1.25,
                offset_y: -0.5,
                color: [12, 34, 56, 78],
                base_only: false,
            }),
        )
        .unwrap();
        let filled = set_gradient_glyph(
            &shadowed,
            Some(GradientSettings {
                kind: 0,
                angle: 0.0,
                stops: vec![GradientStop {
                    offset: 0.0,
                    color: [40, 50, 60, 70],
                }],
                image_overlay: false,
            }),
        )
        .unwrap();
        let complete =
            set_inner_shadow_glyph(&filled, Some((0.0, 0.0, 0.0, [80, 90, 100, 110]))).unwrap();
        let draw = extract_composite_draw_layers(&complete, 0).unwrap();
        assert_eq!(read_u16(&draw, 0).unwrap(), 5);
        let mut cursor = 4;
        for kind in [
            SHADOW_LAYER,
            OUTLINE_LAYER,
            BASIC_RASTER,
            GRADIENT_FILL,
            INNER_SHADOW_LAYER,
        ] {
            assert_eq!(read_u16(&draw, cursor + 2).unwrap(), kind);
            let length = read_u32(&draw, cursor + 20).unwrap() as usize;
            assert!(length >= 4);
            if kind == SHADOW_LAYER {
                assert_eq!(
                    f32::from_le_bytes(draw[cursor + 8..cursor + 12].try_into().unwrap()),
                    0.25
                );
            }
            if kind == BASIC_RASTER {
                assert_eq!(
                    &draw[cursor + 24..cursor + 24 + length],
                    &[1, 0, 1, 0, 70, 80, 90, 128]
                );
                assert_eq!(read_u32(&draw, cursor + 16).unwrap(), 1);
            }
            cursor += 24 + length;
        }
        assert_eq!(cursor, draw.len());
        assert!(extract_composite_draw_layers(&complete, 1).is_err());
    }

    #[test]
    fn image_gradient_overlay_descriptor_is_colored_and_untinted() {
        let basic = create_basic_glyph('A' as u32, &[1, 0, 1, 0, 40, 80, 120, 128]).unwrap();
        let filled = set_image_gradient_glyph(
            &basic,
            GradientSettings {
                kind: 0,
                angle: 0.0,
                stops: vec![GradientStop {
                    offset: 0.0,
                    color: [20, 40, 60, 128],
                }],
                image_overlay: true,
            },
        )
        .unwrap();
        let descriptor =
            extract_composite_effect_descriptor(&filled, 0, IMAGE_GRADIENT_OVERLAY).unwrap();
        assert_eq!(&descriptor[..12], &[0; 12]);
        assert_eq!(&descriptor[12..16], &1u32.to_le_bytes());
        assert_eq!(&descriptor[16..20], &[1, 0, 1, 0]);
        assert_eq!(&descriptor[20..24], &[20, 40, 60, 64]);
        let layers = extract_composite_gradient_layers(&filled, 0).unwrap();
        assert_eq!(
            &layers[..20],
            &[1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        );
        assert_eq!(&layers[20..24], &1u32.to_le_bytes());
        assert_eq!(&layers[24..28], &8u32.to_le_bytes());
        assert_eq!(&layers[28..], &[1, 0, 1, 0, 20, 40, 60, 64]);
        let fill_layers = extract_composite_fill_layers(&filled, 0).unwrap();
        assert_eq!(&fill_layers[6..8], &IMAGE_GRADIENT_OVERLAY.to_le_bytes());
        assert_eq!(&fill_layers[..6], &layers[..6]);
        assert_eq!(&fill_layers[8..], &layers[8..]);
        assert!(extract_composite_effect_descriptor(&basic, 0, IMAGE_GRADIENT_OVERLAY).is_err());
    }

    #[test]
    fn gradient_descriptor_has_tint_position_and_mode() {
        let basic = create_basic_glyph('A' as u32, &[1, 0, 1, 0, 255, 255, 255, 128]).unwrap();
        let filled = set_gradient_glyph(
            &basic,
            Some(GradientSettings {
                kind: 0,
                angle: 0.0,
                stops: vec![GradientStop {
                    offset: 0.0,
                    color: [12, 34, 56, 78],
                }],
                image_overlay: false,
            }),
        )
        .unwrap();
        let layers = extract_composite_gradient_layers(&filled, 0).unwrap();
        assert_eq!(&layers[..4], &[1, 0, 0, 0]);
        assert_eq!(
            &layers[4..24],
            &[0, 0, 0, 0, 12, 34, 56, 78, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        );
        assert_eq!(
            u32::from_le_bytes(layers[24..28].try_into().unwrap()) as usize,
            layers.len() - 28
        );
        assert_eq!(
            &layers[28..],
            extract_composite_gradient_layer(&filled, 0, 0).unwrap()
        );
        let fill_layers = extract_composite_fill_layers(&filled, 0).unwrap();
        assert_eq!(&fill_layers[6..8], &GRADIENT_FILL.to_le_bytes());
        assert_eq!(&fill_layers[..6], &layers[..6]);
        assert_eq!(&fill_layers[8..], &layers[8..]);
    }

    #[test]
    fn shadow_descriptor_retains_fractional_position_and_tint() {
        let source = [1, 0, 1, 0, 70, 80, 90, 128];
        let basic = create_basic_glyph('A' as u32, &source).unwrap();
        let shadowed = set_shadow_glyph(
            &basic,
            Some(ShadowSettings {
                blur: 0.0,
                offset_x: 1.25,
                offset_y: -0.5,
                color: [12, 34, 56, 78],
                base_only: false,
            }),
        )
        .unwrap();
        let descriptor = extract_composite_effect_descriptor(&shadowed, 0, SHADOW_LAYER).unwrap();
        assert_eq!(
            f32::from_le_bytes(descriptor[..4].try_into().unwrap()),
            1.25
        );
        assert_eq!(
            f32::from_le_bytes(descriptor[4..8].try_into().unwrap()),
            -0.5
        );
        assert_eq!(&descriptor[8..16], &[12, 34, 56, 78, 0, 0, 0, 0]);
        assert_eq!(&descriptor[16..20], &[1, 0, 1, 0]);
        assert_eq!(&descriptor[20..24], &[255, 255, 255, 128]);
        assert!(extract_composite_effect_descriptor(&basic, 0, SHADOW_LAYER).is_err());
        assert!(extract_composite_effect_descriptor(&shadowed, 0, OUTLINE_LAYER).is_err());
    }

    #[test]
    fn inner_shadow_scope_must_be_absent_or_composed() {
        let mut payload = [0u8; 20];
        assert!(validate_inner_shadow(&payload[..16]).is_ok());
        assert!(validate_inner_shadow(&payload[..19]).is_err());
        assert!(validate_inner_shadow(&payload).is_err());
        payload[16] = 1;
        assert!(validate_inner_shadow(&payload).is_ok());
        payload[19] = 1;
        assert!(validate_inner_shadow(&payload).is_err());
    }

    #[test]
    fn inner_shadow_descriptor_reads_generated_mask_and_retained_tint() {
        let source = [1, 0, 1, 0, 255, 255, 255, 128];
        let basic = create_basic_glyph('A' as u32, &source).unwrap();
        let shadowed =
            set_inner_shadow_glyph(&basic, Some((0.0, 0.0, 0.0, [12, 34, 56, 78]))).unwrap();
        let descriptor =
            extract_composite_effect_descriptor(&shadowed, 0, INNER_SHADOW_LAYER).unwrap();
        assert_eq!(
            &descriptor[..16],
            &[0, 0, 0, 0, 0, 0, 0, 0, 12, 34, 56, 78, 0, 0, 0, 0]
        );
        assert_eq!(
            &descriptor[16..],
            extract_composite_layer(&shadowed, 0, INNER_SHADOW_LAYER).unwrap()
        );
        assert!(extract_composite_effect_descriptor(&basic, 0, INNER_SHADOW_LAYER).is_err());
    }

    #[test]
    fn image_composite_stroke_covers_original_pixels_without_changing_the_bake() {
        let basic = create_basic_glyph(65, &[1, 0, 1, 0, 70, 80, 90, 255]).unwrap();
        let outlined = set_outline_glyph(&basic, 1.0, [10, 20, 30, 255]).unwrap();
        let draw = extract_composite_draw_layers(&outlined, 0).unwrap();
        let center = 4 + 24 + 4 + 4 * 4;
        assert_eq!(&draw[center..center + 4], &[255; 4]);
        let baked = extract_baked_preview(&outlined, 0).unwrap();
        assert_eq!(&baked[8 + 4 * 4..8 + 5 * 4], &[70, 80, 90, 255]);
    }

    #[test]
    fn outline_descriptor_reads_generated_mask_position_and_tint() {
        let source = [1, 0, 1, 0, 70, 80, 90, 128];
        let basic = create_basic_glyph('A' as u32, &source).unwrap();
        let outlined = set_outline_glyph(&basic, 1.0, [12, 34, 56, 78]).unwrap();
        let descriptor = extract_composite_effect_descriptor(&outlined, 0, OUTLINE_LAYER).unwrap();
        assert_eq!(
            f32::from_le_bytes(descriptor[..4].try_into().unwrap()),
            -1.0
        );
        assert_eq!(
            f32::from_le_bytes(descriptor[4..8].try_into().unwrap()),
            -1.0
        );
        assert_eq!(&descriptor[8..16], &[12, 34, 56, 78, 0, 0, 0, 0]);
        assert_eq!(
            &descriptor[16..],
            extract_composite_layer(&outlined, 0, OUTLINE_LAYER).unwrap()
        );
        assert!(extract_composite_effect_descriptor(&basic, 0, OUTLINE_LAYER).is_err());
    }

    #[test]
    fn pattern_descriptor_preserves_colored_pixels_without_tint() {
        let source = [1, 0, 1, 0, 255, 255, 255, 128];
        let basic = create_basic_glyph('A' as u32, &source).unwrap();
        let mut pattern = Vec::from(1.0f32.to_le_bytes());
        pattern.extend_from_slice(&0u32.to_le_bytes());
        pattern.extend_from_slice(&[1, 0, 1, 0, 20, 40, 60, 128]);
        let filled = set_pattern_fill_glyph(&basic, Some(&pattern)).unwrap();
        let descriptor = extract_composite_effect_descriptor(&filled, 0, PATTERN_LAYER).unwrap();
        let fill_layers = extract_composite_fill_layers(&filled, 0).unwrap();
        assert_eq!(&fill_layers[..8], &[1, 0, 0, 0, 0, 0, 12, 0]);
        assert_eq!(&fill_layers[8..20], &descriptor[..12]);
        assert_eq!(&fill_layers[20..24], &1u32.to_le_bytes());
        assert_eq!(
            &fill_layers[24..28],
            &(descriptor.len() as u32 - 16).to_le_bytes()
        );
        assert_eq!(&fill_layers[28..], &descriptor[16..]);
        assert_eq!(&descriptor[..12], &[0; 12]);
        assert_eq!(&descriptor[12..16], &1u32.to_le_bytes());
        assert_eq!(
            &descriptor[16..],
            extract_composite_layer(&filled, 0, PATTERN_LAYER).unwrap()
        );
        assert!(extract_composite_effect_descriptor(&basic, 0, PATTERN_LAYER).is_err());
    }

    #[test]
    fn creates_and_reads_a_basic_glyph() {
        let raster = [1, 0, 1, 0, 80, 20, 10, 255];
        let bytes = create_basic_glyph('A' as u32, &raster).unwrap();
        assert_eq!(&bytes[..4], b"MGLY");
        assert_eq!(
            GlyphBinary::decode(&bytes).unwrap().sections[0].payload,
            raster
        );
        assert_eq!(
            GlyphBinary::decode(&bytes).unwrap().encode().unwrap(),
            bytes
        );
    }

    #[test]
    fn allows_an_empty_space_raster() {
        let bytes = create_basic_glyph(' ' as u32, &[0, 0, 0, 0]).unwrap();
        assert_eq!(GlyphBinary::decode(&bytes).unwrap().glyph_id, ' ' as u32);
        assert_eq!(extract_baked_preview(&bytes, 0).unwrap(), [0; 8]);
    }

    #[test]
    fn rejects_corrupt_lengths_and_offsets() {
        let mut bytes = create_basic_glyph('A' as u32, &[1, 0, 1, 0, 0, 0, 0, 255]).unwrap();
        bytes[8] = 0;
        assert!(GlyphBinary::decode(&bytes).is_err());
        bytes[8] = bytes.len() as u8;
        bytes[24] = 0;
        assert!(GlyphBinary::decode(&bytes).is_err());
    }

    #[test]
    fn rejects_bad_raster_and_duplicate_sections() {
        assert!(create_basic_glyph('A' as u32, &[1, 0, 1, 0, 255]).is_err());
        let raster = [0, 0, 0, 0];
        assert!(GlyphBinary {
            glyph_id: 'A' as u32,
            sections: vec![Section {
                kind: BASIC_RASTER,
                level: 0,
                payload: &raster
            }],
        }
        .encode()
        .is_err());
        let binary = GlyphBinary {
            glyph_id: 'A' as u32,
            sections: vec![
                Section {
                    kind: BASIC_RASTER,
                    level: 0,
                    payload: &raster,
                },
                Section {
                    kind: BASIC_RASTER,
                    level: 0,
                    payload: &raster,
                },
            ],
        };
        assert!(binary.encode().is_err());
    }

    #[test]
    fn round_trips_multiple_levels_and_baked_pixels() {
        let source = [1, 0, 1, 0, 100, 120, 140, 255];
        let baked = [0, 0, 0, 0, 1, 0, 1, 0, 200, 180, 160, 128];
        let mip_baked = [1, 0, 255, 255, 1, 0, 1, 0, 50, 60, 70, 255];
        let binary = GlyphBinary {
            glyph_id: '★' as u32,
            sections: vec![
                Section {
                    kind: BASIC_RASTER,
                    level: 0,
                    payload: &source,
                },
                Section {
                    kind: BAKED_RASTER,
                    level: 0,
                    payload: &baked,
                },
                Section {
                    kind: BASIC_RASTER,
                    level: 1,
                    payload: &source,
                },
                Section {
                    kind: BAKED_RASTER,
                    level: 1,
                    payload: &mip_baked,
                },
            ],
        };
        let encoded = binary.encode().unwrap();
        assert_eq!(GlyphBinary::decode(&encoded).unwrap(), binary);
        assert_eq!(extract_baked_preview(&encoded, 0).unwrap(), baked);
        assert_eq!(extract_baked_preview(&encoded, 1).unwrap(), mip_baked);
        assert!(extract_baked_preview(&encoded, 2).is_err());
    }

    #[test]
    fn rejects_unknown_version_and_invalid_glyph_id() {
        let mut bytes = create_basic_glyph('A' as u32, &[0, 0, 0, 0]).unwrap();
        bytes[4] = 2;
        assert!(GlyphBinary::decode(&bytes).is_err());
        bytes[4] = 1;
        bytes[12..16].copy_from_slice(&0xd800u32.to_le_bytes());
        assert!(GlyphBinary::decode(&bytes).is_err());
    }

    #[test]
    fn outline_rebuilds_layer_and_baked_preview() {
        let source = [1, 0, 1, 0, 70, 80, 90, 255];
        let glyph = create_basic_glyph('A' as u32, &source).unwrap();
        let outlined = set_outline_glyph(&glyph, 1.0, [200, 10, 20, 255]).unwrap();
        let decoded = GlyphBinary::decode(&outlined).unwrap();
        assert_eq!(
            decoded
                .sections
                .iter()
                .map(|section| section.kind)
                .collect::<Vec<_>>(),
            [1, 2, 3]
        );
        let baked = decoded.sections[2].payload;
        assert_eq!(&baked[..8], &[255, 255, 255, 255, 3, 0, 3, 0]);
        assert_eq!(&baked[8..12], &[200, 10, 20, 255]);
        assert_eq!(&baked[8 + 4 * 4..8 + 5 * 4], &[70, 80, 90, 255]);
        let cleared = set_outline_glyph(&outlined, 0.0, [0, 0, 0, 0]).unwrap();
        let decoded = GlyphBinary::decode(&cleared).unwrap();
        assert_eq!(
            decoded
                .sections
                .iter()
                .map(|section| section.kind)
                .collect::<Vec<_>>(),
            [1, 3]
        );
        assert_eq!(&decoded.sections[1].payload[4..], source);
    }

    #[test]
    fn composite_layers_require_settings_and_matching_basic_dimensions() {
        let source = [1, 0, 1, 0, 255, 255, 255, 255];
        let baked = [0, 0, 0, 0, 1, 0, 1, 0, 255, 255, 255, 255];
        let wrong_size = [2, 0, 1, 0, 255, 255, 255, 255, 255, 255, 255, 255];
        let missing_settings = GlyphBinary {
            glyph_id: 65,
            sections: vec![
                Section {
                    kind: BASIC_RASTER,
                    level: 0,
                    payload: &source,
                },
                Section {
                    kind: BAKED_RASTER,
                    level: 0,
                    payload: &baked,
                },
                Section {
                    kind: PATTERN_LAYER,
                    level: 0,
                    payload: &source,
                },
            ],
        };
        assert!(missing_settings.encode().is_err());
        let mut with_inner_settings = missing_settings;
        with_inner_settings.sections[2].kind = INNER_SHADOW;
        with_inner_settings.sections[2].payload = &[0; 16];
        with_inner_settings.sections.push(Section {
            kind: INNER_SHADOW_LAYER,
            level: 0,
            payload: &wrong_size,
        });
        assert!(with_inner_settings.encode().is_err());
        assert!(extract_composite_layer(&create_basic_glyph(65, &source).unwrap(), 0, 1).is_err());
    }
}
