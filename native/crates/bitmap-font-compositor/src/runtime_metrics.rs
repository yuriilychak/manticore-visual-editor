const INPUT_SIZE: usize = 104;
const OUTPUT_SIZE: usize = 24;

fn number(input: &[u8], offset: usize) -> Result<f64, &'static str> {
    let value = f64::from_le_bytes(input[offset..offset + 8].try_into().unwrap());
    if !value.is_finite() {
        return Err("nonfinite runtime metric");
    }
    Ok(value)
}

/// Each record holds two pairs (glyph trim / fill trim or target size / display size),
/// image padding, kind and reserved bytes. Replace the first pair with the draw or crop origin.
pub fn raster_origins(records: &mut [u8], baked: bool) -> Result<(), &'static str> {
    const STRIDE: usize = 48;
    let (chunks, remainder) = records.as_chunks_mut::<STRIDE>();
    if !remainder.is_empty() {
        return Err("partial glyph origin record");
    }
    for record in chunks {
        let padding = number(record, 32)?;
        if record[41..].iter().any(|&v| v != 0) {
            return Err("invalid origin flags");
        }
        for axis in [0, 8] {
            let target = number(record, axis)?;
            let source = number(record, axis + 16)?;
            let origin = match record[40] {
                0 if padding == 0.0 => target - source,
                1 if [target, source]
                    .iter()
                    .all(|v| (1.0..=4096.0).contains(v) && v.fract() == 0.0)
                    && padding >= 0.0
                    && padding.fract() == 0.0
                    && padding * 2.0 < source =>
                {
                    padding + ((target - source) / 2.0 + 0.5).floor()
                }
                _ => return Err("invalid glyph origin inputs"),
            };
            let value = if baked { -origin } else { origin };
            if !(-32768.0..=32767.0).contains(&value) || (baked && value.fract() != 0.0) {
                return Err("invalid glyph origin");
            }
            record[axis..axis + 8].copy_from_slice(&value.to_le_bytes());
        }
    }
    Ok(())
}

#[test]
fn raster_origin_validation() {
    let mut record = [0u8; 48];
    assert!(raster_origins(&mut record[..47], false).is_err());
    record[0..8].copy_from_slice(&(-0.5f64).to_le_bytes());
    assert!(raster_origins(&mut record, true).is_err());
    assert!(raster_origins(&mut record, false).is_ok());
    record[40] = 1;
    assert!(raster_origins(&mut record, false).is_err());
    record[40] = 2;
    assert!(raster_origins(&mut record, false).is_err());
}

fn round_hundredth(value: f64) -> f64 {
    ((value * 100.0) + 0.5).floor() / 100.0
}

/// In-place mip values. The first word is line height, followed by six words per
/// image (size, trims, source scale and padding) and then hundredth-pixel metrics.
pub fn scale_mip(
    input: &mut [u8],
    base: f64,
    size: f64,
    images: usize,
) -> Result<(), &'static str> {
    if ![base, size]
        .iter()
        .all(|v| (1.0..=255.0).contains(v) && v.fract() == 0.0)
        || images > 65535
        || input.len() < 8 + images * 48
        || !input.len().is_multiple_of(8)
    {
        return Err("invalid mip metric request");
    }
    let scale = size / base;
    let line_height = (number(input, 0)? * scale + 0.5).floor().max(1.0);
    if !line_height.is_finite() {
        return Err("invalid mip line height");
    }
    input[..8].copy_from_slice(&line_height.to_le_bytes());
    let (records, metrics) = input[8..].split_at_mut(images * 48);
    for image in records.as_chunks_mut::<48>().0 {
        let factor = number(image, 32)?;
        let padding = number(image, 40)?;
        // -1 denotes an absent source. Its dimensions and trims come from the base level.
        if !(0.0..=4096.0).contains(&factor)
            || !(-1.0..=4096.0).contains(&padding)
            || padding.fract() != 0.0
        {
            return Err("invalid mip image scale or padding");
        }
        for axis in [0, 8] {
            let dimension = number(image, axis)?;
            let trim = number(image, axis + 16)?;
            let (dimension, trim) = if padding < 0.0 {
                (
                    (dimension * scale + 0.5).floor(),
                    round_hundredth(trim * scale),
                )
            } else {
                (dimension, (trim * factor * scale + 0.5).floor() + padding)
            };
            if !(0.0..=4096.0).contains(&dimension) || dimension.fract() != 0.0 || !trim.is_finite()
            {
                return Err("invalid mip image geometry");
            }
            image[axis..axis + 8].copy_from_slice(&dimension.to_le_bytes());
            image[axis + 16..axis + 24].copy_from_slice(&trim.to_le_bytes());
        }
    }
    for field in metrics.as_chunks_mut::<8>().0 {
        let value = round_hundredth(number(field, 0)? * scale);
        if !value.is_finite() {
            return Err("invalid scaled metric");
        }
        field.copy_from_slice(&value.to_le_bytes());
    }
    Ok(())
}

