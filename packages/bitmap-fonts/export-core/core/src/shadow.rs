// Accumulate in source order. Adjacent outputs are independent, even when
// successive kernel windows overlap.
fn add_scaled(dst: &mut [f32], src: &[f32], scale: f32) {
    debug_assert_eq!(dst.len(), src.len());
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    let (dst, src) = {
        use core::arch::wasm32::*;
        let (blocks, tail) = dst.as_chunks_mut::<4>();
        let (inputs, rest) = src.as_chunks::<4>();
        for (out, input) in blocks.iter_mut().zip(inputs) {
            // SAFETY: both arrays contain four f32s. WASM loads and stores permit unaligned addresses.
            unsafe {
                let a = v128_load(input.as_ptr().cast());
                let b = v128_load(out.as_ptr().cast());
                v128_store(
                    out.as_mut_ptr().cast(),
                    f32x4_add(b, f32x4_mul(a, f32x4_splat(scale))),
                );
            }
        }
        (tail, rest)
    };
    for (out, value) in dst.iter_mut().zip(src) {
        *out += value * scale;
    }
}

/// Blur the source alpha with a separable Gaussian kernel. The output has
/// ceil(3 * blur) transparent pixels of padding on each side.
pub fn blur_rgba(pixels: &[u8], width: usize, height: usize, blur: f32) -> Option<Vec<u8>> {
    if width == 0
        || height == 0
        || width > 4096
        || height > 4096
        || pixels.len() != width.checked_mul(height)?.checked_mul(4)?
        || !blur.is_finite()
        || !(0.0..=1024.0).contains(&blur)
    {
        return None;
    }
    let padding = (blur * 3.0).ceil() as usize;
    let output_width = width.checked_add(padding.checked_mul(2)?)?;
    let output_height = height.checked_add(padding.checked_mul(2)?)?;
    if output_width > 4096 || output_height > 4096 {
        return None;
    }
    let mut output = vec![0u8; output_width.checked_mul(output_height)?.checked_mul(4)?];
    if blur == 0.0 {
        for y in 0..height {
            for x in 0..width {
                output[((y + padding) * output_width + x + padding) * 4 + 3] =
                    pixels[(y * width + x) * 4 + 3];
            }
        }
        return Some(output);
    }

    let weights: Vec<f32> = (0..=padding)
        .map(|distance| (-(distance as f32).powi(2) / (2.0 * blur * blur)).exp())
        .collect();
    let total = weights[0] + 2.0 * weights[1..].iter().sum::<f32>();
    let weights: Vec<f32> = weights.into_iter().map(|weight| weight / total).collect();
    let kernel: Vec<_> = weights[1..].iter().rev().chain(&weights).copied().collect();
    let mut horizontal = vec![0.0f32; output_width * height];
    for (row, source) in horizontal
        .chunks_exact_mut(output_width)
        .zip(pixels.chunks_exact(width * 4))
    {
        for (x, pixel) in source.chunks_exact(4).enumerate() {
            if pixel[3] != 0 {
                add_scaled(&mut row[x..x + kernel.len()], &kernel, pixel[3] as f32);
            }
        }
    }
    let mut blurred = vec![0.0f32; output_width * output_height];
    for (y, row) in horizontal.chunks_exact(output_width).enumerate() {
        if row.iter().all(|&alpha| alpha == 0.) {
            continue;
        }
        for (target, &weight) in blurred[y * output_width..]
            .chunks_exact_mut(output_width)
            .zip(&kernel)
        {
            add_scaled(target, row, weight);
        }
    }
    for (index, alpha) in blurred.into_iter().enumerate() {
        output[index * 4 + 3] = alpha.round().min(255.0) as u8;
    }
    Some(output)
}

/// Composite atlases store untinted white masks for runtime tinting.
pub fn blur_white_rgba(pixels: &[u8], width: usize, height: usize, blur: f32) -> Option<Vec<u8>> {
    let mut output = blur_rgba(pixels, width, height, blur)?;
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    let tail = {
        use crate::simd::{load, store, white_mask};
        let (blocks, tail) = output.as_chunks_mut::<16>();
        for block in blocks {
            let input = load(block);
            store(
                block,
                white_mask(input, core::arch::wasm32::u32x4_shr(input, 24)),
            );
        }
        tail
    };
    #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
    let tail = &mut output;
    for pixel in tail.chunks_exact_mut(4) {
        if pixel[3] > 0 {
            pixel[..3].fill(255);
        }
    }
    Some(output)
}

