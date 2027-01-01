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
    #[serde(default)]
    browser: bool,
    #[serde(default)]
    can_decode: bool,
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
    #[serde(default)]
    check_border: bool,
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

#[derive(serde::Serialize)]
pub struct Decode {
    id: u16,
    x: i32,
    y: i32,
    width: u16,
    height: u16,
}

type Decoder<'a> = dyn FnMut(Decode, &mut [u8]) -> std::io::Result<u32> + 'a;

impl Sprite {
    fn decode(&self, assets: &Path) -> Result<Option<Pixels>> {
        crate::source::decode(
            &assets.join(format!("{:05}", self.id)).join("source"),
            &self.source.format,
            Some((self.source.width, self.source.height)),
        )
    }

    fn draw(
        &self,
        pixels: Option<&Pixels>,
        surface: &mut Surface,
        records: &mut Vec<u8>,
        decode: &mut Decoder,
    ) -> Result<()> {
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
            let width = (right - left) as u16;
            let height = (bottom - top) as u16;
            if let Some(pixels) = pixels {
                let len = usize::from(width);
                for row in top..bottom {
                    let src = (row as usize * self.source.width as usize + left as usize)
                        * pixels.channels;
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
            } else {
                // Read only the clipped source rectangle into the reusable crop.
                let size = usize::from(width) * usize::from(height) * 4;
                let flags = decode(
                    Decode {
                        id: self.id,
                        x: left,
                        y: top,
                        width,
                        height,
                    },
                    &mut target[..size],
                )?;
                if !surface.unpack((left - ox) as u16, (top - oy) as u16, width, height, flags) {
                    return Err("Invalid decoded sprite pixels".into());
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

fn transparent_border(page: &[u8], side: u16, record: &[u8; 8]) -> bool {
    let [x, y, w, h] = std::array::from_fn(|i| {
        usize::from(u16::from_le_bytes([record[2 * i], record[2 * i + 1]]))
    });
    let stride = usize::from(side);
    if x == 0 || y == 0 || x + w >= stride || y + h >= stride {
        return false;
    }
    let clear = |col: usize, row: usize| page[(row * stride + col) * 4 + 3] == 0;
    (x - 1..=x + w).all(|col| clear(col, y - 1) && clear(col, y + h))
        && (y..y + h).all(|row| clear(x - 1, row) && clear(x + w, row))
}

impl Job {
    pub fn render(
        self,
        mut progress: impl FnMut(&str) -> std::io::Result<()>,
        mut decode: impl FnMut(Decode, &mut [u8]) -> std::io::Result<u32>,
    ) -> Result<bool> {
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
                let area = sprite
                    .source
                    .width
                    .saturating_mul(sprite.source.height)
                    .min(4096 * 4096);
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
                .map(|group| {
                    let sprite = &group[0];
                    if self.browser || sprite.source.width.max(sprite.source.height) > 4096 {
                        Ok(None)
                    } else {
                        sprite.decode(&self.assets)
                    }
                })
                .collect::<Result<Vec<_>>>()?;
            for (group, data) in batch.iter().zip(decoded) {
                if data.is_none() && !self.can_decode {
                    return Ok(false);
                }
                for sprite in *group {
                    sprite.draw(data.as_ref(), &mut surface, &mut records, &mut decode)?;
                }
            }
        }
        let mut page = surface.into_pixels();
        for (sprite, rect) in self.sprites.iter().zip(records.as_chunks::<8>().0) {
            if sprite.check_border && !transparent_border(&page, self.side, rect) {
                return Err(format!(
                    "Missing transparent rotation border for image {}",
                    sprite.id
                )
                .into());
            }
        }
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
            check_border: false,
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
        sprite
            .draw(
                Some(&pixels),
                &mut surface,
                &mut records,
                &mut |_, _| unreachable!(),
            )
            .unwrap();
        let page = surface.into_pixels();
        let at = |x: usize, y: usize| &page[(32 * y + x) * 4..(32 * y + x + 1) * 4];
        assert_eq!(at(2, 2), [0, 0, 0, 0]);
        assert_eq!(at(2, 3), [1, 1, 88, 255]);
        assert_eq!(at(3, 4), [2, 0, 88, 255]);
        assert_eq!(records, [2, 0, 2, 0, 2, 0, 3, 0]);
    }

    #[test]
    fn browser_crop_preserves_bgra_and_clears_padding_before_rotation() {
        let sprite: Sprite = serde_json::from_value(serde_json::json!({
            "id":7,"x":2,"y":2,"rotation":90,"source":{"width":2,"height":1,"format":"svg"},
            "crop":{"x":-1,"y":-1,"width":4,"height":3}
        }))
        .unwrap();
        let mut surface = Surface::default();
        assert!(surface.start(32));
        let mut records = vec![];
        sprite
            .draw(None, &mut surface, &mut records, &mut |request, target| {
                assert_eq!(
                    (
                        request.id,
                        request.x,
                        request.y,
                        request.width,
                        request.height
                    ),
                    (7, 0, 0, 2, 1)
                );
                target.copy_from_slice(&[0, 0, 128, 128, 2, 1, 0, 2]);
                Ok(5)
            })
            .unwrap();
        let mut page = surface.into_pixels();
        let i = (3 * 32 + 3) * 4;
        assert_eq!(&page[i..i + 4], &[255, 0, 0, 128]);
        assert_eq!(&page[i + 128..i + 132], &[0, 128, 255, 2]);
        assert_eq!(&page[i - 4..i], &[0; 4]);
        let rect = records.as_slice().try_into().unwrap();
        assert!(transparent_border(&page, 32, rect));
        page[(32 + 2) * 4 + 3] = 255;
        assert!(!transparent_border(&page, 32, rect));
    }
}
