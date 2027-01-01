//! Layout in display pixels. The caller supplies runtime metrics and the selected mip's quads.
fn value(bytes: &[u8], offset: usize) -> Result<f64, &'static str> {
    let n = f64::from_le_bytes(bytes[offset..offset + 8].try_into().unwrap());
    n.is_finite().then_some(n).ok_or("invalid preview number")
}

fn write(bytes: &mut [u8], values: [f64; 4]) -> Result<(), &'static str> {
    for (chunk, n) in bytes.chunks_exact_mut(8).zip(values) {
        if !n.is_finite() {
            return Err("preview overflow");
        }
        chunk.copy_from_slice(&n.to_le_bytes());
    }
    Ok(())
}

pub fn layout(input: &[u8], output: &mut [u8]) -> Result<(), &'static str> {
    if input.len() < 40 || !matches!(&input[..4], b"PLY1" | b"PLY2") {
        return Err("invalid preview header");
    }
    let lines = u32::from_le_bytes(input[4..8].try_into().unwrap());
    let scale = value(input, 8)?;
    let line_height = value(input, 16)?;
    let empty_height = value(input, 24)?;
    let count = u32::from_le_bytes(input[32..36].try_into().unwrap()) as usize;
    let pair_ratio = if &input[..4] == b"PLY2" {
        let base = crate::read_u16(input, 36)?;
        let level = crate::read_u16(input, 38)?;
        if base == 0 || level == 0 {
            return Err("invalid kerning scale");
        }
        Some(f64::from(level) / f64::from(base))
    } else {
        None
    };
    if lines == 0
        || scale <= 0.0
        || line_height <= 0.0
        || empty_height < 0.0
        || count > 1_000_000
        || (pair_ratio.is_none() && input[36..40] != [0; 4])
        || input.len() != 40 + count * 56
        || output.len() != 32 + count * 32
    {
        return Err("invalid preview dimensions");
    }
    let (mut left, mut top, mut right, mut bottom) = (0f64, 0f64, 0f64, lines as f64 * line_height);
    let mut pen = 0.0;
    let mut previous = 0;
    for (record, target) in input[40..]
        .chunks_exact(56)
        .zip(output[32..].chunks_exact_mut(32))
    {
        let line = u32::from_le_bytes(record[..4].try_into().unwrap());
        if line < previous || line >= lines || record[4..8] != [0; 4] {
            return Err("invalid preview line");
        }
        if line != previous {
            pen = 0.0;
            previous = line;
        }
        let advance = value(record, 8)? * scale;
        let x = pen + value(record, 16)? * scale;
        let y = line as f64 * line_height + value(record, 24)? * scale;
        let width = value(record, 32)?;
        let height = value(record, 40)?;
        if width < 0.0 || height < 0.0 {
            return Err("invalid preview quad");
        }
        let (w, h) = if width == 0.0 || height == 0.0 {
            (advance.max(0.0), empty_height)
        } else {
            (width * scale, height * scale)
        };
        write(target, [x, y, w, h])?;
        let pair = value(record, 48)?;
        // MBF1 stores one pair list in base-size tenths with ties rounded up.
        let spacing = match pair_ratio {
            Some(ratio) => (pair * 10.0 + 0.5).floor() / 10.0 * ratio,
            None => pair,
        };
        pen += advance + spacing * scale;
        left = left.min(x);
        top = top.min(y);
        right = right.max(x + w);
        bottom = bottom.max(y + h);
    }
    write(
        &mut output[..32],
        [left, top, right - left, bottom - top + 2.0],
    )
}

#[test]
fn positions_scaled_pairs_across_empty_lines() {
    let mut request = vec![0; 40 + 3 * 56];
    request[..4].copy_from_slice(b"PLY1");
    request[4] = 3;
    request[32] = 3;
    for (i, n) in [0.5f64, 12.0, 10.0].iter().enumerate() {
        request[8 + i * 8..16 + i * 8].copy_from_slice(&n.to_le_bytes());
    }
    for (i, record) in request[40..].chunks_exact_mut(56).enumerate() {
        if i == 2 {
            record[0] = 2;
        }
        for (chunk, n) in record[8..]
            .chunks_exact_mut(8)
            .zip([8f64, -1.0, 2.0, 4.0, 6.0, -0.25])
        {
            chunk.copy_from_slice(&n.to_le_bytes());
        }
    }
    let mut output = [0; 128];
    layout(&request, &mut output).unwrap();
    assert_eq!(value(&output, 0).unwrap(), -0.5);
    assert_eq!(value(&output, 64).unwrap(), 3.375);
    assert_eq!(value(&output, 96).unwrap(), -0.5);
    assert_eq!(value(&output, 104).unwrap(), 25.0);
    request[3] = b'2';
    assert!(layout(&request, &mut output).is_err());
    request[36] = 16;
    request[38] = 8;
    layout(&request, &mut output).unwrap();
    assert_eq!(value(&output, 64).unwrap(), 3.45);
    request[40] = 3;
    assert!(layout(&request, &mut output).is_err());
    assert!(layout(&request[..48], &mut output).is_err());
}