/// Blurs the inverse alpha outside a glyph, offsets it, then clips it to the glyph.
/// Sample a translated alpha mask inside its rounded Canvas draw rectangle.
/// Clamp edge texels instead of adding a transparent border to unblurred masks.
pub(crate) fn sample_alpha(
    pixels: &[u8],
    width: usize,
    height: usize,
    x: usize,
    y: usize,
    shift: (f32, f32),
) -> u8 {
    if shift == (0.0, 0.0) {
        return pixels[(y * width + x) * 4 + 3];
    }
    let sx = (x as f32 + shift.0).clamp(0.0, (width - 1) as f32);
    let sy = (y as f32 + shift.1).clamp(0.0, (height - 1) as f32);
    let (x0, y0) = (sx as usize, sy as usize);
    let x1 = (x0 + 1).min(width - 1);
    let alpha = |x: usize, y: usize| pixels[(y * width + x) * 4 + 3] as f32;
    let row = |y| alpha(x0, y) * (1.0 - sx.fract()) + alpha(x1, y) * sx.fract();
    (row(y0) * (1.0 - sy.fract()) + row((y0 + 1).min(height - 1)) * sy.fract()).round() as u8
}

/// Returns an untinted white inner-shadow mask in the original raster bounds.
pub fn inner_shadow_rgba(
    pixels: &[u8],
    width: usize,
    height: usize,
    blur: f32,
    offset_x: f32,
    offset_y: f32,
) -> Option<Vec<u8>> {
    if width == 0
        || height == 0
        || width > 4096
        || height > 4096
        || pixels.len() != width.checked_mul(height)?.checked_mul(4)?
        || !blur.is_finite()
        || !(0.0..=1024.0).contains(&blur)
        || !offset_x.is_finite()
        || !(-2048.0..=2048.0).contains(&offset_x)
        || !offset_y.is_finite()
        || !(-2048.0..=2048.0).contains(&offset_y)
    {
        return None;
    }
    let pad = (blur * 3.0 + offset_x.abs().max(offset_y.abs()) + 1.0).ceil() as usize;
    let inverse_width = width.checked_add(pad.checked_mul(2)?)?;
    let inverse_height = height.checked_add(pad.checked_mul(2)?)?;
    let radius = (blur * 3.0).ceil() as usize;
    if inverse_width.checked_add(radius * 2)? > 4096
        || inverse_height.checked_add(radius * 2)? > 4096
    {
        return None;
    }
    let mut inverse = vec![0u8; inverse_width.checked_mul(inverse_height)?.checked_mul(4)?];
    for alpha in inverse[3..].iter_mut().step_by(4) {
        *alpha = 255;
    }
    for y in 0..height {
        for x in 0..width {
            inverse[((y + pad) * inverse_width + x + pad) * 4 + 3] =
                255 - pixels[(y * width + x) * 4 + 3];
        }
    }
    let blurred = blur_rgba(&inverse, inverse_width, inverse_height, blur)?;
    let blurred_width = inverse_width + radius * 2;
    let blurred_height = inverse_height + radius * 2;
    let sample = |x: f32, y: f32| -> f32 {
        let x0 = x.floor() as isize;
        let y0 = y.floor() as isize;
        let fx = x - x.floor();
        let fy = y - y.floor();
        let at = |x: isize, y: isize| -> f32 {
            if x < 0 || y < 0 || x >= blurred_width as isize || y >= blurred_height as isize {
                0.0
            } else {
                blurred[(y as usize * blurred_width + x as usize) * 4 + 3] as f32
            }
        };
        let top = at(x0, y0) * (1.0 - fx) + at(x0 + 1, y0) * fx;
        let bottom = at(x0, y0 + 1) * (1.0 - fx) + at(x0 + 1, y0 + 1) * fx;
        top * (1.0 - fy) + bottom * fy
    };
    let mut output = vec![0u8; width * height * 4];
    for y in 0..height {
        for x in 0..width {
            let index = (y * width + x) * 4;
            let alpha = pixels[index + 3] as f32;
            let shadow = sample(
                x as f32 + pad as f32 + radius as f32 - offset_x,
                y as f32 + pad as f32 + radius as f32 - offset_y,
            );
            let result = (shadow * alpha / 255.0).round().clamp(0.0, 255.0) as u8;
            if result > 0 {
                output[index..index + 3].fill(255);
            }
            output[index + 3] = result;
        }
    }
    Some(output)
}

