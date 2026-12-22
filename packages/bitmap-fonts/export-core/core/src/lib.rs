mod gradient;
mod outline;
mod shadow;

use gradient::gradient_rgba;
use outline::outline_rgba;
use shadow::blur_rgba;

struct Source<'a> {
    pixels: &'a [u8],
    width: usize,
    height: usize,
}

const ATLAS_GAP: usize = 4;
const ATLAS_INSET: usize = ATLAS_GAP / 2;

fn read_u16(data: &[u8], offset: usize) -> Result<u16, &'static str> {
    let bytes: [u8; 2] = data
        .get(offset..offset + 2)
        .ok_or("truncated request")?
        .try_into()
        .unwrap();
    Ok(u16::from_le_bytes(bytes))
}

fn read_u32(data: &[u8], offset: usize) -> Result<usize, &'static str> {
    let bytes: [u8; 4] = data
        .get(offset..offset + 4)
        .ok_or("truncated request")?
        .try_into()
        .unwrap();
    Ok(u32::from_le_bytes(bytes) as usize)
}

fn parse_sources(data: &[u8]) -> Result<Vec<Source<'_>>, &'static str> {
    let count = read_u16(data, 0)? as usize;
    let descriptors_end = 2usize
        .checked_add(count.checked_mul(8).ok_or("too many sources")?)
        .ok_or("too many sources")?;
    let blob = data.get(descriptors_end..).ok_or("truncated request")?;
    let mut sources = Vec::with_capacity(count);
    for index in 0..count {
        let start = 2 + index * 8;
        let width = read_u16(data, start)? as usize;
        let height = read_u16(data, start + 2)? as usize;
        let offset = read_u32(data, start + 4)?;
        let length = width
            .checked_mul(height)
            .and_then(|n| n.checked_mul(4))
            .ok_or("source too large")?;
        let end = offset.checked_add(length).ok_or("source too large")?;
        sources.push(Source {
            pixels: blob.get(offset..end).ok_or("source outside request")?,
            width,
            height,
        });
    }
    Ok(sources)
}

struct Atlas {
    size: usize,
    positions: Vec<(usize, u16, u16)>,
    pixels: Vec<u8>,
}

fn pack_and_compose(sources: &[Source<'_>]) -> Result<Option<Atlas>, &'static str> {
    if sources.len() > 32768 {
        return Err("too many sources");
    }
    let dimensions: Option<Vec<(u16, u16)>> = sources
        .iter()
        .map(|source| {
            let width = source.width.checked_add(ATLAS_GAP)?;
            let height = source.height.checked_add(ATLAS_GAP)?;
            if width == 0 || height == 0 || width > 4096 || height > 4096 {
                return None;
            }
            Some((width as u16, height as u16))
        })
        .collect();
    let Some(dimensions) = dimensions else {
        return Ok(None);
    };
    let Some(positions) = maxrects_packer::atlas::pack_auto_positions(&dimensions) else {
        return Ok(None);
    };
    let side = positions
        .iter()
        .map(|&(index, x, y)| {
            (usize::from(x) + usize::from(dimensions[index].0))
                .max(usize::from(y) + usize::from(dimensions[index].1))
        })
        .max()
        .unwrap_or(1);
    let size = side.next_power_of_two();
    if size > 4096 {
        return Ok(None);
    }
    let mut pixels = vec![0u8; size * size * 4];
    for &(index, x, y) in &positions {
        let source = &sources[index];
        let dest_x = usize::from(x) + ATLAS_INSET;
        let dest_y = usize::from(y) + ATLAS_INSET;
        for row in 0..source.height {
            let source_start = row * source.width * 4;
            let dest_start = ((dest_y + row) * size + dest_x) * 4;
            let length = source.width * 4;
            pixels[dest_start..dest_start + length]
                .copy_from_slice(&source.pixels[source_start..source_start + length]);
        }
    }
    Ok(Some(Atlas {
        size,
        positions,
        pixels,
    }))
}

#[no_mangle]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    let mut bytes = vec![0u8; length].into_boxed_slice();
    let pointer = bytes.as_mut_ptr();
    std::mem::forget(bytes);
    pointer
}

#[no_mangle]
/// # Safety
/// `pointer` must come from `alloc` with the same `length` and must not have been freed.
pub unsafe extern "C" fn dealloc(pointer: *mut u8, length: usize) {
    if !pointer.is_null() {
        drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(
            pointer, length,
        )));
    }
}

