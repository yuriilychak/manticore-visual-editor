//! Large jobs use column profiles instead of a quadratic no-fit-polygon cache.
//! Each column conservatively covers the entire outline between its top and
//! bottom edges. Concavities facing up or down remain available for nesting.
use crate::native::Placement;

const PAD: usize = 2;

struct Profile {
    columns: Vec<(usize, usize)>,
    height: usize,
    origin: (i32, i32),
}

fn profile(points: &[i32], rotation: u16) -> Option<Profile> {
    let mut vertices = points
        .chunks_exact(2)
        .map(|p| match rotation {
            0 => (p[0], p[1]),
            90 => (-p[1], p[0]),
            180 => (-p[0], -p[1]),
            _ => (p[1], -p[0]),
        })
        .collect::<Vec<_>>();
    let origin = (
        vertices.iter().map(|p| p.0).min()?,
        vertices.iter().map(|p| p.1).min()?,
    );
    for (x, y) in &mut vertices {
        *x -= origin.0;
        *y -= origin.1;
    }
    let width = vertices.iter().map(|p| p.0).max()? as usize;
    let height = vertices.iter().map(|p| p.1).max()? as usize;
    if width == 0 || height == 0 {
        return None;
    }
    let mut spans = vec![(height, 0); width];
    for (&a, &b) in vertices.iter().zip(vertices.iter().cycle().skip(1)) {
        let ((x, y), (end, last)) = if a.0 <= b.0 { (a, b) } else { (b, a) };
        // Vertical edges have no area. Their endpoints belong to adjacent edges.
        let dx = end - x;
        for col in x..end {
            let start = y * dx + (col - x) * (last - y);
            let stop = start + last - y;
            let span = &mut spans[col as usize];
            span.0 = span.0.min((start.min(stop) / dx) as usize);
            span.1 = span.1.max(((start.max(stop) + dx - 1) / dx) as usize);
        }
    }
    let mut columns = vec![(height + 2 * PAD, 0); width + 2 * PAD];
    for (x, (top, bottom)) in spans.into_iter().enumerate() {
        if top > bottom {
            return None;
        }
        for (lo, hi) in &mut columns[x..=x + 2 * PAD] {
            *lo = (*lo).min(top);
            *hi = (*hi).max(bottom + 2 * PAD);
        }
    }
    Some(Profile {
        columns,
        height: height + 2 * PAD,
        origin,
    })
}

pub(super) fn pack(
    side: usize,
    polygons: &[Vec<i32>],
    mut progress: impl FnMut(u8),
) -> Option<Vec<Placement>> {
    let mut order = Vec::with_capacity(polygons.len());
    for (index, points) in polygons.iter().enumerate() {
        if !(6..=512).contains(&points.len())
            || !points.len().is_multiple_of(2)
            || points.iter().any(|&v| !(0..=4096).contains(&v))
        {
            return None;
        }
        let width = points.iter().step_by(2).max()?;
        let height = points.iter().skip(1).step_by(2).max()?;
        order.push((index, width.max(height), width * height));
    }
    order.sort_by_key(|&(_, span, area)| std::cmp::Reverse((span, area)));
    let mut skyline = vec![0usize; side];
    let mut result = Vec::with_capacity(order.len());
    let mut step = 0;
    for (index, _, _) in order {
        let mut best: Option<(usize, usize, usize, u16)> = None;
        for rotation in [0, 90, 180, 270] {
            let shape = profile(&polygons[index], rotation)?;
            let width = shape.columns.len();
            if width > side || shape.height > side {
                return None;
            }
            for x in 0..=side - width {
                let mut y = 0;
                let mut waste = 0;
                let limit = best.map_or(side, |candidate| candidate.0);
                for (&level, &(top, _)) in skyline[x..].iter().zip(&shape.columns) {
                    y = y.max(level.saturating_sub(top));
                    if y + shape.height > limit {
                        break;
                    }
                }
                let bottom = y + shape.height;
                if bottom > limit {
                    continue;
                }
                for (&level, &(top, _)) in skyline[x..].iter().zip(&shape.columns) {
                    waste += y + top - level;
                }
                let candidate = (bottom, waste, x, rotation);
                if best.is_none_or(|old| candidate < old) {
                    best = Some(candidate);
                }
            }
        }
        let (bottom, _, x, rotation) = best?;
        let shape = profile(&polygons[index], rotation)?;
        let y = bottom - shape.height;
        for (level, (_, hi)) in skyline[x..].iter_mut().zip(shape.columns) {
            *level = y + hi;
        }
        result.push(Placement {
            index,
            rotation,
            x: (x + PAD) as f32 - shape.origin.0 as f32,
            y: (y + PAD) as f32 - shape.origin.1 as f32,
        });
        while step < (result.len() * 8 / polygons.len()) as u8 {
            step += 1;
            progress(step);
        }
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn nests_more_than_one_square_grid_of_triangles_without_sharing_padded_pixels() {
        let parts = vec![vec![0, 0, 28, 0, 0, 28]; 257];
        let mut steps = Vec::new();
        let layout = pack(512, &parts, |step| steps.push(step)).unwrap();
        assert_eq!(steps, (1..=8).collect::<Vec<_>>());
        assert_eq!(layout.len(), parts.len());
        assert_eq!(layout, pack(512, &parts, |_| {}).unwrap());
        let mut occupied = vec![false; 512 * 512];
        for placement in layout {
            let shape = profile(&parts[placement.index], placement.rotation).unwrap();
            let x = (placement.x as i32 + shape.origin.0) as usize - PAD;
            let y = (placement.y as i32 + shape.origin.1) as usize - PAD;
            assert!(x + 32 <= 512 && y + 32 <= 512);
            for (col, (lo, hi)) in shape.columns.into_iter().enumerate() {
                for row in lo..hi {
                    assert!(!std::mem::replace(
                        &mut occupied[(y + row) * 512 + x + col],
                        true
                    ));
                }
            }
        }
    }
}
