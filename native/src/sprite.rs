use atlas_rasterizer::Surface;
use rayon::prelude::*;
use serde::Deserialize;
use std::fs::File;
use std::io::Write;
use std::path::{Path, PathBuf};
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

use crate::source::Pixels;

impl Sprite {
    fn decode(&self, assets: &Path) -> Result<Option<Pixels>> {
        crate::source::decode(
            &assets.join(format!("{:05}", self.id)).join("source"),
            &self.source.format,
            Some((self.source.width, self.source.height)),
        )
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
        crate::page::encode(&self.stage.join("atlas"), page, side, side, false, progress)?;
        File::create_new(self.stage.join("atlas.mta"))?.write_all(&self.metadata.encode()?)?;
        Ok(true)
    }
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
        let pixels = crate::source::decode_image(BmpDecoder::new(bytes).unwrap(), Some((3, 2)))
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
}
