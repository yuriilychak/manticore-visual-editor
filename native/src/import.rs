use crate::source::{Pixels, decode};
use image::{DynamicImage, RgbImage, RgbaImage, imageops};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

#[derive(Serialize, Debug, PartialEq)]
pub struct Crop {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    width: u32,
    height: u32,
    crop: Crop,
    crop_has_transparency: bool,
    preview: Vec<u8>,
}

fn bounds(p: &Pixels, threshold: u8) -> (Crop, bool) {
    let (w, h) = (p.width, p.height);
    let full = Crop {
        x: 0,
        y: 0,
        width: w,
        height: h,
    };
    if p.channels == 3 {
        return (full, false);
    }
    let (mut x, mut y, mut right, mut bottom) = (w, h, 0, 0);
    for (row, line) in p.data.chunks_exact(4 * w as usize).enumerate() {
        for (col, pixel) in line.chunks_exact(4).enumerate() {
            if pixel[3] <= threshold {
                continue;
            }
            x = x.min(col as u32);
            y = y.min(row as u32);
            right = right.max(col as u32 + 1);
            bottom = bottom.max(row as u32 + 1);
        }
    }
    if right == 0 {
        return (full, true);
    }
    let transparent = (y..bottom).any(|row| {
        p.data[((row * w + x) * 4) as usize..((row * w + right) * 4) as usize]
            .chunks_exact(4)
            .any(|px| px[3] != 255)
    });
    (
        Crop {
            x,
            y,
            width: right - x,
            height: bottom - y,
        },
        transparent,
    )
}

#[derive(Deserialize)]
pub struct LegacyImage {
    path: PathBuf,
    format: String,
    width: u32,
    height: u32,
    threshold: u8,
}

