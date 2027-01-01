//! Draw retained MATL quads in layout order. Atlas pages and frame pixels are straight RGBA.
use crate::{atlas_directory as atlas, read_u16, read_u32};
use std::collections::BTreeMap;

type Result<T> = std::result::Result<T, &'static str>;

fn number(data: &[u8], at: usize) -> Result<f64> {
    let n = f64::from_le_bytes(data[at..at + 8].try_into().unwrap());
    n.is_finite()
        .then_some(n)
        .ok_or("invalid preview coordinate")
}

struct Page<'a> {
    width: usize,
    pixels: &'a [u8],
}

struct Frame<'a> {
    width: usize,
    height: usize,
    scale: f64,
    pixels: &'a mut [u8],
    budget: usize,
}

// Edge coverage keeps a one-pixel mask visible at subpixel scales. Clamp the filter
// inside this quad so adjacent sprites and transparent margin RGB cannot bleed in.
fn axis(pixel: usize, origin: f64, length: usize, scale: f64) -> (usize, usize, f32, f32) {
    let start = pixel as f64 - origin;
    let coverage = (start + 1.0).min(length as f64 * scale) - start.max(0.0);
    let sample = ((start + 0.5) / scale - 0.5).clamp(0.0, (length - 1) as f64);
    let lo = sample as usize;
    (
        lo,
        (lo + 1).min(length - 1),
        (sample - lo as f64) as f32,
        coverage as f32,
    )
}

fn over(dst: &mut [u8], mut src: [f32; 4], tint: Option<[u8; 4]>) {
    if let Some(rgba) = tint {
        src[3] *= rgba[3] as f32 / 255.0;
        for channel in 0..3 {
            src[channel] = rgba[channel] as f32 * src[3];
        }
    }
    if src[3] <= 0.0 {
        return;
    }
    let retained = dst[3] as f32 * (1.0 - src[3] / 255.0);
    let alpha = src[3] + retained;
    if alpha < 0.5 {
        return;
    }
    for channel in 0..3 {
        dst[channel] = ((src[channel] + dst[channel] as f32 * retained) / alpha).round() as u8;
    }
    dst[3] = alpha.round() as u8;
}

impl Frame<'_> {
    fn draw(&mut self, page: &Page, quad: &[u8], x: f64, y: f64) -> Result<()> {
        let tint = (read_u16(quad, 6)? != 0).then_some((read_u32(quad, 8)? as u32).to_be_bytes());
        let sx = usize::from(read_u16(quad, 12)?);
        let sy = usize::from(read_u16(quad, 14)?);
        let w = usize::from(read_u16(quad, 16)?);
        let h = usize::from(read_u16(quad, 18)?);
        let left = x + f32::from_bits(read_u32(quad, 20)? as u32) as f64 * self.scale;
        let top = y + f32::from_bits(read_u32(quad, 24)? as u32) as f64 * self.scale;
        let right = ((left + w as f64 * self.scale).ceil() as usize).min(self.width);
        let bottom = ((top + h as f64 * self.scale).ceil() as usize).min(self.height);
        let first_x = left as usize;
        let first_y = top as usize;
        if first_x >= right || first_y >= bottom {
            return Ok(());
        }
        self.budget = self
            .budget
            .checked_sub((right - first_x) * (bottom - first_y))
            .ok_or("preview overdraw limit")?;
        // Native-size pixel-aligned quads have one contributing texel. Clip
        // first so a negative origin advances the source by the same amount.
        if self.scale == 1.0 && left.fract() == 0.0 && top.fract() == 0.0 {
            let width = (right - first_x) * 4;
            let source_x = sx + (first_x as f64 - left) as usize;
            for py in first_y..bottom {
                let start = ((sy + (py as f64 - top) as usize) * page.width + source_x) * 4;
                let output = (py * self.width + first_x) * 4;
                let dst = &mut self.pixels[output..output + width];
                for (pixel, target) in page.pixels[start..start + width]
                    .chunks_exact(4)
                    .zip(dst.chunks_exact_mut(4))
                {
                    let alpha = pixel[3];
                    if alpha == 0 {
                        continue;
                    }
                    if tint.is_none() && (target[3] == 0 || alpha == 255) {
                        target.copy_from_slice(pixel);
                    } else {
                        let a = alpha as f32;
                        over(
                            target,
                            [
                                pixel[0] as f32 * a,
                                pixel[1] as f32 * a,
                                pixel[2] as f32 * a,
                                a,
                            ],
                            tint,
                        );
                    }
                }
            }
            return Ok(());
        }
        let columns: Vec<_> = (first_x..right)
            .map(|px| axis(px, left, w, self.scale))
            .collect();
        for py in first_y..bottom {
            let (y0, y1, fy, cy) = axis(py, top, h, self.scale);
            for (px, &(x0, x1, fx, cx)) in (first_x..right).zip(&columns) {
                let mut src = [0f32; 4];
                for (row, wy) in [(y0, 1.0 - fy), (y1, fy)] {
                    for (col, wx) in [(x0, 1.0 - fx), (x1, fx)] {
                        let weight = wx * wy * cx * cy;
                        if weight == 0.0 {
                            continue;
                        }
                        let at = ((sy + row) * page.width + sx + col) * 4;
                        let pixel = &page.pixels[at..at + 4];
                        let alpha = pixel[3] as f32 * weight;
                        src[3] += alpha;
                        if tint.is_none() {
                            for c in 0..3 {
                                src[c] += pixel[c] as f32 * alpha;
                            }
                        }
                    }
                }
                let at = (py * self.width + px) * 4;
                over(&mut self.pixels[at..at + 4], src, tint);
            }
        }
        Ok(())
    }
}

