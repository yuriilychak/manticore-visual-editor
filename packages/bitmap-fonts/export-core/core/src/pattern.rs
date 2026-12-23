//! Apply a decoded image pattern to an untinted glyph mask.

fn sample_coordinate(value: isize, length: usize, repeat: bool) -> Option<usize> {
    if repeat {
        Some(value.rem_euclid(length as isize) as usize)
    } else if value < 0 || value >= length as isize {
        None
    } else {
        Some(value as usize)
    }
}

pub fn fill(
    mask: &[u8],
    width: usize,
    height: usize,
    pattern: &[u8],
    pattern_width: usize,
    pattern_height: usize,
    scale: f32,
    repetition: u32,
) -> Option<Vec<u8>> {
    if (width == 0) != (height == 0)
        || width > 4096
        || height > 4096
        || pattern_width == 0
        || pattern_height == 0
        || pattern_width > 4096
        || pattern_height > 4096
        || mask.len() != width.checked_mul(height)?.checked_mul(4)?
        || pattern.len() != pattern_width.checked_mul(pattern_height)?.checked_mul(4)?
        || !scale.is_finite()
        || scale <= 0.0
        || scale > 4096.0
        || repetition > 3
    {
        return None;
    }
    let repeat_x = repetition == 0 || repetition == 1;
    let repeat_y = repetition == 0 || repetition == 2;
    let mut output = vec![0u8; mask.len()];
    for y in 0..height {
        for x in 0..width {
            let index = (y * width + x) * 4;
            if mask[index + 3] == 0 {
                continue;
            }
            let px = (x as f32 + 0.5) / scale - 0.5;
            let py = (y as f32 + 0.5) / scale - 0.5;
            let x0 = px.floor() as isize;
            let y0 = py.floor() as isize;
            let fx = px - px.floor();
            let fy = py - py.floor();
            let mut premultiplied = [0.0f32; 4];
            for (dy, weight_y) in [(0, 1.0 - fy), (1, fy)] {
                let Some(sy) = sample_coordinate(y0 + dy, pattern_height, repeat_y) else {
                    continue;
                };
                for (dx, weight_x) in [(0, 1.0 - fx), (1, fx)] {
                    let Some(sx) = sample_coordinate(x0 + dx, pattern_width, repeat_x) else {
                        continue;
                    };
                    let source = (sy * pattern_width + sx) * 4;
                    let weight = weight_x * weight_y;
                    let alpha = pattern[source + 3] as f32 * weight;
                    premultiplied[3] += alpha;
                    for channel in 0..3 {
                        premultiplied[channel] += pattern[source + channel] as f32 * alpha;
                    }
                }
            }
            let alpha = premultiplied[3];
            if alpha > 0.0 {
                for channel in 0..3 {
                    output[index + channel] =
                        (premultiplied[channel] / alpha).round().clamp(0.0, 255.0) as u8;
                }
                output[index + 3] = (alpha * mask[index + 3] as f32 / 255.0)
                    .round()
                    .clamp(0.0, 255.0) as u8;
            }
        }
    }
    Some(output)
}

#[cfg(test)]
mod tests {
    use super::fill;

    #[test]
    fn repeats_pattern_and_multiplies_mask_alpha() {
        let mask = vec![255u8; 3 * 4];
        let pattern = [255, 0, 0, 255, 0, 0, 255, 128];
        let output = fill(&mask, 3, 1, &pattern, 2, 1, 1.0, 0).unwrap();
        assert_eq!(&output[..4], &[255, 0, 0, 255]);
        assert_eq!(&output[4..8], &[0, 0, 255, 128]);
        assert_eq!(&output[8..12], &[255, 0, 0, 255]);
    }

    #[test]
    fn no_repeat_leaves_pixels_outside_tile_transparent() {
        let output = fill(&[255; 8], 2, 1, &[1, 2, 3, 255], 1, 1, 1.0, 3).unwrap();
        assert_eq!(&output[..4], &[1, 2, 3, 255]);
        assert_eq!(&output[4..], &[0, 0, 0, 0]);
    }

    #[test]
    fn multiplies_partial_glyph_and_pattern_alpha() {
        let output = fill(&[0, 0, 0, 128], 1, 1, &[20, 40, 60, 128], 1, 1, 1.0, 0).unwrap();
        assert_eq!(output, [20, 40, 60, 64]);
    }

    #[test]
    fn rejects_bad_scale_and_dimensions() {
        assert!(fill(&[0; 4], 1, 1, &[0; 4], 1, 1, 0.0, 0).is_none());
        assert!(fill(&[0; 3], 1, 1, &[0; 4], 1, 1, 1.0, 0).is_none());
    }
}
