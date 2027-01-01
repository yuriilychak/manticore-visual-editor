use super::Result;
use rustybuzz::ttf_parser::{Face, Tag, name_id};
use serde_json::{Map, Value, json};

pub const MAX_BYTES: usize = 64 * 1024 * 1024;
fn word(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}
fn long(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

fn collection(bytes: &[u8]) -> Option<Vec<u8>> {
    if long(bytes, 8)? == 0 {
        return None;
    }
    let offset = long(bytes, 12)? as usize;
    let count = word(bytes, offset + 4)? as usize;
    if !(1..4096).contains(&count) {
        return None;
    }
    let header = 12 + 16 * count;
    let mut output = bytes.get(offset..offset + header)?.to_vec();
    let mut adjustment = None;
    for i in 0..count {
        let record = 12 + 16 * i;
        let start = long(&output, record + 8)? as usize;
        let len = long(&output, record + 12)? as usize;
        let dst = output.len();
        let end = (dst + len).next_multiple_of(4);
        if end > MAX_BYTES {
            return None;
        }
        output[record + 8..record + 12].copy_from_slice(&(dst as u32).to_be_bytes());
        if &output[record..record + 4] == b"head" && len >= 12 {
            adjustment = Some(dst + 8);
        }
        output.extend_from_slice(bytes.get(start..start + len)?);
        output.resize(end, 0);
    }
    if let Some(pos) = adjustment {
        output[pos..pos + 4].fill(0);
        let sum = output
            .as_chunks::<4>()
            .0
            .iter()
            .fold(0u32, |v, b| v.wrapping_add(u32::from_be_bytes(*b)));
        output[pos..pos + 4].copy_from_slice(&0xb1b0afbau32.wrapping_sub(sum).to_be_bytes());
    }
    Some(output)
}

pub(super) fn sfnt(data: &[u8]) -> bool {
    matches!(
        data.get(..4),
        Some(b"\0\x01\0\0" | b"OTTO" | b"true" | b"typ1")
    )
}

pub fn normalize(mut data: Vec<u8>) -> Result<Vec<u8>> {
    if data.len() > MAX_BYTES || data.len() < 12 {
        return Err("Invalid font size");
    }
    if data.starts_with(b"wOFF") || data.starts_with(b"wOF2") {
        if long(&data, 16).is_none_or(|len| len as usize > MAX_BYTES) {
            return Err("Invalid web font size");
        }
        data = if data.starts_with(b"wOFF") {
            wuff::decompress_woff1(&data)
        } else {
            wuff::decompress_woff2(&data)
        }
        .map_err(|_| "Invalid web font")?;
    } else if !sfnt(&data) && !data.starts_with(b"ttcf") {
        // An uncompressed EOT stores a standalone sfnt at the end.
        let len = u32::from_le_bytes(data[4..8].try_into().unwrap()) as usize;
        if len > data.len() - 8 || !sfnt(&data[data.len() - len..]) {
            return Err("Unsupported or invalid font source");
        }
        data = data.split_off(data.len() - len);
    }
    if data.starts_with(b"ttcf") {
        data = collection(&data).ok_or("Invalid font collection")?;
    }
    if data.len() > MAX_BYTES {
        return Err("Font exceeds 64 MiB");
    }
    Ok(data)
}

pub(super) fn name(face: &Face, id: u16) -> Option<String> {
    face.names()
        .into_iter()
        .filter(|n| n.name_id == id)
        .find_map(|n| n.to_string().filter(|s| !s.is_empty()))
}

fn instances(face: &Face) -> Option<Vec<Value>> {
    let data = face.raw_face().table(Tag::from_bytes(b"fvar"))?;
    let axes = face.variation_axes();
    let count = word(data, 12)? as usize;
    let stride = word(data, 14)? as usize;
    if count > 4096 || stride < 4 + 4 * usize::from(axes.len()) {
        return None;
    }
    let start = word(data, 4)? as usize + usize::from(axes.len()) * word(data, 10)? as usize;
    let mut items = vec![];
    for i in 0..count {
        let at = start + i * stride;
        let Some(label) = name(face, word(data, at)?) else {
            continue;
        };
        let mut coordinates = Map::new();
        for (j, axis) in axes.into_iter().enumerate() {
            let value = long(data, at + 4 + 4 * j)? as i32;
            coordinates.insert(axis.tag.to_string(), json!(f64::from(value) / 65536.));
        }
        items.push(json!({"name":label,"coordinates":coordinates}));
    }
    Some(items)
}

pub fn describe(bytes: &[u8], fallback: Option<&str>) -> Result<Value> {
    let face = Face::parse(bytes, 0).map_err(|_| "Invalid font face")?;
    let family = [
        name_id::FULL_NAME,
        name_id::POST_SCRIPT_NAME,
        name_id::FAMILY,
    ]
    .into_iter()
    .find_map(|id| name(&face, id))
    .or_else(|| fallback.map(str::to_owned))
    .ok_or("Font has no identifiable name.")?;
    let axes: Vec<_> = face
        .variation_axes()
        .into_iter()
        .map(|axis| {
            json!({
                "tag":axis.tag.to_string(),
                "name":name(&face,axis.name_id).unwrap_or_else(||axis.tag.to_string()),
                "minValue":axis.min_value,"maxValue":axis.max_value,"defaultValue":axis.def_value
            })
        })
        .collect();
    let h = face.tables().hhea;
    Ok(json!({
        "family":family,"variationAxes":axes,"variationInstances":instances(&face).unwrap_or_default(),
        "unitsPerEm":face.units_per_em(),"ascender":h.ascender,"descender":h.descender,
        "tables":{"hhea":{"ascent":h.ascender,"descent":h.descender,"lineGap":h.line_gap}}
    }))
}
