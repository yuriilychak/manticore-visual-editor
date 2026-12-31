use std::collections::VecDeque;

fn apply_color_margin(pixels: &mut [u8], width: u16, height: u16, padding: u16, scale_fix: bool) {
    let [width, height, padding] = [width, height, padding].map(usize::from);
    let pixel_count = width * height;
    if width == 0 || height == 0 || pixel_count.checked_mul(4) != Some(pixels.len()) {
        return;
    }

    let mut owner = vec![usize::MAX; pixel_count];
    let mut queue = VecDeque::with_capacity(pixel_count);
    for index in 0..pixel_count {
        if pixels[index * 4 + 3] == 0 {
            continue;
        }
        owner[index] = index;
        queue.push_back(index);
    }

    while let Some(current) = queue.pop_front() {
        let x = current % width;
        let y = current / width;
        let neighbors = [
            x.checked_sub(1).map(|next_x| y * width + next_x),
            (x + 1 < width).then(|| y * width + x + 1),
            y.checked_sub(1).map(|next_y| next_y * width + x),
            (y + 1 < height).then(|| (y + 1) * width + x),
        ];
        for next in neighbors.into_iter().flatten() {
            if owner[next] != usize::MAX {
                continue;
            }
            owner[next] = owner[current];
            queue.push_back(next);
        }
    }

    for (index, source) in owner.into_iter().enumerate() {
        if source == usize::MAX {
            continue;
        }
        let target_offset = index * 4;
        let source_offset = source * 4;
        let source_pixel = [
            pixels[source_offset],
            pixels[source_offset + 1],
            pixels[source_offset + 2],
            pixels[source_offset + 3],
        ];
        let x = index % width;
        let y = index / width;
        let distance = x.min(y).min(width - 1 - x).min(height - 1 - y);
        if scale_fix && distance < padding && distance + 2 >= padding {
            pixels[target_offset..target_offset + 4].copy_from_slice(&source_pixel);
        } else if pixels[target_offset + 3] == 0 {
            pixels[target_offset..target_offset + 3].copy_from_slice(&source_pixel[..3]);
        }
    }
}

/// Allocate a byte buffer in WASM linear memory for a Uint8Array passed from JavaScript.
#[unsafe(no_mangle)]
pub extern "C" fn allocate(length: usize) -> *mut u8 {
    let Ok(layout) = std::alloc::Layout::array::<u8>(length) else {
        return std::ptr::null_mut();
    };
    if length == 0 {
        return std::ptr::null_mut();
    }
    unsafe { std::alloc::alloc_zeroed(layout) }
}

/// Release a buffer previously obtained from `allocate`.
///
/// # Safety
/// The pointer must be a live allocation of the specified length returned by `allocate`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn deallocate(pointer: *mut u8, length: usize) {
    if pointer.is_null() || length == 0 {
        return;
    }
    if let Ok(layout) = std::alloc::Layout::array::<u8>(length) {
        unsafe { std::alloc::dealloc(pointer, layout) }
    }
}

/// Update one padded RGBA sprite cluster in place.
///
/// # Safety
/// The pointer must reference an exclusive buffer of width × height × 4 bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn apply_color_margin_in_place(
    pointer: *mut u8,
    width: u32,
    height: u32,
    padding: u32,
    scale_fix: u32,
) {
    let [Ok(width), Ok(height), Ok(padding)] = [width, height, padding].map(u16::try_from) else {
        return;
    };
    let count = usize::from(width) * usize::from(height);
    if pointer.is_null() || count == 0 || count > isize::MAX as usize / 4 {
        return;
    }
    let pixels = unsafe { std::slice::from_raw_parts_mut(pointer, count * 4) };
    apply_color_margin(pixels, width, height, padding, scale_fix != 0);
}

#[cfg(test)]
mod tests {
    use super::apply_color_margin;

    #[test]
    fn addresses_pixels_beyond_a_u16_byte_offset() {
        let mut pixels = vec![0; 4096 * 5 * 4];
        pixels[0..4].copy_from_slice(&[1, 2, 3, 255]);
        apply_color_margin(&mut pixels, 4096, 5, 2, true);
        assert_eq!(&pixels[pixels.len() - 4..], &[1, 2, 3, 255]);
        assert_eq!(pixels[(4096 * 2 + 2) * 4 + 3], 0);
    }

    #[test]
    fn propagates_opaque_pixel_rgb_to_transparent_cluster() {
        let pixels = vec![10, 20, 30, 0, 40, 50, 60, 255, 0, 0, 0, 0];
        let mut pixels = pixels;
        apply_color_margin(&mut pixels, 3, 1, 0, false);
        assert_eq!(pixels, vec![40, 50, 60, 0, 40, 50, 60, 255, 40, 50, 60, 0]);
    }
}
