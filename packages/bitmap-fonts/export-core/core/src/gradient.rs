use std::f32::consts::PI;

pub const MAX_STOPS: usize = 256;

/// Produce one white RGBA mask for a composite gradient stop.
pub fn gradient_rgba(
    pixels: &[u8],
    width: usize,
    height: usize,
    kind: u32,
    angle: f32,
    offsets: &[f32],
    index: usize,
) -> Option<Vec<u8>> {
    if width == 0
        || height == 0
        || width > 4096
        || height > 4096
        || pixels.len() != width.checked_mul(height)?.checked_mul(4)?
        || kind > 1
        || !angle.is_finite()
        || !(1..=MAX_STOPS).contains(&offsets.len())
        || index >= offsets.len()
        || offsets
            .iter()
            .any(|offset| !offset.is_finite() || !(0.0..=1.0).contains(offset))
        || offsets.windows(2).any(|pair| pair[0] > pair[1])
    {
        return None;
    }
    let base = (offsets.len() - 1) / 2;
    let radius = width.max(height) as f32 / 2.0;
    let center_x = width as f32 / 2.0;
    let center_y = height as f32 / 2.0;
    let radians = angle * PI / 180.0;
    let (direction_y, direction_x) = radians.sin_cos();
    let mut output = vec![0u8; pixels.len()];
    for y in 0..height {
        for x in 0..width {
            let source_alpha = pixels[(y * width + x) * 4 + 3];
            if source_alpha == 0 {
                continue;
            }
            let delta_x = x as f32 + 0.5 - center_x;
            let delta_y = y as f32 + 0.5 - center_y;
            let position = if kind == 0 {
                (delta_x * direction_x + delta_y * direction_y) / (2.0 * radius) + 0.5
            } else {
                delta_x.hypot(delta_y) / radius
            }
            .clamp(0.0, 1.0);
            let factor = if index == base {
                1.0
            } else {
                ramp(offsets, index, base, position)
            };
            let offset = (y * width + x) * 4;
            output[offset..offset + 3].fill(255);
            output[offset + 3] = (source_alpha as f32 * factor).round() as u8;
        }
    }
    Some(output)
}

fn ramp(offsets: &[f32], index: usize, base: usize, position: f32) -> f32 {
    let value = |stop: usize| -> f32 {
        if (index > base && stop >= index) || (index < base && stop <= index) {
            1.0
        } else {
            0.0
        }
    };
    // At a hard edge the last stop at this position takes effect.
    if position < offsets[0] {
        return value(0);
    }
    for stop in 1..offsets.len() {
        if position < offsets[stop] {
            let span = offsets[stop] - offsets[stop - 1];
            return value(stop - 1)
                + (value(stop) - value(stop - 1)) * (position - offsets[stop - 1]) / span;
        }
    }
    value(offsets.len() - 1)
}

#[cfg(test)]
mod tests {
    use super::gradient_rgba;

    #[test]
    fn middle_level_is_full_and_outer_levels_have_opposite_ramps() {
        let source = vec![255u8; 16 * 4 * 4];
        let offsets = [0.0, 0.5, 1.0];
        let left = gradient_rgba(&source, 16, 4, 0, 0.0, &offsets, 0).unwrap();
        let middle = gradient_rgba(&source, 16, 4, 0, 0.0, &offsets, 1).unwrap();
        let right = gradient_rgba(&source, 16, 4, 0, 0.0, &offsets, 2).unwrap();
        let alpha = |pixels: &[u8], x: usize| pixels[(2 * 16 + x) * 4 + 3];
        assert_eq!(alpha(&middle, 1), 255);
        assert_eq!(alpha(&middle, 14), 255);
        assert!(alpha(&left, 1) > alpha(&left, 14));
        assert!(alpha(&right, 14) > alpha(&right, 1));
    }

    #[test]
    fn radial_level_fades_from_center() {
        let source = vec![255u8; 9 * 9 * 4];
        let result = gradient_rgba(&source, 9, 9, 1, 0.0, &[0.0, 1.0], 1).unwrap();
        assert!(result[(4 * 9 + 4) * 4 + 3] < result[(0 * 9 + 4) * 4 + 3]);
    }

    #[test]
    fn rejects_unsorted_stops() {
        assert!(gradient_rgba(&[0, 0, 0, 255], 1, 1, 0, 0.0, &[0.8, 0.2], 0).is_none());
    }

    #[test]
    fn single_stop_is_a_full_mask() {
        let result = gradient_rgba(&[20, 40, 60, 128], 1, 1, 0, 0.0, &[0.5], 0).unwrap();
        assert_eq!(result, [255, 255, 255, 128]);
    }
}
