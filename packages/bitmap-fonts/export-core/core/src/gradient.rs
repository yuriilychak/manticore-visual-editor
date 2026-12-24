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
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        let start = if (kind == 0 && radians.is_finite()) || index == base {
            use crate::simd::{load, rounded, store, white_mask};
            use core::arch::wasm32::*;
            let row = y * width * 4;
            let dy = (y as f32 + 0.5 - center_y) * direction_y;
            for block in 0..width / 4 {
                let x = block * 4;
                let at = row + x * 4;
                let input = load(&pixels[at..]);
                let mut alpha = u32x4_shr(input, 24);
                if index != base {
                    let dx = f32x4_sub(
                        f32x4_add(f32x4_splat(x as f32), f32x4(0.5, 1.5, 2.5, 3.5)),
                        f32x4_splat(center_x),
                    );
                    let dot = f32x4_add(f32x4_mul(dx, f32x4_splat(direction_x)), f32x4_splat(dy));
                    let position =
                        f32x4_add(f32x4_div(dot, f32x4_splat(2. * radius)), f32x4_splat(0.5));
                    let factor = linear_factor(offsets, index, base, position);
                    alpha = rounded(f32x4_mul(f32x4_convert_i32x4(alpha), factor));
                }
                store(&mut output[at..], white_mask(input, alpha));
            }
            width / 4 * 4
        } else {
            0
        };
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        let start = 0;
        for x in start..width {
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

// Each non-base mask changes on just one interval. Clamping its local
// fraction handles positions outside [0,1] as well as the constant regions.
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
fn linear_factor(
    offsets: &[f32],
    index: usize,
    base: usize,
    position: core::arch::wasm32::v128,
) -> core::arch::wasm32::v128 {
    use core::arch::wasm32::*;
    let left = if index < base { index } else { index - 1 };
    let start = f32x4_splat(offsets[left]);
    let span = offsets[left + 1] - offsets[left];
    let one = f32x4_splat(1.);
    let fraction = if span == 0. {
        v128_and(f32x4_ge(position, start), one)
    } else {
        let t = f32x4_div(f32x4_sub(position, start), f32x4_splat(span));
        f32x4_min(one, f32x4_max(f32x4_splat(0.), t))
    };
    if index < base {
        f32x4_sub(one, fraction)
    } else {
        fraction
    }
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
