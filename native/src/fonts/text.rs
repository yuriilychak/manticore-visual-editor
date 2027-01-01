use super::{Batch, Fonts, Result, raster};
use bitmap_font_compositor::{
    self as core,
    glyph_build::{TextRaster, build_text},
};
use rayon::prelude::*;
use serde::Deserialize;

#[derive(Deserialize)]
struct Request {
    #[serde(flatten)]
    batch: Batch,
    #[serde(default)]
    bounds: bool,
    stroke: Option<(f32, u16)>,
}

impl Fonts {
    pub(super) fn text(&self, header: &[u8], style: &[u8]) -> Result<Vec<Vec<u8>>> {
        let Request {
            batch,
            bounds,
            stroke,
        } = serde_json::from_slice(header).map_err(|_| "Invalid text header")?;
        let faces = self.faces(&batch)?;
        if batch.letters.is_empty() {
            return Err("Empty text request");
        }
        let outputs = batch
            .letters
            .par_iter()
            .map(|letter| {
                let Some(glyph) = raster::glyph(&faces, letter, &batch, true)? else {
                    return Ok(Vec::new()); // system fallback
                };
                if glyph.basic.is_empty() {
                    return Ok(vec![0]);
                } // advance only
                let left = glyph.trim_offset_left;
                let top = glyph.trim_offset_top;
                let outline = match (stroke, glyph.path) {
                    (Some((width, flags)), Some(path)) => {
                        let mut bytes = core::stroke_path(path, width, flags)?;
                        let x = i32::from_le_bytes(bytes[..4].try_into().unwrap());
                        let y = i32::from_le_bytes(bytes[4..8].try_into().unwrap());
                        for (dst, trim) in bytes[..8].chunks_exact_mut(2).zip([left, top, x, y]) {
                            dst.copy_from_slice(
                                &i16::try_from(trim)
                                    .map_err(|_| "Invalid stroke trim")?
                                    .to_le_bytes(),
                            );
                        }
                        Some(bytes)
                    }
                    _ => None,
                };
                let binary = build_text(
                    style,
                    TextRaster {
                        letter: letter.chars().next().unwrap(),
                        basic: &glyph.basic,
                        stroke: outline.as_deref(),
                    },
                )?;
                let mut output = Vec::with_capacity(8 + binary.len() + if bounds { 16 } else { 0 });
                output.extend(left.to_le_bytes());
                output.extend(top.to_le_bytes());
                output.extend_from_slice(&binary);
                if bounds {
                    output.extend(
                        core::text_bounds(&binary, left, top)?
                            .into_iter()
                            .flat_map(i32::to_le_bytes),
                    );
                }
                Ok(output)
            })
            .collect::<Result<Vec<_>>>()?;
        if outputs.iter().map(Vec::len).sum::<usize>() > 256 * 1024 * 1024 {
            return Err("Compositor output exceeds 256 MiB");
        }
        Ok(outputs)
    }
}
