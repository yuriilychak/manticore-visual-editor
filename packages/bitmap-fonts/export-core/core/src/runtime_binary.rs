//! MBF1 runtime file encoder. Input is a transient, length-checked WASM request.
use std::collections::HashMap;

struct Reader<'a> {
    bytes: &'a [u8],
    pos: usize,
}
impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Result<&'a [u8], ()> {
        let end = self.pos.checked_add(n).ok_or(())?;
        let slice = self.bytes.get(self.pos..end).ok_or(())?;
        self.pos = end;
        Ok(slice)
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
    fn block(&mut self) -> Result<&'a [u8], ()> {
        let n = self.u32()? as usize;
        self.take(n)
    }
    fn f32(&mut self) -> Result<f64, ()> {
        Ok(f32::from_bits(self.u32()?) as f64)
    }
    fn f64(&mut self) -> Result<f64, ()> {
        Ok(f64::from_le_bytes(
            self.take(8)?.try_into().map_err(|_| ())?,
        ))
    }
}
fn scalar(value: u32) -> bool {
    value <= 0x10ffff && !(0xd800..=0xdfff).contains(&value)
}
fn tenths(value: f64, min: i32, max: i32) -> Result<i32, ()> {
    if !value.is_finite() {
        return Err(());
    }
    // JavaScript Math.round: ties toward positive infinity.
    let scaled = (value * 10.0 + 0.5).floor();
    if scaled < min as f64 || scaled > max as f64 {
        return Err(());
    }
    Ok(scaled as i32)
}
fn varuint(mut value: usize, out: &mut Vec<u8>) {
    loop {
        let byte = (value & 127) as u8;
        value >>= 7;
        out.push(byte | if value != 0 { 128 } else { 0 });
        if value == 0 {
            break;
        }
    }
}
struct Bits {
    bytes: Vec<u8>,
    current: u8,
    used: u8,
}
impl Bits {
    fn new() -> Self {
        Self {
            bytes: Vec::new(),
            current: 0,
            used: 0,
        }
    }
    fn put(&mut self, value: i32, width: u8) {
        for bit in 0..width {
            self.current |= (((value >> bit) & 1) as u8) << self.used;
            self.used += 1;
            if self.used == 8 {
                self.align();
            }
        }
    }
    fn align(&mut self) {
        if self.used != 0 {
            self.bytes.push(self.current);
        }
        self.current = 0;
        self.used = 0;
    }
    fn finish(mut self) -> Vec<u8> {
        self.align();
        self.bytes
    }
}
struct Layer {
    kind: u8,
    x: u16,
    y: u16,
    width: u16,
    height: u16,
    x_offset: f64,
    y_offset: f64,
}
impl Layer {
    // Include one transparent edge pixel without moving the render origin.
    fn include_margin(&mut self, inset: u16, x_offset: f64, y_offset: f64) -> Result<(), ()> {
        if self.width == 0 || self.height == 0 {
            return Err(());
        }
        self.x = self
            .x
            .checked_add(inset)
            .and_then(|x| x.checked_sub(1))
            .ok_or(())?;
        self.y = self
            .y
            .checked_add(inset)
            .and_then(|y| y.checked_sub(1))
            .ok_or(())?;
        self.width = self.width.checked_add(2).ok_or(())?;
        self.height = self.height.checked_add(2).ok_or(())?;
        self.x_offset += x_offset;
        self.y_offset += y_offset;
        Ok(())
    }
}