#[test]
fn mip_values_round_negative_ties_and_reject_invalid_records() {
    let mut data: Vec<u8> = [1.0f64, 8.0, 7.0, -3.0, 2.0, 1.0, 2.0, -0.25]
        .into_iter()
        .flat_map(f64::to_le_bytes)
        .collect();
    assert!(scale_mip(&mut data, 0.0, 8.0, 1).is_err());
    assert!(scale_mip(&mut data, 16.0, 8.0, 2).is_err());
    scale_mip(&mut data, 16.0, 8.0, 1).unwrap();
    assert_eq!(number(&data, 0), Ok(1.0));
    assert_eq!(number(&data, 24), Ok(1.0));
    assert_eq!(number(&data, 32), Ok(3.0));
    assert_eq!(number(&data, 56), Ok(-0.12));
}

/// Calculate one export record per fixed 104-byte input. Font parsing stays with the caller.
pub fn calculate(input: &[u8], output: &mut [u8]) -> Result<(), &'static str> {
    if input.len() % INPUT_SIZE != 0 || output.len() != input.len() / INPUT_SIZE * OUTPUT_SIZE {
        return Err("invalid runtime metric buffer lengths");
    }
    for (source, target) in input
        .chunks_exact(INPUT_SIZE)
        .zip(output.chunks_exact_mut(OUTPUT_SIZE))
    {
        let mut values = [0.0; 12];
        for (index, value) in values.iter_mut().enumerate() {
            *value = number(source, index * 8)?;
        }
        if values[0] < 0.0 || values[1] < 0.0 {
            return Err("negative glyph dimensions");
        }
        let is_image = match source[96] {
            0 => false,
            1 => true,
            _ => return Err("invalid glyph kind"),
        };
        if source[97..].iter().any(|byte| *byte != 0) {
            return Err("nonzero runtime metric reserved bytes");
        }
        let visible = values[0] > 0.0 && values[1] > 0.0;
        let base_advance = if is_image && values[0] > 0.0 {
            values[2].max(values[6] - values[3] + values[0])
        } else {
            values[2]
        };
        let metrics = [
            round_hundredth(base_advance + values[9] + values[5]),
            round_hundredth(values[10] + values[6] - if visible { values[3] } else { 0.0 }),
            round_hundredth(
                values[11] + values[7] - if visible { values[4] } else { 0.0 } + values[8],
            ),
        ];
        for (index, value) in metrics.iter().enumerate() {
            if !value.is_finite() {
                return Err("runtime metric overflow");
            }
            target[index * 8..index * 8 + 8].copy_from_slice(&value.to_le_bytes());
        }
    }
    Ok(())
}

