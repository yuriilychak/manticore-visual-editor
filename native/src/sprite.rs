use atlas_rasterizer::Surface;
use png::{BitDepth, ColorType};
use rayon::prelude::*;
use serde::Deserialize;
use std::fs::File;
use std::io::{BufReader, BufWriter, Write};
use std::path::{Path, PathBuf};
use texcompress::shared::texture::premultiply_rgba;
use texture_atlas_clusterizer_algo::apply_page_margins;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

#[derive(Deserialize)]
pub struct Job {
    metadata: crate::metadata::Metadata,
    assets: PathBuf,
    stage: PathBuf,
    side: u16,
    sprites: Vec<Sprite>,
}

#[derive(Deserialize)]
struct Sprite {
    id: u16,
    x: u16,
    y: u16,
    rotation: u32,
    points: Option<Vec<i32>>,
    crop: Crop,
    source: Size,
}

#[derive(Deserialize)]
struct Size {
    format: String,
    width: u32,
    height: u32,
}

#[derive(Deserialize)]
struct Crop {
    x: i32,
    y: i32,
    width: u16,
    height: u16,
}

struct Pixels {
    data: Vec<u8>,
    channels: usize,
}

fn decode_image(mut decoder: impl image::ImageDecoder, source: &Size) -> Result<Option<Pixels>> {
    if decoder.icc_profile()?.is_some()
        || decoder.orientation()? != image::metadata::Orientation::NoTransforms
    {
        return Ok(None);
    }
    if decoder.dimensions() != (source.width, source.height) {
        return Err("Image dimensions changed".into());
    }
    let data = image::DynamicImage::from_decoder(decoder)?
        .into_rgba8()
        .into_raw();
    Ok(Some(Pixels { data, channels: 4 }))
}

impl Sprite {
    fn decode(&self, assets: &Path) -> Result<Option<Pixels>> {
        let file = File::open(assets.join(format!("{:05}", self.id)).join("source"))?;
        let reader = BufReader::new(file);
        match self.source.format.as_str() {
            "jpg" | "jpeg" => {
                return decode_image(image::codecs::jpeg::JpegDecoder::new(reader)?, &self.source);
            }
            "bmp" => {
                return decode_image(image::codecs::bmp::BmpDecoder::new(reader)?, &self.source);
            }
            "webp" => {
                let decoder = image::codecs::webp::WebPDecoder::new(reader)?;
                if decoder.has_animation() {
                    return Ok(None);
                }
                return decode_image(decoder, &self.source);
            }
            "png" => (),
            _ => return Ok(None),
        }
        let mut decoder = png::Decoder::new(reader);
        decoder.set_transformations(png::Transformations::EXPAND);
        let mut reader = decoder.read_info()?;
        let info = reader.info();
        if info.animation_control.is_some()
            || info.icc_profile.is_some()
            || info.exif_metadata.is_some()
            || info.bit_depth == BitDepth::Sixteen
            || (info.srgb.is_none() && (info.gama_chunk.is_some() || info.chrm_chunk.is_some()))
        {
            return Ok(None);
        }
        if (info.width, info.height) != (self.source.width, self.source.height) {
            return Err("PNG dimensions changed".into());
        }
        let mut data = vec![0; reader.output_buffer_size()];
        let frame = reader.next_frame(&mut data)?;
        let channels = match frame.color_type {
            ColorType::Rgb => 3,
            ColorType::Rgba => 4,
            _ => return Ok(None),
        };
        Ok(Some(Pixels { data, channels }))
    }

