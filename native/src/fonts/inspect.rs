//! Font dialog thumbnails and asset import share one bounded inspection cache.
use super::{raster, source};
use rayon::prelude::*;
use rustybuzz::{
    Face, UnicodeBuffer,
    ttf_parser::{GlyphId, name_id},
};
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::VecDeque,
    fs,
    io::Read,
    path::{Path, PathBuf},
};
use tiny_skia::{FillRule, Mask, Transform};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    file_path: PathBuf,
    asset_path: Option<PathBuf>,
}

struct Inspection {
    source: Vec<u8>,
    preview: Vec<u8>,
    info: Vec<u8>,
}

#[derive(Default)]
pub struct Cache(VecDeque<Inspection>);

impl Cache {
    pub fn run(
        &mut self,
        tasks: &[Task],
        blocks: &[(String, u32, u32)],
        samples: &[String],
    ) -> Vec<Vec<u8>> {
        let mut results = Vec::new();
        for chunk in tasks.chunks(4) {
            let batch: Vec<_> = chunk
                .par_iter()
                .map(|task| {
                    let source = read_source(&task.file_path)?;
                    if let Some(saved) = self.0.iter().find(|s| s.source == source) {
                        return Some((saved.output(task), None));
                    }
                    let inspection = inspect(source, blocks, samples)?;
                    let output = inspection.output(task);
                    Some((output, Some(inspection)))
                })
                .collect();
            for entry in batch {
                let (output, inspection) = entry.unwrap_or_default();
                results.push(output);
                if let Some(inspection) = inspection {
                    self.0.push_back(inspection);
                    while self.0.len() > 16
                        || self
                            .0
                            .iter()
                            .map(|s| s.source.len() + s.preview.len() + s.info.len())
                            .sum::<usize>()
                            > 32 * 1024 * 1024
                    {
                        self.0.pop_front();
                    }
                }
            }
        }
        results
    }
}