struct Level {
    advance: f64,
    x_offset: f64,
    y_offset: f64,
    layers: Vec<Layer>,
}
struct Glyph {
    code_point: u32,
    binary_id: u8,
    levels: Vec<Level>,
    kerning: Vec<(u32, f64)>,
}
fn levels(base: u8, min: u8, max: u8) -> Vec<u8> {
    let mut sizes = vec![base];
    let mut divisor = 2u32;
    while divisor <= base as u32 {
        let size = ((base as u32 + divisor / 2) / divisor) as u8;
        if size < min {
            break;
        }
        sizes.push(size);
        divisor *= 2;
    }
    let mut multiplier = 2u32;
    while base as u32 * multiplier <= max as u32 {
        sizes.push(base * multiplier as u8);
        multiplier *= 2;
    }
    sizes.sort_unstable();
    sizes.dedup();
    sizes
}
/// Ascending mip sizes in low-to-high bytes, with zero for invalid input or unused bytes.
/// A byte-sized base and minimum 4 allow at most seven powers of two.
#[no_mangle]
pub extern "C" fn font_mip_sizes(base: f64, min: f64, max: f64) -> u64 {
    if [base, min, max]
        .iter()
        .any(|value| !value.is_finite() || value.round() > 255.0)
    {
        return 0;
    }
    let base = base.round().max(4.0) as u8;
    let min = min.round().max(4.0) as u8;
    let max = (max.round() as u8).max(min);
    let mut bytes = [0; 8];
    let sizes = levels(base, min, max);
    bytes[..sizes.len()].copy_from_slice(&sizes);
    u64::from_le_bytes(bytes)
}

/// Adjacent levels have equal logarithmic distance at their geometric mean.
#[no_mangle]
pub extern "C" fn select_font_mip(packed: u64, requested: f64) -> u32 {
    let squared = requested.max(1.0).powi(2);
    let sizes = packed.to_le_bytes();
    let mut index = 0;
    for pair in sizes.windows(2) {
        if pair[1] == 0 || squared <= f64::from(pair[0]) * f64::from(pair[1]) {
            break;
        }
        index += 1;
    }
    index
}

fn record(glyph: &Glyph, indices: &HashMap<u32, usize>) -> Result<Vec<u8>, ()> {
    let mut out = Vec::new();
    for level in &glyph.levels {
        let mut bits = Bits::new();
        bits.put(tenths(level.advance, -4096, 4095)?, 13);
        bits.put(tenths(level.x_offset, -2048, 2047)?, 12);
        bits.put(tenths(level.y_offset, -2048, 2047)?, 12);
        bits.put(level.layers.len() as i32, 8);
        for layer in &level.layers {
            if layer.kind > 4
                || layer.x > 4095
                || layer.y > 4095
                || layer.width > 1023
                || layer.height > 1023
            {
                return Err(());
            }
            bits.put(layer.kind as i32, 3);
            bits.put(0, 2);
            bits.put(layer.x as i32, 12);
            bits.put(layer.y as i32, 12);
            bits.put(layer.width as i32, 10);
            bits.put(layer.height as i32, 10);
            bits.put(tenths(layer.x_offset, -2048, 2047)?, 12);
            bits.put(tenths(layer.y_offset, -2048, 2047)?, 12);
        }
        out.extend(bits.finish());
    }
    let mut pairs = Vec::new();
    for &(target, amount) in &glyph.kerning {
        if !scalar(target) {
            return Err(());
        }
        if let Some(&index) = indices.get(&target) {
            if amount != 0.0 {
                pairs.push((index, tenths(amount, -128, 127)?));
            }
        }
    }
    pairs.sort_unstable_by_key(|pair| pair.0);
    varuint(pairs.len(), &mut out);
    let mut previous: isize = -1;
    for (index, amount) in pairs {
        if index as isize <= previous {
            return Err(());
        }
        varuint((index as isize - previous) as usize, &mut out);
        out.push(amount as u8);
        previous = index as isize;
    }
    Ok(out)
}
fn header(kind: u8) -> Vec<u8> {
    vec![b'M', b'B', b'F', b'1', 1, kind]
}
fn u32(out: &mut Vec<u8>, value: usize) -> Result<(), ()> {
    out.extend(u32::try_from(value).map_err(|_| ())?.to_le_bytes());
    Ok(())
}

