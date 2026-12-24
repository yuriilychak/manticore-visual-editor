use std::collections::BTreeMap;

const HEADER_SIZE: usize = 8;
const RECORD_SIZE: usize = 16;

fn round_hundredth(value: f64) -> f64 {
    ((value * 100.0) + 0.5).floor() / 100.0
}

fn record(bytes: &[u8]) -> Result<(u32, u32, f64), &'static str> {
    let first = u32::from_le_bytes(bytes[0..4].try_into().unwrap());
    let target = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
    let amount = f64::from_le_bytes(bytes[8..16].try_into().unwrap());
    if !amount.is_finite() {
        return Err("nonfinite kerning amount");
    }
    Ok((first, target, amount))
}

/// Merges manual pairs then source-font contributions in their input order.
/// The output begins with a u32 count, followed by sorted 16-byte pair records.
pub fn combine(input: &[u8], output: &mut [u8]) -> Result<(), &'static str> {
    if input.len() < HEADER_SIZE || output.len() < 4 {
        return Err("truncated kerning buffers");
    }
    let manual_count = u32::from_le_bytes(input[0..4].try_into().unwrap()) as usize;
    let source_count = u32::from_le_bytes(input[4..8].try_into().unwrap()) as usize;
    let count = manual_count
        .checked_add(source_count)
        .ok_or("too many kerning pairs")?;
    let length = HEADER_SIZE
        .checked_add(
            count
                .checked_mul(RECORD_SIZE)
                .ok_or("too many kerning pairs")?,
        )
        .ok_or("too many kerning pairs")?;
    if input.len() != length || output.len() != 4 + count * RECORD_SIZE {
        return Err("invalid kerning buffer lengths");
    }
    let records: Vec<_> = input[HEADER_SIZE..]
        .chunks_exact(RECORD_SIZE)
        .map(record)
        .collect::<Result<_, _>>()?;
    let mut pairs = BTreeMap::<(u32, u32), f64>::new();
    for &(first, target, amount) in &records[..manual_count] {
        if amount != 0.0 {
            pairs.insert((first, target), round_hundredth(amount));
        }
    }
    for &(first, target, raw_amount) in &records[manual_count..] {
        let amount = round_hundredth(raw_amount);
        if amount == 0.0 {
            continue;
        }
        let total = round_hundredth(pairs.get(&(first, target)).copied().unwrap_or(0.0) + amount);
        if total == 0.0 {
            pairs.remove(&(first, target));
        } else {
            pairs.insert((first, target), total);
        }
    }
    let result_count = u32::try_from(pairs.len()).map_err(|_| "too many kerning results")?;
    output[..4].copy_from_slice(&result_count.to_le_bytes());
    for (index, ((first, target), amount)) in pairs.into_iter().enumerate() {
        let offset = 4 + index * RECORD_SIZE;
        output[offset..offset + 4].copy_from_slice(&first.to_le_bytes());
        output[offset + 4..offset + 8].copy_from_slice(&target.to_le_bytes());
        output[offset + 8..offset + 16].copy_from_slice(&amount.to_le_bytes());
    }
    Ok(())
}

/// MKRN stores the sorted, combined base-size pairs without MBF1 quantization.
pub fn validate_directory(input: &[u8], base: u32) -> Result<(), &'static str> {
    if input.len() < 12
        || &input[..4] != b"MKRN"
        || crate::read_u16(input, 4)? != 1
        || base == 0
        || u32::from(crate::read_u16(input, 6)?) != base
    {
        return Err("invalid kerning header");
    }
    let count = crate::read_u32(input, 8)?;
    if count > 1_000_000 || input.len() != 12 + count * RECORD_SIZE {
        return Err("invalid kerning length");
    }
    let mut previous = None;
    for item in input[12..].as_chunks::<RECORD_SIZE>().0 {
        let (first, target, _) = record(item)?;
        if char::from_u32(first).is_none()
            || char::from_u32(target).is_none()
            || previous.is_some_and(|pair| pair >= (first, target))
        {
            return Err("invalid kerning pair order");
        }
        previous = Some((first, target));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(manual: &[(u32, u32, f64)], source: &[(u32, u32, f64)]) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(&(manual.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&(source.len() as u32).to_le_bytes());
        for &(first, target, amount) in manual.iter().chain(source) {
            bytes.extend_from_slice(&first.to_le_bytes());
            bytes.extend_from_slice(&target.to_le_bytes());
            bytes.extend_from_slice(&amount.to_le_bytes());
        }
        bytes
    }

    #[test]
    fn checks_persisted_pairs() {
        let mut bytes = b"MKRN\x01\0\x10\0\x02\0\0\0".to_vec();
        bytes.extend(&input(&[(65, 86, -0.75), (86, 65, 0.125)], &[])[8..]);
        assert!(validate_directory(&bytes, 16).is_ok());
        assert!(validate_directory(&bytes, 8).is_err());
        assert!(validate_directory(&bytes[..43], 16).is_err());
        for (at, n) in [
            (4, 2u32),
            (8, u32::MAX),
            (12, 0xd800),
            (28, 64),
            (40, 0x7ff00000),
        ] {
            let mut bad = bytes.clone();
            bad[at..at + 4].copy_from_slice(&n.to_le_bytes());
            assert!(validate_directory(&bad, 16).is_err());
        }
    }

    #[test]
    fn merges_manual_and_source_pairs_with_hundredth_rounding() {
        let bytes = input(
            &[(65, 86, -0.1234)],
            &[(65, 86, 0.054), (65, 86, 0.045), (1041, 65, 2.0)],
        );
        let mut output = vec![0; 4 + 4 * RECORD_SIZE];
        combine(&bytes, &mut output).unwrap();
        assert_eq!(u32::from_le_bytes(output[0..4].try_into().unwrap()), 2);
        assert_eq!(record(&output[4..20]).unwrap(), (65, 86, -0.02));
        assert_eq!(record(&output[20..36]).unwrap(), (1041, 65, 2.0));
    }

    #[test]
    fn rejects_bad_counts_and_nonfinite_amounts() {
        let mut bytes = input(&[(65, 86, 1.0)], &[]);
        assert!(combine(&bytes, &mut [0; 4]).is_err());
        bytes[16..24].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(combine(&bytes, &mut [0; 20]).is_err());
    }
}