/// A validated snapshot owns the uploaded buffers. Index offsets stay valid when it moves.
pub struct Preview {
    directory: Vec<u8>,
    pages: Vec<Vec<u8>>,
    index: PreviewIndex,
}

struct PreviewIndex {
    ids: BTreeMap<usize, usize>,
    offsets: Vec<u32>,
    levels: usize,
}

impl PreviewIndex {
    fn new(directory: &[u8]) -> Result<Self> {
        atlas::validate(directory)?;
        let count = read_u32(directory, 16)?;
        let levels = usize::from(read_u16(directory, 12)?);
        let mut cursor = atlas::HEADER + usize::from(read_u16(directory, 10)?) * atlas::PAGE;
        let mut ids = BTreeMap::new();
        let mut offsets = Vec::with_capacity(count * levels);
        for level in 0..levels {
            for index in 0..count {
                if level == 0 {
                    ids.insert(read_u32(directory, cursor)?, index);
                }
                offsets.push(u32::try_from(cursor).map_err(|_| "preview directory too large")?);
                cursor +=
                    atlas::GLYPH + usize::from(read_u16(directory, cursor + 6)?) * atlas::QUAD;
            }
        }
        Ok(Self {
            ids,
            offsets,
            levels,
        })
    }
}

impl Preview {
    pub fn new(directory: Vec<u8>, pages: Vec<Vec<u8>>) -> Result<Self> {
        Self::replace(directory, pages, None)
    }

    /// Empty entries reuse the immutable page at that index. Validate the
    /// complete replacement before moving anything from the active snapshot.
    pub fn replace(
        directory: Vec<u8>,
        mut pages: Vec<Vec<u8>>,
        previous: Option<&mut Self>,
    ) -> Result<Self> {
        let index = PreviewIndex::new(&directory)?;
        if pages.len() != usize::from(read_u16(&directory, 10)?) {
            return Err("invalid preview page count");
        }
        let mut total = directory.len();
        for (i, page) in pages.iter().enumerate() {
            let length = if page.is_empty() {
                previous
                    .as_ref()
                    .and_then(|old| old.pages.get(i))
                    .ok_or("Missing retained page")?
                    .len()
            } else {
                page.len()
            };
            total = total.checked_add(length).ok_or("Preview too large")?;
            if total > 512 * 1024 * 1024
                || length != read_u32(&directory, atlas::HEADER + i * atlas::PAGE + 4)?
            {
                return Err("invalid preview page length");
            }
        }
        if let Some(old) = previous {
            for (i, page) in pages.iter_mut().enumerate() {
                if page.is_empty() {
                    *page = std::mem::take(&mut old.pages[i]);
                }
            }
        }
        Ok(Self {
            directory,
            pages,
            index,
        })
    }

