use wasm_bindgen::prelude::*;

const EPSILON: f64 = 1e-9;

fn point_on_segment(ax: f64, ay: f64, bx: f64, by: f64, x: f64, y: f64) -> bool {
    let cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
    if cross.abs() > EPSILON {
        return false;
    }
    x >= ax.min(bx) - EPSILON
        && x <= ax.max(bx) + EPSILON
        && y >= ay.min(by) - EPSILON
        && y <= ay.max(by) + EPSILON
}

/// Classifies a point against a simple polygon encoded as `[x0, y0, x1, y1, …]`.
/// Returns `0` for outside, `1` for inside, and `2` for a point on the boundary.
#[wasm_bindgen]
pub fn locate_point(polygon: &[i16], x: i16, y: i16) -> u8 {
    if polygon.len() < 6 || polygon.len() % 2 != 0 {
        return 0;
    }

    let x = x as f64;
    let y = y as f64;
    let point_count = polygon.len() / 2;
    let mut inside = false;
    for index in 0..point_count {
        let previous = (index + point_count - 1) % point_count;
        let ax = polygon[previous * 2] as f64;
        let ay = polygon[previous * 2 + 1] as f64;
        let bx = polygon[index * 2] as f64;
        let by = polygon[index * 2 + 1] as f64;
        if point_on_segment(ax, ay, bx, by, x, y) {
            return 2;
        }
        if (ay > y) != (by > y) {
            let intersection_x = (bx - ax) * (y - ay) / (by - ay) + ax;
            if x < intersection_x {
                inside = !inside;
            }
        }
    }
    u8::from(inside)
}

#[cfg(test)]
mod tests {
    use super::locate_point;

    #[test]
    fn classifies_inside_outside_and_boundary_points() {
        let square = [0, 0, 10, 0, 10, 10, 0, 10];
        assert_eq!(locate_point(&square, 5, 5), 1);
        assert_eq!(locate_point(&square, 12, 5), 0);
        assert_eq!(locate_point(&square, 0, 5), 2);
    }
}
