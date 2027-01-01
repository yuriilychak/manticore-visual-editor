use std::collections::VecDeque;

#[derive(Default)]
struct Scratch {
    owner: Vec<usize>,
    queue: VecDeque<usize>,
}

impl Scratch {
    fn apply_color_margin(
        &mut self,
        pixels: &mut [u8],
        width: u16,
        height: u16,
        padding: u16,
        scale_fix: bool,
    ) {
        let [width, height, padding] = [width, height, padding].map(usize::from);
        let pixel_count = width * height;
        if width == 0 || height == 0 || pixel_count.checked_mul(4) != Some(pixels.len()) {
            return;
        }

        let Self { owner, queue } = self;
        owner.clear();
        owner.resize(pixel_count, usize::MAX);
        queue.clear();
        for index in 0..pixel_count {
            if pixels[index * 4 + 3] == 0 {
                continue;
            }
            owner[index] = index;
            // Only visible pixels adjacent to transparency can start a flood.
            // Keeping these seeds in row-major order preserves nearest-color ties.
            let x = index % width;
            if (x > 0 && pixels[(index - 1) * 4 + 3] == 0)
                || (x + 1 < width && pixels[(index + 1) * 4 + 3] == 0)
                || (index >= width && pixels[(index - width) * 4 + 3] == 0)
                || (index + width < pixel_count && pixels[(index + width) * 4 + 3] == 0)
            {
                queue.push_back(index);
            }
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

        for (index, &source) in owner.iter().enumerate() {
            if source == usize::MAX || index == source {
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
}

/// Apply the two-pixel margins of a sprite page. Each record holds the
/// unpadded x, y, width and height in little-endian u16 pixels.
pub fn apply_page_margins(page: &mut [u8], width: u16, height: u16, records: &[u8]) -> bool {
    let stride = usize::from(width) * 4;
    let (records, tail) = records.as_chunks::<8>();
    if !tail.is_empty() || stride.checked_mul(usize::from(height)) != Some(page.len()) {
        return false;
    }
    let rect = |bytes: &[u8; 8]| {
        std::array::from_fn::<_, 4, _>(|i| u16::from_le_bytes([bytes[i * 2], bytes[i * 2 + 1]]))
    };
    for record in records {
        let [x, y, w, h] = rect(record);
        if x < 2
            || y < 2
            || w == 0
            || h == 0
            || u32::from(x) + u32::from(w) + 2 > u32::from(width)
            || u32::from(y) + u32::from(h) + 2 > u32::from(height)
        {
            return false;
        }
    }
    if records.is_empty() {
        return true;
    }
    let mut scratch = Scratch::default();
    if records.len() == 1 && rect(&records[0]) == [2, 2, width - 4, height - 4] {
        scratch.apply_color_margin(page, width, height, 2, false);
        return true;
    }
    // Polygon bounds can overlap. Every cluster reads the same original page,
    // and later records win even when a cluster is completely transparent.
    let source = page.to_vec();
    let compute = |scratch: &mut Scratch, cluster: &mut Vec<u8>, record: &[u8; 8]| {
        let [x, y, w, h] = rect(record);
        let start = usize::from(y - 2) * stride + usize::from(x - 2) * 4;
        let row_bytes = usize::from(w + 4) * 4;
        let rows = usize::from(h + 4);
        cluster.clear();
        cluster.reserve(row_bytes * rows);
        for row in 0..rows {
            let offset = start + row * stride;
            cluster.extend_from_slice(&source[offset..offset + row_bytes]);
        }
        // Sprite export preserves alpha even when the display uses scale fix.
        scratch.apply_color_margin(cluster, w + 4, h + 4, 2, false);
        (start, row_bytes)
    };
    let mut commit = |(start, row_bytes), cluster: &[u8]| {
        for (row, pixels) in cluster.chunks_exact(row_bytes).enumerate() {
            let offset = start + row * stride;
            page[offset..offset + row_bytes].copy_from_slice(pixels);
        }
    };
    #[cfg(target_arch = "wasm32")]
    {
        let mut cluster = Vec::new();
        for record in records {
            commit(compute(&mut scratch, &mut cluster, record), &cluster);
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        use rayon::prelude::*;
        // Bound the number of live flood-fill buffers and the sum of padded
        // pixels. A single larger piece always runs alone.
        let mut remaining = records;
        while !remaining.is_empty() {
            let mut pixels = 0;
            let mut count = 0;
            for record in remaining.iter().take(64) {
                let [_, _, w, h] = rect(record);
                pixels += usize::from(w + 4) * usize::from(h + 4);
                if count > 0 && pixels > 1024 * 1024 {
                    break;
                }
                count += 1;
            }
            let (batch, rest) = remaining.split_at(count);
            let results = batch
                .par_iter()
                .map_init(Scratch::default, |scratch, record| {
                    let mut cluster = Vec::new();
                    let position = compute(scratch, &mut cluster, record);
                    (position, cluster)
                })
                .collect::<Vec<_>>();
            for (position, cluster) in results {
                commit(position, &cluster);
            }
            remaining = rest;
        }
    }
    true
}

/// Allocate a byte buffer in WASM linear memory for a Uint8Array passed from JavaScript.
#[cfg(feature = "wasm")]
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
#[cfg(feature = "wasm")]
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
#[cfg(feature = "wasm")]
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
    Scratch::default().apply_color_margin(pixels, width, height, padding, scale_fix != 0);
}

#[cfg(test)]
mod tests {
    use super::{apply_page_margins, Scratch};

    #[test]
    fn validates_all_records_before_writing() {
        let mut page = [0u8; 8 * 8 * 4];
        page[3] = 255;
        page[0] = 18;
        let original = page;
        let mut records = [2, 0, 2, 0, 4, 0, 4, 0, 2, 0, 2, 0, 4, 0, 4, 0];
        assert!(!apply_page_margins(&mut page, 8, 8, &records[..15]));
        records[8] = 255;
        records[9] = 255;
        assert!(!apply_page_margins(&mut page, 8, 8, &records));
        assert_eq!(page, original);
    }

    #[test]
    fn overlapping_clusters_read_original_pixels_and_write_in_order() {
        let mut page = [0u8; 10 * 6 * 4];
        let offset = |x: usize| (2 * 10 + x) * 4;
        page[offset(2)..offset(3)].copy_from_slice(&[19, 20, 21, 128]);
        page[offset(4)..offset(5)].copy_from_slice(&[10, 11, 12, 0]);
        let original = page;
        let records = [2, 0, 2, 0, 2, 0, 2, 0, 6, 0, 2, 0, 2, 0, 2, 0];
        assert!(apply_page_margins(&mut page, 10, 6, &records));
        assert_eq!(&page[offset(3)..offset(4)], &[19, 20, 21, 0]);
        // The second cluster has no visible pixels. It restores hidden RGB.
        assert_eq!(&page[offset(4)..offset(5)], &[10, 11, 12, 0]);
        assert_eq!(page[offset(2) + 3], 128);
        page = original;
        page[offset(7)..offset(8)].copy_from_slice(&[30, 40, 50, 1]);
        assert!(apply_page_margins(&mut page, 10, 6, &records));
        assert_eq!(&page[offset(4)..offset(5)], &[30, 40, 50, 0]);
    }

    #[test]
    fn full_page_preserves_alpha_and_stable_tie_order() {
        let mut page = [0u8; 7 * 5 * 4];
        page[64..68].copy_from_slice(&[255, 1, 2, 64]);
        page[72..76].copy_from_slice(&[3, 4, 5, 255]);
        assert!(apply_page_margins(
            &mut page,
            7,
            5,
            &[2, 0, 2, 0, 3, 0, 1, 0]
        ));
        assert_eq!(&page[68..72], &[255, 1, 2, 0]);
        assert_eq!(&page[64..68], &[255, 1, 2, 64]);
    }

    #[test]
    fn addresses_pixels_beyond_a_u16_byte_offset() {
        let mut pixels = vec![0; 4096 * 5 * 4];
        pixels[0..4].copy_from_slice(&[1, 2, 3, 255]);
        Scratch::default().apply_color_margin(&mut pixels, 4096, 5, 2, true);
        assert_eq!(&pixels[pixels.len() - 4..], &[1, 2, 3, 255]);
        assert_eq!(pixels[(4096 * 2 + 2) * 4 + 3], 0);
    }

    #[test]
    fn propagates_opaque_pixel_rgb_to_transparent_cluster() {
        let pixels = vec![10, 20, 30, 0, 40, 50, 60, 255, 0, 0, 0, 0];
        let mut pixels = pixels;
        Scratch::default().apply_color_margin(&mut pixels, 3, 1, 0, false);
        assert_eq!(pixels, vec![40, 50, 60, 0, 40, 50, 60, 255, 40, 50, 60, 0]);
    }
}
