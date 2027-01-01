//! Ordered composite layer baking for editor and runtime atlas previews.
struct Reader<'a> {
    bytes: &'a [u8],
    pos: usize,
}
impl<'a> Reader<'a> {
    fn take(&mut self, count: usize) -> Result<&'a [u8], ()> {
        let end = self.pos.checked_add(count).ok_or(())?;
        let data = self.bytes.get(self.pos..end).ok_or(())?;
        self.pos = end;
        Ok(data)
    }
    fn u8(&mut self) -> Result<u8, ()> {
        Ok(self.take(1)?[0])
    }
    fn u16(&mut self) -> Result<u16, ()> {
        Ok(u16::from_le_bytes(
            self.take(2)?.try_into().map_err(|_| ())?,
        ))
    }
    fn u32(&mut self) -> Result<u32, ()> {
        Ok(u32::from_le_bytes(
            self.take(4)?.try_into().map_err(|_| ())?,
        ))
    }
    fn f64(&mut self) -> Result<f64, ()> {
        Ok(f64::from_le_bytes(
            self.take(8)?.try_into().map_err(|_| ())?,
        ))
    }
}

fn pixels_len(width: usize, height: usize) -> Result<usize, ()> {
    width
        .checked_mul(height)
        .and_then(|n| n.checked_mul(4))
        .ok_or(())
}

fn draw(
    output: &mut [u8],
    output_width: usize,
    output_height: usize,
    pixels: &[u8],
    width: usize,
    height: usize,
    offset_x: i64,
    offset_y: i64,
    tint: Option<u32>,
    shift: (f32, f32),
) {
    for y in 0..height {
        let destination_y = offset_y + y as i64;
        if destination_y < 0 || destination_y >= output_height as i64 {
            continue;
        }
        for x in 0..width {
            let destination_x = offset_x + x as i64;
            if destination_x < 0 || destination_x >= output_width as i64 {
                continue;
            }
            let source = (y * width + x) * 4;
            let destination = (destination_y as usize * output_width + destination_x as usize) * 4;
            let front_alpha = output[destination + 3] as f64 / 255.0;
            if front_alpha == 1.0 {
                continue;
            }
            let mut back_alpha =
                crate::shadow::sample_alpha(pixels, width, height, x, y, shift) as f64 / 255.0;
            if back_alpha == 0.0 {
                continue;
            }
            let (back_red, back_green, back_blue) = if let Some(color) = tint {
                back_alpha *= (color & 255) as f64 / 255.0;
                (
                    ((color >> 24) & 255) as f64 * back_alpha,
                    ((color >> 16) & 255) as f64 * back_alpha,
                    ((color >> 8) & 255) as f64 * back_alpha,
                )
            } else {
                (
                    pixels[source] as f64 * back_alpha,
                    pixels[source + 1] as f64 * back_alpha,
                    pixels[source + 2] as f64 * back_alpha,
                )
            };
            if back_alpha == 0.0 {
                continue;
            }
            let remaining = 1.0 - front_alpha;
            let alpha = front_alpha + back_alpha * remaining;
            output[destination] =
                ((output[destination] as f64 * front_alpha + back_red * remaining) / alpha + 0.5)
                    .floor() as u8;
            output[destination + 1] =
                ((output[destination + 1] as f64 * front_alpha + back_green * remaining) / alpha
                    + 0.5)
                    .floor() as u8;
            output[destination + 2] =
                ((output[destination + 2] as f64 * front_alpha + back_blue * remaining) / alpha
                    + 0.5)
                    .floor() as u8;
            output[destination + 3] = (alpha * 255.0 + 0.5).floor() as u8;
        }
    }
}

