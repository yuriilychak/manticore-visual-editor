/// Premultiply the RGBA payload of an uploaded atlas after encoding its preview.
///
/// # Safety
/// The pointer must refer to an exclusive allocation of at least `length` bytes.
#[no_mangle]
pub unsafe extern "C" fn premultiply_atlas_rgba(pointer: *mut u8, length: usize) -> i32 {
    if pointer.is_null() || !length.is_multiple_of(4) {
        return 2;
    }
    let pixels = unsafe { std::slice::from_raw_parts_mut(pointer, length) };
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    let pixels = vector_blocks(pixels);
    for pixel in pixels.as_chunks_mut::<4>().0 {
        let alpha = u16::from(pixel[3]);
        for channel in &mut pixel[..3] {
            *channel = ((u16::from(*channel) * alpha + 127) / 255) as u8;
        }
    }
    0
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
fn vector_blocks(pixels: &mut [u8]) -> &mut [u8] {
    use crate::simd::{load, store};
    use core::arch::wasm32::*;

    // Exact round(product / 255) for all products of two bytes.
    fn scale(product: v128) -> v128 {
        let biased = i16x8_add(product, i16x8_splat(128));
        u16x8_shr(i16x8_add(biased, u16x8_shr(biased, 8)), 8)
    }

    let (blocks, tail) = pixels.as_chunks_mut::<16>();
    for block in blocks {
        let rgba = load(block);
        let alpha =
            i8x16_shuffle::<3, 3, 3, 3, 7, 7, 7, 7, 11, 11, 11, 11, 15, 15, 15, 15>(rgba, rgba);
        // Multiply the alpha channels by 255 to preserve their original values.
        let factors = v128_or(alpha, u32x4_splat(0xff000000));
        let lo = scale(u16x8_extmul_low_u8x16(rgba, factors));
        let hi = scale(u16x8_extmul_high_u8x16(rgba, factors));
        store(block, u8x16_narrow_i16x8(lo, hi));
    }
    tail
}

#[test]
fn premultiply_includes_partial_vectors() {
    let mut pixels = [
        255, 128, 1, 128, 10, 20, 30, 0, 255, 255, 255, 255, 1, 2, 3, 85, 50, 100, 150, 51,
    ];
    assert_eq!(
        unsafe { premultiply_atlas_rgba(pixels.as_mut_ptr(), pixels.len()) },
        0
    );
    assert_eq!(
        pixels,
        [128, 64, 1, 128, 0, 0, 0, 0, 255, 255, 255, 255, 0, 1, 1, 85, 10, 20, 30, 51]
    );
}