    pub fn frame(&self, request: &[u8]) -> Result<Vec<u8>> {
        let pages = self
            .pages
            .iter()
            .enumerate()
            .map(|(i, pixels)| {
                Ok(Page {
                    width: read_u16(&self.directory, atlas::HEADER + i * atlas::PAGE)?.into(),
                    pixels,
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let mut output = vec![0; frame_length(request)?];
        draw(&self.directory, &pages, &self.index, request, &mut output)?;
        Ok(output)
    }
}

fn frame_length(request: &[u8]) -> Result<usize> {
    let width = read_u32(request, 8)?;
    let height = read_u32(request, 12)?;
    if !(1..=32767).contains(&width)
        || !(1..=32767).contains(&height)
        || width * height > 16_777_216
    {
        return Err("invalid preview dimensions");
    }
    Ok(width * height * 4)
}

#[cfg(test)]
fn render(directory: &[u8], pixels: &[u8], request: &[u8], output: &mut [u8]) -> Result<()> {
    let index = PreviewIndex::new(directory)?;
    let mut cursor = atlas::HEADER;
    let mut remaining = pixels;
    let mut pages = Vec::new();
    for _ in 0..read_u16(directory, 10)? {
        let len = read_u32(directory, cursor + 4)?;
        let (data, rest) = remaining
            .split_at_checked(len)
            .ok_or("missing page pixels")?;
        pages.push(Page {
            width: read_u16(directory, cursor)?.into(),
            pixels: data,
        });
        remaining = rest;
        cursor += atlas::PAGE;
    }
    if !remaining.is_empty() {
        return Err("trailing page pixels");
    }
    draw(directory, &pages, &index, request, output)
}

// PRV1 has a 48-byte header and ordered 20-byte (scalar, x, y) records.
fn draw(
    directory: &[u8],
    pages: &[Page],
    index: &PreviewIndex,
    request: &[u8],
    output: &mut [u8],
) -> Result<()> {
    if request.len() < 48 || &request[..4] != b"PRV1" {
        return Err("invalid preview header");
    }
    let level = read_u32(request, 4)?;
    let width = read_u32(request, 8)?;
    let height = read_u32(request, 12)?;
    let scale = number(request, 16)?;
    let left = number(request, 24)?;
    let top = number(request, 32)?;
    let shift = number(request, 40)?;
    let (items, tail) = request[48..].as_chunks::<20>();
    if !tail.is_empty()
        || items.len() > 1_000_000
        || output.len() != frame_length(request)?
        || scale <= 0.0
        || scale > 4096.0
    {
        return Err("invalid preview frame");
    }
    if level >= index.levels {
        return Err("missing preview size");
    }
    output.fill(0);
    let mut frame = Frame {
        width,
        height,
        scale,
        pixels: output,
        budget: 128 * 1024 * 1024,
    };
    let mut layers = 0;
    for item in items {
        let glyph = index
            .ids
            .get(&read_u32(item, 0)?)
            .ok_or("missing preview glyph")?;
        let at = index.offsets[level * index.ids.len() + glyph] as usize;
        let page = &pages[usize::from(read_u16(directory, at + 4)?)];
        let start = at + atlas::GLYPH;
        let end = start + usize::from(read_u16(directory, at + 6)?) * atlas::QUAD;
        let quads = &directory[start..end];
        let x = number(item, 4)? - left;
        let y = number(item, 12)? - top + shift;
        if !x.is_finite() || !y.is_finite() {
            return Err("overflowing preview position");
        }
        layers += quads.len() / atlas::QUAD;
        if layers > 2_000_000 {
            return Err("too many preview layers");
        }
        for quad in quads.as_chunks::<{ atlas::QUAD }>().0 {
            frame.draw(page, quad, x, y)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (Vec<u8>, Vec<u8>, Vec<u8>) {
        let mut dir = b"MATL".to_vec();
        for v in [
            1u16, 0, 0, 1, 1, 0, 1, 0, 3, 1, 12, 0, 65, 0, 0, 1, 2, 1, 0, 0, 0, 0, 0, 0, 5, 0, 0,
            0, 0, 0, 2, 1, 0, 0, 0, 0,
        ] {
            dir.extend(v.to_le_bytes());
        }
        let mut request = b"PRV1".to_vec();
        for v in [0u32, 4, 1] {
            request.extend(v.to_le_bytes());
        }
        for v in [1f64, 0., 0., 0.] {
            request.extend(v.to_le_bytes());
        }
        request.extend(65u32.to_le_bytes());
        request.extend([0; 16]);
        (
            dir,
            vec![255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 255],
            request,
        )
    }

    #[test]
    fn retained_preview_reuses_validated_pages_and_rejects_bad_frames() {
        let (directory, pixels, mut request) = fixture();
        assert!(Preview::new(directory.clone(), vec![]).is_err());
        assert!(Preview::new(directory.clone(), vec![vec![0; 11]]).is_err());
        let mut expected = vec![0; 16];
        render(&directory, &pixels, &request, &mut expected).unwrap();
        let preview = Preview::new(directory, vec![pixels]).unwrap();
        assert_eq!(preview.frame(&request).unwrap(), expected);
        assert!(preview.frame(&request[..12]).is_err());
        assert_eq!(preview.frame(&request).unwrap(), expected);
        request[8..16].fill(255);
        assert!(preview.frame(&request).is_err());
    }

    #[test]
    fn replacement_validates_before_moving_retained_pages() {
        let (directory, pixels, request) = fixture();
        let address = pixels.as_ptr();
        let mut old = Preview::new(directory.clone(), vec![pixels]).unwrap();
        let frame = old.frame(&request).unwrap();
        assert!(Preview::replace(directory.clone(), vec![vec![1]], Some(&mut old)).is_err());
        assert_eq!(old.frame(&request).unwrap(), frame);
        let new = Preview::replace(directory, vec![vec![]], Some(&mut old)).unwrap();
        assert_eq!(new.pages[0].as_ptr(), address);
        assert_eq!(new.frame(&request).unwrap(), frame);
    }

    #[test]
    fn aligned_clip_and_blend_preserve_straight_alpha() {
        let (dir, mut pixels, mut request) = fixture();
        pixels[7] = 128;
        request[52..60].copy_from_slice(&(-1f64).to_le_bytes());
        let mut out = [0; 16];
        render(&dir, &pixels, &request, &mut out).unwrap();
        assert_eq!(&out[..4], [0, 255, 0, 128]);
        assert_eq!(&out[4..], [0; 12]);
        request.extend_from_within(48..);
        render(&dir, &pixels, &request, &mut out).unwrap();
        assert_eq!(&out[..4], [0, 255, 0, 192]);
    }

    #[test]
    fn fractional_coverage_ignores_hidden_rgb_and_neighbors() {
        let (dir, pixels, mut request) = fixture();
        let mut out = [255; 16];
        request[52..60].copy_from_slice(&0.5f64.to_le_bytes());
        render(&dir, &pixels, &request, &mut out).unwrap();
        assert_eq!(
            out,
            [255, 0, 0, 128, 255, 0, 0, 128, 0, 0, 0, 0, 0, 0, 0, 0]
        );
        request[52..60].copy_from_slice(&(-0.5f64).to_le_bytes());
        render(&dir, &pixels, &request, &mut out).unwrap();
        assert_eq!(&out[..4], [255, 0, 0, 128]);
        assert_eq!(&out[4..], [0; 12]);
    }

    #[test]
    fn scaled_tinted_masks_blend_in_order() {
        let (mut dir, pixels, mut request) = fixture();
        dir[6] = 1;
        dir[34] = 2;
        dir[52] = 0;
        dir[54] = 1;
        dir[56..60].copy_from_slice(&0xff0000ffu32.to_le_bytes());
        dir.extend_from_within(48..76);
        dir[84..88].copy_from_slice(&0x0000ff80u32.to_le_bytes());
        request[16..24].copy_from_slice(&2f64.to_le_bytes());
        let mut out = [0; 16];
        render(&dir, &pixels, &request, &mut out).unwrap();
        assert_eq!(&out[..4], [127, 0, 128, 255]);
        assert_eq!(out[15], 0);
    }

    #[test]
    fn rejects_incomplete_buffers_and_invalid_positions() {
        let (dir, pixels, mut request) = fixture();
        let mut out = [0; 16];
        for n in 0..request.len() {
            if n != 48 {
                assert!(render(&dir, &pixels, &request[..n], &mut out).is_err());
            }
        }
        assert!(render(&dir, &pixels[1..], &request, &mut out).is_err());
        assert!(render(&dir, &pixels, &request, &mut out[1..]).is_err());
        request[4] = 1;
        assert!(render(&dir, &pixels, &request, &mut out).is_err());
        request[4] = 0;
        request[60..68].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(render(&dir, &pixels, &request, &mut out).is_err());
    }
}
