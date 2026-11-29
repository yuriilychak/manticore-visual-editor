use std::collections::HashMap;
use wasm_bindgen::prelude::*;

const EPSILON: f64 = 1e-9;

#[derive(Clone, Copy)]
struct Point {
    x: f64,
    y: f64,
}

#[derive(Clone, Copy)]
struct Triangle(usize, usize, usize);

fn orientation(a: Point, b: Point, c: Point) -> f64 {
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

fn make_triangle(a: usize, b: usize, c: usize, points: &[Point]) -> Triangle {
    if orientation(points[a], points[b], points[c]) >= 0.0 {
        Triangle(a, b, c)
    } else {
        Triangle(a, c, b)
    }
}

fn in_circumcircle(triangle: Triangle, point: Point, points: &[Point]) -> bool {
    let a = points[triangle.0];
    let b = points[triangle.1];
    let c = points[triangle.2];
    let ax = a.x - point.x;
    let ay = a.y - point.y;
    let bx = b.x - point.x;
    let by = b.y - point.y;
    let cx = c.x - point.x;
    let cy = c.y - point.y;
    let determinant = (ax * ax + ay * ay) * (bx * cy - cx * by)
        - (bx * bx + by * by) * (ax * cy - cx * ay)
        + (cx * cx + cy * cy) * (ax * by - bx * ay);
    determinant > EPSILON
}

fn point_in_polygon(polygon: &[Point], point: Point) -> bool {
    if polygon.len() < 3 {
        return false;
    }
    let mut inside = false;
    for index in 0..polygon.len() {
        let previous = (index + polygon.len() - 1) % polygon.len();
        let a = polygon[previous];
        let b = polygon[index];
        if orientation(a, b, point).abs() <= EPSILON
            && point.x >= a.x.min(b.x) - EPSILON
            && point.x <= a.x.max(b.x) + EPSILON
            && point.y >= a.y.min(b.y) - EPSILON
            && point.y <= a.y.max(b.y) + EPSILON
        {
            return true;
        }
        if (a.y > point.y) != (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x {
            inside = !inside;
        }
    }
    inside
}

fn segments_properly_intersect(a: Point, b: Point, c: Point, d: Point) -> bool {
    let first = orientation(a, b, c);
    let second = orientation(a, b, d);
    let third = orientation(c, d, a);
    let fourth = orientation(c, d, b);
    (first > EPSILON && second < -EPSILON || first < -EPSILON && second > EPSILON)
        && (third > EPSILON && fourth < -EPSILON || third < -EPSILON && fourth > EPSILON)
}

fn triangle_stays_in_polygon(triangle: Triangle, points: &[Point], boundary: &[Point]) -> bool {
    let vertices = [points[triangle.0], points[triangle.1], points[triangle.2]];
    for index in 0..3 {
        let a = vertices[index];
        let b = vertices[(index + 1) % 3];
        let midpoint = Point { x: (a.x + b.x) / 2.0, y: (a.y + b.y) / 2.0 };
        if !point_in_polygon(boundary, midpoint) {
            return false;
        }
        for boundary_index in 0..boundary.len() {
            let c = boundary[boundary_index];
            let d = boundary[(boundary_index + 1) % boundary.len()];
            if segments_properly_intersect(a, b, c, d) {
                return false;
            }
        }
    }
    true
}

fn parse_points(values: &[i16]) -> Option<Vec<Point>> {
    if values.len() % 2 != 0 {
        return None;
    }
    Some(values.chunks_exact(2).map(|pair| Point { x: pair[0] as f64, y: pair[1] as f64 }).collect())
}

/// Triangulates a polygon boundary plus its interior points.
/// Input arrays use flat `[x0, y0, x1, y1, …]` coordinates. Returned values are
/// triples of indices into the concatenated boundary then interior point list.
#[wasm_bindgen]
pub fn triangulate(boundary: &[i16], interior: &[i16]) -> Vec<u32> {
    let Some(boundary_points) = parse_points(boundary) else { return Vec::new() };
    let Some(interior_points) = parse_points(interior) else { return Vec::new() };
    if boundary_points.len() < 3 {
        return Vec::new();
    }

    let mut points = boundary_points.clone();
    points.extend(interior_points);
    let original_count = points.len();
    let (min_x, max_x, min_y, max_y) = points.iter().fold((f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY), |bounds, point| {
        (bounds.0.min(point.x), bounds.1.max(point.x), bounds.2.min(point.y), bounds.3.max(point.y))
    });
    let size = (max_x - min_x).max(max_y - min_y).max(1.0) * 16.0;
    let center = Point { x: (min_x + max_x) / 2.0, y: (min_y + max_y) / 2.0 };
    points.extend([
        Point { x: center.x - size, y: center.y - size },
        Point { x: center.x, y: center.y + size },
        Point { x: center.x + size, y: center.y - size },
    ]);
    let super_start = original_count;
    let mut triangles = vec![make_triangle(super_start, super_start + 1, super_start + 2, &points)];

    for point_index in 0..original_count {
        let bad: Vec<usize> = triangles.iter().enumerate().filter_map(|(index, triangle)| in_circumcircle(*triangle, points[point_index], &points).then_some(index)).collect();
        let mut edges: HashMap<(usize, usize), usize> = HashMap::new();
        for index in bad.iter().rev() {
            let triangle = triangles.swap_remove(*index);
            for (a, b) in [(triangle.0, triangle.1), (triangle.1, triangle.2), (triangle.2, triangle.0)] {
                let edge = if a < b { (a, b) } else { (b, a) };
                *edges.entry(edge).or_default() += 1;
            }
        }
        for ((a, b), count) in edges {
            if count == 1 && orientation(points[a], points[b], points[point_index]).abs() > EPSILON {
                triangles.push(make_triangle(a, b, point_index, &points));
            }
        }
    }

    triangles.into_iter().filter(|triangle| {
        triangle.0 < original_count && triangle.1 < original_count && triangle.2 < original_count
    }).filter(|triangle| triangle_stays_in_polygon(*triangle, &points, &boundary_points))
    .flat_map(|triangle| [triangle.0 as u32, triangle.1 as u32, triangle.2 as u32]).collect()
}

#[cfg(test)]
mod tests {
    use super::triangulate;

    #[test]
    fn triangulates_a_quad_with_an_inner_point() {
        let boundary = [0, 0, 10, 0, 10, 10, 0, 10];
        let triangles = triangulate(&boundary, &[5, 5]);
        assert_eq!(triangles.len(), 12);
        assert!(triangles.iter().all(|index| *index < 5));
    }
}
