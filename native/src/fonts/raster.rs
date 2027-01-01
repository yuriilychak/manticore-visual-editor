use super::{Batch, Result};
use base64::{Engine, engine::general_purpose::STANDARD};
use rustybuzz::{Face, ttf_parser::OutlineBuilder};
use serde_json::{Value, json};
use tiny_skia::{FillRule, Mask, PathBuilder, PathSegment, Transform};

struct Outline {
    path: PathBuilder,
    scale: f32,
    baseline: f32,
    sharp: f32,
}
impl Outline {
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

pub fn glyph(faces: &[Face<'_>], letter: &str, job: &Batch) -> Result<Value> {
    let mut chars = letter.chars();
    let Some(ch) = chars.next() else {
        return Ok(Value::Null);
    };
    if chars.next().is_some() {
        return Ok(Value::Null);
    }
    let Some((index, face, gid)) = faces
        .iter()
        .enumerate()
        .find_map(|(i, f)| f.glyph_index(ch).filter(|g| g.0 != 0).map(|g| (i, f, g)))
    else {
        return Ok(Value::Null);
    };
    let scale = job.size / f64::from(face.units_per_em());
    let metrics = face.tables().hhea;
    let mut result = json!({
        "letter": letter, "sourceId": job.fonts[index],
        "fontWidth": f64::from(face.glyph_hor_advance(gid).unwrap_or_default()) * scale,
        "fontHeight": (f64::from(metrics.ascender) - f64::from(metrics.descender)) * scale,
        "width": 0, "height": 0, "trimOffsetLeft": 0, "trimOffsetTop": 0
    });
    let mut outline = Outline {
        path: PathBuilder::new(),
        scale: scale as f32,
        baseline: (f64::from(metrics.ascender) * scale).ceil() as f32,
        sharp: (job.sharp / 100.) as f32,
    };
    if face.outline_glyph(gid, &mut outline).is_none() {
        return Ok(result);
    }
    let Some(path) = outline.path.finish() else {
        return Ok(result);
    };
    let bounds = path.compute_tight_bounds().ok_or("Invalid glyph bounds")?;
    let x = bounds.left().floor();
    let y = bounds.top().floor();
    let w = (bounds.right().ceil() - x) as u32;
    let h = (bounds.bottom().ceil() - y) as u32;
    if w == 0 || h == 0 {
        return Ok(result);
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
        return Ok(result);
    }
    result["width"] = json!(right - left);
    result["height"] = json!(bottom - top);
    result["trimOffsetLeft"] = json!(-x - left as f32);
    result["trimOffsetTop"] = json!(-y - top as f32);
    if job.masks {
        let alpha = rows
            .skip(top)
            .take(bottom - top)
            .flat_map(|r| r[left..right].iter().copied())
            .collect::<Vec<_>>();
        result["alpha"] = json!(STANDARD.encode(alpha));
    }
    if job.outline {
        result["commands"] = Value::Array(
            path.segments()
                .map(|segment| match segment {
                    PathSegment::MoveTo(p) => json!({"type":"M","x":p.x,"y":p.y}),
                    PathSegment::LineTo(p) => json!({"type":"L","x":p.x,"y":p.y}),
                    PathSegment::QuadTo(a, p) => {
                        json!({"type":"Q","x1":a.x,"y1":a.y,"x":p.x,"y":p.y})
                    }
                    PathSegment::CubicTo(a, b, p) => {
                        json!({"type":"C","x1":a.x,"y1":a.y,"x2":b.x,"y2":b.y,"x":p.x,"y":p.y})
                    }
                    PathSegment::Close => json!({"type":"Z"}),
                })
                .collect(),
        );
    }
    Ok(result)
}
