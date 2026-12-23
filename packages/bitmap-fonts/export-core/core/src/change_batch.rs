//! Versioned editor command batch. One command per glyph in ascending ID order.

use crate::glyph_binary::{
    create_basic_glyph, set_outline_glyph, validate_pattern, validate_raster, GlyphBinary,
};
use crate::glyph_effects::{
    parse_gradient_command, replace_basic_raster, set_gradient_glyph,
    set_image_gradient_effects_glyph, set_image_gradient_glyph, set_image_outline_shadow_glyph,
    set_image_outline_shadow_gradient_glyph, set_inner_shadow_glyph, set_mip_image_effects_glyph,
    set_pattern_fill_glyph, set_shadow_glyph, GradientSettings, ShadowSettings,
};
use std::collections::BTreeMap;

const MAGIC: &[u8; 4] = b"MCHG";
const VERSION: u16 = 1;
const HEADER_SIZE: usize = 16;
const COMMAND_SIZE: usize = 12;
const REQUEST_MAGIC: &[u8; 4] = b"MREQ";
const RESULT_MAGIC: &[u8; 4] = b"MRSP";

pub const REPLACE_BASIC_RASTER: u16 = 1;
pub const REMOVE_GLYPH: u16 = 2;
pub const REPLACE_GLYPH_BINARY: u16 = 3;
pub const SET_OUTLINE: u16 = 4;
pub const SET_SHADOW: u16 = 5;
pub const SET_GRADIENT_FILL: u16 = 6;
pub const SET_IMAGE_OUTLINE_SHADOW: u16 = 7;
pub const SET_IMAGE_GRADIENT_FILL: u16 = 8;
pub const SET_IMAGE_OUTLINE_SHADOW_GRADIENT: u16 = 9;
pub const SET_IMAGE_GRADIENT_EFFECTS: u16 = 10;
pub const SET_MIP_IMAGE_EFFECTS: u16 = 11;
pub const SET_INNER_SHADOW: u16 = 12;
pub const SET_PATTERN_FILL: u16 = 13;

struct MipImageCommand<'a> {
    level: u16,
    raster: &'a [u8],
    outline: Option<(f32, [u8; 4])>,
    shadow: Option<ShadowSettings>,
    gradient: Option<GradientSettings>,
    composite: bool,
}

fn parse_mip_image_command(payload: &[u8]) -> Result<MipImageCommand<'_>, &'static str> {
    if payload.len() < 52 {
        return Err("truncated mip image command");
    }
    let level = u16::from_le_bytes(payload[..2].try_into().unwrap());
    let flags = u16::from_le_bytes(payload[2..4].try_into().unwrap());
    let raster_length = u32::from_le_bytes(payload[4..8].try_into().unwrap()) as usize;
    let raster_end = 8usize
        .checked_add(raster_length)
        .ok_or("mip raster too large")?;
    let raster = payload.get(8..raster_end).ok_or("truncated mip raster")?;
    let fields = payload.get(raster_end..).ok_or("truncated mip effects")?;
    if level == 0 || flags & !15 != 0 || fields.len() < 40 {
        return Err("invalid mip image command settings");
    }
    validate_raster(raster)?;
    let width = f32::from_le_bytes(fields[..4].try_into().unwrap());
    let outline = if flags & 1 != 0 {
        if !width.is_finite() || width <= 0.0 || width > 1024.0 {
            return Err("invalid mip outline width");
        }
        Some((width, fields[4..8].try_into().unwrap()))
    } else {
        if fields[..8] != [0; 8] {
            return Err("nonzero unused mip outline fields");
        }
        None
    };
    let shadow = if flags & 2 != 0 {
        let settings = ShadowSettings {
            blur: f32::from_le_bytes(fields[8..12].try_into().unwrap()),
            offset_x: f32::from_le_bytes(fields[12..16].try_into().unwrap()),
            offset_y: f32::from_le_bytes(fields[16..20].try_into().unwrap()),
            color: fields[20..24].try_into().unwrap(),
            base_only: flags & 8 == 0,
        };
        if !settings.blur.is_finite()
            || !(0.0..=1024.0).contains(&settings.blur)
            || !settings.offset_x.is_finite()
            || !(-2048.0..=2048.0).contains(&settings.offset_x)
            || !settings.offset_y.is_finite()
            || !(-2048.0..=2048.0).contains(&settings.offset_y)
        {
            return Err("invalid mip shadow settings");
        }
        Some(settings)
    } else {
        if fields[8..24] != [0; 16] {
            return Err("nonzero unused mip shadow fields");
        }
        None
    };
    let gradient = if flags & 4 != 0 {
        let settings =
            parse_gradient_command(&fields[24..])?.ok_or("mip image gradient cannot be cleared")?;
        if settings
            .stops
            .windows(2)
            .any(|pair| pair[0].offset >= pair[1].offset)
        {
            return Err("invalid mip image gradient stops");
        }
        Some(settings)
    } else {
        if fields[24..] != [0; 16] {
            return Err("nonzero unused mip gradient fields");
        }
        None
    };
    Ok(MipImageCommand {
        level,
        raster,
        outline,
        shadow,
        gradient,
        composite: flags & 8 != 0,
    })
}

