//! Map source outlines to a single padded atlas, preserving source piece indices.
use maxrects_packer::atlas::pack_rotated_square;
use polygon_pack::native::{Placement, pack_square, use_skyline};
use serde::{Deserialize, Serialize};

const PAD: u16 = 2;
const MAX: u16 = 4096;
const LIMIT: usize = 32768;

#[derive(Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Algorithm {
    #[default]
    Auto,
    MaxRects,
    Polygon,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Image {
    id: u64,
    width: u32,
    height: u32,
    #[serde(default)]
    origin_x: i32,
    #[serde(default)]
    origin_y: i32,
    polygons: Option<Vec<Vec<i32>>>,
}

#[derive(Serialize)]
pub struct Layout {
    width: u16,
    height: u16,
    items: Vec<Item>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    id: u64,
    local_x: i32,
    local_y: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    polygon_index: Option<usize>,
    rotated: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    rotation: Option<u16>,
    x: u16,
    y: u16,
}

struct Piece {
    id: u64,
    index: Option<usize>,
    local: (i32, i32),
    width: u16,
    height: u16,
    points: Vec<i32>,
    twice_area: u64,
}

impl Piece {
    fn item(&self, x: u16, y: u16, angle: u16, quad: bool) -> Item {
        Item {
            id: self.id,
            local_x: self.local.0,
            local_y: self.local.1,
            polygon_index: if quad { None } else { self.index },
            rotated: !angle.is_multiple_of(180),
            rotation: (!quad).then_some(angle),
            x,
            y,
        }
    }

    fn padded_area(&self) -> u64 {
        u64::from(self.width + PAD * 2) * u64::from(self.height + PAD * 2)
    }
}

fn normalize(images: Vec<Image>) -> Result<Option<(Vec<Piece>, bool)>, &'static str> {
    if images.is_empty() {
        return Ok(None);
    }
    if images.len() > LIMIT {
        return Err("Too many images");
    }
    let mut pieces = Vec::with_capacity(images.len());
    let mut quads = true;
    for image in images {
        let Some(polygons) = image.polygons else {
            if image.width.max(image.height) > u32::from(MAX - 2 * PAD) {
                return Ok(None);
            }
            let (w, h) = (image.width as i32, image.height as i32);
            pieces.push(Piece {
                id: image.id,
                index: None,
                local: (0, 0),
                width: w as u16,
                height: h as u16,
                points: vec![0, 0, w, 0, w, h, 0, h],
                twice_area: 2 * (w * h) as u64,
            });
            continue;
        };
        if polygons.is_empty() {
            return Err("Cannot pack degenerate polygons.");
        }
        if pieces.len() + polygons.len() > LIMIT {
            return Err("Too many polygons");
        }
        quads &= polygons.len() == 1;
        for (index, mut points) in polygons.into_iter().enumerate() {
            if !(6..=512).contains(&points.len()) || !points.len().is_multiple_of(2) {
                return Err("Invalid polygon");
            }
            let vertices = points.as_chunks::<2>().0;
            let [mut left, mut top] = vertices[0];
            let (mut right, mut bottom) = (left, top);
            for &[x, y] in vertices {
                left = left.min(x);
                right = right.max(x);
                top = top.min(y);
                bottom = bottom.max(y);
            }
            let (w, h) = (right.abs_diff(left), bottom.abs_diff(top));
            if w.max(h) > u32::from(MAX - 2 * PAD) {
                return Ok(None);
            }
            let local = (
                left.checked_sub(image.origin_x).ok_or("Invalid origin")?,
                top.checked_sub(image.origin_y).ok_or("Invalid origin")?,
            );
            let vertices = points.as_chunks_mut::<2>().0;
            for [x, y] in &mut *vertices {
                *x -= left;
                *y -= top;
            }
            let area = vertices
                .iter()
                .zip(vertices.iter().cycle().skip(1))
                .map(|(&[x, y], &[u, v])| i64::from(x * v - y * u))
                .sum::<i64>()
                .unsigned_abs();
            if area == 0 {
                return Err("Cannot pack degenerate polygons.");
            }
            quads &= local == (0, 0)
                && w == image.width
                && h == image.height
                && vertices.len() == 4
                && [[0, 0], [w as i32, 0], [0, h as i32], [w as i32, h as i32]]
                    .iter()
                    .all(|p| vertices.contains(p));
            pieces.push(Piece {
                id: image.id,
                index: Some(index),
                local,
                width: w as u16,
                height: h as u16,
                points,
                twice_area: area,
            });
        }
    }
    if pieces.len() > LIMIT {
        return Err("Too many polygons");
    }
    Ok(Some((pieces, quads)))
}

pub fn pack(
    images: Vec<Image>,
    algorithm: Algorithm,
    mut progress: impl FnMut(u8),
) -> Result<Option<Layout>, &'static str> {
    let Some((mut pieces, quads)) = normalize(images)? else {
        return Ok(None);
    };
    let quad = quads && algorithm != Algorithm::Polygon;
    if quad || algorithm == Algorithm::MaxRects {
        return Ok(rectangles(&pieces, quad));
    }
    let large = use_skyline(
        pieces.len(),
        pieces.iter().map(|p| p.points.len() / 2).sum(),
    );
    let fallback = if large && algorithm == Algorithm::Auto {
        rectangles(&pieces, false)
    } else {
        None
    };
    let twice_area = pieces
        .iter()
        .map(|p| {
            if large {
                p.twice_area
            } else {
                2 * p.padded_area()
            }
        })
        .sum::<u64>();
    let largest = pieces
        .iter()
        .map(|p| p.width.max(p.height) + 2 * PAD)
        .max()
        .unwrap();
    // The skyline uses the same normalized points at every candidate size.
    let mut outlines = if large {
        pieces
            .iter_mut()
            .map(|p| std::mem::take(&mut p.points))
            .collect()
    } else {
        Vec::new()
    };
    let mut side = 32;
    while side <= MAX && fallback.as_ref().is_none_or(|layout| side < layout.width) {
        if side >= largest && 2 * u64::from(side).pow(2) >= twice_area {
            if !large {
                outlines = arrange(&pieces, side);
            }
            progress(0);
            if let Some(placements) = pack_square(side, &outlines, &mut progress)
                && let Some(layout) = layout(&pieces, &outlines, placements, side)
            {
                return Ok(Some(layout));
            }
        }
        side *= 2;
    }
    Ok(fallback)
}