/// Packs and composes in one call. Result header: output pointer, output length, atlas size (u32 LE).
/// Output: index/x/y u16 triples in packing order, then RGBA atlas pixels.
/// Returns 0 on success, 1 if the rectangles do not fit, or 2 for invalid input.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `result_pointer` addresses at least 12 bytes.
#[no_mangle]
pub unsafe extern "C" fn pack_compose_packed(
    input_pointer: *const u8,
    input_length: usize,
    result_pointer: *mut u8,
    result_length: usize,
) -> i32 {
    if input_pointer.is_null() || result_pointer.is_null() || result_length < 12 {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Ok(sources) = parse_sources(input) else {
        return 2;
    };
    let Ok(result) = pack_and_compose(&sources) else {
        return 2;
    };
    let Some(atlas) = result else { return 1 };
    let mut output = vec![0u8; atlas.positions.len() * 6 + atlas.pixels.len()];
    for (position, (index, x, y)) in atlas.positions.into_iter().enumerate() {
        let start = position * 6;
        output[start..start + 2].copy_from_slice(&(index as u16).to_le_bytes());
        output[start + 2..start + 4].copy_from_slice(&x.to_le_bytes());
        output[start + 4..start + 6].copy_from_slice(&y.to_le_bytes());
    }
    let pixels_start = output.len() - atlas.pixels.len();
    output[pixels_start..].copy_from_slice(&atlas.pixels);
    let result = std::slice::from_raw_parts_mut(result_pointer, result_length);
    let mut output = output.into_boxed_slice();
    let Ok(pointer) = u32::try_from(output.as_mut_ptr() as usize) else {
        return 2;
    };
    result[0..4].copy_from_slice(&pointer.to_le_bytes());
    result[4..8].copy_from_slice(&(output.len() as u32).to_le_bytes());
    result[8..12].copy_from_slice(&(atlas.size as u32).to_le_bytes());
    std::mem::forget(output);
    0
}

/// Renders a separate RGBA outline from glyph pixels into a caller-owned output buffer.
/// The source is placed at ceil(outline_width) pixels from each edge.
/// Returns 0 on success or 2 for invalid dimensions, style, or buffers.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `output_pointer` addresses `output_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn outline_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    outline_width: f32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Some(outline) = outline_rgba(input, width, height, outline_width) else {
        return 2;
    };
    if outline.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&outline);
    0
}

/// Blurs source alpha into a caller-owned, padded RGBA buffer.
/// # Safety
/// `input_pointer` addresses `input_length` bytes and `output_pointer` addresses `output_length` bytes.
#[no_mangle]
pub unsafe extern "C" fn blur_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    blur: f32,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    let Some(shadow) = blur_rgba(input, width, height, blur) else {
        return 2;
    };
    if shadow.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&shadow);
    0
}

/// Renders one composite gradient level into a caller-owned RGBA buffer.
/// # Safety
/// The input, stop, and output pointers address their declared lengths.
#[no_mangle]
pub unsafe extern "C" fn gradient_rgba_packed(
    input_pointer: *const u8,
    input_length: usize,
    width: usize,
    height: usize,
    kind: u32,
    angle: f32,
    offsets_pointer: *const u8,
    offsets_length: usize,
    index: usize,
    output_pointer: *mut u8,
    output_length: usize,
) -> i32 {
    if input_pointer.is_null() || offsets_pointer.is_null() || output_pointer.is_null() {
        return 2;
    }
    let input = std::slice::from_raw_parts(input_pointer, input_length);
    if !(1..=256).contains(&offsets_length) {
        return 2;
    }
    let offset_bytes = std::slice::from_raw_parts(offsets_pointer, offsets_length * 4);
    let offsets: Vec<f32> = offset_bytes
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
        .collect();
    let Some(gradient) = gradient_rgba(input, width, height, kind, angle, &offsets, index) else {
        return 2;
    };
    if gradient.len() != output_length {
        return 2;
    }
    std::slice::from_raw_parts_mut(output_pointer, output_length).copy_from_slice(&gradient);
    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_and_composes_cropped_sources_with_padding() {
        let red = [255, 0, 0, 255];
        let blue = [0, 0, 255, 255];
        let sources = [
            Source {
                pixels: &red,
                width: 1,
                height: 1,
            },
            Source {
                pixels: &blue,
                width: 1,
                height: 1,
            },
        ];
        let atlas = pack_and_compose(&sources).unwrap().unwrap();
        assert_eq!(atlas.size, 16);
        for (index, x, y) in atlas.positions {
            let pixel =
                ((usize::from(y) + ATLAS_INSET) * atlas.size + usize::from(x) + ATLAS_INSET) * 4;
            assert_eq!(&atlas.pixels[pixel..pixel + 4], sources[index].pixels);
            let padding = (usize::from(y) * atlas.size + usize::from(x)) * 4;
            assert_eq!(&atlas.pixels[padding..padding + 4], &[0, 0, 0, 0]);
        }
    }

    #[test]
    fn rejects_rectangles_larger_than_atlas() {
        let sources = [Source {
            pixels: &[],
            width: 4096,
            height: 1,
        }];
        assert!(pack_and_compose(&sources).unwrap().is_none());
    }
}
