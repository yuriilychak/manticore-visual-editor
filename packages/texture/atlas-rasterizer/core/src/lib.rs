//! One surface per worker instance. Source and page contain straight RGBA8.
//! Packing guarantees disjoint shapes, even when their bounding rectangles overlap.
#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod simd;
#[cfg(target_arch = "wasm32")]
mod wasm;

const MAX_SIDE: u16 = 4096;
const MAX_POINTS: u16 = 256;
const SAMPLES: usize = 8;

#[derive(Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
enum Rotation {
    Zero,
    Cw90,
    Cw180,
    Cw270,
}

#[derive(Default)]
pub struct Surface {
    side: u16,
    page: Vec<u8>,
    width: u16,
    height: u16,
    source: Vec<u8>,
    points: Vec<[u16; 2]>,
}

impl Surface {
    /// Mutable RGBA crop allocated by prepare.
    pub fn source_mut(&mut self) -> &mut [u8] {
        &mut self.source
    }

    /// Crop-local polygon vertices allocated by prepare.
    pub fn points_mut(&mut self) -> &mut [[u16; 2]] {
        &mut self.points
    }

    pub fn into_pixels(self) -> Vec<u8> {
        self.page
    }

    pub fn start(&mut self, side: u16) -> bool {
        if !(32..=MAX_SIDE).contains(&side) || !side.is_power_of_two() {
            return false;
        }
        self.side = side;
        self.page.clear();
        self.page.resize(usize::from(side).pow(2) * 4, 0);
        self.source.clear();
        true
    }

    pub fn prepare(&mut self, width: u16, height: u16, count: u16) -> bool {
        if width == 0
            || height == 0
            || width > self.side
            || height > self.side
            || (count != 0 && !(3..=MAX_POINTS).contains(&count))
        {
            return false;
        }
        self.width = width;
        self.height = height;
        self.source
            .resize(usize::from(width) * usize::from(height) * 4, 0);
        self.points.resize(usize::from(count), [0; 2]);
        true
    }

    /// Expand a tightly packed WebCodecs crop in place, leaving transparent padding.
    /// Layout flags indicate BGRA byte order (bit 0), opaque X padding (bit 1),
    /// and premultiplied input (bit 2).
    pub fn unpack(&mut self, left: u16, top: u16, w: u16, h: u16, flags: u32) -> bool {
        if self.source.is_empty()
            || flags > 7
            || w > self.width
            || h > self.height
            || left > self.width - w
            || top > self.height - h
        {
            return false;
        }
        let full_page = w == self.width && h == self.height;
        let [left, top, w, h] = [left, top, w, h].map(usize::from);
        let stride = usize::from(self.width) * 4;
        let end = (top + h) * stride;
        self.source[end..].fill(0);
        if w == 0 || h == 0 {
            self.source.fill(0);
            return true;
        }
        let bytes = w * 4;
        if full_page {
            normalize(&mut self.source, flags);
            return true;
        }
        // Bottom-up expansion cannot overwrite an unread row.
        for row in (0..h).rev() {
            let start = (top + row) * stride;
            let dest = start + left * 4;
            self.source
                .copy_within(row * bytes..(row + 1) * bytes, dest);
            self.source[start..dest].fill(0);
            normalize(&mut self.source[dest..dest + bytes], flags);
            self.source[dest + bytes..start + stride].fill(0);
        }
        self.source[..top * stride].fill(0);
        true
    }

