use std::f32::consts::TAU;

/// The source stays upright while its position travels around a circle centered
/// on its (0.5, 0.5) anchor. The union of these stamps is the outer outline.
pub fn outline_rgba(
    pixels: &[u8],
    width: usize,
    height: usize,
    outline_width: f32,
) -> Option<Vec<u8>> {
    if width == 0
        || height == 0
        || width > 4096
        || height > 4096
        || pixels.len() != width.checked_mul(height)?.checked_mul(4)?
        || !outline_width.is_finite()
        || !(0.0..=1024.0).contains(&outline_width)
    {
        return None;
    }
    let padding = outline_width.ceil() as usize;
    let output_width = width.checked_add(padding.checked_mul(2)?)?;
    let output_height = height.checked_add(padding.checked_mul(2)?)?;
    if output_width > 4096 || output_height > 4096 {
        return None;
    }
    let count = output_width.checked_mul(output_height)?;
    let mut union = vec![0u8; count];
    let samples = (TAU * outline_width * 2.0).ceil().max(16.0) as usize;
    let mut offsets = Vec::with_capacity(samples);
    for step in 0..samples {
        let angle = TAU * step as f32 / samples as f32;
        let dx = (angle.cos() * outline_width).round() as isize;
        let dy = (angle.sin() * outline_width).round() as isize;
        if !offsets.contains(&(dx, dy)) {
            offsets.push((dx, dy));
        }
    }
    for (dx, dy) in offsets {
        for y in 0..height {
            let dest_y = y as isize + padding as isize + dy;
            if dest_y < 0 || dest_y >= output_height as isize {
                continue;
            }
            for x in 0..width {
                let alpha = pixels[(y * width + x) * 4 + 3];
                if alpha == 0 {
                    continue;
                }
                let dest_x = x as isize + padding as isize + dx;
                if dest_x < 0 || dest_x >= output_width as isize {
                    continue;
                }
                let index = dest_y as usize * output_width + dest_x as usize;
                union[index] = union[index].max(alpha);
            }
        }
    }
    let mut outline = vec![0u8; count * 4];
    for y in 0..output_height {
        for x in 0..output_width {
            let source_x = x as isize - padding as isize;
            let source_y = y as isize - padding as isize;
            let source_alpha = if source_x >= 0
                && source_x < width as isize
                && source_y >= 0
                && source_y < height as isize
            {
                pixels[(source_y as usize * width + source_x as usize) * 4 + 3]
            } else {
                0
            };
            outline[(y * output_width + x) * 4 + 3] =
                union[y * output_width + x].saturating_sub(source_alpha);
        }
    }
    Some(outline)
}

#[cfg(test)]
mod tests {
    use super::outline_rgba;

    #[test]
    fn stamps_a_single_pixel_around_its_center() {
        let result = outline_rgba(&[80, 20, 10, 255], 1, 1, 1.0).unwrap();
        let alpha: Vec<u8> = result.chunks_exact(4).map(|pixel| pixel[3]).collect();
        assert_eq!(alpha, [255, 255, 255, 255, 0, 255, 255, 255, 255]);
        assert!(result.chunks_exact(4).all(|pixel| pixel[..3] == [0, 0, 0]));
    }

    #[test]
    fn keeps_antialiased_alpha() {
        let result = outline_rgba(&[0, 0, 0, 128], 1, 1, 1.0).unwrap();
        assert_eq!(result[3], 128);
        assert_eq!(result[4 * 4 + 3], 0);
    }

    #[test]
    fn rejects_malformed_pixels() {
        assert!(outline_rgba(&[1, 2, 3], 1, 1, 1.0).is_none());
    }
}
