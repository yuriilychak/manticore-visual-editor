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
struct Crop {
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

fn bounds(p: &Pixels) -> (Crop, bool) {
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
            if pixel[3] <= 1 {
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

fn inspect_one(path: &Path) -> Option<Inspection> {
    let format = path.extension()?.to_str()?.to_ascii_lowercase();
    let pixels = decode(path, &format, None).ok()??;
    let (crop, crop_has_transparency) = bounds(&pixels);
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
            bounds(&p),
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
            bounds(&p),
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
            bounds(&p),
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