/// Bake the very same back-to-front command stream that composite export consumes.
pub(crate) fn draw_text_layers(
    commands: &[u8],
    output: &mut [u8],
    width: usize,
    height: usize,
    origin_x: i32,
    origin_y: i32,
) -> Result<(), ()> {
    let mut reader = Reader {
        bytes: commands,
        pos: 0,
    };
    let count = reader.u16()?;
    if reader.u16()? != 1 || pixels_len(width, height)? != output.len() {
        return Err(());
    }
    let mut layers = Vec::with_capacity(count as usize);
    for _ in 0..count {
        let _index = reader.u16()?;
        let kind = reader.u16()?;
        let tint = u32::from_be_bytes(reader.take(4)?.try_into().map_err(|_| ())?);
        let x = f32::from_bits(reader.u32()?) as f64 - origin_x as f64;
        let y = f32::from_bits(reader.u32()?) as f64 - origin_y as f64;
        let intrinsic = reader.u32()?;
        let length = reader.u32()? as usize;
        let w = reader.u16()? as usize;
        let h = reader.u16()? as usize;
        if !x.is_finite()
            || !y.is_finite()
            || intrinsic > 1
            || length.checked_sub(4) != Some(pixels_len(w, h)?)
        {
            return Err(());
        }
        let pixels = reader.take(length - 4)?;
        let rx = (x + 0.5).floor();
        let ry = (y + 0.5).floor();
        let shift = if matches!(
            kind,
            crate::glyph_binary::SHADOW_LAYER | crate::glyph_binary::OUTLINE_SHADOW_LAYER
        ) {
            ((rx - x) as f32, (ry - y) as f32)
        } else {
            (0.0, 0.0)
        };
        layers.push((
            pixels,
            w,
            h,
            rx as i64,
            ry as i64,
            (intrinsic == 0).then_some(tint),
            shift,
        ));
    }
    if reader.pos != commands.len() {
        return Err(());
    }
    for (pixels, w, h, x, y, tint, shift) in layers.into_iter().rev() {
        draw(output, width, height, pixels, w, h, x, y, tint, shift);
    }
    Ok(())
}

pub fn bake(input: &[u8], output: &mut [u8]) -> Result<(), ()> {
    let mut reader = Reader {
        bytes: input,
        pos: 0,
    };
    if reader.take(4)? != b"CBK1" {
        return Err(());
    }
    let glyph_count = reader.u16()? as usize;
    let mut output_offset = 0usize;
    for _ in 0..glyph_count {
        let width = reader.u16()? as usize;
        let height = reader.u16()? as usize;
        let layer_count = reader.u16()? as usize;
        let length = pixels_len(width, height)?;
        let end = output_offset.checked_add(length).ok_or(())?;
        let target = output.get_mut(output_offset..end).ok_or(())?;
        target.fill(0);
        for _ in 0..layer_count {
            let x = reader.f64()?;
            let y = reader.f64()?;
            if !x.is_finite()
                || !y.is_finite()
                || x.abs() > i32::MAX as f64
                || y.abs() > i32::MAX as f64
            {
                return Err(());
            }
            let layer_width = reader.u16()? as usize;
            let layer_height = reader.u16()? as usize;
            let tinted = reader.u8()?;
            if tinted > 2 {
                return Err(());
            }
            let color = reader.u32()?;
            if tinted == 0 && color != 0 {
                return Err(());
            }
            let pixels_length = reader.u32()? as usize;
            if pixels_length != pixels_len(layer_width, layer_height)? {
                return Err(());
            }
            let pixels = reader.take(pixels_length)?;
            let rounded_x = (x + 0.5).floor();
            let rounded_y = (y + 0.5).floor();
            draw(
                target,
                width,
                height,
                pixels,
                layer_width,
                layer_height,
                rounded_x as i64,
                rounded_y as i64,
                if tinted != 0 { Some(color) } else { None },
                if tinted == 2 {
                    ((rounded_x - x) as f32, (rounded_y - y) as f32)
                } else {
                    (0.0, 0.0)
                },
            );
        }
        output_offset = end;
    }
    if reader.pos != input.len() || output_offset != output.len() {
        return Err(());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn text_draw_rejects_truncated_records_and_wrong_mode() {
        for bytes in [&[1, 0, 1, 0][..], &[0, 0, 0, 0], &[0, 0, 1, 0, 42]] {
            assert!(draw_text_layers(bytes, &mut [0; 4], 1, 1, 0, 0).is_err());
        }
    }

    #[test]
    fn bakes_ordered_tinted_and_untinted_layers() {
        let mut input = b"CBK1".to_vec();
        input.extend(1u16.to_le_bytes());
        input.extend(1u16.to_le_bytes());
        input.extend(1u16.to_le_bytes());
        input.extend(2u16.to_le_bytes());
        for (tint, color, pixels) in [
            (1u8, 0xff000080u32, [255, 255, 255, 255]),
            (0u8, 0u32, [0, 0, 255, 255]),
        ] {
            input.extend(0f64.to_le_bytes());
            input.extend(0f64.to_le_bytes());
            input.extend(1u16.to_le_bytes());
            input.extend(1u16.to_le_bytes());
            input.push(tint);
            input.extend(color.to_le_bytes());
            input.extend(4u32.to_le_bytes());
            input.extend(pixels);
        }
        let mut output = [0u8; 4];
        bake(&input, &mut output).unwrap();
        assert_eq!(output, [128, 0, 127, 255]);
        assert!(bake(&input[..input.len() - 1], &mut output).is_err());
    }
}