    pub fn draw(&mut self, x: u16, y: u16, degrees: u32) -> bool {
        let rotation = match degrees {
            0 => Rotation::Zero,
            90 => Rotation::Cw90,
            180 => Rotation::Cw180,
            270 => Rotation::Cw270,
            _ => return false,
        };
        let (dw, dh) = match rotation {
            Rotation::Zero | Rotation::Cw180 => (self.width, self.height),
            Rotation::Cw90 | Rotation::Cw270 => (self.height, self.width),
        };
        if self.source.is_empty() || x > self.side - dw || y > self.side - dh {
            return false;
        }
        let [x, y, w, h, stride] = [x, y, self.width, self.height, self.side].map(usize::from);
        if self.points.is_empty() && rotation == Rotation::Zero {
            for (row, pixels) in self.source.chunks_exact(w * 4).enumerate() {
                let start = ((y + row) * stride + x) * 4;
                self.page[start..start + pixels.len()].copy_from_slice(pixels);
            }
            return true;
        }
        if self
            .points
            .iter()
            .any(|&[px, py]| px > self.width || py > self.height)
        {
            return false;
        }
        // Integer, axis-aligned edges have constant coverage throughout each row.
        let samples = if self
            .points
            .iter()
            .zip(self.points.iter().cycle().skip(1))
            .all(|(a, b)| a[0] == b[0] || a[1] == b[1])
        {
            1
        } else {
            SAMPLES
        };
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        if w >= 4 && h >= 4 {
            self.draw_tiles(x, y, rotation, samples);
            return true;
        }
        let pixels = self.source.as_chunks::<4>().0;
        let page = self.page.as_chunks_mut::<4>().0;
        let mut deltas = vec![0.0; w + 1];
        let mut crossings = Vec::with_capacity(self.points.len());
        for row in 0..h {
            let mut coverage = 1.0;
            if !self.points.is_empty() {
                scanline(&self.points, row, samples, &mut deltas, &mut crossings);
                coverage = 0.0;
            }
            for (col, delta) in deltas[..w].iter().enumerate() {
                coverage += delta;
                if coverage <= 0.0 {
                    continue;
                }
                let (dx, dy) = match rotation {
                    Rotation::Zero => (col, row),
                    Rotation::Cw90 => (h - 1 - row, col),
                    Rotation::Cw180 => (w - 1 - col, h - 1 - row),
                    Rotation::Cw270 => (row, w - 1 - col),
                };
                let src = pixels[row * w + col];
                if src[3] == 0 {
                    continue;
                }
                let dst = (y + dy) * stride + x + dx;
                if coverage >= 1.0 {
                    page[dst] = src;
                } else {
                    let alpha = (f64::from(src[3]) * coverage).round() as u8;
                    if alpha != 0 {
                        page[dst] = [src[0], src[1], src[2], alpha];
                    }
                }
            }
        }
        true
    }
}

fn normalize(bytes: &mut [u8], flags: u32) {
    if flags == 0 {
        return;
    }
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    let bytes = if flags & 4 == 0 {
        simd::normalize_blocks(bytes, flags)
    } else {
        bytes
    };
    for pixel in bytes.as_chunks_mut::<4>().0 {
        if flags & 1 != 0 {
            pixel.swap(0, 2);
        }
        if flags & 2 != 0 {
            pixel[3] = 255;
        } else if flags & 4 != 0 && (1..255).contains(&pixel[3]) {
            let alpha = u16::from(pixel[3]);
            for channel in &mut pixel[..3] {
                *channel = ((u16::from(*channel) * 255 + alpha / 2) / alpha).min(255) as u8;
            }
        }
    }
}

