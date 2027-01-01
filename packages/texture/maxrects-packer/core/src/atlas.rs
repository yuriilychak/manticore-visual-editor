//! Fixed and automatically sized atlas packing. Dimensions and positions use 12-bit wire fields;
//! stored rectangle fields and edges use u16; areas use wider arithmetic.
#[cfg(feature = "wasm")]
use wasm_bindgen::prelude::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Rect {
    x: u16,
    y: u16,
    width: u16,
    height: u16,
}

impl Rect {
    fn to_rect(self, width: u16, height: u16) -> Self {
        Self {
            width,
            height,
            ..self
        }
    }
    fn right(self) -> u16 {
        self.x + self.width
    }
    fn bottom(self) -> u16 {
        self.y + self.height
    }
    fn intersects(self, other: Self) -> bool {
        self.x < other.right()
            && self.right() > other.x
            && self.y < other.bottom()
            && self.bottom() > other.y
    }
    fn contains(self, other: Self) -> bool {
        self.x <= other.x
            && self.y <= other.y
            && self.right() >= other.right()
            && self.bottom() >= other.bottom()
    }
}

#[derive(Clone, Copy, Debug)]
struct Item {
    id: u16,
    width: u16,
    height: u16,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Placement {
    /// Index in the input dimensions.
    pub id: u16,
    pub x: u16,
    pub y: u16,
    pub rotated: bool,
}

struct PackResult {
    placements: Vec<Placement>,
    overflow: bool,
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
const SIMD_PRUNE_MIN_RECTS: usize = 64;

fn split_free(free: &mut Vec<Rect>, used: Rect) {
    let mut next = Vec::with_capacity(free.len() * 2);
    for rect in free.drain(..) {
        if !rect.intersects(used) {
            next.push(rect);
            continue;
        }
        if used.x > rect.x {
            next.push(Rect {
                width: used.x - rect.x,
                ..rect
            });
        }
        if used.right() < rect.right() {
            next.push(Rect {
                x: used.right(),
                width: rect.right() - used.right(),
                ..rect
            });
        }
        if used.y > rect.y {
            next.push(Rect {
                height: used.y - rect.y,
                ..rect
            });
        }
        if used.bottom() < rect.bottom() {
            next.push(Rect {
                y: used.bottom(),
                height: rect.bottom() - used.bottom(),
                ..rect
            });
        }
    }
    prune_contained(&mut next);
    *free = next;
}

fn prune_contained(rects: &mut Vec<Rect>) {
    #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
    if rects.len() >= SIMD_PRUNE_MIN_RECTS {
        wasm_simd::prune_contained(rects);
        return;
    }
    scalar_prune_contained(rects);
}

fn scalar_prune_contained(rects: &mut Vec<Rect>) {
    // Preserve the first of identical free regions. This also gives deterministic ties.
    let next = std::mem::take(rects);
    let mut keep = vec![true; next.len()];
    for i in 0..next.len() {
        if !keep[i] {
            continue;
        }
        for j in 0..next.len() {
            if i != j && next[j].contains(next[i]) && (!next[i].contains(next[j]) || j < i) {
                keep[i] = false;
                break;
            }
        }
    }
    *rects = next
        .into_iter()
        .zip(keep)
        .filter_map(|(rect, keep)| keep.then_some(rect))
        .collect();
}

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod wasm_simd {
    use super::Rect;
    use core::arch::wasm32::*;

    pub fn prune_contained(rects: &mut Vec<Rect>) {
        let forms: Vec<[i16; 4]> = rects
            .iter()
            .map(|rect| {
                [
                    rect.x as i16,
                    rect.y as i16,
                    -(rect.right() as i16),
                    -(rect.bottom() as i16),
                ]
            })
            .collect();
        let mut keep = vec![true; rects.len()];
        for i in 0..rects.len() {
            if !keep[i] {
                continue;
            }
            let a = forms[i];
            let repeated = [a[0], a[1], a[2], a[3], a[0], a[1], a[2], a[3]];
            // SAFETY: `repeated` contains exactly eight i16 lanes.
            let va = unsafe { v128_load(repeated.as_ptr().cast()) };
            let mut j = 0;
            while j + 1 < rects.len() {
                // SAFETY: `j + 1` is in bounds, so two adjacent four-lane forms are readable.
                let vb = unsafe { v128_load(forms.as_ptr().add(j).cast()) };
                let contains = i16x8_bitmask(i16x8_ge(va, vb));
                if (contains & 0x0f) == 0x0f && j != i {
                    let duplicate = (i16x8_bitmask(i16x8_ge(vb, va)) & 0x0f) == 0x0f;
                    if !duplicate || j < i {
                        keep[i] = false;
                        break;
                    }
                }
                if (contains & 0xf0) == 0xf0 && j + 1 != i {
                    let duplicate = (i16x8_bitmask(i16x8_ge(vb, va)) & 0xf0) == 0xf0;
                    if !duplicate || j + 1 < i {
                        keep[i] = false;
                        break;
                    }
                }
                j += 2;
            }
            if keep[i] && j < rects.len() && j != i {
                let other = rects[j];
                let current = rects[i];
                if other.contains(current) && (!current.contains(other) || j < i) {
                    keep[i] = false;
                }
            }
        }
        let mut index = 0;
        rects.retain(|_| {
            let retain = keep[index];
            index += 1;
            retain
        });
    }
}

fn pack_fixed(items: &[Item], size: u16, allow_rotation: bool) -> PackResult {
    let mut sorted = items.to_vec();
    sorted.sort_by(|a, b| {
        (u32::from(b.width) * u32::from(b.height)).cmp(&(u32::from(a.width) * u32::from(a.height)))
    });
    let mut free = vec![Rect {
        x: 0,
        y: 0,
        width: size,
        height: size,
    }];
    let mut placed = Vec::with_capacity(items.len());
    let mut overflow = false;
    for item in sorted {
        let mut best: Option<(u16, u16, u16, usize, bool, Rect)> = None;
        for (index, region) in free.iter().enumerate() {
            for rotated in [false, true] {
                if rotated && !allow_rotation {
                    break;
                }
                let (width, height) = if rotated {
                    (item.height, item.width)
                } else {
                    (item.width, item.height)
                };
                if width > region.width || height > region.height {
                    continue;
                }
                let score = (region.width - width).min(region.height - height);
                let key = (
                    score,
                    region.y,
                    region.x,
                    index,
                    rotated,
                    region.to_rect(width, height),
                );
                if best.as_ref().is_none_or(|current| {
                    (score, region.y, region.x) < (current.0, current.1, current.2)
                }) {
                    best = Some(key);
                }
            }
        }
        let Some((_, _, _, _, rotated, used)) = best else {
            overflow = true;
            continue;
        };
        placed.push(Placement {
            id: item.id,
            x: used.x,
            y: used.y,
            rotated,
        });
        split_free(&mut free, used);
    }
    PackResult {
        placements: placed,
        overflow,
    }
}

fn parse_items(data: &[u8]) -> Option<Vec<Item>> {
    let (chunks, remainder) = data.as_chunks::<3>();
    if !remainder.is_empty() || chunks.len() > 32768 {
        return None;
    }
    Some(
        chunks
            .iter()
            .enumerate()
            .map(|(id, bytes)| {
                let width = u16::from(bytes[0]) | (u16::from(bytes[1] & 0x0f) << 8);
                let height = (u16::from(bytes[1]) >> 4) | (u16::from(bytes[2]) << 4);
                Item {
                    id: id as u16,
                    width: if width == 0 { 4096 } else { width },
                    height: if height == 0 { 4096 } else { height },
                }
            })
            .collect(),
    )
}

fn encode(packed: PackResult) -> Vec<u8> {
    let mut result = Vec::with_capacity(3 + packed.placements.len() * 5);
    result.push(packed.overflow as u8);
    result.extend_from_slice(&(packed.placements.len() as u16).to_le_bytes());
    for item in packed.placements {
        let packed_index = item.id | ((item.rotated as u16) << 15);
        result.extend_from_slice(&packed_index.to_le_bytes());
        let x = item.x;
        let y = item.y;
        result.push(x as u8);
        result.push(((x >> 8) as u8) | ((y as u8 & 0x0f) << 4));
        result.push((y >> 4) as u8);
    }
    result
}

/// Input: repeated [width:12 bits, height:12 bits] (zero means 4096).
/// Output: flags (bit 0 = overflow), count:u16, then
/// [index:15 bits + rotation:1 bit, x:12 bits, y:12 bits] for every placed rectangle.
#[cfg_attr(feature = "wasm", wasm_bindgen)]
pub fn pack_atlas_fixed(data: &[u8], size: u16, allow_rotation: bool) -> Vec<u8> {
    if size == 0 || size > 4096 {
        return vec![2, 0, 0];
    }
    let Some(items) = parse_items(data) else {
        return vec![2, 0, 0];
    };
    encode(pack_fixed(&items, size, allow_rotation))
}

/// Find the smallest power-of-two square that fits the input, without rotation.
#[cfg_attr(feature = "wasm", wasm_bindgen)]
pub fn pack_atlas_auto(data: &[u8]) -> Vec<u8> {
    let Some(items) = parse_items(data) else {
        return vec![2, 0, 0];
    };
    encode(pack_auto_items(&items))
}

fn pack_auto_items(items: &[Item]) -> PackResult {
    if items.is_empty() {
        return PackResult { placements: Vec::new(), overflow: false };
    }
    let area: u64 = items
        .iter()
        .map(|r| u64::from(r.width) * u64::from(r.height))
        .sum();
    let largest = items
        .iter()
        .map(|r| r.width.max(r.height))
        .max()
        .unwrap_or(1);
    let mut size = u32::from(largest)
        .max((area as f64).sqrt().ceil() as u32)
        .max(1)
        .next_power_of_two();
    let mut last_attempt = None;
    while size <= 4096 {
        let packed = pack_fixed(&items, size as u16, false);
        if !packed.overflow {
            return packed;
        }
        last_attempt = Some(packed);
        size *= 2;
    }
    last_attempt.unwrap_or_else(|| pack_fixed(&items, 4096, false))
}

fn items_from_dimensions(dimensions: &[(u16, u16)]) -> Option<Vec<Item>> {
    if dimensions.len() > 32768 || dimensions.iter().any(|&(width, height)| width == 0 || height == 0 || width > 4096 || height > 4096) {
        return None;
    }
    let items: Vec<Item> = dimensions.iter().enumerate().map(|(id, &(width, height))| Item {
        id: id as u16,
        width,
        height,
    }).collect();
    Some(items)
}

/// Pack a fixed square with rotation, without the WASM wire format.
pub fn pack_rotated_square(dimensions: &[(u16, u16)], size: u16) -> Option<Vec<Placement>> {
    if !(1..=4096).contains(&size) {
        return None;
    }
    let packed = pack_fixed(&items_from_dimensions(dimensions)?, size, true);
    (!packed.overflow).then_some(packed.placements)
}

/** Rust entry point for atlas consumers that share this packing algorithm. */
pub fn pack_auto_positions(dimensions: &[(u16, u16)]) -> Option<Vec<(usize, u16, u16)>> {
    let items = items_from_dimensions(dimensions)?;
    let packed = pack_auto_items(&items);
    if packed.overflow { return None; }
    Some(packed.placements.into_iter().map(|item| (item.id as usize, item.x, item.y)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(sizes: &[(u16, u16)]) -> Vec<u8> {
        sizes
            .iter()
            .flat_map(|(w, h)| {
                let width = w & 0x0fff;
                let height = h & 0x0fff;
                [
                    width as u8,
                    ((width >> 8) as u8) | (((height & 0x0f) as u8) << 4),
                    (height >> 4) as u8,
                ]
            })
            .collect()
    }

    #[test]
    fn rotation_and_failure() {
        let sizes = input(&[(6, 3), (3, 6)]);
        assert_eq!(&pack_atlas_fixed(&sizes, 6, false)[..3], &[1, 1, 0]);
        assert_eq!(&pack_atlas_fixed(&sizes, 6, true)[..3], &[0, 2, 0]);
        assert_eq!(
            pack_atlas_fixed(&input(&[(1, 1)]), 5000, false),
            vec![2, 0, 0]
        );
    }

    #[test]
    fn full_size_dimension_and_no_overlap() {
        assert_eq!(std::mem::size_of::<Rect>(), 8);
        let items = parse_items(&input(&[(4096, 1), (4096, 1)])).unwrap();
        assert_eq!(items[0].width, 4096);
        let packed = pack_fixed(&items, 4096, false);
        assert!(!packed.overflow);
        assert_eq!(packed.placements[0].x, 0);
        assert_eq!(packed.placements[1].y, 1);
        assert_eq!(pack_atlas_auto(&input(&[(4096, 1), (4096, 1)]))[0], 0);
        let edge = pack_fixed(
            &parse_items(&input(&[(4095, 1), (1, 1)])).unwrap(),
            4096,
            false,
        );
        assert_eq!(edge.placements[1].x, 4095);
    }

    #[test]
    fn auto_flags_overflow_and_returns_only_placed_rectangles() {
        assert_eq!(
            &pack_atlas_auto(&input(&[(4096, 4096), (1, 1)]))[..3],
            &[1, 1, 0]
        );
        assert_eq!(
            &pack_atlas_fixed(&input(&[(3, 3), (2, 2), (1, 1)]), 4, false)[..3],
            &[1, 2, 0]
        );
    }

    #[test]
    fn rotation_uses_high_bit_of_index() {
        assert_eq!(
            encode(PackResult {
                placements: vec![Placement {
                    id: 32767,
                    x: 12,
                    y: 34,
                    rotated: true
                }],
                overflow: false
            }),
            vec![0, 1, 0, 255, 255, 12, 32, 2]
        );
        assert!(parse_items(&vec![0; 32769 * 3]).is_none());
    }
}
