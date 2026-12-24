// Each lane is one destination pixel. Preserve the scalar tap and multiply order.
use super::{over, Page};
use core::arch::wasm32::*;

fn channel(rgba: v128, shift: u32) -> v128 {
    f32x4_convert_i32x4(v128_and(u32x4_shr(rgba, shift), u32x4_splat(255)))
}

pub(super) fn sample_row(
    page: &Page,
    origin: (usize, usize),
    columns: &[(usize, usize, f32, f32)],
    (y0, y1, fy, cy): (usize, usize, f32, f32),
    dst: &mut [u8],
    tint: Option<[u8; 4]>,
) -> usize {
    let one = f32x4_splat(1.);
    for (cols, out) in columns.chunks_exact(4).zip(dst.chunks_exact_mut(16)) {
        let fx = f32x4(cols[0].2, cols[1].2, cols[2].2, cols[3].2);
        let cx = f32x4(cols[0].3, cols[1].3, cols[2].3, cols[3].3);
        let mut src = [f32x4_splat(0.); 4];
        for (row, wy) in [(y0, 1. - fy), (y1, fy)] {
            let base = (origin.1 + row) * page.width + origin.0;
            let pixel = |x: usize| {
                let at = (base + x) * 4;
                u32::from_le_bytes(page.pixels[at..at + 4].try_into().unwrap())
            };
            for (right, wx) in [(false, f32x4_sub(one, fx)), (true, fx)] {
                let weight = f32x4_mul(
                    f32x4_mul(f32x4_mul(wx, f32x4_splat(wy)), cx),
                    f32x4_splat(cy),
                );
                let get = |i: usize| pixel(if right { cols[i].1 } else { cols[i].0 });
                let rgba = u32x4(get(0), get(1), get(2), get(3));
                let alpha = f32x4_mul(channel(rgba, 24), weight);
                src[3] = f32x4_add(src[3], alpha);
                if tint.is_none() {
                    for c in 0..3 {
                        src[c] = f32x4_add(src[c], f32x4_mul(channel(rgba, c as u32 * 8), alpha));
                    }
                }
            }
        }
        let lanes = src.map(|v| {
            [
                f32x4_extract_lane::<0>(v),
                f32x4_extract_lane::<1>(v),
                f32x4_extract_lane::<2>(v),
                f32x4_extract_lane::<3>(v),
            ]
        });
        for (i, pixel) in out.chunks_exact_mut(4).enumerate() {
            over(pixel, lanes.map(|v| v[i]), tint);
        }
    }
    columns.len() / 4 * 4
}
