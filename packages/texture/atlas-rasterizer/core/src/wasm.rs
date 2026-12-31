use super::Surface;
use std::cell::RefCell;

thread_local! {
    static SURFACE: RefCell<Surface> = RefCell::default();
}

// Validate full WASM i32 arguments before narrowing. An unchecked cast could
// turn e.g. 65568 into a valid 32 px page. The host writes RGBA and local XY
// pairs after prepare. Pointers are borrowed until the next call. Reacquire
// memory.buffer after WASM grows.
#[unsafe(no_mangle)]
pub extern "C" fn start(side: u32) -> bool {
    let Ok(side) = u16::try_from(side) else {
        return false;
    };
    SURFACE.with_borrow_mut(|page| page.start(side))
}

#[unsafe(no_mangle)]
pub extern "C" fn prepare(width: u32, height: u32, count: u32) -> bool {
    let [Ok(width), Ok(height), Ok(count)] = [width, height, count].map(u16::try_from) else {
        return false;
    };
    SURFACE.with_borrow_mut(|page| page.prepare(width, height, count))
}

#[unsafe(no_mangle)]
pub extern "C" fn source() -> *mut u8 {
    SURFACE.with_borrow_mut(|page| page.source.as_mut_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn points() -> *mut [u16; 2] {
    SURFACE.with_borrow_mut(|page| page.points.as_mut_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn draw(x: u32, y: u32, degrees: u32) -> bool {
    let [Ok(x), Ok(y)] = [x, y].map(u16::try_from) else {
        return false;
    };
    SURFACE.with_borrow_mut(|page| page.draw(x, y, degrees))
}

#[unsafe(no_mangle)]
pub extern "C" fn pixels() -> *const u8 {
    SURFACE.with_borrow(|page| page.page.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn unpack(left: u32, top: u32, width: u32, height: u32, flags: u32) -> bool {
    let [Ok(left), Ok(top), Ok(width), Ok(height)] = [left, top, width, height].map(u16::try_from)
    else {
        return false;
    };
    SURFACE.with_borrow_mut(|page| page.unpack(left, top, width, height, flags))
}
