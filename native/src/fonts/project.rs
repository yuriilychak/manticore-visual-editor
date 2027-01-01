//! MBFP v3 keeps raw glyphs and pages after the UTF-8 metadata. Only the
//! metadata and a byte count cross the worker boundary for framing checks.
use super::Result;
use serde_json::Value;

const MAGIC: &[u8; 5] = b"MBFP\x03";
const HEADER: usize = 9;

fn word(bytes: &[u8]) -> Result<(usize, &[u8])> {
    let (length, rest) = bytes
        .split_first_chunk::<4>()
        .ok_or("Truncated bitmap font project")?;
    Ok((u32::from_le_bytes(*length) as usize, rest))
}

fn references(value: &Value, length: usize) -> Result<()> {
    match value {
        Value::Object(fields) if fields.len() == 1 && fields.contains_key("$binary") => {
            let invalid = "Invalid bitmap font binary reference";
            let [offset, size] = fields["$binary"].as_array().ok_or(invalid)?.as_slice() else {
                return Err(invalid);
            };
            let offset = offset.as_u64().ok_or(invalid)?;
            let size = size.as_u64().ok_or(invalid)?;
            if offset
                .checked_add(size)
                .is_none_or(|end| end > length as u64)
            {
                return Err("Bitmap font binary reference is out of bounds");
            }
            Ok(())
        }
        Value::Object(fields) => fields
            .values()
            .try_for_each(|value| references(value, length)),
        Value::Array(items) => items.iter().try_for_each(|value| references(value, length)),
        _ => Ok(()),
    }
}

fn validate(metadata: &[u8], payload: usize) -> Result<()> {
    let invalid = "Invalid bitmap font project";
    let project: Value = serde_json::from_slice(metadata).map_err(|_| invalid)?;
    let fields = project.as_object().ok_or(invalid)?;
    if fields.len() == 1 && fields.contains_key("$binary") {
        return Err(invalid);
    }
    let cache = &project["extensions"]["glyphLayerCache"];
    if !cache.is_null() && cache["version"] != 3 {
        return Err("Unsupported bitmap font cache format");
    }
    references(&project, payload)
}

pub fn encode(request: &[u8]) -> Result<Vec<u8>> {
    let (payload, metadata) = word(request)?;
    if HEADER + metadata.len() + payload > u32::MAX as usize {
        return Err("Project file is too large");
    }
    validate(metadata, payload)?;
    // Keep object order, number spelling and escaping exactly as supplied.
    let mut prefix = Vec::with_capacity(HEADER + metadata.len());
    prefix.extend_from_slice(MAGIC);
    prefix.extend_from_slice(&(metadata.len() as u32).to_le_bytes());
    prefix.extend_from_slice(metadata);
    Ok(prefix)
}

pub fn decode(request: &[u8]) -> Result<Vec<u8>> {
    let (total, prefix) = word(request)?;
    let header = prefix
        .strip_prefix(MAGIC)
        .ok_or("Unsupported bitmap font project. Expected MBFP version 3.")?;
    let (length, metadata) = word(header)?;
    if metadata.len() != length || total < prefix.len() {
        return Err("Truncated bitmap font project");
    }
    validate(metadata, total - prefix.len())?;
    Ok(metadata.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_metadata_and_checks_payload_ranges() {
        let json = br#"{"name":"A","images":[{"$binary":[0,2]},{"$binary":[2,0]}]}"#;
        let prefix = encode(&[&2u32.to_le_bytes()[..], json].concat()).unwrap();
        assert_eq!(&prefix[..5], MAGIC);
        let total = prefix.len() as u32 + 2;
        let mut request = [&total.to_le_bytes()[..], &prefix].concat();
        assert_eq!(decode(&request).unwrap(), json);
        request[..4].copy_from_slice(&(total - 1).to_le_bytes());
        assert!(decode(&request).is_err());
        request[8] = 2;
        assert!(
            decode(&request)
                .unwrap_err()
                .contains("Expected MBFP version 3")
        );
        assert!(decode(&request[..6]).is_err());
    }

    #[test]
    fn rejects_broken_cache_and_markers() {
        for bad in [
            r#"{"extensions":{"glyphLayerCache":{"version":2}}}"#,
            r#"{"a":{"$binary":[-1,1]}}"#,
            r#"{"a":{"$binary":[1]}}"#,
            r#"{"a":{"$binary":[0,1.5]}}"#,
            "[]",
            "{",
        ] {
            assert!(validate(bad.as_bytes(), 4).is_err());
        }
    }
}
