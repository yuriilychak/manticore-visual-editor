mod yuva;

use png::{BitDepth, ColorType};
use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::Path;
use texcompress::shared::texture::premultiply_rgba;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub fn encode(
    base: &Path,
    mut page: Vec<u8>,
    margins: Option<&[u8]>,
    width: u32,
    height: u32,
    font: bool,
    mut progress: impl FnMut(&str) -> std::io::Result<()>,
) -> Result<()> {
    if let Some(records) = margins {
        if !texture_atlas_clusterizer_algo::apply_page_margins(
            &mut page,
            width as u16,
            height as u16,
            records,
        ) {
            return Err("Invalid atlas margins".into());
        }
        progress("colorMargins")?;
    }
    let mut preview = BufWriter::new(File::create_new(base.with_extension("preview.png"))?);
    let mut encoder = png::Encoder::new(&mut preview, width, height);
    encoder.set_color(ColorType::Rgba);
    encoder.set_depth(BitDepth::Eight);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&page)?;
    writer.finish()?;
    preview.flush()?;
    progress("png")?;
    premultiply_rgba(&mut page);
    crate::compress::textures(&page, width, height, base)?;
    let runtime = webp(&page, width, height, font)?;
    File::create_new(base.with_extension("webp"))?.write_all(&runtime)?;

    progress("webp")?;
    Ok(())
}

pub fn runtime(mut page: Vec<u8>, width: u32, height: u32, font: bool) -> Result<Vec<u8>> {
    premultiply_rgba(&mut page);
    webp(&page, width, height, font)
}

fn webp(page: &[u8], width: u32, height: u32, font: bool) -> Result<Vec<u8>> {
    // Font jobs already run in parallel. Bound simultaneous encoder scratch
    // space to two candidates on desktop-sized sprite pages.
    let parallel = !font
        && (1024 * 1024..=4096 * 4096).contains(&(width * height))
        && rayon::current_num_threads() > 1;
    adaptive_webp(page, width, height, font, parallel)
}

fn adaptive_webp(
    page: &[u8],
    width: u32,
    height: u32,
    font: bool,
    parallel: bool,
) -> Result<Vec<u8>> {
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

    // Fast lossless sets a size ceiling for both searches. Keep the default
    // method on ties, just as when it was evaluated first.
    let mut fast_config = config;
    fast_config.method = 0;
    let fast = encode(&fast_config)?;
    let ceiling = fast.len();
    let lossy = |mut limit: usize| -> Result<Option<Vec<u8>>> {
        let mut image = yuva::Yuva::new(page, width, height)?;
        let mut best = None;
        for quality in [75., 85., 95.] {
            let candidate = image.encode(quality)?;
            if candidate.len() >= limit {
                continue;
            }
            if let Some(decoded) = webp::Decoder::new(candidate).decode()
                && decoded.is_alpha()
                && decoded.width() == width
                && decoded.height() == height
                && acceptable(page, &decoded, width as usize, height as usize, font)
            {
                limit = candidate.len();
                best = Some(candidate.to_vec());
            }
        }
        Ok(best)
    };

    if !parallel {
        let exact = std::cmp::min_by_key(encode(&config)?, fast, |bytes| bytes.len());
        return Ok(lossy(exact.len())?.unwrap_or_else(|| exact.to_vec()));
    }

    // WebPMemory stays on its encoding thread. Only copy compressed streams
    // that can win, and share the original RGBA slice across both searches.
    let (lossless, lossy) = rayon::join(
        || encode(&config).map(|bytes| (bytes.len() <= ceiling).then(|| bytes.to_vec())),
        || lossy(ceiling),
    );
    Ok(lossless?
        .into_iter()
        .chain(lossy?)
        .min_by_key(Vec::len)
        .unwrap_or_else(|| fast.to_vec()))
}

// Check sprite and font limits locally so transparent space cannot mask a damaged glyph.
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
        let encoded = adaptive_webp(&page, 256, 256, false, false).unwrap();
        assert_eq!(
            encoded,
            adaptive_webp(&page, 256, 256, false, true).unwrap()
        );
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
    fn parallel_search_keeps_the_same_lossy_stream() {
        let mut seed = 17u32;
        let mut page = Vec::new();
        for i in 0..128 * 128 {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let value = 80 + (i % 128) as u8 + (seed >> 28) as u8;
            page.extend_from_slice(&[value, value, value, 160 + (i % 96) as u8]);
        }
        premultiply_rgba(&mut page);
        let serial = adaptive_webp(&page, 128, 128, false, false).unwrap();
        assert!(serial.windows(4).any(|chunk| chunk == b"VP8 "));
        assert_eq!(serial, adaptive_webp(&page, 128, 128, false, true).unwrap());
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
