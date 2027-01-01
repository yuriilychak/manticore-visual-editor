use tiny_skia::{FillRule, LineCap, LineJoin, Paint, Path, PathBuilder, Pixmap, Stroke, Transform};

const HEADER: usize = 24;
const COMMAND: usize = 28;

fn f32_at(input: &[u8], offset: usize) -> Result<f32, &'static str> {
    let value = f32::from_le_bytes(input[offset..offset + 4].try_into().unwrap());
    if !value.is_finite() || value.abs() > 8192.0 {
        return Err("invalid path coordinate");
    }
    Ok(value)
}

struct Request {
    path: Path,
    width: usize,
    height: usize,
    stroke_width: f32,
    flags: u16,
}

fn parse_request(input: &[u8], expected_version: u16) -> Result<Request, &'static str> {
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
    if version != expected_version
        || flags & !15 != 0
        || flags & 3 == 3
        || (flags >> 2) & 3 == 3
        || (expected_version == 1 && (width == 0 || height == 0))
        || (expected_version == 2 && (width != 0 || height != 0))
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
    Ok(Request {
        path: builder.finish().ok_or("empty path")?,
        width,
        height,
        stroke_width,
        flags,
    })
}

fn stroke_settings(request: &Request) -> Stroke {
    let mut stroke = Stroke::default();
    stroke.width = request.stroke_width * 2.0;
    stroke.line_cap = match request.flags & 3 {
        0 => LineCap::Butt,
        1 => LineCap::Round,
        _ => LineCap::Square,
    };
    stroke.line_join = match (request.flags >> 2) & 3 {
        0 => LineJoin::Miter,
        1 => LineJoin::Round,
        _ => LineJoin::Bevel,
    };
    stroke
}

fn draw(
    request: &Request,
    width: usize,
    height: usize,
    transform: Transform,
) -> Result<Pixmap, &'static str> {
    let mut pixmap = Pixmap::new(width as u32, height as u32).ok_or("invalid path dimensions")?;
    let mut paint = Paint::default();
    paint.set_color_rgba8(255, 255, 255, 255);
    paint.anti_alias = true;
    if request.stroke_width > 0.0 {
        pixmap.stroke_path(
            &request.path,
            &paint,
            &stroke_settings(request),
            transform,
            None,
        );
    }
    pixmap.fill_path(&request.path, &paint, FillRule::Winding, transform, None);
    Ok(pixmap)
}

/// GPTH v1: checked vector path with local coordinates and packed white raster result.
pub fn rasterize(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    let request = parse_request(input, 1)?;
    let width = request.width;
    let height = request.height;
    let pixmap = draw(&request, width, height, Transform::identity())?;
    let mut output = Vec::with_capacity(4 + width * height * 4);
    output.extend_from_slice(&(width as u16).to_le_bytes());
    output.extend_from_slice(&(height as u16).to_le_bytes());
    for pixel in pixmap.data().chunks_exact(4) {
        let alpha = pixel[3];
        output.extend_from_slice(&[255, 255, 255, alpha]);
    }
    Ok(output)
}

/// GPTH v2: crops the vector stroke and returns path-to-raster translation
/// as signed i32 x/y, followed by packed straight-alpha white pixels.
pub fn rasterize_auto(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    cropped(parse_request(input, 2)?)
}

pub fn stroke_path(path: Path, stroke_width: f32, flags: u16) -> Result<Vec<u8>, &'static str> {
    if !(0.0..=1024.0).contains(&stroke_width)
        || flags > 10
        || flags & 3 == 3
        || path.verbs().len() > 65536
        || path
            .points()
            .iter()
            .any(|p| p.x.abs() > 8192. || p.y.abs() > 8192.)
    {
        return Err("invalid native stroke");
    }
    cropped(Request {
        path,
        stroke_width,
        flags,
        width: 0,
        height: 0,
    })
}

fn cropped(request: Request) -> Result<Vec<u8>, &'static str> {
    let bounds = request.path.bounds();
    let mut left = bounds.left();
    let mut top = bounds.top();
    let mut right = bounds.right();
    let mut bottom = bounds.bottom();
    if request.stroke_width > 0.0 {
        let stroke = request
            .path
            .stroke(&stroke_settings(&request), 1.0)
            .ok_or("invalid stroke path")?;
        let stroke_bounds = stroke.bounds();
        left = left.min(stroke_bounds.left());
        top = top.min(stroke_bounds.top());
        right = right.max(stroke_bounds.right());
        bottom = bottom.max(stroke_bounds.bottom());
    }
    let min_x = left.floor() as i32 - 2;
    let min_y = top.floor() as i32 - 2;
    let max_x = right.ceil() as i32 + 2;
    let max_y = bottom.ceil() as i32 + 2;
    let width = (max_x - min_x) as usize;
    let height = (max_y - min_y) as usize;
    if width == 0 || height == 0 || width > 4096 || height > 4096 {
        return Err("stroke bounds too large");
    }
    let pixmap = draw(
        &request,
        width,
        height,
        Transform::from_translate(-min_x as f32, -min_y as f32),
    )?;
    let mut crop_left = width;
    let mut crop_top = height;
    let mut crop_right = 0usize;
    let mut crop_bottom = 0usize;
    for (index, pixel) in pixmap.data().chunks_exact(4).enumerate() {
        if pixel[3] == 0 {
            continue;
        }
        let x = index % width;
        let y = index / width;
        crop_left = crop_left.min(x);
        crop_top = crop_top.min(y);
        crop_right = crop_right.max(x + 1);
        crop_bottom = crop_bottom.max(y + 1);
    }
    if crop_right <= crop_left || crop_bottom <= crop_top {
        return Err("empty stroke raster");
    }
    let output_width = crop_right - crop_left;
    let output_height = crop_bottom - crop_top;
    let mut output = Vec::with_capacity(12 + output_width * output_height * 4);
    output.extend_from_slice(&(-(min_x + crop_left as i32)).to_le_bytes());
    output.extend_from_slice(&(-(min_y + crop_top as i32)).to_le_bytes());
    output.extend_from_slice(&(output_width as u16).to_le_bytes());
    output.extend_from_slice(&(output_height as u16).to_le_bytes());
    for y in crop_top..crop_bottom {
        for x in crop_left..crop_right {
            output.extend_from_slice(&[255, 255, 255, pixmap.data()[(y * width + x) * 4 + 3]]);
        }
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::{rasterize, rasterize_auto};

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
        let mut auto = request.clone();
        auto[4..6].copy_from_slice(&2u16.to_le_bytes());
        auto[8..12].fill(0);
        let cropped = rasterize_auto(&auto).unwrap();
        assert_eq!(i32::from_le_bytes(cropped[0..4].try_into().unwrap()), -1);
        assert_eq!(i32::from_le_bytes(cropped[4..8].try_into().unwrap()), -1);
        let auto_width = u16::from_le_bytes(cropped[8..10].try_into().unwrap()) as usize;
        let auto_height = u16::from_le_bytes(cropped[10..12].try_into().unwrap()) as usize;
        assert_eq!(cropped.len(), 12 + auto_width * auto_height * 4);
        assert!(cropped[12..].chunks_exact(4).any(|pixel| pixel[3] > 0));
        assert!(rasterize(&auto).is_err());
        auto[8..10].copy_from_slice(&8u16.to_le_bytes());
        assert!(rasterize_auto(&auto).is_err());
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
