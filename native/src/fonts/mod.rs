mod compose;
pub use compose::compose;
mod project;
mod raster;
mod source;
use rayon::prelude::*;
use rustybuzz::{Face, Variation, ttf_parser::Tag};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, io::Read};

type Result<T> = std::result::Result<T, &'static str>;
#[derive(Default)]
pub struct Fonts {
    sources: Vec<Vec<u8>>,
    preview: Option<bitmap_font_compositor::Preview>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    fonts: Vec<usize>,
    letters: Vec<String>,
    size: f64,
    sharp: f64,
    #[serde(default)]
    axes: BTreeMap<String, f32>,
    masks: bool,
    outline: bool,
}
#[derive(Deserialize)]
pub struct Pairs {
    font: usize,
    text: String,
    start: usize,
    end: usize,
    size: f64,
    #[serde(default)]
    axes: BTreeMap<String, f32>,
}
impl Fonts {
    pub fn open(
        &mut self,
        input: &mut impl Read,
        length: usize,
        fallback: Option<&str>,
        validate: bool,
    ) -> Result<Value> {
        if length > source::MAX_BYTES {
            return Err("Font exceeds 64 MiB");
        }
        let mut data = vec![0; length];
        input.read_exact(&mut data).map_err(|_| "Incomplete font")?;
        let data = source::normalize(data)?;
        let mut info = source::describe(&data, fallback)?;
        if !validate {
            if let Some(id) = self.sources.iter().position(|bytes| *bytes == data) {
                info["nativeId"] = json!(id);
                return Ok(info);
            }
            if self.sources.len() >= 256
                || self.sources.iter().map(Vec::len).sum::<usize>() + data.len() > 256 * 1024 * 1024
            {
                return Err("Font session capacity exceeded");
            }
            info["nativeId"] = json!(self.sources.len());
            self.sources.push(data);
        }
        Ok(info)
    }
    fn face(&self, id: usize, axes: &BTreeMap<String, f32>) -> Result<Face<'_>> {
        let data = self.sources.get(id).ok_or("Unknown native font")?;
        let mut face = Face::from_slice(data, 0).ok_or("Invalid native font")?;
        let mut variations = Vec::new();
        for (tag, &value) in axes {
            if !value.is_finite() {
                return Err("Invalid axis value");
            }
            let tag = Tag::from_bytes(tag.as_bytes().try_into().map_err(|_| "Invalid axis tag")?);
            variations.push(Variation { tag, value });
        }
        face.set_variations(&variations);
        Ok(face)
    }
    pub fn raster(&self, job: Batch) -> Result<Value> {
        if job.letters.len() > 128
            || job.fonts.is_empty()
            || job.fonts.len() > 256
            || !(0.0..=4096.).contains(&job.size)
            || job.size == 0.
            || !job.sharp.is_finite()
            || (job.size * 3.).ceil().powi(2) * job.letters.len() as f64 > 16777216.
        {
            return Err("Invalid glyph batch");
        }
        let faces = job
            .fonts
            .iter()
            .map(|&id| self.face(id, &job.axes))
            .collect::<Result<Vec<_>>>()?;
        let glyphs = job
            .letters
            .par_iter()
            .map(|letter| raster::glyph(&faces, letter, &job))
            .collect::<Result<Vec<_>>>()?;
        Ok(Value::Array(glyphs))
    }
    pub fn pairs(&self, job: Pairs) -> Result<Value> {
        let face = self.face(job.font, &job.axes)?;
        let chars: Vec<_> = job.text.chars().collect();
        if chars.len() > 65536
            || job.start > job.end
            || job.end > chars.len()
            || (job.end - job.start) * chars.len() > 65536
        {
            return Err("Invalid kerning range");
        }
        let indices = chars
            .iter()
            .map(|&ch| face.glyph_index(ch).filter(|g| g.0 != 0))
            .collect::<Vec<_>>();
        let legacy = face.tables().kern.filter(|_| face.tables().gpos.is_none());
        let rows = chars[job.start..job.end]
            .par_iter()
            .enumerate()
            .map(|(i, &first)| {
                let mut row = Vec::new();
                let Some(left) = indices[i + job.start] else {
                    return row;
                };
                let Some(advance) = face.glyph_hor_advance(left) else {
                    return row;
                };
                let mut buffer = rustybuzz::UnicodeBuffer::new();
                let mut plans = Vec::new();
                for (&target, right) in chars.iter().zip(&indices) {
                    let Some(right) = right else { continue };
                    let amount = if let Some(kern) = &legacy {
                        kern.subtables
                            .into_iter()
                            .filter(|s| s.horizontal && !s.has_cross_stream && !s.variable)
                            .filter_map(|s| s.glyphs_kerning(left, *right))
                            .map(i32::from)
                            .sum::<i32>()
                    } else {
                        buffer.set_flags(rustybuzz::BufferFlags::PRESERVE_DEFAULT_IGNORABLES);
                        buffer.add(first, 0);
                        buffer.add(target, 1);
                        buffer.guess_segment_properties();
                        let key = (buffer.direction(), buffer.script());
                        let idx = plans
                            .iter()
                            .position(|(k, _)| *k == key)
                            .unwrap_or_else(|| {
                                let plan =
                                    rustybuzz::ShapePlan::new(&face, key.0, Some(key.1), None, &[]);
                                plans.push((key, plan));
                                plans.len() - 1
                            });
                        let run = rustybuzz::shape_with_plan(&face, &plans[idx].1, buffer);
                        // Substitution and ligature advances are not pair kerning.
                        let amount = match run.glyph_infos() {
                            [a, b]
                                if a.glyph_id == u32::from(left.0)
                                    && b.glyph_id == u32::from(right.0) =>
                            {
                                run.glyph_positions()[0].x_advance - i32::from(advance)
                            }
                            _ => 0,
                        };
                        buffer = run.clear();
                        amount
                    };
                    if amount != 0 {
                        row.push(json!({
                            "first":first as u32, "target":target as u32, "amount":amount,
                            "size":job.size,"unitsPerEm":face.units_per_em()
                        }));
                    }
                }
                row
            })
            .collect::<Vec<_>>();
        Ok(Value::Array(rows.into_iter().flatten().collect()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::{Engine, engine::general_purpose::STANDARD};
    const FONT: &[u8] = include_bytes!(
        "../../../packages/project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf"
    );

    #[test]
    fn normalization_checks_collection_offsets_and_unwraps_eot() {
        let mut eot = vec![0; 8];
        eot[4..].copy_from_slice(&(FONT.len() as u32).to_le_bytes());
        eot.extend_from_slice(FONT);
        assert_eq!(source::normalize(eot).unwrap(), FONT);
        let mut ttc = b"ttcf\0\x01\0\0\0\0\0\x02\0\0\0\x14\0\0\0\x14".to_vec();
        ttc.extend_from_slice(FONT);
        let tables = u16::from_be_bytes([FONT[4], FONT[5]]) as usize;
        for i in 0..tables {
            let at = 40 + i * 16;
            let offset = u32::from_be_bytes(ttc[at..at + 4].try_into().unwrap());
            ttc[at..at + 4].copy_from_slice(&(offset + 20).to_be_bytes());
        }
        let parsed = source::normalize(ttc.clone()).unwrap();
        assert_eq!(
            source::describe(&parsed, None).unwrap()["family"],
            "Noto Sans Lycian Regular"
        );
        assert_eq!(
            parsed
                .as_chunks::<4>()
                .0
                .iter()
                .fold(0u32, |sum, b| sum.wrapping_add(u32::from_be_bytes(*b))),
            0xb1b0afba
        );
        ttc[40..44].fill(255);
        assert!(source::normalize(ttc).is_err());
        assert!(source::normalize(vec![0; 12]).is_err());
    }

    #[test]
    fn parallel_masks_preserve_order_advances_and_missing_glyphs() {
        let mut fonts = Fonts::default();
        let info = fonts
            .open(&mut &FONT[..], FONT.len(), Some("Fallback"), true)
            .unwrap();
        assert_eq!(info["family"], "Noto Sans Lycian Regular");
        assert!(fonts.sources.is_empty());
        fonts.open(&mut &FONT[..], FONT.len(), None, false).unwrap();
        let render = |threads, masks| {
            rayon::ThreadPoolBuilder::new().num_threads(threads).build().unwrap().install(||{
      fonts.raster(serde_json::from_value(json!({"fonts":[0],"letters":["𐊀"," ","⭐","𐊁"],"size":36,"sharp":50,"masks":masks,"outline":masks})).unwrap()).unwrap()
    })
        };
        let glyphs = render(1, true);
        assert_eq!(glyphs, render(4, true));
        let measured = render(2, false);
        for i in [0, 3] {
            let g = &glyphs[i];
            assert_eq!(g["sourceId"], 0);
            assert!(g["commands"].as_array().unwrap().len() > 1);
            let alpha = STANDARD.decode(g["alpha"].as_str().unwrap()).unwrap();
            assert!(alpha.iter().any(|&a| a > 0));
            assert_eq!(
                alpha.len() as u64,
                g["width"].as_u64().unwrap() * g["height"].as_u64().unwrap()
            );
            assert_eq!(measured[i]["width"], g["width"]);
            assert!(measured[i]["alpha"].is_null());
        }
        assert!(glyphs[1]["fontWidth"].as_f64().unwrap() > 0.);
        assert_eq!(glyphs[1]["width"], 0);
        assert!(glyphs[2].is_null());
    }
}
