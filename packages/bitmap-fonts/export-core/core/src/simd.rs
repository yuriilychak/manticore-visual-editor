use core::arch::wasm32::*;

pub fn load(bytes: &[u8]) -> v128 {
    // SAFETY: the slice check supplies 16 readable bytes. WASM allows unaligned loads.
    unsafe { v128_load(bytes[..16].as_ptr().cast()) }
}

pub fn store(bytes: &mut [u8], value: v128) {
    // SAFETY: the exclusive slice supplies 16 writable bytes, with no alignment requirement.
    unsafe { v128_store(bytes[..16].as_mut_ptr().cast(), value) }
}

// Round nonnegative values like f32::round, including the float just below 0.5.
pub fn rounded(value: v128) -> v128 {
    let floor = f32x4_floor(value);
    let up = f32x4_ge(f32x4_sub(value, floor), f32x4_splat(0.5));
    i32x4_sub(i32x4_trunc_sat_f32x4(floor), up)
}

// Transparent input stays transparent black. Covered pixels become white,
// even when a gradient subsequently reduces their alpha to zero.
pub fn white_mask(input: v128, alpha: v128) -> v128 {
    let visible = i32x4_ne(u32x4_shr(input, 24), i32x4_splat(0));
    v128_and(
        visible,
        v128_or(u32x4_splat(0xffffff), u32x4_shl(alpha, 24)),
    )
}