/// MMET v1 carries the exact three values emitted by calculate, keyed by size and scalar.
pub fn validate_directory(input: &[u8]) -> Result<(), &'static str> {
    if input.len() < 12 || &input[..4] != b"MMET" || crate::read_u16(input, 4)? != 1 {
        return Err("invalid metrics header");
    }
    let levels = usize::from(crate::read_u16(input, 6)?);
    let count = crate::read_u32(input, 8)?;
    const STRIDE: usize = 4 + OUTPUT_SIZE;
    let size = count
        .checked_mul(STRIDE)
        .and_then(|v| v.checked_add(4))
        .ok_or("invalid metrics count")?;
    if !(1..=64).contains(&levels) || size.checked_mul(levels) != Some(input.len() - 12) {
        return Err("invalid metrics length");
    }
    let mut previous = 0;
    let mut ids = std::collections::BTreeSet::new();
    for (level, data) in input[12..].chunks_exact(size).enumerate() {
        let font_size = crate::read_u16(data, 0)?;
        if font_size <= previous || crate::read_u16(data, 2)? != 0 {
            return Err("invalid metric level");
        }
        previous = font_size;
        for (index, entry) in data[4..].as_chunks::<STRIDE>().0.iter().enumerate() {
            let id = crate::read_u32(entry, 0)?;
            if char::from_u32(id as u32).is_none()
                || (level == 0 && !ids.insert(id))
                || (level > 0 && crate::read_u32(input, 16 + index * STRIDE)? != id)
            {
                return Err("invalid metric glyph");
            }
            for offset in [4, 12, 20] {
                number(entry, offset)?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(values: [f64; 12], is_image: bool) -> [u8; INPUT_SIZE] {
        let mut input = [0; INPUT_SIZE];
        for (index, value) in values.iter().enumerate() {
            input[index * 8..index * 8 + 8].copy_from_slice(&value.to_le_bytes());
        }
        input[96] = u8::from(is_image);
        input
    }

    fn result(output: &[u8], index: usize) -> f64 {
        f64::from_le_bytes(output[index * 8..index * 8 + 8].try_into().unwrap())
    }

    #[test]
    fn validates_shared_metrics() {
        let mut data = b"MMET\x01\0\x02\0\x01\0\0\0".to_vec();
        for size in [8, 16] {
            data.extend([size, 0, 0, 0, 65, 0, 0, 0]);
            for n in [5.25f64, -2.5, 0.0] {
                data.extend(n.to_le_bytes());
            }
        }
        assert!(validate_directory(&data).is_ok());
        for len in 0..data.len() {
            assert!(validate_directory(&data[..len]).is_err());
        }
        for (at, n) in [
            (4, 2u32),
            (8, u32::MAX),
            (12, 0),
            (44, 7),
            (48, 86),
            (72, 0x7ff00000),
        ] {
            let mut bad = data.clone();
            bad[at..at + 4].copy_from_slice(&n.to_le_bytes());
            assert!(validate_directory(&bad).is_err());
        }
    }

    #[test]
    fn matches_text_image_and_empty_metrics() {
        let text = record(
            [
                5.0, 6.0, 7.234, 0.0, 0.0, 0.111, 0.111, -0.111, 0.0, 0.111, 0.111, -0.111,
            ],
            false,
        );
        let image = record(
            [
                10.0, 10.0, 20.0, -5.0, 0.0, 0.0, 8.0, 0.0, 0.0, 0.0, 0.0, 0.0,
            ],
            true,
        );
        let empty = record(
            [0.0, 0.0, 4.0, 20.0, 30.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
            false,
        );
        let input = [text.as_slice(), image.as_slice(), empty.as_slice()].concat();
        let mut output = [0; OUTPUT_SIZE * 3];
        calculate(&input, &mut output).unwrap();
        assert_eq!(
            [result(&output, 0), result(&output, 1), result(&output, 2)],
            [7.46, 0.22, -0.22]
        );
        assert_eq!(
            [result(&output[24..], 0), result(&output[24..], 1)],
            [23.0, 13.0]
        );
        assert_eq!(
            [result(&output[48..], 0), result(&output[48..], 1)],
            [4.0, 0.0]
        );
    }

    #[test]
    fn rejects_malformed_values() {
        let mut input = record([0.0; 12], false);
        let mut output = [0; OUTPUT_SIZE];
        input[96] = 2;
        assert!(calculate(&input, &mut output).is_err());
        input[96] = 0;
        input[0..8].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(calculate(&input, &mut output).is_err());
        assert!(calculate(&input[..103], &mut output).is_err());
    }
}