/// Applies a colored inner shadow over a basic RGBA image in straight alpha.
pub fn apply_inner_shadow_rgba(
    pixels: &[u8],
    width: usize,
    height: usize,
    blur: f32,
    offset_x: f32,
    offset_y: f32,
    color: [u8; 4],
) -> Option<Vec<u8>> {
    let mask = inner_shadow_rgba(pixels, width, height, blur, offset_x, offset_y)?;
    let mut output = pixels.to_vec();
    blend_inner_shadow(&mut output, &mask, color);
    Some(output)
}

pub(crate) fn blend_inner_shadow(output: &mut [u8], mask: &[u8], color: [u8; 4]) {
    for (back, front) in output.chunks_exact_mut(4).zip(mask.chunks_exact(4)) {
        let front_alpha = front[3] as f64 * color[3] as f64 / (255.0 * 255.0);
        if front_alpha == 0.0 {
            continue;
        }
        let back_alpha = back[3] as f64 / 255.0;
        let remaining = 1.0 - front_alpha;
        let alpha = front_alpha + back_alpha * remaining;
        for channel in 0..3 {
            back[channel] = ((color[channel] as f64 * front_alpha
                + back[channel] as f64 * back_alpha * remaining)
                / alpha)
                .round()
                .clamp(0.0, 255.0) as u8;
        }
        back[3] = (alpha * 255.0).round().clamp(0.0, 255.0) as u8;
    }
}

#[cfg(test)]
mod tests {
    use super::{apply_inner_shadow_rgba, blur_rgba, blur_white_rgba, inner_shadow_rgba};

    #[test]
    fn fractional_mask_sampling_clamps_at_edges() {
        let mask = [0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        assert_eq!(super::sample_alpha(&mask, 2, 2, 0, 0, (-0.25, -0.25)), 255);
        assert_eq!(super::sample_alpha(&mask, 2, 2, 0, 0, (0.5, 0.5)), 64);
        assert_eq!(super::sample_alpha(&mask, 2, 2, 1, 0, (-0.25, 0.0)), 64);
        assert_eq!(super::sample_alpha(&mask, 2, 2, 1, 1, (0.5, 0.5)), 0);
    }

    #[test]
    fn zero_blur_preserves_alpha() {
        assert_eq!(
            blur_rgba(&[50, 60, 70, 128], 1, 1, 0.0),
            Some(vec![0, 0, 0, 128])
        );
    }

    #[test]
    fn blur_spreads_alpha_symmetrically() {
        let result = blur_rgba(&[0, 0, 0, 255], 1, 1, 1.0).unwrap();
        let alpha = |x: usize, y: usize| result[(y * 7 + x) * 4 + 3];
        assert!(alpha(3, 3) > alpha(2, 3));
        assert_eq!(alpha(2, 3), alpha(4, 3));
        assert_eq!(alpha(3, 2), alpha(3, 4));
        assert!(alpha(2, 3) > 0);
    }

    #[test]
    fn inner_shadow_clips_to_source_and_reaches_offset_edge() {
        let source = vec![255u8; 4 * 12 * 12];
        let result = inner_shadow_rgba(&source, 12, 12, 1.0, 2.0, 0.0).unwrap();
        let alpha = |x: usize, y: usize| result[(y * 12 + x) * 4 + 3];
        assert!(alpha(1, 6) > 0);
        assert!(alpha(11, 6) < 255);
        assert_eq!(alpha(6, 6), 0);
    }

    #[test]
    fn inner_shadow_rejects_invalid_settings() {
        assert!(inner_shadow_rgba(&[0, 0, 0, 255], 1, 1, f32::NAN, 0.0, 0.0).is_none());
    }

    #[test]
    fn composite_blur_is_white_and_preserves_alpha() {
        let output = blur_white_rgba(&[10, 20, 30, 128], 1, 1, 0.0).unwrap();
        assert_eq!(output, [255, 255, 255, 128]);
    }

    #[test]
    fn colored_inner_shadow_blends_over_basic_image() {
        let source = vec![255u8; 4 * 4 * 4];
        let output = apply_inner_shadow_rgba(&source, 4, 4, 0.0, 1.0, 0.0, [0, 0, 0, 255]).unwrap();
        assert_eq!(&output[0..4], &[0, 0, 0, 255]);
        assert_eq!(&output[4..8], &[255, 255, 255, 255]);
    }
}