// Nonzero winding. Integrate horizontal span lengths at eight vertical sample
// positions. A difference array lets a long span touch only its two endpoints.
fn scanline(
    points: &[[u16; 2]],
    row: usize,
    samples: usize,
    deltas: &mut [f64],
    crossings: &mut Vec<(f64, i16)>,
) {
    deltas.fill(0.0);
    for sample in 0..samples {
        let y = row as f64 + (sample as f64 + 0.5) / samples as f64;
        crossings.clear();
        let mut previous = points[points.len() - 1];
        for &point in points {
            let [ax, ay] = previous.map(f64::from);
            let [bx, by] = point.map(f64::from);
            previous = point;
            if (ay > y) == (by > y) {
                continue;
            }
            let x = ax + (y - ay) * (bx - ax) / (by - ay);
            crossings.push((x, if by > ay { 1 } else { -1 }));
        }
        crossings.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        let mut winding = 0i16; // At most 256 edges cross a scanline.
        for &(x, direction) in crossings.iter() {
            let before = winding;
            winding += direction;
            if before != 0 && winding != 0 {
                continue;
            }
            let sign = if before == 0 { 1.0 } else { -1.0 };
            let amount = sign / samples as f64;
            let i = x as usize;
            deltas[i] += amount * (1.0 - x.fract());
            if i + 1 < deltas.len() {
                deltas[i + 1] += amount * x.fract();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clockwise_quarters_and_raw_alpha() {
        for (angle, expected) in [
            (0, [1, 2, 3, 4, 5, 6]),
            (90, [4, 1, 5, 2, 6, 3]),
            (180, [6, 5, 4, 3, 2, 1]),
            (270, [3, 6, 2, 5, 1, 4]),
        ] {
            let mut page = Surface::default();
            assert!(page.start(32) && page.prepare(3, 2, 0));
            for (i, pixel) in page.source.as_chunks_mut::<4>().0.iter_mut().enumerate() {
                pixel.copy_from_slice(&[i as u8 + 1, 255, 10, 128]);
            }
            assert!(page.draw(2, 3, angle));
            let width = if angle % 180 == 0 { 3 } else { 2 };
            for (i, red) in expected.into_iter().enumerate() {
                let start = ((3 + i / width) * 32 + 2 + i % width) * 4;
                assert_eq!(&page.page[start..start + 4], &[red, 255, 10, 128]);
            }
        }
    }

    #[test]
    fn concave_shape_preserves_pixels_in_its_cutout() {
        let mut page = Surface::default();
        assert!(page.start(32) && page.prepare(3, 3, 6));
        page.points
            .copy_from_slice(&[[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]]);
        page.source.fill(255);
        page.page.fill(7);
        for angle in [0, 90, 180, 270] {
            assert!(page.draw(0, 0, angle));
            assert_eq!(
                page.page
                    .as_chunks::<4>()
                    .0
                    .iter()
                    .filter(|p| p[3] == 255)
                    .count(),
                5
            );
            assert_eq!(page.page[(32 + 1) * 4], 7);
            page.page.fill(7);
            page.points.reverse();
        }
    }

    #[test]
    fn diagonal_only_scales_alpha() {
        let mut page = Surface::default();
        assert!(page.start(32) && page.prepare(2, 2, 3));
        page.points.copy_from_slice(&[[0, 0], [2, 0], [0, 2]]);
        page.source.fill(255);
        assert!(page.draw(0, 0, 0));
        assert_eq!(&page.page[..8], &[255, 255, 255, 255, 255, 255, 255, 128]);
        assert_eq!(page.page[(32 + 1) * 4 + 3], 0);
    }

    #[test]
    fn unpack_expands_native_pixels_and_clears_stale_padding() {
        let mut s = Surface::default();
        assert!(s.start(32) && s.prepare(4, 3, 0));
        s.source.fill(99);
        s.source[..16].copy_from_slice(&[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
        assert!(s.unpack(1, 1, 2, 2, 1));
        let mut expected = vec![0; 48];
        expected[20..28].copy_from_slice(&[3, 2, 1, 4, 7, 6, 5, 8]);
        expected[36..44].copy_from_slice(&[11, 10, 9, 12, 15, 14, 13, 16]);
        assert_eq!(s.source, expected);
        assert!(!s.unpack(3, 1, 2, 2, 0));
        assert!(s.unpack(0, 0, 4, 3, 3));
        assert_eq!(&s.source[20..24], &[1, 2, 3, 255]);
        assert!(s.unpack(0, 0, 0, 0, 0));
        assert_eq!(s.source, vec![0; 48]);
    }

    #[test]
    fn rejects_invalid_buffers_and_placements() {
        let mut page = Surface::default();
        assert!(!page.start(8192) && !page.start(33));
        assert!(page.start(32));
        assert!(!page.prepare(2, 2, 257) && !page.prepare(u16::MAX, 2, 3));
        assert!(page.prepare(2, 3, 3));
        assert!(!page.draw(30, 0, 90) && !page.draw(0, 0, 45));
        page.points[0] = [3, 3];
        assert!(!page.draw(0, 0, 0));
    }
}
