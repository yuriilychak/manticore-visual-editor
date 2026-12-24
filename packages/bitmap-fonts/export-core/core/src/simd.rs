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