    fn draw(&self, pixels: &Pixels, surface: &mut Surface, records: &mut Vec<u8>) -> Result<()> {
        let crop = &self.crop;
        let points = self.points.as_deref().unwrap_or_default();
        if !points.len().is_multiple_of(2) || points.len() > 512 {
            return Err("Invalid outline".into());
        }
        let points = points.as_chunks::<2>().0;
        let (ox, oy, w, h) = if points.is_empty() {
            (crop.x, crop.y, crop.width, crop.height)
        } else {
            let left = points.iter().map(|p| p[0]).min().unwrap();
            let top = points.iter().map(|p| p[1]).min().unwrap();
            let right = points.iter().map(|p| p[0]).max().unwrap();
            let bottom = points.iter().map(|p| p[1]).max().unwrap();
            (
                left,
                top,
                u16::try_from(right.abs_diff(left))?,
                u16::try_from(bottom.abs_diff(top))?,
            )
        };
        if !surface.prepare(w, h, points.len() as u16) {
            return Err("Invalid sprite crop".into());
        }
        for (dest, [x, y]) in surface.points_mut().iter_mut().zip(points) {
            *dest = [x.abs_diff(ox) as u16, y.abs_diff(oy) as u16];
        }
        // Intersect the piece with the authored crop and the actual image.
        let left = ox.max(crop.x).max(0);
        let top = oy.max(crop.y).max(0);
        let right = ox
            .saturating_add(w.into())
            .min(crop.x.saturating_add(crop.width.into()))
            .min(self.source.width as i32);
        let bottom = oy
            .saturating_add(h.into())
            .min(crop.y.saturating_add(crop.height.into()))
            .min(self.source.height as i32);
        let target = surface.source_mut();
        target.fill(0);
        if right > left && bottom > top {
            let len = (right - left) as usize;
            for row in top..bottom {
                let src =
                    (row as usize * self.source.width as usize + left as usize) * pixels.channels;
                let dst = ((row - oy) as usize * usize::from(w) + (left - ox) as usize) * 4;
                let line = &pixels.data[src..src + len * pixels.channels];
                let out = &mut target[dst..dst + len * 4];
                if pixels.channels == 4 {
                    out.copy_from_slice(line);
                } else {
                    for (rgba, rgb) in out
                        .as_chunks_mut::<4>()
                        .0
                        .iter_mut()
                        .zip(line.as_chunks::<3>().0)
                    {
                        *rgba = [rgb[0], rgb[1], rgb[2], 255];
                    }
                }
            }
        }
        if !surface.draw(self.x, self.y, self.rotation) {
            return Err("Invalid sprite placement".into());
        }
        let (w, h) = if self.rotation.is_multiple_of(180) {
            (w, h)
        } else {
            (h, w)
        };
        for value in [self.x, self.y, w, h] {
            records.extend_from_slice(&value.to_le_bytes());
        }
        Ok(())
    }
}

impl Job {
    pub fn render(self, mut progress: impl FnMut(&str) -> std::io::Result<()>) -> Result<bool> {
        let mut surface = Surface::default();
        if self.sprites.is_empty() || self.sprites.len() > 32768 || !surface.start(self.side) {
            return Err("Invalid atlas page".into());
        }
        let mut records = Vec::new();
        let groups: Vec<_> = self.sprites.chunk_by(|a, b| a.id == b.id).collect();
        let mut remaining = groups.as_slice();
        while !remaining.is_empty() {
            // Decode up to four sources in parallel, with a 16 MiB RGBA budget
            // per batch (or one larger image). Composite in layout order.
            let mut count = 0;
            let mut pixels = 0;
            for group in remaining.iter().take(4) {
                let sprite = &group[0];
                if sprite.source.width.max(sprite.source.height) > 4096 {
                    return Ok(false);
                }
                let area = sprite.source.width * sprite.source.height;
                if count > 0 && pixels + area > 4 * 1024 * 1024 {
                    break;
                }
                pixels += area;
                count += 1;
            }
            let (batch, rest) = remaining.split_at(count);
            remaining = rest;
            let decoded = batch
                .par_iter()
                .map(|group| group[0].decode(&self.assets))
                .collect::<Result<Vec<_>>>()?;
            for (group, data) in batch.iter().zip(decoded) {
                let Some(data) = data else { return Ok(false) };
                for sprite in *group {
                    sprite.draw(&data, &mut surface, &mut records)?;
                }
            }
        }
        let mut page = surface.into_pixels();
        if !apply_page_margins(&mut page, self.side, self.side, &records) {
            return Err("Invalid sprite margins".into());
        }
        progress("colorMargins")?;
        let side = u32::from(self.side);
        let mut preview = BufWriter::new(File::create_new(self.stage.join("atlas.preview.png"))?);
        let mut encoder = png::Encoder::new(&mut preview, side, side);
        encoder.set_color(ColorType::Rgba);
        encoder.set_depth(BitDepth::Eight);
        let mut writer = encoder.write_header()?;
        writer.write_image_data(&page)?;
        writer.finish()?;
        preview.flush()?;
        progress("png")?;
        premultiply_rgba(&mut page);
        let runtime = adaptive_webp(&page, side)?;
        File::create_new(self.stage.join("atlas.webp"))?.write_all(&runtime)?;
        File::create_new(self.stage.join("atlas.mta"))?.write_all(&self.metadata.encode()?)?;
        progress("webp")?;
        Ok(true)
    }
}