fn rectangles(pieces: &[Piece], quad: bool) -> Option<Layout> {
    let dimensions: Vec<_> = pieces
        .iter()
        .map(|p| (p.width + 2 * PAD, p.height + 2 * PAD))
        .collect();
    let area: u64 = pieces.iter().map(Piece::padded_area).sum();
    let mut side = 32;
    while side <= MAX {
        if u64::from(side).pow(2) >= area
            && dimensions.iter().all(|&(w, h)| w.max(h) <= side)
            && let Some(placements) = pack_rotated_square(&dimensions, side)
        {
            let items = placements
                .into_iter()
                .map(|p| {
                    pieces[usize::from(p.id)].item(
                        p.x + PAD,
                        p.y + PAD,
                        if p.rotated { 90 } else { 0 },
                        quad,
                    )
                })
                .collect();
            return Some(Layout {
                width: side,
                height: side,
                items,
            });
        }
        side *= 2;
    }
    None
}

// Separate outlines before SVGnest constructs its containment tree. Skyline
// operates on each piece independently and expects the origin at (0, 0).
fn arrange(pieces: &[Piece], side: u16) -> Vec<Vec<i32>> {
    let pad = i32::from(PAD);
    let (mut x, mut y, mut row) = (pad, pad, 0);
    pieces
        .iter()
        .map(|p| {
            let width = i32::from(p.width);
            if x + width + pad > i32::from(side) {
                x = pad;
                y += row + pad;
                row = 0;
            }
            let points = p
                .points
                .as_chunks::<2>()
                .0
                .iter()
                .flat_map(|[a, b]| [a + x, b + y])
                .collect();
            x += width + pad;
            row = row.max(i32::from(p.height));
            points
        })
        .collect()
}

fn layout(
    pieces: &[Piece],
    outlines: &[Vec<i32>],
    placements: Vec<Placement>,
    side: u16,
) -> Option<Layout> {
    if placements.len() != pieces.len() {
        return None;
    }
    let mut positions = Vec::with_capacity(pieces.len());
    let (mut left, mut top, mut right, mut bottom) = (
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    );
    for p in placements {
        let piece = pieces.get(p.index)?;
        let points = &outlines[p.index];
        let x = *points.iter().step_by(2).min()?;
        let y = *points.iter().skip(1).step_by(2).min()?;
        let (w, h) = (i32::from(piece.width), i32::from(piece.height));
        let (x, y, w, h) = match p.rotation {
            0 => (x, y, w, h),
            90 => (-y - h, x, h, w),
            180 => (-x - w, -y - h, w, h),
            270 => (y, -x - w, h, w),
            _ => return None,
        };
        let (x, y) = (f64::from(p.x) + f64::from(x), f64::from(p.y) + f64::from(y));
        left = left.min(x);
        top = top.min(y);
        right = right.max(x + f64::from(w));
        bottom = bottom.max(y + f64::from(h));
        positions.push((piece, x, y, p.rotation));
    }
    if (right - left).max(bottom - top) > f64::from(side - 2 * PAD) {
        return None;
    }
    let items = positions
        .into_iter()
        .map(|(piece, x, y, angle)| {
            piece.item(
                (x - left).round() as u16 + PAD,
                (y - top).round() as u16 + PAD,
                angle,
                false,
            )
        })
        .collect();
    Some(Layout {
        width: side,
        height: side,
        items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn mixed_atlas_preserves_plain_images_and_cropped_pieces() {
        let images = serde_json::from_value(json!([
            {"id":41,"width":8,"height":8},
            {"id":42,"width":16,"height":16,"originX":12,"originY":5,
             "polygons":[[11,7,19,7,11,15]]}
        ]))
        .unwrap();
        let mut steps = Vec::new();
        let atlas = pack(images, Algorithm::Auto, |i| steps.push(i))
            .unwrap()
            .unwrap();
        assert_eq!(steps.last(), Some(&8));
        assert_eq!(atlas.items.len(), 2);
        let plain = atlas.items.iter().find(|p| p.id == 41).unwrap();
        assert_eq!(plain.polygon_index, None);
        let piece = atlas.items.iter().find(|p| p.id == 42).unwrap();
        assert_eq!(
            (piece.local_x, piece.local_y, piece.polygon_index),
            (-1, 2, Some(0))
        );
    }

    #[test]
    fn rejects_flat_outlines_and_unknown_algorithms() {
        let images = serde_json::from_value(
            json!([{"id":3,"width":8,"height":8,"polygons":[[0,0,1,1,2,2]]}]),
        )
        .unwrap();
        assert!(pack(images, Algorithm::Auto, |_| {}).is_err());
        assert!(serde_json::from_str::<Algorithm>(r#""unknown""#).is_err());
    }
}
