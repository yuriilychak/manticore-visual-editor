use super::{Batch, Result};
use rustybuzz::{Face, ttf_parser::OutlineBuilder};
use serde::Serialize;

use tiny_skia::{FillRule, Mask, Path, PathBuilder, Transform};

pub(super) struct Outline {
    path: PathBuilder,
    scale: f32,
    baseline: f32,
    sharp: f32,
}
impl Default for Outline {
    fn default() -> Self {
        Self {
            path: PathBuilder::new(),
            scale: 1.,
            baseline: 0.,
            sharp: 0.,
        }
    }
}
impl Outline {
    pub(super) fn finish(self) -> Option<Path> {
        self.path.finish()
    }
    fn point(&self, x: f32, y: f32) -> (f32, f32) {
        let snap = |v: f32| v + self.sharp * ((v + 0.5).floor() - v);
        (snap(x * self.scale), snap(self.baseline - y * self.scale))
    }
}
impl OutlineBuilder for Outline {
    fn move_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.point(x, y);
        self.path.move_to(x, y)
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let (x, y) = self.point(x, y);
        self.path.line_to(x, y)
    }
    fn quad_to(&mut self, a: f32, b: f32, x: f32, y: f32) {
        let (a, b) = self.point(a, b);
        let (x, y) = self.point(x, y);
        self.path.quad_to(a, b, x, y)
    }
    fn curve_to(&mut self, a: f32, b: f32, c: f32, d: f32, x: f32, y: f32) {
        let (a, b) = self.point(a, b);
        let (c, d) = self.point(c, d);
        let (x, y) = self.point(x, y);
        self.path.cubic_to(a, b, c, d, x, y)
    }
    fn close(&mut self) {
        self.path.close()
    }
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Glyph<'a> {
    pub letter: &'a str,
    source_id: usize,
    font_width: f64,
    font_height: f64,
    width: usize,
    height: usize,
    pub trim_offset_left: i32,
    pub trim_offset_top: i32,
    #[serde(skip)]
    pub basic: Vec<u8>,
    #[serde(skip)]
    pub path: Option<Path>,
}

pub fn glyph<'a>(
    faces: &[Face<'_>],
    letter: &'a str,
    job: &Batch,
    masks: bool,
) -> Result<Option<Glyph<'a>>> {
    let mut chars = letter.chars();
    let Some(ch) = chars.next() else {
        return Ok(None);
    };
    if chars.next().is_some() {
        return Ok(None);
    }
    let Some((index, face, gid)) = faces
        .iter()
        .enumerate()
        .find_map(|(i, f)| f.glyph_index(ch).filter(|g| g.0 != 0).map(|g| (i, f, g)))
    else {
        return Ok(None);
    };
    let scale = job.size / f64::from(face.units_per_em());
    let metrics = face.tables().hhea;
    let mut result = Glyph {
        letter,
        source_id: job.fonts[index],
        font_width: f64::from(face.glyph_hor_advance(gid).unwrap_or_default()) * scale,
        font_height: (f64::from(metrics.ascender) - f64::from(metrics.descender)) * scale,
        ..Default::default()
    };
    let mut outline = Outline {
        path: PathBuilder::new(),
        scale: scale as f32,
        baseline: (f64::from(metrics.ascender) * scale).ceil() as f32,
        sharp: (job.sharp / 100.) as f32,
    };
    if face.outline_glyph(gid, &mut outline).is_none() {
        return Ok(Some(result));
    }
    let Some(path) = outline.path.finish() else {
        return Ok(Some(result));
    };
    let bounds = path.compute_tight_bounds().ok_or("Invalid glyph bounds")?;
    let x = bounds.left().floor();
    let y = bounds.top().floor();
    let w = (bounds.right().ceil() - x) as u32;
    let h = (bounds.bottom().ceil() - y) as u32;
    if w == 0 || h == 0 {
        return Ok(Some(result));
    }
    if w.max(h) > 4096 || u64::from(w) * u64::from(h) * job.letters.len() as u64 > 16777216 {
        return Err("Glyph exceeds mask budget");
    }
    let mut mask = Mask::new(w, h).ok_or("Invalid mask")?;
    mask.fill_path(
        &path,
        FillRule::Winding,
        true,
        Transform::from_translate(-x, -y),
    );
    let (mut left, mut top, mut right, mut bottom) = (w as usize, h as usize, 0, 0);
    let rows = mask.data().chunks_exact(w as usize);
    for (j, row) in rows.clone().enumerate() {
        if let Some(i) = row.iter().position(|&a| a != 0) {
            left = left.min(i);
            top = top.min(j);
            right = right.max(row.iter().rposition(|&a| a != 0).unwrap() + 1);
            bottom = j + 1;
        }
    }
    if bottom == 0 {
        return Ok(Some(result));
    }
    result.width = right - left;
    result.height = bottom - top;
    result.trim_offset_left = -x as i32 - left as i32;
    result.trim_offset_top = -y as i32 - top as i32;
    if masks {
        let mut pixels = Vec::with_capacity(4 + result.width * result.height * 4);
        pixels.extend((result.width as u16).to_le_bytes());
        pixels.extend((result.height as u16).to_le_bytes());
        for &alpha in rows
            .skip(top)
            .take(result.height)
            .flat_map(|row| &row[left..right])
        {
            pixels.extend(if alpha == 0 {
                [0; 4]
            } else {
                [255, 255, 255, alpha]
            });
        }
        result.basic = pixels;
        result.path = Some(path);
    }
    Ok(Some(result))
}
