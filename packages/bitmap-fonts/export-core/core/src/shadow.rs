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
    let mut horizontal = vec![0.0f32; output_width * height];
    for y in 0..height {
        for x in 0..width {
            let alpha = pixels[(y * width + x) * 4 + 3] as f32;
            if alpha == 0.0 {
                continue;
            }
            let center = x + padding;
            horizontal[y * output_width + center] += alpha * weights[0];
            for distance in 1..=padding {
                let value = alpha * weights[distance];
                horizontal[y * output_width + center - distance] += value;
                horizontal[y * output_width + center + distance] += value;
            }
        }
    }
    let mut blurred = vec![0.0f32; output_width * output_height];
    for y in 0..height {
        let center = y + padding;
        for x in 0..output_width {
            let alpha = horizontal[y * output_width + x];
            if alpha == 0.0 {
                continue;
            }
            blurred[center * output_width + x] += alpha * weights[0];
            for distance in 1..=padding {
                let value = alpha * weights[distance];
                for target_y in [center - distance, center + distance] {
                    blurred[target_y * output_width + x] += value;
                }
            }
        }
    }
    for (index, alpha) in blurred.into_iter().enumerate() {
        output[index * 4 + 3] = alpha.round().min(255.0) as u8;
    }
    Some(output)
}

#[cfg(test)]
mod tests {
    use super::blur_rgba;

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
}