#[derive(Debug, PartialEq, Eq)]
pub struct GlyphChange<'a> {
    pub glyph_id: u32,
    pub operation: u16,
    pub payload: &'a [u8],
}

#[derive(Debug, PartialEq, Eq)]
pub struct ChangeBatch<'a> {
    pub changes: Vec<GlyphChange<'a>>,
}

fn validate(changes: &[GlyphChange<'_>]) -> Result<(), &'static str> {
    if changes.len() > u16::MAX as usize {
        return Err("too many glyph changes");
    }
    let mut previous = None;
    for change in changes {
        if char::from_u32(change.glyph_id).is_none()
            || previous.is_some_and(|id| change.glyph_id <= id)
        {
            return Err("glyph changes must have unique ordered IDs");
        }
        previous = Some(change.glyph_id);
        match change.operation {
            REPLACE_BASIC_RASTER => {
                create_basic_glyph(change.glyph_id, change.payload)?;
            }
            REMOVE_GLYPH => {
                if !change.payload.is_empty() {
                    return Err("remove command has payload");
                }
            }
            REPLACE_GLYPH_BINARY => {
                if GlyphBinary::decode(change.payload)?.glyph_id != change.glyph_id {
                    return Err("replacement glyph ID mismatch");
                }
            }
            SET_OUTLINE => {
                if change.payload.len() != 8 {
                    return Err("invalid outline command length");
                }
                let width = f32::from_le_bytes(change.payload[..4].try_into().unwrap());
                if !width.is_finite() || !(0.0..=1024.0).contains(&width) {
                    return Err("invalid outline command width");
                }
            }
            SET_SHADOW => {
                if change.payload.len() != 20 {
                    return Err("invalid shadow command length");
                }
                let blur = f32::from_le_bytes(change.payload[..4].try_into().unwrap());
                let offset_x = f32::from_le_bytes(change.payload[4..8].try_into().unwrap());
                let offset_y = f32::from_le_bytes(change.payload[8..12].try_into().unwrap());
                let enabled = u32::from_le_bytes(change.payload[16..20].try_into().unwrap());
                if !blur.is_finite()
                    || !(0.0..=1024.0).contains(&blur)
                    || !offset_x.is_finite()
                    || !(-2048.0..=2048.0).contains(&offset_x)
                    || !offset_y.is_finite()
                    || !(-2048.0..=2048.0).contains(&offset_y)
                    || enabled > 1
                {
                    return Err("invalid shadow command settings");
                }
            }
            SET_GRADIENT_FILL => {
                parse_gradient_command(change.payload)?;
            }
            SET_IMAGE_GRADIENT_FILL => {
                let settings = parse_gradient_command(change.payload)?
                    .ok_or("image gradient cannot be cleared with operation 8")?;
                if settings
                    .stops
                    .windows(2)
                    .any(|pair| pair[0].offset >= pair[1].offset)
                {
                    return Err("invalid image gradient stops");
                }
            }
            SET_IMAGE_OUTLINE_SHADOW | SET_IMAGE_OUTLINE_SHADOW_GRADIENT => {
                if change.payload.len() < 24
                    || (change.operation == SET_IMAGE_OUTLINE_SHADOW && change.payload.len() != 24)
                {
                    return Err("invalid combined image effects length");
                }
                let width = f32::from_le_bytes(change.payload[..4].try_into().unwrap());
                let blur = f32::from_le_bytes(change.payload[8..12].try_into().unwrap());
                let offset_x = f32::from_le_bytes(change.payload[12..16].try_into().unwrap());
                let offset_y = f32::from_le_bytes(change.payload[16..20].try_into().unwrap());
                if !width.is_finite()
                    || !(0.0..=1024.0).contains(&width)
                    || width == 0.0
                    || !blur.is_finite()
                    || !(0.0..=1024.0).contains(&blur)
                    || !offset_x.is_finite()
                    || !(-2048.0..=2048.0).contains(&offset_x)
                    || !offset_y.is_finite()
                    || !(-2048.0..=2048.0).contains(&offset_y)
                {
                    return Err("invalid combined image effects settings");
                }
                if change.operation == SET_IMAGE_OUTLINE_SHADOW_GRADIENT {
                    let settings = parse_gradient_command(&change.payload[24..])?
                        .ok_or("combined image gradient cannot be cleared")?;
                    if settings
                        .stops
                        .windows(2)
                        .any(|pair| pair[0].offset >= pair[1].offset)
                    {
                        return Err("invalid combined image gradient stops");
                    }
                }
            }
            SET_IMAGE_GRADIENT_EFFECTS => {
                if change.payload.len() < 28 {
                    return Err("invalid image gradient effects length");
                }
                let flags = u32::from_le_bytes(change.payload[..4].try_into().unwrap());
                if flags != 1 && flags != 2 {
                    return Err("invalid image gradient effects flags");
                }
                let width = f32::from_le_bytes(change.payload[4..8].try_into().unwrap());
                let blur = f32::from_le_bytes(change.payload[12..16].try_into().unwrap());
                let offset_x = f32::from_le_bytes(change.payload[16..20].try_into().unwrap());
                let offset_y = f32::from_le_bytes(change.payload[20..24].try_into().unwrap());
                if (flags == 1 && (!width.is_finite() || width <= 0.0 || width > 1024.0))
                    || (flags == 2
                        && (!blur.is_finite()
                            || !(0.0..=1024.0).contains(&blur)
                            || !offset_x.is_finite()
                            || !(-2048.0..=2048.0).contains(&offset_x)
                            || !offset_y.is_finite()
                            || !(-2048.0..=2048.0).contains(&offset_y)))
                    || (flags == 1 && change.payload[12..28] != [0; 16])
                    || (flags == 2 && change.payload[4..12] != [0; 8])
                {
                    return Err("invalid image gradient effects settings");
                }
                let settings = parse_gradient_command(&change.payload[28..])?
                    .ok_or("image gradient effects cannot be cleared")?;
                if settings
                    .stops
                    .windows(2)
                    .any(|pair| pair[0].offset >= pair[1].offset)
                {
                    return Err("invalid image gradient effects stops");
                }
            }
            SET_MIP_IMAGE_EFFECTS => {
                parse_mip_image_command(change.payload)?;
            }
            SET_INNER_SHADOW => {
                if change.payload.len() != 20 {
                    return Err("invalid inner shadow command length");
                }
                let enabled = u32::from_le_bytes(change.payload[16..20].try_into().unwrap());
                let blur = f32::from_le_bytes(change.payload[..4].try_into().unwrap());
                let offset_x = f32::from_le_bytes(change.payload[4..8].try_into().unwrap());
                let offset_y = f32::from_le_bytes(change.payload[8..12].try_into().unwrap());
                if enabled > 1
                    || !blur.is_finite()
                    || !(0.0..=1024.0).contains(&blur)
                    || !offset_x.is_finite()
                    || !(-2048.0..=2048.0).contains(&offset_x)
                    || !offset_y.is_finite()
                    || !(-2048.0..=2048.0).contains(&offset_y)
                    || (enabled == 0 && change.payload[..16] != [0; 16])
                {
                    return Err("invalid inner shadow command settings");
                }
            }
            SET_PATTERN_FILL => {
                if change.payload.len() < 4 {
                    return Err("truncated pattern command");
                }
                match u32::from_le_bytes(change.payload[..4].try_into().unwrap()) {
                    0 if change.payload.len() == 4 => {}
                    1 => validate_pattern(&change.payload[4..])?,
                    _ => return Err("invalid pattern command"),
                }
            }
            _ => return Err("unknown glyph change operation"),
        }
    }
    Ok(())
}

impl<'a> ChangeBatch<'a> {
    pub fn decode(bytes: &'a [u8]) -> Result<Self, &'static str> {
        if bytes.get(..4) != Some(MAGIC) {
            return Err("invalid change batch magic");
        }
        if bytes.len() < HEADER_SIZE {
            return Err("truncated change batch");
        }
        if u16::from_le_bytes(bytes[4..6].try_into().unwrap()) != VERSION {
            return Err("unsupported change batch version");
        }
        let count = u16::from_le_bytes(bytes[6..8].try_into().unwrap()) as usize;
        if u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize != bytes.len() {
            return Err("change batch length mismatch");
        }
        if bytes[12..16] != [0; 4] {
            return Err("nonzero change batch reserved field");
        }
        let directory_end = count
            .checked_mul(COMMAND_SIZE)
            .and_then(|n| n.checked_add(HEADER_SIZE))
            .ok_or("change batch directory overflow")?;
        if directory_end > bytes.len() {
            return Err("truncated change batch directory");
        }
        let mut payload_offset = directory_end;
        let mut changes = Vec::with_capacity(count);
        for index in 0..count {
            let entry = HEADER_SIZE + index * COMMAND_SIZE;
            let glyph_id = u32::from_le_bytes(bytes[entry..entry + 4].try_into().unwrap());
            let operation = u16::from_le_bytes(bytes[entry + 4..entry + 6].try_into().unwrap());
            if bytes[entry + 6..entry + 8] != [0; 2] {
                return Err("nonzero change command flags");
            }
            let length =
                u32::from_le_bytes(bytes[entry + 8..entry + 12].try_into().unwrap()) as usize;
            let end = payload_offset
                .checked_add(length)
                .ok_or("change payload overflow")?;
            let payload = bytes
                .get(payload_offset..end)
                .ok_or("truncated change payload")?;
            changes.push(GlyphChange {
                glyph_id,
                operation,
                payload,
            });
            payload_offset = end;
        }
        if payload_offset != bytes.len() {
            return Err("trailing change batch bytes");
        }
        validate(&changes)?;
        Ok(Self { changes })
    }

    pub fn encode(&self) -> Result<Vec<u8>, &'static str> {
        validate(&self.changes)?;
        let total = self
            .changes
            .iter()
            .try_fold(
                HEADER_SIZE
                    .checked_add(self.changes.len() * COMMAND_SIZE)
                    .ok_or("change batch too large")?,
                |size, change| size.checked_add(change.payload.len()),
            )
            .ok_or("change batch too large")?;
        let total = u32::try_from(total).map_err(|_| "change batch too large")?;
        let mut bytes = Vec::with_capacity(total as usize);
        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&VERSION.to_le_bytes());
        bytes.extend_from_slice(&(self.changes.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&total.to_le_bytes());
        bytes.extend_from_slice(&0u32.to_le_bytes());
        for change in &self.changes {
            bytes.extend_from_slice(&change.glyph_id.to_le_bytes());
            bytes.extend_from_slice(&change.operation.to_le_bytes());
            bytes.extend_from_slice(&0u16.to_le_bytes());
            bytes.extend_from_slice(&(change.payload.len() as u32).to_le_bytes());
        }
        for change in &self.changes {
            bytes.extend_from_slice(change.payload);
        }
        Ok(bytes)
    }
}

/// Applies one change batch to the supplied existing glyphs. The request has a
/// 16-byte header, u32 lengths for each existing MGLY, then the MGLY bytes and
/// one MCHG. The response contains only changed IDs and replacement binaries.
pub fn apply_change_request(request: &[u8]) -> Result<Vec<u8>, &'static str> {
    if request.len() < HEADER_SIZE || request.get(..4) != Some(REQUEST_MAGIC) {
        return Err("invalid glyph change request");
    }
    if u16::from_le_bytes(request[4..6].try_into().unwrap()) != VERSION {
        return Err("unsupported glyph change request version");
    }
    let existing_count = u16::from_le_bytes(request[6..8].try_into().unwrap()) as usize;
    if u32::from_le_bytes(request[8..12].try_into().unwrap()) as usize != request.len() {
        return Err("glyph change request length mismatch");
    }
    let batch_length = u32::from_le_bytes(request[12..16].try_into().unwrap()) as usize;
    let length_table_end = existing_count
        .checked_mul(4)
        .and_then(|n| n.checked_add(HEADER_SIZE))
        .ok_or("glyph change request count overflow")?;
    if length_table_end > request.len() {
        return Err("truncated glyph length table");
    }
    let mut offset = length_table_end;
    let mut existing = BTreeMap::new();
    for index in 0..existing_count {
        let entry = HEADER_SIZE + index * 4;
        let length = u32::from_le_bytes(request[entry..entry + 4].try_into().unwrap()) as usize;
        let end = offset.checked_add(length).ok_or("glyph length overflow")?;
        let bytes = request.get(offset..end).ok_or("truncated existing glyph")?;
        let glyph = GlyphBinary::decode(bytes)?;
        if existing.insert(glyph.glyph_id, bytes).is_some() {
            return Err("duplicate existing glyph ID");
        }
        offset = end;
    }
    let end = offset
        .checked_add(batch_length)
        .ok_or("change batch length overflow")?;
    if end != request.len() {
        return Err("change batch length mismatch");
    }
    let batch = ChangeBatch::decode(&request[offset..end])?;
    let mut replacements = Vec::with_capacity(batch.changes.len());
    for change in &batch.changes {
        let binary = match change.operation {
            REPLACE_BASIC_RASTER => Some(if let Some(binary) = existing.get(&change.glyph_id) {
                replace_basic_raster(binary, change.payload)?
            } else {
                create_basic_glyph(change.glyph_id, change.payload)?
            }),
            REMOVE_GLYPH => {
                if !existing.contains_key(&change.glyph_id) {
                    return Err("cannot remove absent glyph");
                }
                None
            }
            REPLACE_GLYPH_BINARY => Some(change.payload.to_vec()),
            SET_OUTLINE => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot outline absent glyph")?;
                let width = f32::from_le_bytes(change.payload[..4].try_into().unwrap());
                let color = change.payload[4..8].try_into().unwrap();
                Some(set_outline_glyph(existing, width, color)?)
            }
            SET_SHADOW => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot shadow absent glyph")?;
                let enabled = u32::from_le_bytes(change.payload[16..20].try_into().unwrap()) != 0;
                let settings = enabled.then(|| ShadowSettings {
                    blur: f32::from_le_bytes(change.payload[..4].try_into().unwrap()),
                    offset_x: f32::from_le_bytes(change.payload[4..8].try_into().unwrap()),
                    offset_y: f32::from_le_bytes(change.payload[8..12].try_into().unwrap()),
                    color: change.payload[12..16].try_into().unwrap(),
                    base_only: false,
                });
                Some(set_shadow_glyph(existing, settings)?)
            }
            SET_IMAGE_OUTLINE_SHADOW => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot effect absent glyph")?;
                let shadow = ShadowSettings {
                    blur: f32::from_le_bytes(change.payload[8..12].try_into().unwrap()),
                    offset_x: f32::from_le_bytes(change.payload[12..16].try_into().unwrap()),
                    offset_y: f32::from_le_bytes(change.payload[16..20].try_into().unwrap()),
                    color: change.payload[20..24].try_into().unwrap(),
                    base_only: true,
                };
                Some(set_image_outline_shadow_glyph(
                    existing,
                    f32::from_le_bytes(change.payload[..4].try_into().unwrap()),
                    change.payload[4..8].try_into().unwrap(),
                    shadow,
                )?)
            }
            SET_IMAGE_OUTLINE_SHADOW_GRADIENT => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot effect absent glyph")?;
                let shadow = ShadowSettings {
                    blur: f32::from_le_bytes(change.payload[8..12].try_into().unwrap()),
                    offset_x: f32::from_le_bytes(change.payload[12..16].try_into().unwrap()),
                    offset_y: f32::from_le_bytes(change.payload[16..20].try_into().unwrap()),
                    color: change.payload[20..24].try_into().unwrap(),
                    base_only: true,
                };
                Some(set_image_outline_shadow_gradient_glyph(
                    existing,
                    f32::from_le_bytes(change.payload[..4].try_into().unwrap()),
                    change.payload[4..8].try_into().unwrap(),
                    shadow,
                    parse_gradient_command(&change.payload[24..])?
                        .ok_or("combined image gradient cannot be cleared")?,
                )?)
            }
            SET_IMAGE_GRADIENT_EFFECTS => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot effect absent glyph")?;
                let flags = u32::from_le_bytes(change.payload[..4].try_into().unwrap());
                let outline = (flags == 1).then(|| {
                    (
                        f32::from_le_bytes(change.payload[4..8].try_into().unwrap()),
                        change.payload[8..12].try_into().unwrap(),
                    )
                });
                let shadow = (flags == 2).then(|| ShadowSettings {
                    blur: f32::from_le_bytes(change.payload[12..16].try_into().unwrap()),
                    offset_x: f32::from_le_bytes(change.payload[16..20].try_into().unwrap()),
                    offset_y: f32::from_le_bytes(change.payload[20..24].try_into().unwrap()),
                    color: change.payload[24..28].try_into().unwrap(),
                    base_only: true,
                });
                Some(set_image_gradient_effects_glyph(
                    existing,
                    outline,
                    shadow,
                    parse_gradient_command(&change.payload[28..])?
                        .ok_or("image gradient effects cannot be cleared")?,
                )?)
            }
            SET_MIP_IMAGE_EFFECTS => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot effect absent glyph")?;
                let command = parse_mip_image_command(change.payload)?;
                Some(set_mip_image_effects_glyph(
                    existing,
                    command.level,
                    command.raster,
                    command.outline,
                    command.shadow,
                    command.gradient,
                    command.composite,
                )?)
            }
            SET_INNER_SHADOW => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot effect absent glyph")?;
                let enabled = u32::from_le_bytes(change.payload[16..20].try_into().unwrap()) != 0;
                let settings = enabled.then(|| {
                    (
                        f32::from_le_bytes(change.payload[..4].try_into().unwrap()),
                        f32::from_le_bytes(change.payload[4..8].try_into().unwrap()),
                        f32::from_le_bytes(change.payload[8..12].try_into().unwrap()),
                        change.payload[12..16].try_into().unwrap(),
                    )
                });
                Some(set_inner_shadow_glyph(existing, settings)?)
            }
            SET_PATTERN_FILL => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot effect absent glyph")?;
                let enabled = u32::from_le_bytes(change.payload[..4].try_into().unwrap()) != 0;
                Some(set_pattern_fill_glyph(
                    existing,
                    enabled.then_some(&change.payload[4..]),
                )?)
            }
            SET_GRADIENT_FILL => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot gradient-fill absent glyph")?;
                Some(set_gradient_glyph(
                    existing,
                    parse_gradient_command(change.payload)?,
                )?)
            }
            SET_IMAGE_GRADIENT_FILL => {
                let existing = existing
                    .get(&change.glyph_id)
                    .ok_or("cannot fill absent glyph")?;
                Some(set_image_gradient_glyph(
                    existing,
                    parse_gradient_command(change.payload)?
                        .ok_or("image gradient cannot be cleared")?,
                )?)
            }
            _ => unreachable!(), // MCHG decoding validates operation codes.
        };
        replacements.push((change.glyph_id, binary));
    }
    let total = replacements
        .iter()
        .try_fold(
            HEADER_SIZE
                .checked_add(replacements.len() * COMMAND_SIZE)
                .ok_or("glyph change result too large")?,
            |size, (_, binary)| size.checked_add(binary.as_ref().map_or(0, Vec::len)),
        )
        .ok_or("glyph change result too large")?;
    let total = u32::try_from(total).map_err(|_| "glyph change result too large")?;
    let mut response = Vec::with_capacity(total as usize);
    response.extend_from_slice(RESULT_MAGIC);
    response.extend_from_slice(&VERSION.to_le_bytes());
    response.extend_from_slice(&(replacements.len() as u16).to_le_bytes());
    response.extend_from_slice(&total.to_le_bytes());
    response.extend_from_slice(&0u32.to_le_bytes());
    for (id, binary) in &replacements {
        response.extend_from_slice(&id.to_le_bytes());
        response.extend_from_slice(&(if binary.is_some() { 1u16 } else { 2u16 }).to_le_bytes());
        response.extend_from_slice(&0u16.to_le_bytes());
        response.extend_from_slice(&(binary.as_ref().map_or(0, Vec::len) as u32).to_le_bytes());
    }
    for (_, binary) in replacements {
        if let Some(binary) = binary {
            response.extend_from_slice(&binary);
        }
    }
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_mixed_commands() {
        let raster = [1, 0, 1, 0, 10, 20, 30, 255];
        let glyph = create_basic_glyph('Z' as u32, &raster).unwrap();
        let batch = ChangeBatch {
            changes: vec![
                GlyphChange {
                    glyph_id: 'A' as u32,
                    operation: REPLACE_BASIC_RASTER,
                    payload: &raster,
                },
                GlyphChange {
                    glyph_id: 'B' as u32,
                    operation: REMOVE_GLYPH,
                    payload: &[],
                },
                GlyphChange {
                    glyph_id: 'Z' as u32,
                    operation: REPLACE_GLYPH_BINARY,
                    payload: &glyph,
                },
            ],
        };
        let bytes = batch.encode().unwrap();
        assert_eq!(&bytes[..4], b"MCHG");
        assert_eq!(ChangeBatch::decode(&bytes).unwrap(), batch);
        assert_eq!(
            ChangeBatch::decode(&bytes).unwrap().encode().unwrap(),
            bytes
        );
    }

    #[test]
    fn rejects_duplicate_ids_unknown_ops_and_invalid_payloads() {
        let raster = [0, 0, 0, 0];
        let mut batch = ChangeBatch {
            changes: vec![
                GlyphChange {
                    glyph_id: 65,
                    operation: REPLACE_BASIC_RASTER,
                    payload: &raster,
                },
                GlyphChange {
                    glyph_id: 65,
                    operation: REMOVE_GLYPH,
                    payload: &[],
                },
            ],
        };
        assert!(batch.encode().is_err());
        batch.changes.pop();
        batch.changes[0].operation = 99;
        assert!(batch.encode().is_err());
        batch.changes[0].operation = REMOVE_GLYPH;
        assert!(batch.encode().is_err());
        batch.changes[0].operation = REPLACE_BASIC_RASTER;
        batch.changes[0].payload = &[1, 0, 1, 0];
        assert!(batch.encode().is_err());
    }

    #[test]
    fn rejects_corrupt_directory_and_payload() {
        let bytes = ChangeBatch {
            changes: vec![GlyphChange {
                glyph_id: 65,
                operation: REMOVE_GLYPH,
                payload: &[],
            }],
        }
        .encode()
        .unwrap();
        let mut broken = bytes.clone();
        broken[6..8].copy_from_slice(&2u16.to_le_bytes());
        assert!(ChangeBatch::decode(&broken).is_err());
        let mut broken = bytes.clone();
        broken[24..28].copy_from_slice(&1u32.to_le_bytes());
        assert!(ChangeBatch::decode(&broken).is_err());
        let mut broken = bytes;
        broken[12] = 1;
        assert!(ChangeBatch::decode(&broken).is_err());
    }

    fn request(existing: &[&[u8]], batch: &[u8]) -> Vec<u8> {
        let length = HEADER_SIZE
            + existing.len() * 4
            + existing.iter().map(|g| g.len()).sum::<usize>()
            + batch.len();
        let mut bytes = Vec::with_capacity(length);
        bytes.extend_from_slice(REQUEST_MAGIC);
        bytes.extend_from_slice(&VERSION.to_le_bytes());
        bytes.extend_from_slice(&(existing.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&(length as u32).to_le_bytes());
        bytes.extend_from_slice(&(batch.len() as u32).to_le_bytes());
        for glyph in existing {
            bytes.extend_from_slice(&(glyph.len() as u32).to_le_bytes());
        }
        for glyph in existing {
            bytes.extend_from_slice(glyph);
        }
        bytes.extend_from_slice(batch);
        bytes
    }

    #[test]
    fn applies_only_requested_changes_and_removal() {
        let raster = [1, 0, 1, 0, 10, 20, 30, 255];
        let old_a = create_basic_glyph('A' as u32, &raster).unwrap();
        let old_b = create_basic_glyph('B' as u32, &raster).unwrap();
        let new_raster = [1, 0, 1, 0, 90, 80, 70, 255];
        let batch = ChangeBatch {
            changes: vec![
                GlyphChange {
                    glyph_id: 'A' as u32,
                    operation: REPLACE_BASIC_RASTER,
                    payload: &new_raster,
                },
                GlyphChange {
                    glyph_id: 'B' as u32,
                    operation: REMOVE_GLYPH,
                    payload: &[],
                },
                GlyphChange {
                    glyph_id: 'C' as u32,
                    operation: REPLACE_BASIC_RASTER,
                    payload: &raster,
                },
            ],
        }
        .encode()
        .unwrap();
        let response = apply_change_request(&request(&[&old_a, &old_b], &batch)).unwrap();
        assert_eq!(&response[..4], RESULT_MAGIC);
        assert_eq!(u16::from_le_bytes(response[6..8].try_into().unwrap()), 3);
        assert_eq!(u16::from_le_bytes(response[32..34].try_into().unwrap()), 2); // B removed
        let first = &response[HEADER_SIZE + 3 * COMMAND_SIZE..][..old_a.len()];
        assert_eq!(
            GlyphBinary::decode(first).unwrap().sections[0].payload,
            new_raster
        );
    }

    #[test]
    fn rejects_missing_removal_and_duplicate_existing_glyphs() {
        let old_a = create_basic_glyph('A' as u32, &[0, 0, 0, 0]).unwrap();
        let batch = ChangeBatch {
            changes: vec![GlyphChange {
                glyph_id: 'B' as u32,
                operation: REMOVE_GLYPH,
                payload: &[],
            }],
        }
        .encode()
        .unwrap();
        assert!(apply_change_request(&request(&[&old_a], &batch)).is_err());
        assert!(apply_change_request(&request(&[&old_a, &old_a], &batch)).is_err());
        let mut malformed = request(&[&old_a], &batch);
        malformed[12..16].copy_from_slice(&0u32.to_le_bytes());
        assert!(apply_change_request(&malformed).is_err());
    }
}
