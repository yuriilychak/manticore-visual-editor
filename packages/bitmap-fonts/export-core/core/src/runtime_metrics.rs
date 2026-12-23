const INPUT_SIZE: usize = 104;
const OUTPUT_SIZE: usize = 24;

fn number(input: &[u8], offset: usize) -> Result<f64, &'static str> {
    let value = f64::from_le_bytes(input[offset..offset + 8].try_into().unwrap());
    if !value.is_finite() {
        return Err("nonfinite runtime metric");
    }
    Ok(value)
}

fn round_hundredth(value: f64) -> f64 {
    ((value * 100.0) + 0.5).floor() / 100.0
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
