use png::{BitDepth, ColorType};
use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;
use texcompress::shared::texture::premultiply_rgba;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub fn encode(
    base: &Path,
    page: Vec<u8>,
    width: u32,
    height: u32,
    font: bool,
    mut progress: impl FnMut(&str) -> std::io::Result<()>,
) -> Result<()> {
    let mut preview = BufWriter::new(File::create_new(base.with_extension("preview.png"))?);
    let mut encoder = png::Encoder::new(&mut preview, width, height);
    encoder.set_color(ColorType::Rgba);
    encoder.set_depth(BitDepth::Eight);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&page)?;
    writer.finish()?;
    preview.flush()?;
    progress("png")?;
    let runtime = runtime(page, width, height, font)?;
    File::create_new(base.with_extension("webp"))?.write_all(&runtime)?;

    progress("webp")?;
    Ok(())
}

pub fn runtime(mut page: Vec<u8>, width: u32, height: u32, font: bool) -> Result<webp::WebPMemory> {
    premultiply_rgba(&mut page);
    adaptive_webp(&page, width, height, font)
}

fn adaptive_webp(page: &[u8], width: u32, height: u32, font: bool) -> Result<webp::WebPMemory> {
    let encoder = webp::Encoder::from_rgba(page, width, height);
    let mut config = webp::WebPConfig::new().map_err(|_| "WebP configuration failed")?;
    config.exact = 1;
    config.lossless = 1;
    config.quality = 75.;
    let encode = |config: &webp::WebPConfig| {
        encoder
            .encode_advanced(config)
            .map_err(|e| format!("WebP encoding failed: {e:?}"))
    };
    let mut best = encode(&config)?;
    // Fast lossless mode can beat the default predictor search on repetitive
    // tiles. Keep the smaller stream before comparing lossy candidates.
    let method = config.method;
    config.method = 0;
    {
        let fast = encode(&config)?;
        if fast.len() < best.len() {
            best = fast;
        }
    }
    config.method = method;
    config.lossless = 0;
    for quality in [75., 85., 95.] {
        config.quality = quality;
        let candidate = encode(&config)?;
        if candidate.len() >= best.len() {
            continue;
        }
        if let Some(decoded) = webp::Decoder::new(&candidate).decode()
            && decoded.is_alpha()
            && decoded.width() == width
            && decoded.height() == height
            && acceptable(page, &decoded, width as usize, height as usize, font)
        {
            best = candidate;
        }
    }
    Ok(best)
}

// Match atlas-output-pipeline/webp.ts sprite and font limits on each 8x8 tile.
fn acceptable(source: &[u8], decoded: &[u8], width: usize, height: usize, font: bool) -> bool {
    let (peak, rms) = if font { (16, 4) } else { (32, 8) };
    for y in (0..height).step_by(8) {
        for x in (0..width).step_by(8) {
            let mut visible = 0;
            let mut squared = 0;
            for row in y..(y + 8).min(height) {
                for col in x..(x + 8).min(width) {
                    let i = (row * width + col) * 4;
                    let alpha = source[i + 3];
                    if decoded[i + 3] != alpha {
                        return false;
                    }
                    visible += u32::from(alpha != 0);
                    for c in i..i + 3 {
                        let delta = source[c].abs_diff(decoded[c]);
                        if decoded[c] > alpha || delta > peak {
                            return false;
                        }
                        squared += u32::from(delta).pow(2);
                    }
                }
            }
            if squared > visible * 3 * rms * rms {
                return false;
            }
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_tiles_enforce_font_limits() {
        let source = vec![255; 9 * 3 * 4];
        let mut decoded = source.clone();
        decoded[8 * 4] = 238;
        assert!(acceptable(&source, &decoded, 9, 3, false));
        assert!(!acceptable(&source, &decoded, 9, 3, true));
    }

    #[test]
    fn adaptive_webp_keeps_the_smaller_lossless_candidate() {
        let mut page = Vec::new();
        for y in 0..256u16 {
            for x in 0..256u16 {
                page.extend_from_slice(&[x as u8, y as u8, (x ^ y) as u8, 255]);
            }
        }
        page[3] = 128;
        let encoder = webp::Encoder::from_rgba(&page, 256, 256);
        let encoded = adaptive_webp(&page, 256, 256, false).unwrap();
        for method in [0, 4] {
            let mut config = webp::WebPConfig::new().unwrap();
            config.exact = 1;
            config.lossless = 1;
            config.quality = 75.;
            config.method = method;
            assert!(encoded.len() <= encoder.encode_advanced(&config).unwrap().len());
        }
        let decoded = webp::Decoder::new(&encoded).decode().unwrap();
        assert_eq!(&*decoded, page);
    }

    #[test]
    fn webp_bounds_are_local_and_preserve_premultiplied_alpha() {
        let mut source = vec![0; 32 * 32 * 4];
        source[3] = 64;
        let mut decoded = source.clone();
        assert!(acceptable(&source, &decoded, 32, 32, false));
        decoded[0] = 14;
        assert!(!acceptable(&source, &decoded, 32, 32, false));
        decoded[0] = 0;
        decoded[3] = 63;
        assert!(!acceptable(&source, &decoded, 32, 32, false));
        decoded[3] = 64;
        decoded[4] = 1;
        assert!(!acceptable(&source, &decoded, 32, 32, false));
    }
}
