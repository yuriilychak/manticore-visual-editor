//! TGR1: width, height, cell count and mask flag (u32 LE), then 32-byte
//! cells and straight RGBA. Each cell has x, y, width, height and two f64
//! trim origins. Results use the same cells followed by packed visible masks.
use crate::read_u32;

const HEADER: usize = 20;
const CELL: usize = 32;
const MAX_PIXELS: usize = 16_777_216;

fn trim(bytes: &[u8], at: usize, delta: usize) -> Option<f64> {
    let origin = f64::from_le_bytes(bytes[at..at + 8].try_into().ok()?);
    origin.is_finite().then_some(origin - delta as f64)
}

fn extract(input: &[u8]) -> Option<Vec<u8>> {
    if input.get(..4)? != b"TGR1" {
        return None;
    }
    let word = |at| read_u32(input, at).ok();
    let width = word(4)?;
    let height = word(8)?;
    let count = word(12)?;
    let masks = word(16)?;
    if width == 0
        || height == 0
        || width.checked_mul(height)? > MAX_PIXELS
        || !(1..=128).contains(&count)
        || masks > 1
    {
        return None;
    }
    let pixels = input.get(HEADER + count * CELL..)?;
    if pixels.len() != width * height * 4 {
        return None;
    }
    let mut remaining = MAX_PIXELS;
    let mut result = Vec::with_capacity(count * CELL);
    let mut crops = Vec::new();
    let mut size = count * CELL;
    for i in 0..count {
        let at = HEADER + i * CELL;
        let x = word(at)?;
        let y = word(at + 4)?;
        let w = word(at + 8)?;
        let h = word(at + 12)?;
        if w == 0 || h == 0 || x.checked_add(w)? > width || y.checked_add(h)? > height {
            return None;
        }
        remaining = remaining.checked_sub(w * h)?;
        let (mut left, mut top, mut right, mut bottom) = (w, h, 0, 0);
        for dy in 0..h {
            let start = ((y + dy) * width + x) * 4;
            let row = &pixels[start..start + w * 4];
            // The first and last covered texels suffice, including alpha 1.
            if let Some(first) = row.chunks_exact(4).position(|p| p[3] != 0) {
                let last = row.chunks_exact(4).rposition(|p| p[3] != 0)?;
                left = left.min(first);
                right = right.max(last + 1);
                top = top.min(dy);
                bottom = dy + 1;
            }
        }
        // An empty cell retains the old bottom-right trim origin.
        let cw = right.saturating_sub(left);
        let ch = bottom.saturating_sub(top);
        if cw > 4096 || ch > 4096 {
            return None;
        }
        for value in [x + left, y + top, cw, ch] {
            result.extend((value as u32).to_le_bytes());
        }
        result.extend(trim(input, at + 16, left)?.to_le_bytes());
        result.extend(trim(input, at + 24, top)?.to_le_bytes());
        if masks == 1 && cw != 0 {
            size += 4 + cw * ch * 4;
            crops.push((x + left, y + top, cw, ch));
        }
    }
    result.reserve_exact(size - result.len());
    for (x, y, w, h) in crops {
        result.extend((w as u16).to_le_bytes());
        result.extend((h as u16).to_le_bytes());
        for row in y..y + h {
            let start = (row * width + x) * 4;
            result.extend_from_slice(&pixels[start..start + w * 4]);
        }
    }
    Some(result)
}

/// # Safety
/// Input and result must be disjoint buffers of the declared lengths.
#[no_mangle]
pub unsafe extern "C" fn extract_text_grid_packed(
    input: *const u8,
    len: usize,
    result: *mut u8,
    capacity: usize,
) -> i32 {
    if input.is_null() || result.is_null() || capacity < 8 {
        return 2;
    }
    let Some(mut bytes) =
        extract(std::slice::from_raw_parts(input, len)).map(Vec::into_boxed_slice)
    else {
        return 2;
    };
    let Ok(pointer) = u32::try_from(bytes.as_mut_ptr() as usize) else {
        return 2;
    };
    let result = std::slice::from_raw_parts_mut(result, capacity);
    result[..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(bytes.len() as u32).to_le_bytes());
    std::mem::forget(bytes);
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request() -> Vec<u8> {
        let mut input = b"TGR1".to_vec();
        for value in [5u32, 3, 2, 1] {
            input.extend(value.to_le_bytes());
        }
        for x in [1u32, 3] {
            for value in [x, 0, 2, 3] {
                input.extend(value.to_le_bytes());
            }
            input.extend(2.25f64.to_le_bytes());
            input.extend((-1f64).to_le_bytes());
        }
        let mut pixels = [0; 60];
        pixels[3] = 255;
        pixels[28..32].copy_from_slice(&[1, 2, 3, 1]);
        pixels[48..52].copy_from_slice(&[4, 5, 6, 255]);
        input.extend(pixels);
        input
    }
    #[test]
    fn clips_to_cells_and_preserves_partial_alpha_and_empty_origins() {
        let mut input = request();
        let result = extract(&input).unwrap();
        for (i, value) in [2, 1, 1, 2, 5, 3, 0, 0].into_iter().enumerate() {
            assert_eq!(read_u32(&result, i / 4 * CELL + i % 4 * 4), Ok(value));
        }
        assert_eq!(trim(&result, 16, 0), Some(1.25));
        assert_eq!(trim(&result, 24, 0), Some(-2.));
        assert_eq!(&result[64..], &[1, 0, 2, 0, 1, 2, 3, 1, 4, 5, 6, 255]);
        input[16] = 0;
        assert_eq!(extract(&input).unwrap(), result[..64]);
    }
    #[test]
    fn rejects_invalid_cells_and_truncation() {
        let mut input = request();
        for n in 0..input.len() {
            assert!(extract(&input[..n]).is_none());
        }
        input[20..24].copy_from_slice(&u32::MAX.to_le_bytes());
        assert!(extract(&input).is_none());
        let mut input = request();
        input[36..44].copy_from_slice(&f64::NAN.to_le_bytes());
        assert!(extract(&input).is_none());
    }
}