// MBWR 3 consumes the same checked directories used by live preview and save.
fn snapshot(
    reader: &mut Reader,
    composite: u8,
    base: u8,
    sizes: &[u8],
    side_count: usize,
) -> Result<Vec<Glyph>, ()> {
    let atlas = reader.block()?;
    let metrics = reader.block()?;
    let pairs = reader.block()?;
    crate::atlas_directory::validate(atlas).map_err(|_| ())?;
    crate::runtime_metrics::validate_directory(metrics).map_err(|_| ())?;
    crate::runtime_kerning::validate_directory(pairs, base.into()).map_err(|_| ())?;
    let mut a = Reader {
        bytes: atlas,
        pos: 6,
    };
    let mut m = Reader {
        bytes: metrics,
        pos: 6,
    };
    if a.u16()? != composite as u16 {
        return Err(());
    }
    a.take(2)?;
    let pages = a.u16()? as usize;
    if pages != side_count + 1
        || a.u16()? as usize != sizes.len()
        || m.u16()? as usize != sizes.len()
    {
        return Err(());
    }
    a.take(2)?;
    let count = a.u32()? as usize;
    if count > 65535 || m.u32()? as usize != count {
        return Err(());
    }
    a.take(8 * pages)?;
    let mut kerning = HashMap::<u32, Vec<(u32, f64)>>::new();
    let mut k = Reader {
        bytes: pairs,
        pos: 12,
    };
    while k.pos < pairs.len() {
        kerning
            .entry(k.u32()?)
            .or_default()
            .push((k.u32()?, k.f64()?));
    }
    let mut glyphs = Vec::with_capacity(count);
    for (level, &size) in sizes.iter().enumerate() {
        if m.u16()? != size as u16 {
            return Err(());
        }
        m.take(2)?;
        for i in 0..count {
            let code_point = a.u32()?;
            if m.u32()? != code_point {
                return Err(());
            }
            let binary_id = u8::try_from(a.u16()?).map_err(|_| ())?;
            let n = a.u16()? as usize;
            if n > 255 {
                return Err(());
            }
            a.take(12)?;
            let advance = m.f64()?;
            let x = m.f64()?;
            let y = m.f64()?;
            let mut layers = Vec::with_capacity(n);
            for _ in 0..n {
                a.take(4)?;
                let kind = a.u16()? as u8;
                a.take(6)?;
                let mut layer = Layer {
                    kind: if kind == 5 { 0 } else { kind },
                    x: a.u16()?,
                    y: a.u16()?,
                    width: a.u16()?,
                    height: a.u16()?,
                    x_offset: a.f32()?,
                    y_offset: a.f32()?,
                };
                layer.include_margin(0, x, y)?;
                layers.push(layer);
            }
            if level == 0 {
                let pairs = kerning.remove(&code_point).unwrap_or_default();
                if pairs.len() > 65535 {
                    return Err(());
                }
                glyphs.push(Glyph {
                    code_point,
                    binary_id,
                    levels: Vec::with_capacity(sizes.len()),
                    kerning: pairs,
                });
            }
            glyphs[i].levels.push(Level {
                advance,
                x_offset: 0.0,
                y_offset: 0.0,
                layers,
            });
        }
    }
    Ok(glyphs)
}