/// Older polygon settings omit the alpha crop. Keep at most two decoded
/// images alive, and leave unsupported profiles to the compatibility reader.
pub fn alpha_crops(images: &[LegacyImage]) -> Vec<Option<Crop>> {
    images
        .chunks(2)
        .flat_map(|chunk| {
            chunk
                .par_iter()
                .map(|image| {
                    let pixels = decode(
                        &image.path,
                        &image.format,
                        Some((image.width, image.height)),
                    )
                    .ok()??;
                    Some(bounds(&pixels, image.threshold).0)
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

fn inspect_one(path: &Path) -> Option<Inspection> {
    let format = path.extension()?.to_str()?.to_ascii_lowercase();
    let pixels = decode(path, &format, None).ok()??;
    let (crop, crop_has_transparency) = bounds(&pixels, 1);
    let Pixels {
        data,
        width,
        height,
        channels,
    } = pixels;
    let image = if channels == 3 {
        DynamicImage::ImageRgb8(RgbImage::from_raw(width, height, data)?)
    } else {
        DynamicImage::ImageRgba8(RgbaImage::from_raw(width, height, data)?)
    };
    let tile = image
        .resize(256, 256, imageops::FilterType::Triangle)
        .into_rgba8();
    let mut canvas = RgbaImage::new(256, 256);
    imageops::replace(
        &mut canvas,
        &tile,
        ((256 - tile.width()) / 2).into(),
        ((256 - tile.height()) / 2).into(),
    );
    let mut preview = Vec::new();
    let mut encoder = png::Encoder::new(&mut preview, 256, 256);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&canvas).ok()?;
    writer.finish().ok()?;
    Some(Inspection {
        width,
        height,
        crop,
        crop_has_transparency,
        preview,
    })
}

pub fn inspect(paths: &[PathBuf]) -> Vec<Option<Inspection>> {
    paths
        .chunks(4)
        .flat_map(|batch| {
            batch
                .par_iter()
                .map(|path| inspect_one(path))
                .collect::<Vec<_>>()
        })
        .collect()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    asset_path: PathBuf,
    file_path: PathBuf,
    image_settings: Vec<u8>,
}

fn create(task: &Task) -> io::Result<()> {
    let dir = &task.asset_path;
    if let Some(parent) = dir.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::create_dir(dir)?;
    let result = (|| {
        fs::copy(&task.file_path, dir.join("source"))?;
        fs::File::create_new(dir.join("polygon-settings"))?.write_all(&task.image_settings)
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(dir);
    }
    result
}

pub fn materialize(tasks: &[Task]) -> Vec<Option<String>> {
    tasks
        .par_iter()
        .map(|task| create(task).err().map(|e| e.to_string()))
        .collect()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transform {
    path: PathBuf,
    format: String,
    alpha_threshold: u8,
    minimal_distance: u16,
    max_point_count: u16,
    generate_polygons: bool,
}

impl Transform {
    pub fn prepare(self) -> crate::export::Result<serde_json::Value> {
        use image_polygonizer_algo::{OFFSET, polygonize_geometry};
        use serde_json::{Value, json};
        let Some(p) = decode(&self.path, &self.format, None)? else {
            return Ok(Value::Null);
        };
        let (crop, transparent) = bounds(&p, self.alpha_threshold);
        let mut settings = json!({"source":{"format":self.format,"width":p.width,"height":p.height},"crop":crop,"cropHasTransparency":transparent});
        if !self.generate_polygons {
            return Ok(settings);
        }
        let mut rgba = Vec::with_capacity((crop.width * crop.height * 4) as usize);
        for row in crop.y..crop.y + crop.height {
            let start = (row * p.width + crop.x) as usize * p.channels;
            let line = &p.data[start..start + crop.width as usize * p.channels];
            if p.channels == 4 {
                rgba.extend_from_slice(line);
            } else {
                rgba.extend(line.chunks_exact(3).flat_map(|c| [c[0], c[1], c[2], 255]));
            }
        }
        // The WASM entry point takes an 8-bit distance and caps automatic outlines at 32.
        let geometry = polygonize_geometry(
            &rgba,
            crop.width as u16,
            crop.height as u16,
            self.alpha_threshold.max(1),
            self.minimal_distance as u8,
            self.max_point_count.min(32) as u8,
        );
        let (mut left, mut top, mut right, mut bottom) = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
        let mut polygons = Vec::new();
        for (mut points, triangles) in geometry.polygons.into_iter().zip(geometry.triangles) {
            for pair in points.chunks_exact_mut(2) {
                pair[0] += crop.x as u16;
                pair[1] += crop.y as u16;
                let x = i32::from(pair[0]) - i32::from(OFFSET);
                let y = i32::from(pair[1]) - i32::from(OFFSET);
                left = left.min(x);
                top = top.min(y);
                right = right.max(x);
                bottom = bottom.max(y);
            }
            if !points.is_empty() && !triangles.is_empty() {
                polygons.push(json!({"points":points,"triangles":triangles}));
            }
        }
        if polygons.is_empty() {
            return Ok(settings);
        }
        let has_alpha = p.channels == 4
            && (top.max(0)..(bottom + 1).min(p.height as i32)).any(|y| {
                (left.max(0)..(right + 1).min(p.width as i32))
                    .any(|x| p.data[(y as usize * p.width as usize + x as usize) * 4 + 3] < 255)
            });
        settings["cropHasTransparency"] = json!(has_alpha);
        settings["crop"] = json!({"x":left,"y":top,"width":right-left+1,"height":bottom-top+1});
        settings["offset"] = json!(OFFSET);
        settings["alphaCrop"] = json!(crop);
        settings["polygons"] = json!(polygons);
        Ok(settings)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn alpha_threshold_and_transparency_match_import_defaults() {
        let mut p = Pixels {
            data: vec![0; 24],
            channels: 4,
            width: 3,
            height: 2,
        };
        p.data[3] = 1;
        assert_eq!(
            bounds(&p, 1),
            (
                Crop {
                    x: 0,
                    y: 0,
                    width: 3,
                    height: 2
                },
                true
            )
        );
        p.data[19] = 255;
        assert_eq!(
            bounds(&p, 1),
            (
                Crop {
                    x: 1,
                    y: 1,
                    width: 1,
                    height: 1
                },
                false
            )
        );
        p.data[23] = 254;
        assert_eq!(
            bounds(&p, 1),
            (
                Crop {
                    x: 1,
                    y: 1,
                    width: 2,
                    height: 1
                },
                true
            )
        );
    }
}
