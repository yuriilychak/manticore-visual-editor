//! Bicubic scaling of a basic image raster. The input and output use packed RGBA pixels.

fn cubic_weight(distance: f64) -> f64 {
    let x = distance.abs();
    if x < 1.0 {
        1.5 * x.powi(3) - 2.5 * x.powi(2) + 1.0
    } else if x < 2.0 {
        -0.5 * x.powi(3) + 2.5 * x.powi(2) - 4.0 * x + 2.0
    } else {
        0.0
    }
}

fn byte(value: f64) -> u8 {
    value.round().clamp(0.0, 255.0) as u8
}

// Accumulate premultiplied color in pairs without changing f64 tap order.
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod pairs {
    use core::arch::wasm32::*;
    pub struct Channels(v128, v128);

    impl Channels {
        pub fn zero() -> Self {
            Self(f64x2_splat(0.), f64x2_splat(0.))
        }
        pub fn add(&mut self, p: &[u8], weight: f64) {
            let alpha = f64x2_splat(p[3] as f64 * weight);
            self.0 = f64x2_add(self.0, f64x2_mul(f64x2(p[0] as f64, p[1] as f64), alpha));
            self.1 = f64x2_add(self.1, f64x2_mul(f64x2(p[2] as f64, 1.), alpha));
        }
        pub fn finish(self) -> [f64; 4] {
            [
                f64x2_extract_lane::<0>(self.0),
                f64x2_extract_lane::<1>(self.0),
                f64x2_extract_lane::<0>(self.1),
                f64x2_extract_lane::<1>(self.1),
            ]
        }
    }
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
use pairs::Channels;

#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
struct Channels([f64; 4]);

#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
impl Channels {
    fn zero() -> Self {
        Self([0.; 4])
    }
    fn add(&mut self, p: &[u8], weight: f64) {
        let alpha = p[3] as f64 * weight;
        for c in 0..3 {
            self.0[c] += p[c] as f64 * alpha;
        }
        self.0[3] += alpha;
    }
    fn finish(self) -> [f64; 4] {
        self.0
    }
}

pub fn scale(input: &[u8], output: &mut [u8]) -> Result<(), &'static str> {
    if input.len() < 4 || output.len() < 4 {
        return Err("truncated image raster");
    }
    let source_width = u16::from_le_bytes(input[..2].try_into().unwrap()) as usize;
    let source_height = u16::from_le_bytes(input[2..4].try_into().unwrap()) as usize;
    let width = u16::from_le_bytes(output[..2].try_into().unwrap()) as usize;
    let height = u16::from_le_bytes(output[2..4].try_into().unwrap()) as usize;
    if source_width == 0
        || source_height == 0
        || width == 0
        || height == 0
        || source_width > 4096
        || source_height > 4096
        || width > 4096
        || height > 4096
        || input.len() != 4 + source_width * source_height * 4
        || output.len() != 4 + width * height * 4
    {
        return Err("invalid image raster dimensions");
    }
    let source = &input[4..];
    let target = &mut output[4..];
    let kernel_x = (source_width as f64 / width as f64).max(1.0);
    let kernel_y = (source_height as f64 / height as f64).max(1.0);
    let radius_x = (2.0 * kernel_x).ceil() as isize;
    let radius_y = (2.0 * kernel_y).ceil() as isize;
    // Cache only the cubic term. Dividing before multiplying by weight_y
    // would change the rounding of the combined weight.
    let taps = 2 * radius_x as usize;
    let mut columns = Vec::with_capacity(width * taps);
    for x in 0..width {
        let source_x = (x as f64 + 0.5) * source_width as f64 / width as f64 - 0.5;
        let base_x = source_x.floor() as isize;
        for dx in (1 - radius_x)..=radius_x {
            let sample_x = (base_x + dx).clamp(0, source_width as isize - 1) as usize;
            columns.push((
                sample_x * 4,
                cubic_weight((source_x - (base_x + dx) as f64) / kernel_x),
            ));
        }
    }
    for y in 0..height {
        let source_y = (y as f64 + 0.5) * source_height as f64 / height as f64 - 0.5;
        let base_y = source_y.floor() as isize;
        for (x, column) in columns.chunks_exact(taps).enumerate() {
            let mut weight_total = 0.;
            let mut sum = Channels::zero();
            for dy in (1 - radius_y)..=radius_y {
                let sample_y = (base_y + dy).clamp(0, source_height as isize - 1) as usize;
                let weight_y =
                    cubic_weight((source_y - (base_y + dy) as f64) / kernel_y) / kernel_y;
                let row = &source[sample_y * source_width * 4..];
                for &(offset, term) in column {
                    let weight = weight_y * term / kernel_x;
                    weight_total += weight;
                    sum.add(&row[offset..offset + 4], weight);
                }
            }
            let [red, green, blue, alpha] = sum.finish();
            let offset = (y * width + x) * 4;
            target[offset + 3] = byte(alpha / weight_total);
            if alpha > 0.0 {
                target[offset] = byte(red / alpha);
                target[offset + 1] = byte(green / alpha);
                target[offset + 2] = byte(blue / alpha);
            }
        }
    }
    Ok(())
}

pub fn scale_by(input: &[u8], factor: f64) -> Result<Vec<u8>, &'static str> {
    if input.len() < 4 || !factor.is_finite() || factor <= 0.0 {
        return Err("invalid image scale");
    }
    let source_width = u16::from_le_bytes(input[..2].try_into().unwrap()) as usize;
    let source_height = u16::from_le_bytes(input[2..4].try_into().unwrap()) as usize;
    if source_width == 0 || source_height == 0 || source_width > 4096 || source_height > 4096 {
        return Err("invalid image raster dimensions");
    }
    let width = (source_width as f64 * factor).round().max(1.0);
    let height = (source_height as f64 * factor).round().max(1.0);
    if width > 4096.0 || height > 4096.0 {
        return Err("scaled image is too large");
    }
    let (width, height) = (width as u16, height as u16);
    let mut output = vec![0; 4 + width as usize * height as usize * 4];
    output[..2].copy_from_slice(&width.to_le_bytes());
    output[2..4].copy_from_slice(&height.to_le_bytes());
    scale(input, &mut output)?;
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::{scale, scale_by};

    #[test]
    fn scales_alpha_weighted_color() {
        let input = [2, 0, 1, 0, 255, 0, 0, 255, 0, 0, 255, 0];
        let mut output = vec![3, 0, 1, 0];
        output.resize(16, 0);
        scale(&input, &mut output).unwrap();
        assert_eq!(&output[4..8], &[255, 0, 0, 255]);
        assert_eq!(&output[12..16], &[0, 0, 0, 0]);
    }

    #[test]
    fn rejects_malformed_dimensions() {
        assert!(scale(&[1, 0, 1, 0], &mut [1, 0, 1, 0, 0, 0, 0, 0]).is_err());
        assert!(scale_by(&[1, 0, 1, 0, 0, 0, 0, 0], f64::NAN).is_err());
        assert_eq!(scale_by(&[1, 0, 1, 0, 1, 2, 3, 255], 0.1).unwrap().len(), 8);
    }
}