fn adaptive_webp(page: &[u8], side: u32) -> Result<webp::WebPMemory> {
    let encoder = webp::Encoder::from_rgba(page, side, side);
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
            && decoded.width() == side
            && decoded.height() == side
            && acceptable(page, &decoded, side as usize)
        {
            best = candidate;
        }
    }
    Ok(best)
}

// Match atlas-output-pipeline/webp.ts sprite limits on each 8x8 tile.
// Atlas sides are powers of two >= 32.
fn acceptable(source: &[u8], decoded: &[u8], side: usize) -> bool {
    for y in (0..side).step_by(8) {
        for x in (0..side).step_by(8) {
            let mut visible = 0;
            let mut squared = 0;
            for row in y..y + 8 {
                for col in x..x + 8 {
                    let i = (row * side + col) * 4;
                    let alpha = source[i + 3];
                    if decoded[i + 3] != alpha {
                        return false;
                    }
                    visible += u32::from(alpha != 0);
                    for c in i..i + 3 {
                        let delta = source[c].abs_diff(decoded[c]);
                        if decoded[c] > alpha || delta > 32 {
                            return false;
                        }
                        squared += u32::from(delta).pow(2);
                    }
                }
            }
            if squared > visible * 3 * 8 * 8 {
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
    fn bitmap_decode_keeps_rgb_and_clips_a_rotated_piece() {
        use image::{DynamicImage, ImageFormat, Rgb, RgbImage, codecs::bmp::BmpDecoder};
        use std::io::Cursor;
        let image = RgbImage::from_fn(3, 2, |x, y| Rgb([x as u8, y as u8, 88]));
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(image)
            .write_to(&mut bytes, ImageFormat::Bmp)
            .unwrap();
        bytes.set_position(0);
        let sprite = Sprite {
            id: 1,
            x: 2,
            y: 2,
            rotation: 90,
            source: Size {
                width: 3,
                height: 2,
                format: "bmp".into(),
            },
            crop: Crop {
                x: 1,
                y: 0,
                width: 2,
                height: 2,
            },
            points: Some(vec![0, 0, 3, 0, 3, 2, 0, 2]),
        };
        let pixels = decode_image(BmpDecoder::new(bytes).unwrap(), &sprite.source)
            .unwrap()
            .unwrap();
        let mut surface = Surface::default();
        assert!(surface.start(32));
        let mut records = vec![];
        sprite.draw(&pixels, &mut surface, &mut records).unwrap();
        let page = surface.into_pixels();
        let at = |x: usize, y: usize| &page[(32 * y + x) * 4..(32 * y + x + 1) * 4];
        assert_eq!(at(2, 2), [0, 0, 0, 0]);
        assert_eq!(at(2, 3), [1, 1, 88, 255]);
        assert_eq!(at(3, 4), [2, 0, 88, 255]);
        assert_eq!(records, [2, 0, 2, 0, 2, 0, 3, 0]);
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
        let encoded = adaptive_webp(&page, 256).unwrap();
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
        assert!(acceptable(&source, &decoded, 32));
        decoded[0] = 14;
        assert!(!acceptable(&source, &decoded, 32));
        decoded[0] = 0;
        decoded[3] = 63;
        assert!(!acceptable(&source, &decoded, 32));
        decoded[3] = 64;
        decoded[4] = 1;
        assert!(!acceptable(&source, &decoded, 32));
    }
}
