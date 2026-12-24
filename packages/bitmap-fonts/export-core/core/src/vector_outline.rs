use tiny_skia::{FillRule, LineCap, LineJoin, Paint, PathBuilder, Pixmap, Stroke, Transform};

const HEADER: usize = 24;
const COMMAND: usize = 28;

fn f32_at(input: &[u8], offset: usize) -> Result<f32, &'static str> {
    let value = f32::from_le_bytes(input[offset..offset + 4].try_into().unwrap());
    if !value.is_finite() || value.abs() > 8192.0 {
        return Err("invalid path coordinate");
    }
    Ok(value)
}

/// GPTH v1: checked vector path with local coordinates, outside stroke width,
/// and a packed straight-alpha white raster result.
pub fn rasterize(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    if input.len() < HEADER || &input[..4] != b"GPTH" {
        return Err("invalid path request");
    }
    let version = u16::from_le_bytes(input[4..6].try_into().unwrap());
    let flags = u16::from_le_bytes(input[6..8].try_into().unwrap());
    let width = u16::from_le_bytes(input[8..10].try_into().unwrap()) as usize;
    let height = u16::from_le_bytes(input[10..12].try_into().unwrap()) as usize;
    let stroke_width = f32_at(input, 12)?;
    let count = u32::from_le_bytes(input[16..20].try_into().unwrap()) as usize;
    let total = u32::from_le_bytes(input[20..24].try_into().unwrap()) as usize;
    if version != 1
        || flags & !15 != 0
        || flags & 3 == 3
        || (flags >> 2) & 3 == 3
        || width == 0
        || height == 0
        || width > 4096
        || height > 4096
        || !(0.0..=1024.0).contains(&stroke_width)
        || count == 0
        || count > 65536
        || HEADER.checked_add(count.checked_mul(COMMAND).ok_or("path too long")?) != Some(total)
        || total != input.len()
    {
        return Err("invalid path request header");
    }
    let mut builder = PathBuilder::new();
    let mut has_move = false;
    for chunk in input[HEADER..].chunks_exact(COMMAND) {
        if chunk[1..4].iter().any(|byte| *byte != 0) {
            return Err("invalid path command padding");
        }
        let values: Vec<f32> = (0..6)
            .map(|index| f32_at(chunk, 4 + index * 4))
            .collect::<Result<_, _>>()?;
        let used = match chunk[0] {
            0 => {
                builder.move_to(values[0], values[1]);
                has_move = true;
                2
            }
            1 if has_move => {
                builder.line_to(values[0], values[1]);
                2
            }
            2 if has_move => {
                builder.quad_to(values[0], values[1], values[2], values[3]);
                4
            }
            3 if has_move => {
                builder.cubic_to(
                    values[0], values[1], values[2], values[3], values[4], values[5],
                );
                6
            }
            4 if has_move => {
                builder.close();
                0
            }
            _ => return Err("invalid path command sequence"),
        };
        if values[used..].iter().any(|value| *value != 0.0) {
            return Err("invalid unused path coordinate");
        }
    }
    let path = builder.finish().ok_or("empty path")?;
    let mut pixmap = Pixmap::new(width as u32, height as u32).ok_or("invalid path dimensions")?;
    let mut paint = Paint::default();
    paint.set_color_rgba8(255, 255, 255, 255);
    paint.anti_alias = true;
    if stroke_width > 0.0 {
        let mut stroke = Stroke::default();
        stroke.width = stroke_width * 2.0;
        stroke.line_cap = match flags & 3 {
            0 => LineCap::Butt,
            1 => LineCap::Round,
            _ => LineCap::Square,
        };
        stroke.line_join = match (flags >> 2) & 3 {
            0 => LineJoin::Miter,
            1 => LineJoin::Round,
            _ => LineJoin::Bevel,
        };
        pixmap.stroke_path(&path, &paint, &stroke, Transform::identity(), None);
    }
    pixmap.fill_path(
        &path,
        &paint,
        FillRule::Winding,
        Transform::identity(),
        None,
    );
    let mut output = Vec::with_capacity(4 + width * height * 4);
    output.extend_from_slice(&(width as u16).to_le_bytes());
    output.extend_from_slice(&(height as u16).to_le_bytes());
    for pixel in pixmap.data().chunks_exact(4) {
        let alpha = pixel[3];
        output.extend_from_slice(&[255, 255, 255, alpha]);
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::rasterize;

    #[test]
    fn validates_path_request() {
        let mut request = vec![0; 24 + 28 * 4];
        request[..4].copy_from_slice(b"GPTH");
        request[4..6].copy_from_slice(&1u16.to_le_bytes());
        request[8..10].copy_from_slice(&8u16.to_le_bytes());
        request[10..12].copy_from_slice(&8u16.to_le_bytes());
        request[16..20].copy_from_slice(&4u32.to_le_bytes());
        let length = request.len() as u32;
        request[20..24].copy_from_slice(&length.to_le_bytes());
        for (index, (kind, x, y)) in [(0, 1f32, 1f32), (1, 6., 1.), (1, 6., 6.), (4, 0., 0.)]
            .into_iter()
            .enumerate()
        {
            let offset = 24 + index * 28;
            request[offset] = kind;
            request[offset + 4..offset + 8].copy_from_slice(&x.to_le_bytes());
            request[offset + 8..offset + 12].copy_from_slice(&y.to_le_bytes());
        }
        let output = rasterize(&request).unwrap();
        assert_eq!(output.len(), 4 + 8 * 8 * 4);
        assert!(output[4 + (2 * 8 + 3) * 4 + 3] > 0);
        let mut truncated = request.clone();
        truncated.pop();
        assert!(rasterize(&truncated).is_err());
        let mut nonfinite = request.clone();
        nonfinite[28..32].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(rasterize(&nonfinite).is_err());
        request[24] = 99;
        assert!(rasterize(&request).is_err());
    }
}