fn read_source(path: &Path) -> Option<Vec<u8>> {
    let file = fs::File::open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() > source::MAX_BYTES as u64 {
        return None;
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    file.take(source::MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (bytes.len() <= source::MAX_BYTES).then_some(bytes)
}

impl Inspection {
    fn output(&self, task: &Task) -> Vec<u8> {
        let Some(dir) = &task.asset_path else {
            return self.preview.clone();
        };
        // Never remove an existing asset. Only clean up a directory we created.
        let create = || -> std::io::Result<()> {
            if let Some(parent) = dir.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::create_dir(dir)?;
            let save = || {
                fs::write(dir.join("source"), &self.source)?;
                fs::write(dir.join("preview.png"), &self.preview)?;
                fs::write(dir.join("font-info.json"), &self.info)
            };
            let result = save();
            if result.is_err() {
                let _ = fs::remove_dir_all(dir);
            }
            result
        };
        match create() {
            Ok(()) => vec![1],
            Err(error) => error.to_string().into_bytes(),
        }
    }
}

fn inspect(
    bytes: Vec<u8>,
    blocks: &[(String, u32, u32)],
    samples: &[String],
) -> Option<Inspection> {
    // Retain the original wrapper for byte-exact publication. Ordinary sfnt
    // files can be inspected in place.
    let normalized;
    let data = if source::sfnt(&bytes) {
        bytes.as_slice()
    } else {
        normalized = source::normalize(bytes.clone()).ok()?;
        &normalized
    };
    let face = Face::from_slice(data, 0)?;
    let cmap = face
        .tables()
        .cmap?
        .subtables
        .into_iter()
        .filter(|s| s.is_unicode())
        .min_by_key(|s| match (s.platform_id as u16, s.encoding_id) {
            (3, 10) => 0,
            (0, 6) => 1,
            (0, 4) => 2,
            (3, 1) => 3,
            (0, 3) => 4,
            _ => 5,
        })?;
    let mut points = Vec::new();
    cmap.codepoints(|cp| {
        if cp <= 0x10ffff {
            points.push(cp);
        }
    });
    points.sort_unstable();
    points.dedup();
    let mut ranges: Vec<[u32; 2]> = Vec::new();
    for &point in &points {
        match ranges.last_mut() {
            Some(range) if range[1] + 1 == point => range[1] = point,
            _ => ranges.push([point, point]),
        }
    }
    let counts = blocks
        .iter()
        .map(|(name, start, end)| {
            let count = points
                .partition_point(|p| p <= end)
                .saturating_sub(points.partition_point(|p| p < start));
            json!({"name":name,"glyphCount":count})
        })
        .collect::<Vec<_>>();
    let sample = samples
        .iter()
        .find(|s| {
            s.chars()
                .all(|c| face.glyph_index(c).is_some_and(|g| g.0 != 0))
        })
        .cloned()
        .unwrap_or_else(|| {
            points
                .iter()
                .copied()
                .filter(|&cp| cp >= 0x21)
                .filter_map(char::from_u32)
                .filter(|&c| {
                    face.glyph_index(c)
                        .and_then(|g| face.glyph_bounding_box(g))
                        .is_some_and(|r| r.x_max > r.x_min)
                })
                .take(2)
                .collect()
        });
    let preview = thumbnail(&face, &sample)?;
    let info = json!({"version":1,"familyName":source::name(&face,name_id::FAMILY)?,
        "subfamilyName":source::name(&face,name_id::SUBFAMILY)?,
        "postscriptName":source::name(&face,name_id::POST_SCRIPT_NAME)?,
        "glyphCount":face.number_of_glyphs(),"codePointRanges":ranges,"unicodeBlocks":counts});
    let mut info = serde_json::to_vec_pretty(&info).ok()?;
    info.push(b'\n');
    Some(Inspection {
        source: bytes,
        preview,
        info,
    })
}

fn thumbnail(face: &Face<'_>, text: &str) -> Option<Vec<u8>> {
    let mut buffer = UnicodeBuffer::new();
    buffer.push_str(text);
    buffer.guess_segment_properties();
    let run = rustybuzz::shape(face, &[], buffer);
    let mut pen = 0f32;
    let mut paths = Vec::new();
    let mut bounds: Option<tiny_skia::Rect> = None;
    for (glyph, pos) in run.glyph_infos().iter().zip(run.glyph_positions()) {
        let origin = pen + pos.x_offset as f32;
        pen += pos.x_advance as f32;
        let mut outline = raster::Outline::default();
        face.outline_glyph(GlyphId(glyph.glyph_id as u16), &mut outline)?;
        let path = outline
            .finish()?
            .transform(Transform::from_translate(origin, -(pos.y_offset as f32)))?;
        let rect = path.compute_tight_bounds()?;
        bounds = Some(match bounds {
            Some(old) => old.join(&rect)?,
            None => rect,
        });
        paths.push(path);
    }
    let rect = bounds?;
    let scale = 192. / rect.width().max(rect.height());
    if !scale.is_finite() {
        return None;
    }
    let transform = Transform::from_row(
        scale,
        0.,
        0.,
        scale,
        128. - (rect.left() + rect.right()) * scale / 2.,
        128. - (rect.top() + rect.bottom()) * scale / 2.,
    );
    let mut mask = Mask::new(256, 256)?;
    for path in paths {
        mask.fill_path(&path, FillRule::Winding, true, transform);
    }
    if !mask.data().iter().any(|&a| a != 0) {
        return None;
    }
    let pixels = mask
        .data()
        .iter()
        .flat_map(|&a| if a == 0 { [0; 4] } else { [255, 255, 255, a] })
        .collect::<Vec<_>>();
    let mut png = Vec::new();
    let mut encoder = png::Encoder::new(&mut png, 256, 256);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    encoder
        .write_header()
        .ok()?
        .write_image_data(&pixels)
        .ok()?;
    Some(png)
}

#[cfg(test)]
mod tests {
    use super::*;
    const FONT: &[u8] = include_bytes!(
        "../../../packages/project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf"
    );

    #[test]
    fn sparse_font_thumbnail_and_metadata_match_eot_wrapper() {
        let mut wrapper = vec![0; 8];
        wrapper[4..].copy_from_slice(&(FONT.len() as u32).to_le_bytes());
        wrapper.extend_from_slice(FONT);
        let blocks = [("Lycian".to_owned(), 0x10280, 0x1029f)];
        let samples = ["Aa".to_owned()];
        let ttf = inspect(FONT.to_vec(), &blocks, &samples).unwrap();
        let eot = inspect(wrapper, &blocks, &samples).unwrap();
        assert_eq!(ttf.info, eot.info);
        assert_eq!(ttf.preview, eot.preview);
        let mut decoder = png::Decoder::new(ttf.preview.as_slice())
            .read_info()
            .unwrap();
        let mut rgba = vec![0; decoder.output_buffer_size()];
        decoder.next_frame(&mut rgba).unwrap();
        assert_eq!(rgba.len(), 256 * 256 * 4);
        assert_eq!(rgba[3], 0);
        let mut visible = 0;
        for p in rgba.chunks_exact(4).filter(|p| p[3] != 0) {
            assert_eq!(p[..3], [255; 3]);
            visible += 1;
        }
        assert!(visible > 0);
        assert!(inspect(vec![0; 64], &blocks, &samples).is_none());
    }
}