pub fn write(input: &[u8]) -> Result<Vec<u8>, ()> {
    let mut reader = Reader {
        bytes: input,
        pos: 0,
    };
    if reader.take(4)? != b"MBWR" {
        return Err(());
    }
    let version = reader.u8()?;
    let atlas_input = match version {
        1 => false,
        2 | 3 => true,
        _ => return Err(()),
    };
    let name_len = reader.u8()? as usize;
    let name = reader.take(name_len)?;
    let name_str = std::str::from_utf8(name).map_err(|_| ())?;
    if name_len == 0 || name_str.chars().count() == 0 || name_str.chars().count() > 32 {
        return Err(());
    }
    let composit = reader.u8()?;
    if composit > 1 {
        return Err(());
    }
    let base = reader.u8()?;
    let min = reader.u8()?;
    let max = reader.u8()?;
    if !(4..=128).contains(&base) || min < 4 || min > base || max < base || max > 128 {
        return Err(());
    }
    let spacing = tenths(reader.f64()?, 0, 255)? as u8;
    let line_count = reader.u8()? as usize;
    if line_count != levels(base, min, max).len() {
        return Err(());
    }
    let lines = if version == 3 {
        (0..line_count)
            .map(|_| {
                let v = reader.f64()?.round();
                if !(1.0..=255.0).contains(&v) {
                    return Err(());
                }
                Ok(v as u8)
            })
            .collect::<Result<Vec<_>, ()>>()?
    } else {
        reader.take(line_count)?.to_vec()
    };
    if lines.contains(&0) {
        return Err(());
    }
    let (side_ids, mut glyphs) = if version == 3 {
        let count = reader.u8()? as usize;
        if count > 64 {
            return Err(());
        }
        let glyphs = snapshot(&mut reader, composit, base, &levels(base, min, max), count)?;
        ((1..=count as u32).collect::<Vec<_>>(), glyphs)
    } else {
        let padding = if atlas_input {
            Some(reader.take(line_count)?)
        } else {
            None
        };
        let side_count = reader.u8()? as usize;
        if side_count > 64 {
            return Err(());
        }
        let mut side_ids = Vec::new();
        for _ in 0..side_count {
            let id = reader.u32()?;
            if id == 0 || side_ids.contains(&id) {
                return Err(());
            }
            side_ids.push(id);
        }
        let glyph_count = reader.u16()? as usize;
        let mut glyphs = Vec::with_capacity(glyph_count);
        for _ in 0..glyph_count {
            let code_point = reader.u32()?;
            let binary_id = reader.u8()?;
            if !scalar(code_point) || binary_id as usize > side_count {
                return Err(());
            }
            let mut glyph_levels = Vec::with_capacity(line_count);
            for index in 0..line_count {
                let advance = reader.f64()?;
                let x_offset = reader.f64()?;
                let y_offset = reader.f64()?;
                let layer_count = reader.u8()? as usize;
                let mut layers = Vec::with_capacity(layer_count);
                for _ in 0..layer_count {
                    layers.push(Layer {
                        kind: reader.u8()?,
                        x: reader.u16()?,
                        y: reader.u16()?,
                        width: reader.u16()?,
                        height: reader.u16()?,
                        x_offset: reader.f64()?,
                        y_offset: reader.f64()?,
                    });
                }
                let (x_offset, y_offset) = if let Some(padding) = padding {
                    if !x_offset.is_finite() || !y_offset.is_finite() {
                        return Err(());
                    }
                    // Baked placements start at the gap. Composite quads already start at the interior.
                    let inset = if composit == 0 {
                        u16::from(padding[index])
                    } else {
                        0
                    };
                    for layer in &mut layers {
                        layer.include_margin(inset, x_offset, y_offset)?;
                    }
                    (0.0, 0.0)
                } else {
                    (x_offset, y_offset)
                };
                glyph_levels.push(Level {
                    advance,
                    x_offset,
                    y_offset,
                    layers,
                });
            }
            let pair_count = reader.u16()? as usize;
            let mut kerning = Vec::with_capacity(pair_count);
            for _ in 0..pair_count {
                kerning.push((reader.u32()?, reader.f64()?));
            }
            glyphs.push(Glyph {
                code_point,
                binary_id,
                levels: glyph_levels,
                kerning,
            });
        }
        (side_ids, glyphs)
    };
    let side_count = side_ids.len();
    let glyph_count = glyphs.len();
    if reader.pos != input.len() {
        return Err(());
    }
    glyphs.sort_unstable_by_key(|glyph| glyph.code_point);
    if glyphs
        .windows(2)
        .any(|pair| pair[0].code_point == pair[1].code_point)
    {
        return Err(());
    }
    let indices: HashMap<_, _> = glyphs
        .iter()
        .enumerate()
        .map(|(index, glyph)| (glyph.code_point, index))
        .collect();
    let records: Vec<_> = glyphs
        .iter()
        .map(|glyph| record(glyph, &indices))
        .collect::<Result<_, _>>()?;
    let mut main = header(0);
    main.push(name_len as u8);
    main.extend(name);
    main.extend([composit, base - 1, min - 1, max - 1, spacing]);
    main.extend(lines);
    main.push(side_count as u8);
    for &id in &side_ids {
        main.extend(id.to_le_bytes());
    }
    main.extend((glyph_count as u16).to_le_bytes());
    let mut refs = Bits::new();
    for glyph in &glyphs {
        refs.put(glyph.binary_id as i32, 7);
    }
    let refs = refs.finish();
    let mut offsets = vec![6usize; side_count + 1];
    offsets[0] = main
        .len()
        .checked_add(glyph_count.checked_mul(12).ok_or(())?)
        .and_then(|n| n.checked_add(refs.len()))
        .ok_or(())?;
    for (glyph, data) in glyphs.iter().zip(&records) {
        u32(&mut main, glyph.code_point as usize)?;
        u32(&mut main, offsets[glyph.binary_id as usize])?;
        u32(&mut main, data.len())?;
        offsets[glyph.binary_id as usize] = offsets[glyph.binary_id as usize]
            .checked_add(data.len())
            .ok_or(())?;
    }
    main.extend(refs);
    for (glyph, data) in glyphs.iter().zip(&records) {
        if glyph.binary_id == 0 {
            main.extend(data);
        }
    }
    let mut sides = Vec::new();
    for side_index in 0..side_count {
        let mut side = header(1);
        for (glyph, data) in glyphs.iter().zip(&records) {
            if glyph.binary_id as usize == side_index + 1 {
                side.extend(data);
            }
        }
        sides.push(side);
    }
    let mut output = Vec::new();
    u32(&mut output, main.len())?;
    for side in &sides {
        u32(&mut output, side.len())?;
    }
    output.extend(main);
    for side in sides {
        output.extend(side);
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_requires_matching_directories() {
        let mut atlas = b"MATL".to_vec();
        for n in [1u16, 0, 1, 1, 1, 0, 1, 0, 4, 4, 64, 0] {
            atlas.extend(n.to_le_bytes());
        }
        atlas.extend(65u32.to_le_bytes());
        atlas.extend([0; 16]);
        let mut metrics = b"MMET".to_vec();
        for n in [1u16, 1, 1, 0, 12, 0, 65, 0] {
            metrics.extend(n.to_le_bytes());
        }
        metrics.extend([0; 24]);
        let mut pairs = b"MKRN".to_vec();
        for n in [1u16, 12, 0, 0] {
            pairs.extend(n.to_le_bytes());
        }
        let mut data = b"MBWR".to_vec();
        data.extend([3, 1, b'A', 0, 12, 12, 12]);
        data.extend(0f64.to_le_bytes());
        data.push(1);
        data.extend(12.5f64.to_le_bytes());
        data.push(0);
        for block in [&atlas, &metrics, &pairs] {
            data.extend((block.len() as u32).to_le_bytes());
            data.extend(block);
        }
        assert!(write(&data).is_ok());
        for len in 0..data.len() {
            assert!(write(&data[..len]).is_err());
        }
        let id = data.len() - pairs.len() - 4 - 28;
        data[id] = 66;
        assert!(write(&data).is_err());
    }
    #[test]
    fn rounded_mip_sizes_use_the_runtime_sequence() {
        assert_eq!(
            font_mip_sizes(72.5, 9.0, 255.0).to_le_bytes(),
            [9, 18, 37, 73, 146, 0, 0, 0]
        );
        assert_eq!(
            font_mip_sizes(24.0, 1.0, 128.0).to_le_bytes(),
            [6, 12, 24, 48, 96, 0, 0, 0]
        );
        assert_eq!(font_mip_sizes(f64::NAN, 1.0, 128.0), 0);
        assert_eq!(font_mip_sizes(24.0, 1.0, 256.0), 0);
    }

    #[test]
    fn preview_selects_nearest_mip_and_breaks_ties_downward() {
        let sizes = font_mip_sizes(64.0, 16.0, 64.0);
        assert_eq!(select_font_mip(sizes, 35.0), 1);
        assert_eq!(select_font_mip(sizes, 55.0), 2);
        assert_eq!(select_font_mip(sizes, 0.0), 0);
        assert_eq!(
            select_font_mip(u64::from_le_bytes([4, 9, 0, 0, 0, 0, 0, 0]), 6.0),
            0
        );
    }

    #[test]
    fn atlas_edges_and_fractional_offsets() {
        let mut layer = Layer {
            kind: 0,
            x: 10,
            y: 18,
            width: 5,
            height: 7,
            x_offset: 2.75,
            y_offset: -1.5,
        };
        layer.include_margin(2, 0.25, -0.5).unwrap();
        assert_eq!(
            (layer.x, layer.y, layer.width, layer.height),
            (11, 19, 7, 9)
        );
        assert_eq!((layer.x_offset, layer.y_offset), (3.0, -2.0));
        layer.x = 0;
        assert!(layer.include_margin(0, 0.0, 0.0).is_err());
        layer.width = u16::MAX;
        assert!(layer.include_margin(2, 0.0, 0.0).is_err());
    }
}
