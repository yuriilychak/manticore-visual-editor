use super::{Rotation, Surface, scanline};
use core::arch::wasm32::*;

type Pixel = [u8; 4];

impl Surface {
    pub(super) fn draw_tiles(&mut self, x: usize, y: usize, angle: Rotation, samples: usize) {
        let [w, h, stride] = [self.width, self.height, self.side].map(usize::from);
        let src = self.source.as_chunks::<4>().0;
        let dst = &mut self.page.as_chunks_mut::<4>().0[y * stride + x..];
        let mut deltas = vec![0.0; w + 1];
        let mut crossings = Vec::with_capacity(self.points.len());
        // Only four clipped rows are live at a time. Quads use the source directly.
        let mut clipped = if self.points.is_empty() {
            Vec::new()
        } else {
            vec![[0; 4]; w * 4]
        };
        for (band, rows) in src.chunks(w * 4).enumerate() {
            let top = band * 4;
            let rows = if self.points.is_empty() {
                rows
            } else {
                for (i, row) in rows.chunks_exact(w).enumerate() {
                    scanline(&self.points, top + i, samples, &mut deltas, &mut crossings);
                    clip(row, &mut clipped[i * w..(i + 1) * w], &deltas[..w]);
                }
                &clipped[..rows.len()]
            };
            let mut col = 0;
            if rows.len() == 4 * w {
                while col + 4 <= w {
                    let tile = std::array::from_fn(|i| load(&rows[i * w + col..]));
                    let (left, start, rotated) = match angle {
                        Rotation::Zero => (col, top, tile),
                        Rotation::Cw90 => (
                            h - top - 4,
                            col,
                            transpose([tile[3], tile[2], tile[1], tile[0]]),
                        ),
                        Rotation::Cw180 => (
                            w - col - 4,
                            h - top - 4,
                            std::array::from_fn(|i| {
                                let row = tile[3 - i];
                                i32x4_shuffle::<3, 2, 1, 0>(row, row)
                            }),
                        ),
                        Rotation::Cw270 => {
                            let mut transposed = transpose(tile);
                            transposed.reverse();
                            (top, w - col - 4, transposed)
                        }
                    };
                    for (i, pixels) in rotated.into_iter().enumerate() {
                        store_visible(&mut dst[(start + i) * stride + left..], pixels);
                    }
                    col += 4;
                }
            }
            // Right and bottom strips can have one to three pixels.
            for (i, row) in rows.chunks_exact(w).enumerate() {
                for (c, &pixel) in row.iter().enumerate().skip(col) {
                    if pixel[3] == 0 {
                        continue;
                    }
                    let r = top + i;
                    let (dx, dy) = match angle {
                        Rotation::Zero => (c, r),
                        Rotation::Cw90 => (h - 1 - r, c),
                        Rotation::Cw180 => (w - 1 - c, h - 1 - r),
                        Rotation::Cw270 => (r, w - 1 - c),
                    };
                    dst[dy * stride + dx] = pixel;
                }
            }
        }
    }
}

// Coverage changes only at span endpoints. Skip groups of four zero deltas,
// retaining scalar addition order and rounding at partially covered edges.
fn clip(src: &[Pixel], out: &mut [Pixel], deltas: &[f64]) {
    assert_eq!(src.len(), deltas.len());
    let mut coverage = 0.0;
    let mut i = 0;
    while i < src.len() {
        let start = i;
        while i + 4 <= src.len() {
            // SAFETY: four consecutive f64 values fit in the checked range.
            let changes = unsafe {
                v128_or(
                    v128_load(deltas.as_ptr().add(i).cast()),
                    v128_load(deltas.as_ptr().add(i + 2).cast()),
                )
            };
            if v128_any_true(changes) {
                break;
            }
            i += 4;
        }
        if i > start && (coverage <= 0.0 || coverage >= 1.0) {
            if coverage <= 0.0 {
                out[start..i].fill([0; 4]);
            } else {
                out[start..i].copy_from_slice(&src[start..i]);
            }
            continue;
        }
        let end = (i + 4).min(src.len());
        for j in start..end {
            coverage += deltas[j];
            let mut pixel = src[j];
            pixel[3] = (f64::from(pixel[3]) * coverage.clamp(0.0, 1.0)).round() as u8;
            out[j] = pixel;
        }
        i = end;
    }
}

fn transpose([a, b, c, d]: [v128; 4]) -> [v128; 4] {
    let ab = i32x4_shuffle::<0, 4, 1, 5>(a, b);
    let cd = i32x4_shuffle::<0, 4, 1, 5>(c, d);
    let ef = i32x4_shuffle::<2, 6, 3, 7>(a, b);
    let gh = i32x4_shuffle::<2, 6, 3, 7>(c, d);
    [
        i64x2_shuffle::<0, 2>(ab, cd),
        i64x2_shuffle::<1, 3>(ab, cd),
        i64x2_shuffle::<0, 2>(ef, gh),
        i64x2_shuffle::<1, 3>(ef, gh),
    ]
}

fn load(row: &[Pixel]) -> v128 {
    // SAFETY: the slice check guarantees four RGBA pixels, unaligned loads are valid.
    unsafe { v128_load(row[..4].as_ptr().cast()) }
}

fn store_visible(row: &mut [Pixel], pixels: v128) {
    // Transparent lanes must preserve neighboring pieces in polygon cutouts.
    let transparent = i32x4_eq(u32x4_shr(pixels, 24), i32x4_splat(0));
    if i32x4_all_true(transparent) {
        return;
    }
    let value = if v128_any_true(transparent) {
        v128_bitselect(load(row), pixels, transparent)
    } else {
        pixels
    };
    // SAFETY: this exclusive slice contains four writable RGBA pixels.
    unsafe { v128_store(row[..4].as_mut_ptr().cast(), value) }
}

pub(super) fn normalize_blocks(bytes: &mut [u8], flags: u32) -> &mut [u8] {
    let (blocks, tail) = bytes.as_chunks_mut::<16>();
    let alpha = u32x4_splat(if flags & 2 != 0 { 0xff000000 } else { 0 });
    for block in blocks {
        // SAFETY: each exclusive block contains exactly one unaligned vector.
        let v = unsafe { v128_load(block.as_ptr().cast()) };
        let rgba = if flags & 1 != 0 {
            i8x16_shuffle::<2, 1, 0, 3, 6, 5, 4, 7, 10, 9, 8, 11, 14, 13, 12, 15>(v, v)
        } else {
            v
        };
        unsafe { v128_store(block.as_mut_ptr().cast(), v128_or(rgba, alpha)) }
    }
    tail
}
