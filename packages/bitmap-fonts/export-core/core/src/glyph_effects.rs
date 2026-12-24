//! Builds effect masks and a straight-alpha preview from an editor glyph.

use crate::glyph_binary::{
    create_basic_glyph, validate_raster, GlyphBinary, Section, BAKED_RASTER, BASIC_RASTER,
    FILLED_OUTLINE, GRADIENT_FILL, IMAGE_GRADIENT_OVERLAY, INNER_SHADOW, INNER_SHADOW_LAYER,
    OUTLINE_LAYER, OUTLINE_PAINT, OUTLINE_SHADOW_LAYER, PATTERN_FILL, PATTERN_IMAGE_OVERLAY,
    PATTERN_LAYER, SHADOW_LAYER, SHADOW_SCOPE, TEXT_MASK,
};
use crate::gradient::gradient_rgba;
use crate::outline::outline_rgba;
use crate::pattern;
use crate::shadow::{blend_inner_shadow, blur_rgba, inner_shadow_rgba};

const BASE_ONLY_SCOPE: [u8; 4] = 1u32.to_le_bytes();
const IMAGE_GRADIENT_SCOPE: [u8; 4] = 1u32.to_le_bytes();
const FILLED_OUTLINE_SCOPE: [u8; 4] = 1u32.to_le_bytes();

#[derive(Clone, Copy)]
struct OutlineSettings {
    width: f32,
    color: [u8; 4],
}

#[derive(Clone, Copy)]
pub struct ShadowSettings {
    pub blur: f32,
    pub offset_x: f32,
    pub offset_y: f32,
    pub color: [u8; 4],
    pub base_only: bool,
}

#[derive(Clone, Debug)]
pub struct GradientStop {
    pub offset: f32,
    pub color: [u8; 4],
}

#[derive(Clone, Debug)]
pub struct GradientSettings {
    pub kind: u32,
    pub angle: f32,
    pub stops: Vec<GradientStop>,
    pub image_overlay: bool,
}

pub fn parse_gradient_command(payload: &[u8]) -> Result<Option<GradientSettings>, &'static str> {
    if payload.len() < 16 {
        return Err("truncated gradient command");
    }
    let enabled = u32::from_le_bytes(payload[..4].try_into().unwrap());
    if enabled == 0 {
        if payload.len() != 16 || payload[4..].iter().any(|byte| *byte != 0) {
            return Err("invalid clear gradient command");
        }
        return Ok(None);
    }
    if enabled != 1 {
        return Err("invalid gradient enabled flag");
    }
    let kind = u32::from_le_bytes(payload[4..8].try_into().unwrap());
    let angle = read_f32(payload, 8);
    let count = read_u16(payload, 12);
    if kind > 1
        || !angle.is_finite()
        || !(1..=crate::gradient::MAX_STOPS).contains(&count)
        || read_u16(payload, 14) != 0
        || payload.len() != 16 + count * 8
    {
        return Err("invalid gradient command settings");
    }
    let mut stops = Vec::with_capacity(count);
    let mut previous = 0.0;
    for index in 0..count {
        let entry = 16 + index * 8;
        let offset = read_f32(payload, entry);
        if !offset.is_finite() || !(0.0..=1.0).contains(&offset) || offset < previous {
            return Err("invalid gradient stop offset");
        }
        previous = offset;
        stops.push(GradientStop {
            offset,
            color: payload[entry + 4..entry + 8].try_into().unwrap(),
        });
    }
    Ok(Some(GradientSettings {
        kind,
        angle,
        stops,
        image_overlay: false,
    }))
}

struct MaskLayer {
    x: i32,
    y: i32,
    width: usize,
    height: usize,
    pixels: Vec<u8>,
    color: [u8; 4],
}

fn read_f32(bytes: &[u8], offset: usize) -> f32 {
    f32::from_le_bytes(bytes[offset..offset + 4].try_into().unwrap())
}

fn read_u16(bytes: &[u8], offset: usize) -> usize {
    u16::from_le_bytes(bytes[offset..offset + 2].try_into().unwrap()) as usize
}

fn valid_outline(width: f32) -> bool {
    width.is_finite() && (0.0..=1024.0).contains(&width)
}

fn valid_shadow(shadow: ShadowSettings) -> bool {
    shadow.blur.is_finite()
        && (0.0..=1024.0).contains(&shadow.blur)
        && shadow.offset_x.is_finite()
        && (-2048.0..=2048.0).contains(&shadow.offset_x)
        && shadow.offset_y.is_finite()
        && (-2048.0..=2048.0).contains(&shadow.offset_y)
}

fn outline_from(glyph: &GlyphBinary<'_>) -> Option<OutlineSettings> {
    glyph
        .sections
        .iter()
        .find(|section| section.level == 0 && section.kind == OUTLINE_LAYER)
        .map(|section| OutlineSettings {
            width: read_f32(section.payload, 0),
            color: section.payload[4..8].try_into().unwrap(),
        })
}

fn shadow_from(glyph: &GlyphBinary<'_>) -> Option<ShadowSettings> {
    let base_only = glyph
        .sections
        .iter()
        .any(|section| section.level == 0 && section.kind == SHADOW_SCOPE);
    glyph
        .sections
        .iter()
        .find(|section| section.level == 0 && section.kind == SHADOW_LAYER)
        .map(|section| ShadowSettings {
            blur: read_f32(section.payload, 0),
            offset_x: read_f32(section.payload, 4),
            offset_y: read_f32(section.payload, 8),
            color: section.payload[12..16].try_into().unwrap(),
            base_only,
        })
}

fn gradient_from(glyph: &GlyphBinary<'_>) -> Option<GradientSettings> {
    let image_overlay = glyph
        .sections
        .iter()
        .any(|section| section.level == 0 && section.kind == IMAGE_GRADIENT_OVERLAY);
    glyph
        .sections
        .iter()
        .find(|section| section.level == 0 && section.kind == GRADIENT_FILL)
        .map(|section| {
            let payload = section.payload;
            let count = read_u16(payload, 8);
            let stops = (0..count)
                .map(|index| {
                    let entry = 12 + index * 8;
                    GradientStop {
                        offset: read_f32(payload, entry),
                        color: payload[entry + 4..entry + 8].try_into().unwrap(),
                    }
                })
                .collect();
            GradientSettings {
                kind: u32::from_le_bytes(payload[..4].try_into().unwrap()),
                angle: read_f32(payload, 4),
                stops,
                image_overlay,
            }
        })
}

/// GLDR v1: ordered preview layers with floating-point positions and packed pixels.
pub fn extract_preview_draw_list(binary: &[u8]) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    if glyph.sections.iter().any(|s| {
        s.level == 0
            && matches!(
                s.kind,
                INNER_SHADOW | PATTERN_FILL | OUTLINE_SHADOW_LAYER | OUTLINE_PAINT | TEXT_MASK
            )
    }) {
        return Err("pattern or inner shadow preview draw list is not supported");
    }
    if gradient_from(&glyph).is_some() {
        return Err("gradient preview draw list is not supported");
    }
    let basic = glyph
        .sections
        .iter()
        .find(|s| s.level == 0 && s.kind == BASIC_RASTER)
        .ok_or("glyph has no basic raster")?;
    let mut records: Vec<(u16, f32, f32, [u8; 4], &[u8])> = Vec::new();
    if let Some(shadow) = glyph
        .sections
        .iter()
        .find(|s| s.level == 0 && s.kind == SHADOW_LAYER)
    {
        let settings = shadow_from(&glyph).ok_or("glyph has no shadow settings")?;
        let x = i16::from_le_bytes(shadow.payload[16..18].try_into().unwrap()) as f32
            + settings.offset_x
            - round_canvas(settings.offset_x) as f32;
        let y = i16::from_le_bytes(shadow.payload[18..20].try_into().unwrap()) as f32
            + settings.offset_y
            - round_canvas(settings.offset_y) as f32;
        records.push((3, x, y, settings.color, &shadow.payload[20..]));
    }
    if let Some(outline) = glyph
        .sections
        .iter()
        .find(|s| s.level == 0 && s.kind == OUTLINE_LAYER)
    {
        let x = i16::from_le_bytes(outline.payload[8..10].try_into().unwrap()) as f32;
        let y = i16::from_le_bytes(outline.payload[10..12].try_into().unwrap()) as f32;
        records.push((
            2,
            x,
            y,
            outline.payload[4..8].try_into().unwrap(),
            &outline.payload[12..],
        ));
    }
    records.push((1, 0.0, 0.0, [0; 4], basic.payload));
    let length = 12usize
        + records
            .iter()
            .map(|record| 20 + record.4.len())
            .sum::<usize>();
    let length = u32::try_from(length).map_err(|_| "preview draw list too large")?;
    let mut output = Vec::with_capacity(length as usize);
    output.extend_from_slice(b"GLDR");
    output.extend_from_slice(&1u16.to_le_bytes());
    output.extend_from_slice(&(records.len() as u16).to_le_bytes());
    output.extend_from_slice(&length.to_le_bytes());
    for (kind, x, y, color, pixels) in records {
        output.extend_from_slice(&kind.to_le_bytes());
        output.extend_from_slice(&0u16.to_le_bytes());
        output.extend_from_slice(&x.to_le_bytes());
        output.extend_from_slice(&y.to_le_bytes());
        output.extend_from_slice(&color);
        output.extend_from_slice(&(pixels.len() as u32).to_le_bytes());
        output.extend_from_slice(pixels);
    }
    Ok(output)
}

fn round_canvas(value: f32) -> i32 {
    (value + 0.5).floor() as i32
}

/// Symmetric display bounds and eligibility for an independently cropped MGLY.
pub fn image_bounds(
    width: u32,
    height: u32,
    stroke: f32,
    blur: f32,
    x: f32,
    y: f32,
) -> Option<[u32; 6]> {
    if !(1..=65535).contains(&width)
        || !(1..=65535).contains(&height)
        || !stroke.is_finite()
        || !blur.is_finite()
        || !x.is_finite()
        || !y.is_finite()
        || stroke > 65535.0
        || blur > 65535.0
        || x.abs().max(y.abs()) > 65535.0
    {
        return None;
    }
    let ring = stroke.max(0.0).ceil() as i32;
    let radius = blur.max(0.0) * 3.0;
    let halo = radius.ceil() as i32;
    let extent = |offset: f32| {
        let shift = round_canvas(offset);
        (ring.max(halo - shift), ring.max(halo + shift))
    };
    let (left, right) = extent(x);
    let (top, bottom) = extent(y);
    // Keep the editor's symmetric inset, including subpixel offsets rounded toward zero.
    let inset = (radius + x.abs().max(y.abs())).ceil() as u32;
    let padding = inset.max(left.max(right).max(top).max(bottom) as u32);
    let fits = width + (left + right) as u32 <= 4096
        && height + (top + bottom) as u32 <= 4096
        && valid_outline(stroke)
        && (0.0..=1024.0).contains(&blur)
        && x.abs().max(y.abs()) <= 2048.0;
    Some([
        width + 2 * padding,
        height + 2 * padding,
        padding,
        ring as u32,
        halo as u32,
        u32::from(fits),
    ])
}

fn packed(width: usize, height: usize, pixels: &[u8]) -> Vec<u8> {
    let mut result = Vec::with_capacity(4 + pixels.len());
    result.extend_from_slice(&(width as u16).to_le_bytes());
    result.extend_from_slice(&(height as u16).to_le_bytes());
    result.extend_from_slice(pixels);
    result
}

fn outline_layer(
    source: &[u8],
    width: usize,
    height: usize,
    settings: OutlineSettings,
    filled: bool,
) -> Result<MaskLayer, &'static str> {
    let padding = settings.width.ceil() as usize;
    let (pixels, mask_width, mask_height, offset) = if width > 0 {
        let mut pixels = outline_rgba(&source[4..], width, height, settings.width)
            .ok_or("could not generate outline")?;
        if filled {
            fill_outline_interior(
                &mut pixels,
                width + padding * 2,
                height + padding * 2,
                &source[4..],
                width,
                height,
                (padding as i32, padding as i32),
            );
        }
        (
            pixels,
            width + padding * 2,
            height + padding * 2,
            -(padding as i32),
        )
    } else {
        (Vec::new(), 0, 0, 0)
    };
    Ok(MaskLayer {
        x: offset,
        y: offset,
        width: mask_width,
        height: mask_height,
        pixels,
        color: settings.color,
    })
}

fn exterior(alpha: &[u8], width: usize, height: usize, limit: u8) -> Vec<bool> {
    let mut seen = vec![false; width * height];
    let mut queue = Vec::new();
    let visit = |index: usize, seen: &mut [bool], queue: &mut Vec<usize>| {
        if !seen[index] && alpha[index * 4 + 3] <= limit {
            seen[index] = true;
            queue.push(index);
        }
    };
    for x in 0..width {
        visit(x, &mut seen, &mut queue);
        visit((height - 1) * width + x, &mut seen, &mut queue);
    }
    for y in 0..height {
        visit(y * width, &mut seen, &mut queue);
        visit(y * width + width - 1, &mut seen, &mut queue);
    }
    let mut head = 0;
    while head < queue.len() {
        let index = queue[head];
        head += 1;
        let x = index % width;
        let y = index / width;
        if x > 0 {
            visit(index - 1, &mut seen, &mut queue);
        }
        if x + 1 < width {
            visit(index + 1, &mut seen, &mut queue);
        }
        if y > 0 {
            visit(index - width, &mut seen, &mut queue);
        }
        if y + 1 < height {
            visit(index + width, &mut seen, &mut queue);
        }
    }
    seen
}

fn fill_outline_interior(
    outline: &mut [u8],
    width: usize,
    height: usize,
    source: &[u8],
    source_width: usize,
    source_height: usize,
    origin: (i32, i32),
) {
    let mut fill = vec![0u8; outline.len()];
    for y in 0..source_height {
        for x in 0..source_width {
            let source_index = (y * source_width + x) * 4;
            let dx = x as i32 + origin.0;
            let dy = y as i32 + origin.1;
            if dx < 0 || dy < 0 || dx >= width as i32 || dy >= height as i32 {
                continue;
            }
            let index = (dy as usize * width + dx as usize) * 4;
            let alpha = source[source_index + 3] as u16;
            fill[index + 3] = alpha as u8;
            outline[index + 3] =
                (alpha + (outline[index + 3] as u16 * (255 - alpha) + 127) / 255) as u8;
            if outline[index + 3] > 0 {
                outline[index..index + 3].fill(255);
            }
        }
    }
    let outside_outline = exterior(outline, width, height, 96);
    let outside_fill = exterior(&fill, width, height, 8);
    let mut protected = vec![false; width * height];
    for index in 0..protected.len() {
        if fill[index * 4 + 3] > 8 || outside_fill[index] {
            continue;
        }
        let x = index % width;
        let y = index / width;
        for dy in y.saturating_sub(1)..=(y + 1).min(height - 1) {
            for dx in x.saturating_sub(1)..=(x + 1).min(width - 1) {
                protected[dy * width + dx] = true;
            }
        }
    }
    for index in 0..width * height {
        if outside_outline[index] || protected[index] {
            continue;
        }
        let x = index % width;
        let y = index / width;
        let touches_outside = (x > 0 && outside_outline[index - 1])
            || (x + 1 < width && outside_outline[index + 1])
            || (y > 0 && outside_outline[index - width])
            || (y + 1 < height && outside_outline[index + width]);
        if !touches_outside {
            outline[index * 4..index * 4 + 4].fill(255);
        }
    }
}

fn shadow_layer(
    source: &[u8],
    width: usize,
    height: usize,
    outline: Option<&MaskLayer>,
    settings: ShadowSettings,
) -> Result<MaskLayer, &'static str> {
    let padding = (settings.blur * 3.0).ceil() as usize;
    let (pixels, mask_width, mask_height, x, y) = if width > 0 {
        let fill = blur_rgba(&source[4..], width, height, settings.blur)
            .ok_or("could not generate shadow")?;
        let fill_width = width + padding * 2;
        let fill_height = height + padding * 2;
        let fill_x = round_canvas(settings.offset_x) - padding as i32;
        let fill_y = round_canvas(settings.offset_y) - padding as i32;
        if let Some(outline) = outline {
            let mut stroke = outline.pixels.clone();
            for y in 0..height {
                for x in 0..width {
                    let index = ((y as i32 - outline.y) as usize * outline.width
                        + (x as i32 - outline.x) as usize)
                        * 4
                        + 3;
                    stroke[index] = stroke[index].max(source[4 + (y * width + x) * 4 + 3]);
                }
            }
            let stroke = blur_rgba(&stroke, outline.width, outline.height, settings.blur)
                .ok_or("could not generate outline shadow")?;
            let stroke_width = outline.width + padding * 2;
            let stroke_height = outline.height + padding * 2;
            let stroke_x = outline.x + fill_x;
            let stroke_y = outline.y + fill_y;
            let min_x = fill_x.min(stroke_x);
            let min_y = fill_y.min(stroke_y);
            let max_x = (fill_x + fill_width as i32).max(stroke_x + stroke_width as i32);
            let max_y = (fill_y + fill_height as i32).max(stroke_y + stroke_height as i32);
            let result_width = (max_x - min_x) as usize;
            let result_height = (max_y - min_y) as usize;
            if result_width > 4096 || result_height > 4096 {
                return Err("shadow mask exceeds bounds");
            }
            let mut result = vec![0u8; result_width * result_height * 4];
            merge_alpha(
                &mut result,
                result_width,
                min_x,
                min_y,
                &stroke,
                stroke_width,
                stroke_height,
                stroke_x,
                stroke_y,
            );
            merge_alpha(
                &mut result,
                result_width,
                min_x,
                min_y,
                &fill,
                fill_width,
                fill_height,
                fill_x,
                fill_y,
            );
            (result, result_width, result_height, min_x, min_y)
        } else {
            (fill, fill_width, fill_height, fill_x, fill_y)
        }
    } else {
        (Vec::new(), 0, 0, 0, 0)
    };
    Ok(MaskLayer {
        x,
        y,
        width: mask_width,
        height: mask_height,
        pixels,
        color: settings.color,
    })
}

#[allow(clippy::too_many_arguments)]
fn merge_alpha(
    output: &mut [u8],
    output_width: usize,
    origin_x: i32,
    origin_y: i32,
    source: &[u8],
    width: usize,
    height: usize,
    x: i32,
    y: i32,
) {
    for row in 0..height {
        for column in 0..width {
            let alpha = source[(row * width + column) * 4 + 3] as u16;
            let index = (((row as i32 + y - origin_y) as usize * output_width)
                + (column as i32 + x - origin_x) as usize)
                * 4
                + 3;
            let back = output[index] as u16;
            output[index] = (alpha + (back * (255 - alpha) + 127) / 255) as u8;
        }
    }
}

fn gradient_layers(
    source: &[u8],
    width: usize,
    height: usize,
    settings: &GradientSettings,
) -> Result<Vec<MaskLayer>, &'static str> {
    // Bound retained mask bytes to the previous worst case of 16 full-size rasters.
    if width * height > 4096 * 4096 * 16 / settings.stops.len().max(1) {
        return Err("gradient masks exceed the glyph memory limit");
    }
    let offsets: Vec<f32> = settings.stops.iter().map(|stop| stop.offset).collect();
    settings
        .stops
        .iter()
        .enumerate()
        .map(|(index, stop)| {
            let pixels = if width == 0 {
                Vec::new()
            } else {
                gradient_rgba(
                    &source[4..],
                    width,
                    height,
                    settings.kind,
                    settings.angle,
                    &offsets,
                    index,
                )
                .ok_or("could not generate gradient mask")?
            };
            Ok(MaskLayer {
                x: 0,
                y: 0,
                width,
                height,
                pixels,
                color: stop.color,
            })
        })
        .collect()
}

pub(crate) fn validate_outline_paint(paint: &[u8]) -> Result<(), &'static str> {
    match paint.split_first() {
        Some((1, payload)) => {
            parse_gradient_command(payload)?.ok_or("missing outline gradient")?;
        }
        Some((2, payload)) => {
            crate::glyph_binary::validate_pattern(payload)?;
            if payload[5] != 0 {
                return Err("outline pattern cannot overlay an image");
            }
        }
        _ => return Err("unknown outline paint"),
    }
    Ok(())
}

pub(crate) fn paint_outline(mask: &[u8], paint: &[u8]) -> Result<Vec<u8>, &'static str> {
    validate_outline_paint(paint)?;
    let (width, height) = (read_u16(mask, 0), read_u16(mask, 2));
    if width == 0 {
        return Ok(mask.to_vec());
    }
    let payload = &paint[1..];
    let pixels = if paint[0] == 2 {
        pattern::fill(
            &mask[4..],
            width,
            height,
            &payload[12..],
            read_u16(payload, 8),
            read_u16(payload, 10),
            read_f32(payload, 0),
            payload[4] as u32,
        )
        .ok_or("could not sample outline pattern")?
    } else {
        let gradient = parse_gradient_command(payload)?.ok_or("missing outline gradient")?;
        let layers = gradient_layers(mask, width, height, &gradient)?;
        let mut pixels = vec![0; width * height * 4];
        if layers.len() == 1 {
            draw_mask(&mut pixels, width, 0, 0, &layers[0]);
        } else {
            draw_image_gradient_from_masks(&mut pixels, width, 0, 0, &layers);
        }
        pixels
    };
    Ok(packed(width, height, &pixels))
}

fn gradient_payload(settings: &GradientSettings, layers: &[MaskLayer]) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&settings.kind.to_le_bytes());
    bytes.extend_from_slice(&settings.angle.to_le_bytes());
    bytes.extend_from_slice(&(settings.stops.len() as u16).to_le_bytes());
    bytes.extend_from_slice(&0u16.to_le_bytes());
    for stop in &settings.stops {
        bytes.extend_from_slice(&stop.offset.to_le_bytes());
        bytes.extend_from_slice(&stop.color);
    }
    for layer in layers {
        bytes.extend_from_slice(&packed(layer.width, layer.height, &layer.pixels));
    }
    bytes
}

fn blend(back: &mut [u8], front: [u8; 4]) {
    let front_alpha = front[3] as f32 / 255.0;
    if front_alpha == 0.0 {
        return;
    }
    let back_alpha = back[3] as f32 / 255.0;
    let alpha = front_alpha + back_alpha * (1.0 - front_alpha);
    for channel in 0..3 {
        back[channel] = ((front[channel] as f32 * front_alpha
            + back[channel] as f32 * back_alpha * (1.0 - front_alpha))
            / alpha)
            .round() as u8;
    }
    back[3] = (alpha * 255.0).round() as u8;
}

fn draw_mask(
    output: &mut [u8],
    output_width: usize,
    origin_x: i32,
    origin_y: i32,
    layer: &MaskLayer,
) {
    draw_shifted_mask(output, output_width, origin_x, origin_y, layer, (0.0, 0.0));
}

fn draw_shifted_mask(
    output: &mut [u8],
    output_width: usize,
    origin_x: i32,
    origin_y: i32,
    layer: &MaskLayer,
    shift: (f32, f32),
) {
    for y in 0..layer.height {
        for x in 0..layer.width {
            let alpha =
                crate::shadow::sample_alpha(&layer.pixels, layer.width, layer.height, x, y, shift);
            let tinted_alpha = ((alpha as u16 * layer.color[3] as u16 + 127) / 255) as u8;
            let index = (((y as i32 + layer.y - origin_y) as usize * output_width)
                + (x as i32 + layer.x - origin_x) as usize)
                * 4;
            blend(
                &mut output[index..index + 4],
                [layer.color[0], layer.color[1], layer.color[2], tinted_alpha],
            );
        }
    }
}

fn draw_basic(
    output: &mut [u8],
    output_width: usize,
    origin_x: i32,
    origin_y: i32,
    source: &[u8],
    width: usize,
    height: usize,
) {
    for y in 0..height {
        for x in 0..width {
            let pixel = source[4 + (y * width + x) * 4..][..4].try_into().unwrap();
            let index = (((y as i32 - origin_y) as usize * output_width)
                + (x as i32 - origin_x) as usize)
                * 4;
            blend(&mut output[index..index + 4], pixel);
        }
    }
}

fn draw_image_gradient_from_masks(
    output: &mut [u8],
    output_width: usize,
    origin_x: i32,
    origin_y: i32,
    layers: &[MaskLayer],
) {
    let width = layers[0].width;
    let height = layers[0].height;
    let base = (layers.len() - 1) / 2;
    for y in 0..height {
        for x in 0..width {
            let source_index = (y * width + x) * 4;
            let mask_alpha = |index: usize| layers[index].pixels[source_index + 3] as i32;
            let alpha = mask_alpha(base);
            if alpha == 0 {
                continue;
            }
            let mut sums = [0u32; 4];
            let mut add_stop = |index: usize, weight: i32| {
                let weight = weight.max(0) as u32;
                for (channel, sum) in sums.iter_mut().enumerate() {
                    *sum += weight * layers[index].color[channel] as u32;
                }
            };
            for index in 0..base {
                add_stop(
                    index,
                    mask_alpha(index) - if index == 0 { 0 } else { mask_alpha(index - 1) },
                );
            }
            let left = if base == 0 { 0 } else { mask_alpha(base - 1) };
            let right = if base + 1 == layers.len() {
                0
            } else {
                mask_alpha(base + 1)
            };
            add_stop(base, alpha - left - right);
            for index in base + 1..layers.len() {
                let next = if index + 1 == layers.len() {
                    0
                } else {
                    mask_alpha(index + 1)
                };
                add_stop(index, mask_alpha(index) - next);
            }
            let mut color = [0u8; 4];
            for channel in 0..4 {
                color[channel] = ((sums[channel] + alpha as u32 / 2) / alpha as u32).min(255) as u8;
            }
            color[3] = ((alpha as u16 * color[3] as u16 + 127) / 255) as u8;
            let target_index = (((y as i32 - origin_y) as usize * output_width)
                + (x as i32 - origin_x) as usize)
                * 4;
            blend(&mut output[target_index..target_index + 4], color);
        }
    }
}

/// Returns the colored overlay derived from the same retained masks used by the baked preview.
pub(crate) fn image_gradient_overlay_from_glyph(
    glyph: &GlyphBinary<'_>,
    level: u16,
) -> Result<Vec<u8>, &'static str> {
    if !glyph
        .sections
        .iter()
        .any(|section| section.level == level && section.kind == IMAGE_GRADIENT_OVERLAY)
    {
        return Err("glyph has no image gradient overlay");
    }
    let source = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == BASIC_RASTER)
        .ok_or("image gradient overlay has no basic raster")?;
    let gradient = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == GRADIENT_FILL)
        .ok_or("image gradient overlay has no masks")?;
    let width = read_u16(source.payload, 0);
    let height = read_u16(source.payload, 2);
    let count = read_u16(gradient.payload, 8);
    let mut cursor = 12 + count * 8;
    let mut layers = Vec::with_capacity(count);
    for index in 0..count {
        let mask_width = read_u16(gradient.payload, cursor);
        let mask_height = read_u16(gradient.payload, cursor + 2);
        let pixel_length = mask_width
            .checked_mul(mask_height)
            .and_then(|size| size.checked_mul(4))
            .ok_or("image gradient mask is too large")?;
        let end = cursor
            .checked_add(4 + pixel_length)
            .ok_or("image gradient mask is too large")?;
        let pixels = gradient
            .payload
            .get(cursor + 4..end)
            .ok_or("truncated image gradient mask")?
            .to_vec();
        layers.push(MaskLayer {
            x: 0,
            y: 0,
            width: mask_width,
            height: mask_height,
            pixels,
            color: gradient.payload[12 + index * 8 + 4..12 + index * 8 + 8]
                .try_into()
                .unwrap(),
        });
        cursor = end;
    }
    let mut pixels = vec![0u8; width * height * 4];
    if count == 1 {
        draw_mask(&mut pixels, width, 0, 0, &layers[0]);
    } else {
        draw_image_gradient_from_masks(&mut pixels, width, 0, 0, &layers);
    }
    Ok(packed(width, height, &pixels))
}

fn layer_payload(settings: OutlineSettings, layer: &MaskLayer) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&settings.width.to_le_bytes());
    bytes.extend_from_slice(&settings.color);
    bytes.extend_from_slice(&(layer.x as i16).to_le_bytes());
    bytes.extend_from_slice(&(layer.y as i16).to_le_bytes());
    bytes.extend_from_slice(&packed(layer.width, layer.height, &layer.pixels));
    bytes
}

fn shadow_payload(settings: ShadowSettings, layer: &MaskLayer) -> Vec<u8> {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(&settings.blur.to_le_bytes());
    bytes.extend_from_slice(&settings.offset_x.to_le_bytes());
    bytes.extend_from_slice(&settings.offset_y.to_le_bytes());
    bytes.extend_from_slice(&settings.color);
    bytes.extend_from_slice(&(layer.x as i16).to_le_bytes());
    bytes.extend_from_slice(&(layer.y as i16).to_le_bytes());
    bytes.extend_from_slice(&packed(layer.width, layer.height, &layer.pixels));
    bytes
}

fn rebuild_level(
    glyph: GlyphBinary<'_>,
    level: u16,
    outline: Option<OutlineSettings>,
    shadow: Option<ShadowSettings>,
    gradient: Option<GradientSettings>,
    filled_outline: bool,
) -> Result<Vec<u8>, &'static str> {
    if outline.is_some_and(|settings| !valid_outline(settings.width))
        || shadow.is_some_and(|settings| !valid_shadow(settings))
    {
        return Err("invalid glyph effect settings");
    }
    if glyph.sections.iter().any(|section| {
        section.level == level
            && !matches!(
                section.kind,
                BASIC_RASTER
                    | OUTLINE_LAYER
                    | BAKED_RASTER
                    | SHADOW_LAYER
                    | GRADIENT_FILL
                    | SHADOW_SCOPE
                    | IMAGE_GRADIENT_OVERLAY
                    | FILLED_OUTLINE
                    | OUTLINE_SHADOW_LAYER
                    | INNER_SHADOW
                    | PATTERN_FILL
                    | PATTERN_LAYER
                    | INNER_SHADOW_LAYER
                    | OUTLINE_PAINT
                    | TEXT_MASK
            )
    }) {
        return Err("unsupported glyph effect section");
    }
    let source = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == BASIC_RASTER)
        .ok_or("glyph has no raster at effect level")?
        .payload;
    let width = read_u16(source, 0);
    let height = read_u16(source, 2);
    let pattern = glyph
        .sections
        .iter()
        .find(|section| section.level == level && section.kind == PATTERN_FILL);
    let pattern_flags = pattern.map_or(0, |section| {
        u32::from_le_bytes(section.payload[4..8].try_into().unwrap())
    });
    let pattern_overlay = pattern_flags & PATTERN_IMAGE_OVERLAY != 0;
    let patterned = pattern
        .map(|section| {
            let pattern_width = read_u16(section.payload, 8);
            let pattern_height = read_u16(section.payload, 10);
            pattern::fill(
                &source[4..],
                width,
                height,
                &section.payload[12..],
                pattern_width,
                pattern_height,
                read_f32(section.payload, 0),
                pattern_flags & !PATTERN_IMAGE_OVERLAY,
            )
            .ok_or("could not sample glyph pattern")
        })
        .transpose()?;
    let mut patterned_raster = Vec::new();
    if let Some(pixels) = &patterned {
        patterned_raster = packed(width, height, pixels);
    }
    let display_source = if patterned.is_some() && !pattern_overlay {
        patterned_raster.as_slice()
    } else {
        source
    };
    let has = |kind| {
        glyph
            .sections
            .iter()
            .any(|s| s.level == level && s.kind == kind)
    };
    let text_mask = has(TEXT_MASK);
    let cropped = text_mask && has(FILLED_OUTLINE);
    let filled_outline = filled_outline || cropped;
    let outline_layer = if cropped {
        let payload = glyph
            .sections
            .iter()
            .find(|s| s.level == level && s.kind == OUTLINE_LAYER)
            .ok_or("missing cropped text stroke")?
            .payload;
        Some(MaskLayer {
            x: read_u16(payload, 8) as i16 as i32,
            y: read_u16(payload, 10) as i16 as i32,
            width: read_u16(payload, 12),
            height: read_u16(payload, 14),
            pixels: payload[16..].to_vec(),
            color: payload[4..8].try_into().unwrap(),
        })
    } else {
        outline
            .map(|settings| outline_layer(source, width, height, settings, filled_outline))
            .transpose()?
    };
    let separate_shadows = filled_outline
        && outline_layer.is_some()
        && shadow.is_some_and(|settings| !settings.base_only);
    let shadow_layer = shadow
        .map(|settings| {
            shadow_layer(
                source,
                width,
                height,
                if settings.base_only || separate_shadows {
                    None
                } else {
                    outline_layer.as_ref()
                },
                settings,
            )
        })
        .transpose()?;
    let outline_shadow_layer = if separate_shadows {
        let outline = outline_layer.as_ref().unwrap();
        let settings = shadow.unwrap();
        let raster = packed(outline.width, outline.height, &outline.pixels);
        let mut layer = self::shadow_layer(&raster, outline.width, outline.height, None, settings)?;
        layer.x += outline.x;
        layer.y += outline.y;
        Some(layer)
    } else {
        None
    };
    let gradient_layers = gradient
        .as_ref()
        .map(|settings| gradient_layers(source, width, height, settings))
        .transpose()?;
    let mut min_x = 0;
    let mut min_y = 0;
    let mut max_x = width as i32;
    let mut max_y = height as i32;
    for layer in [&outline_layer, &shadow_layer, &outline_shadow_layer]
        .into_iter()
        .flatten()
    {
        if layer.width == 0 {
            continue;
        }
        min_x = min_x.min(layer.x);
        min_y = min_y.min(layer.y);
        max_x = max_x.max(layer.x + layer.width as i32);
        max_y = max_y.max(layer.y + layer.height as i32);
    }
    let baked_width = (max_x - min_x) as usize;
    let baked_height = (max_y - min_y) as usize;
    if baked_width > 4096
        || baked_height > 4096
        || min_x < i16::MIN as i32
        || min_y < i16::MIN as i32
    {
        return Err("baked preview exceeds bounds");
    }
    let mut baked_pixels = if text_mask {
        // Text uses its ordered composite commands directly once all masks are available.
        vec![0; baked_width * baked_height * 4]
    } else if outline_layer.is_none() && shadow_layer.is_none() && gradient_layers.is_none() {
        display_source[4..].to_vec()
    } else {
        let mut pixels = vec![0u8; baked_width * baked_height * 4];
        if let Some(settings) = shadow {
            let shift = (
                round_canvas(settings.offset_x) as f32 - settings.offset_x,
                round_canvas(settings.offset_y) as f32 - settings.offset_y,
            );
            for layer in [&outline_shadow_layer, &shadow_layer].into_iter().flatten() {
                draw_shifted_mask(&mut pixels, baked_width, min_x, min_y, layer, shift);
            }
        }
        if let Some(layer) = &outline_layer {
            if let Some(paint) = glyph
                .sections
                .iter()
                .find(|s| s.level == level && s.kind == OUTLINE_PAINT)
            {
                let colored = paint_outline(
                    &packed(layer.width, layer.height, &layer.pixels),
                    paint.payload,
                )?;
                draw_basic(
                    &mut pixels,
                    baked_width,
                    min_x - layer.x,
                    min_y - layer.y,
                    &colored,
                    layer.width,
                    layer.height,
                );
            } else {
                draw_mask(&mut pixels, baked_width, min_x, min_y, layer);
            }
        }
        draw_basic(
            &mut pixels,
            baked_width,
            min_x,
            min_y,
            display_source,
            width,
            height,
        );
        if let Some(settings) = &gradient {
            if settings.image_overlay {
                let layers = gradient_layers
                    .as_ref()
                    .ok_or("missing image overlay masks")?;
                if layers.len() == 1 {
                    draw_mask(&mut pixels, baked_width, min_x, min_y, &layers[0]);
                } else {
                    draw_image_gradient_from_masks(&mut pixels, baked_width, min_x, min_y, layers);
                }
            } else if let Some(layers) = &gradient_layers {
                let base = (layers.len() - 1) / 2;
                draw_mask(&mut pixels, baked_width, min_x, min_y, &layers[base]);
                for layer in layers.iter().skip(base + 1) {
                    draw_mask(&mut pixels, baked_width, min_x, min_y, layer);
                }
                for layer in layers[..base].iter().rev() {
                    draw_mask(&mut pixels, baked_width, min_x, min_y, layer);
                }
            }
        }
        pixels
    };
    if pattern_overlay {
        draw_basic(
            &mut baked_pixels,
            baked_width,
            min_x,
            min_y,
            &patterned_raster,
            width,
            height,
        );
    }
    let inner_shadow_layer = if let Some(settings) = glyph
        .sections
        .iter()
        .find(|s| s.level == level && s.kind == INNER_SHADOW)
    {
        let mask = |pixels: &[u8], w, h| {
            inner_shadow_rgba(
                pixels,
                w,
                h,
                read_f32(settings.payload, 0),
                read_f32(settings.payload, 4),
                read_f32(settings.payload, 8),
            )
            .ok_or("could not build inner shadow layer")
        };
        if text_mask {
            Some(packed(width, height, &mask(&source[4..], width, height)?))
        } else {
            let composed = mask(&baked_pixels, baked_width, baked_height)?;
            let layer = if settings.payload.len() == 20
                || baked_pixels == source[4..] && width == baked_width && height == baked_height
            {
                packed(baked_width, baked_height, &composed)
            } else {
                packed(width, height, &mask(&source[4..], width, height)?)
            };
            blend_inner_shadow(
                &mut baked_pixels,
                &composed,
                settings.payload[12..16].try_into().unwrap(),
            );
            Some(layer)
        }
    } else {
        None
    };
    let mut baked = Vec::new();
    baked.extend_from_slice(&(min_x as i16).to_le_bytes());
    baked.extend_from_slice(&(min_y as i16).to_le_bytes());
    baked.extend_from_slice(&packed(baked_width, baked_height, &baked_pixels));
    let outline_payload = outline
        .zip(outline_layer.as_ref())
        .map(|(settings, layer)| layer_payload(settings, layer));
    let shadow_payload = shadow
        .zip(shadow_layer.as_ref())
        .map(|(settings, layer)| shadow_payload(settings, layer));
    let outline_shadow_payload = shadow
        .zip(outline_shadow_layer.as_ref())
        .map(|(settings, layer)| self::shadow_payload(settings, layer));
    let gradient_payload = gradient
        .as_ref()
        .zip(gradient_layers.as_ref())
        .map(|(settings, layers)| gradient_payload(settings, layers));
    let mut sections: Vec<Section<'_>> = glyph
        .sections
        .into_iter()
        .filter(|section| {
            section.level != level
                || !matches!(
                    section.kind,
                    OUTLINE_LAYER
                        | BAKED_RASTER
                        | SHADOW_LAYER
                        | GRADIENT_FILL
                        | SHADOW_SCOPE
                        | IMAGE_GRADIENT_OVERLAY
                        | FILLED_OUTLINE
                        | OUTLINE_SHADOW_LAYER
                        | PATTERN_LAYER
                        | INNER_SHADOW_LAYER
                )
        })
        .collect();
    if let Some(payload) = &outline_payload {
        sections.push(Section {
            kind: OUTLINE_LAYER,
            level,
            payload,
        });
    }
    if filled_outline && outline_payload.is_some() {
        sections.push(Section {
            kind: FILLED_OUTLINE,
            level,
            payload: &FILLED_OUTLINE_SCOPE,
        });
    }
    sections.push(Section {
        kind: BAKED_RASTER,
        level,
        payload: &baked,
    });
    if let Some(payload) = &shadow_payload {
        sections.push(Section {
            kind: SHADOW_LAYER,
            level,
            payload,
        });
    }
    if let Some(payload) = &outline_shadow_payload {
        sections.push(Section {
            kind: OUTLINE_SHADOW_LAYER,
            level,
            payload,
        });
    }
    if shadow.is_some_and(|settings| settings.base_only) {
        sections.push(Section {
            kind: SHADOW_SCOPE,
            level,
            payload: &BASE_ONLY_SCOPE,
        });
    }
    if let Some(payload) = &gradient_payload {
        sections.push(Section {
            kind: GRADIENT_FILL,
            level,
            payload,
        });
    }
    if patterned.is_some() {
        sections.push(Section {
            kind: PATTERN_LAYER,
            level,
            payload: &patterned_raster,
        });
    }
    if let Some(payload) = &inner_shadow_layer {
        sections.push(Section {
            kind: INNER_SHADOW_LAYER,
            level,
            payload,
        });
    }
    if gradient
        .as_ref()
        .is_some_and(|settings| settings.image_overlay)
    {
        sections.push(Section {
            kind: IMAGE_GRADIENT_OVERLAY,
            level,
            payload: &IMAGE_GRADIENT_SCOPE,
        });
    }
    sections.sort_by_key(|section| (section.level, section.kind));
    let mut binary = GlyphBinary {
        glyph_id: glyph.glyph_id,
        sections,
    }
    .encode()?;
    if text_mask {
        let commands = crate::glyph_binary::extract_composite_draw_layers(&binary, level)?;
        crate::composite_bake::draw_text_layers(
            &commands,
            crate::glyph_binary::baked_pixels_mut(&mut binary, level)?,
            baked_width,
            baked_height,
            min_x,
            min_y,
        )
        .map_err(|_| "invalid text draw layers")?;
    }
    Ok(binary)
}

fn rebuild(
    glyph: GlyphBinary<'_>,
    outline: Option<OutlineSettings>,
    shadow: Option<ShadowSettings>,
    gradient: Option<GradientSettings>,
) -> Result<Vec<u8>, &'static str> {
    rebuild_level(glyph, 0, outline, shadow, gradient, false)
}

pub fn set_outline_glyph(
    binary: &[u8],
    width: f32,
    color: [u8; 4],
) -> Result<Vec<u8>, &'static str> {
    set_painted_outline(binary, width, color, None)
}

fn replacing_outline(binary: &[u8], level: u16) -> Result<GlyphBinary<'_>, &'static str> {
    let mut glyph = GlyphBinary::decode(binary)?;
    glyph
        .sections
        .retain(|s| s.level != level || !matches!(s.kind, OUTLINE_PAINT | FILLED_OUTLINE));
    Ok(glyph)
}

pub fn set_painted_outline(
    binary: &[u8],
    width: f32,
    color: [u8; 4],
    paint: Option<&[u8]>,
) -> Result<Vec<u8>, &'static str> {
    let mut glyph = replacing_outline(binary, 0)?;
    if let Some(payload) = paint {
        glyph.sections.push(Section {
            kind: OUTLINE_PAINT,
            level: 0,
            payload,
        });
    }
    let shadow = shadow_from(&glyph);
    let gradient = gradient_from(&glyph);
    let outline = if width == 0.0 {
        None
    } else {
        Some(OutlineSettings { width, color })
    };
    rebuild(glyph, outline, shadow, gradient)
}

pub fn set_shadow_glyph(
    binary: &[u8],
    settings: Option<ShadowSettings>,
) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    let outline = outline_from(&glyph);
    let gradient = gradient_from(&glyph);
    rebuild(glyph, outline, settings, gradient)
}

pub fn set_image_outline_shadow_glyph(
    binary: &[u8],
    width: f32,
    outline_color: [u8; 4],
    mut shadow: ShadowSettings,
) -> Result<Vec<u8>, &'static str> {
    let glyph = replacing_outline(binary, 0)?;
    let gradient = gradient_from(&glyph);
    if width <= 0.0 || !valid_outline(width) || !valid_shadow(shadow) {
        return Err("invalid combined image effects");
    }
    shadow.base_only = true;
    rebuild(
        glyph,
        Some(OutlineSettings {
            width,
            color: outline_color,
        }),
        Some(shadow),
        gradient,
    )
}

pub fn set_gradient_glyph(
    binary: &[u8],
    settings: Option<GradientSettings>,
) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    let outline = outline_from(&glyph);
    let shadow = shadow_from(&glyph);
    rebuild(glyph, outline, shadow, settings)
}

pub fn set_image_gradient_glyph(
    binary: &[u8],
    mut settings: GradientSettings,
) -> Result<Vec<u8>, &'static str> {
    settings.image_overlay = true;
    set_gradient_glyph(binary, Some(settings))
}

pub fn set_image_outline_shadow_gradient_glyph(
    binary: &[u8],
    outline_width: f32,
    outline_color: [u8; 4],
    mut shadow: ShadowSettings,
    mut gradient: GradientSettings,
) -> Result<Vec<u8>, &'static str> {
    if outline_width <= 0.0 || !valid_outline(outline_width) || !valid_shadow(shadow) {
        return Err("invalid combined image effects");
    }
    shadow.base_only = true;
    gradient.image_overlay = true;
    rebuild(
        replacing_outline(binary, 0)?,
        Some(OutlineSettings {
            width: outline_width,
            color: outline_color,
        }),
        Some(shadow),
        Some(gradient),
    )
}

pub fn set_image_gradient_effects_glyph(
    binary: &[u8],
    outline: Option<(f32, [u8; 4])>,
    mut shadow: Option<ShadowSettings>,
    mut gradient: GradientSettings,
) -> Result<Vec<u8>, &'static str> {
    if outline.is_some_and(|(width, _)| width <= 0.0 || !valid_outline(width))
        || shadow.is_some_and(|settings| !valid_shadow(settings))
    {
        return Err("invalid image gradient effects");
    }
    if let Some(settings) = &mut shadow {
        settings.base_only = true;
    }
    gradient.image_overlay = true;
    rebuild(
        replacing_outline(binary, 0)?,
        outline.map(|(width, color)| OutlineSettings { width, color }),
        shadow,
        Some(gradient),
    )
}

pub fn set_mip_image_effects_glyph<'a>(
    binary: &'a [u8],
    level: u16,
    raster: &'a [u8],
    outline: Option<(f32, [u8; 4])>,
    mut shadow: Option<ShadowSettings>,
    mut gradient: Option<GradientSettings>,
    composite: bool,
) -> Result<Vec<u8>, &'static str> {
    if level == 0 {
        return Err("mip level must be positive");
    }
    validate_raster(raster)?;
    if outline.is_some_and(|(width, _)| width <= 0.0 || !valid_outline(width))
        || shadow.is_some_and(|settings| !valid_shadow(settings))
    {
        return Err("invalid mip image effects");
    }
    if let Some(settings) = &mut shadow {
        settings.base_only = !composite;
    }
    if let Some(settings) = &mut gradient {
        settings.image_overlay = !composite;
    }
    let mut glyph = replacing_outline(binary, level)?;
    glyph
        .sections
        .retain(|section| section.level != level || section.kind != BASIC_RASTER);
    glyph.sections.push(Section {
        kind: BASIC_RASTER,
        level,
        payload: raster,
    });
    rebuild_level(
        glyph,
        level,
        outline.map(|(width, color)| OutlineSettings { width, color }),
        shadow,
        gradient,
        composite && outline.is_some(),
    )
}

/// Replaces level-zero pixels, regenerates stored effects, and retains other levels.
pub fn replace_basic_raster(binary: &[u8], raster: &[u8]) -> Result<Vec<u8>, &'static str> {
    let old = GlyphBinary::decode(binary)?;
    let outline = outline_from(&old);
    let shadow = shadow_from(&old);
    let gradient = gradient_from(&old);
    let text = old
        .sections
        .iter()
        .any(|s| s.level == 0 && s.kind == TEXT_MASK);
    let basic = create_basic_glyph(old.glyph_id, raster)?;
    let mut replacement = GlyphBinary::decode(&basic)?;
    replacement
        .sections
        .extend(old.sections.into_iter().filter(|section| {
            section.level != 0
                || (text && matches!(section.kind, OUTLINE_LAYER | FILLED_OUTLINE))
                || matches!(
                    section.kind,
                    INNER_SHADOW | PATTERN_FILL | OUTLINE_PAINT | TEXT_MASK
                )
        }));
    replacement
        .sections
        .sort_by_key(|section| (section.level, section.kind));
    rebuild(replacement, outline, shadow, gradient)
}

/// Stores inner-shadow settings and rebuilds the baked preview from the basic raster.
#[cfg(test)]
pub fn set_inner_shadow_glyph(
    binary: &[u8],
    settings: Option<(f32, f32, f32, [u8; 4])>,
) -> Result<Vec<u8>, &'static str> {
    let mut payload = Vec::with_capacity(16);
    if let Some((blur, offset_x, offset_y, color)) = settings {
        payload.extend_from_slice(&blur.to_le_bytes());
        payload.extend_from_slice(&offset_x.to_le_bytes());
        payload.extend_from_slice(&offset_y.to_le_bytes());
        payload.extend_from_slice(&color);
    }
    set_inner_shadow_payload(binary, settings.map(|_| payload.as_slice()))
}

pub fn set_inner_shadow_payload(
    binary: &[u8],
    payload: Option<&[u8]>,
) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    let outline = outline_from(&glyph);
    let shadow = shadow_from(&glyph);
    let gradient = gradient_from(&glyph);
    let mut sections: Vec<_> = glyph
        .sections
        .into_iter()
        .filter(|section| section.level != 0 || section.kind != INNER_SHADOW)
        .collect();
    if let Some(payload) = payload {
        crate::glyph_binary::validate_inner_shadow(payload)?;
        sections.push(Section {
            kind: INNER_SHADOW,
            level: 0,
            payload,
        });
    }
    sections.sort_by_key(|section| (section.level, section.kind));
    rebuild(
        GlyphBinary {
            glyph_id: glyph.glyph_id,
            sections,
        },
        outline,
        shadow,
        gradient,
    )
}

/// Retains decoded pattern pixels and settings so a changed basic mask can be rebaked.
pub fn set_pattern_fill_glyph(
    binary: &[u8],
    pattern_payload: Option<&[u8]>,
) -> Result<Vec<u8>, &'static str> {
    let glyph = GlyphBinary::decode(binary)?;
    if let Some(payload) = pattern_payload {
        crate::glyph_binary::validate_pattern(payload)?;
    }
    let outline = outline_from(&glyph);
    let shadow = shadow_from(&glyph);
    let gradient = gradient_from(&glyph);
    if pattern_payload.is_some() && gradient.is_some() {
        return Err("pattern fill cannot be combined with gradient fill");
    }
    let mut sections: Vec<_> = glyph
        .sections
        .into_iter()
        .filter(|section| section.level != 0 || section.kind != PATTERN_FILL)
        .collect();
    if let Some(payload) = pattern_payload {
        sections.push(Section {
            kind: PATTERN_FILL,
            level: 0,
            payload,
        });
    }
    sections.sort_by_key(|section| (section.level, section.kind));
    rebuild(
        GlyphBinary {
            glyph_id: glyph.glyph_id,
            sections,
        },
        outline,
        shadow,
        gradient,
    )
}

/// Builds or replaces one level from raw pixels and complete effect settings.
pub fn build_glyph_level(
    binary: &[u8],
    level: u16,
    raster: &[u8],
    outline: Option<(f32, [u8; 4])>,
    shadow: Option<ShadowSettings>,
    gradient: Option<GradientSettings>,
    inner_shadow: Option<&[u8]>,
    pattern_payload: Option<&[u8]>,
    filled_outline: bool,
    outline_paint: Option<&[u8]>,
    text_mask: bool,
    text_stroke: Option<(&[u8], bool)>,
) -> Result<Vec<u8>, &'static str> {
    validate_raster(raster)?;
    if let Some(payload) = pattern_payload {
        crate::glyph_binary::validate_pattern(payload)?;
    }
    if pattern_payload.is_some() && gradient.is_some() {
        return Err("pattern fill cannot be combined with gradient fill");
    }
    if let Some(payload) = inner_shadow {
        crate::glyph_binary::validate_inner_shadow(payload)?;
    }
    let mut glyph = GlyphBinary::decode(binary)?;
    glyph.sections.retain(|section| section.level != level);
    glyph.sections.push(Section {
        kind: BASIC_RASTER,
        level,
        payload: raster,
    });
    // A cropped path stroke has its own origin and need not contain the fill bounds.
    let mut stroke_payload = Vec::new();
    if let Some((stroke, repair)) = text_stroke {
        let (width, color) = outline.ok_or("text stroke needs outline settings")?;
        let pixels = stroke.get(8..).ok_or("truncated text stroke")?;
        validate_raster(pixels)?;
        if !text_mask || width <= 0.0 || pixels.len() == 4 {
            return Err("invalid text stroke");
        }
        stroke_payload.extend_from_slice(&width.to_le_bytes());
        stroke_payload.extend_from_slice(&color);
        let mut origin = [0; 2];
        for axis in [0, 2] {
            let fill_trim = read_u16(stroke, axis) as i16;
            let stroke_trim = read_u16(stroke, axis + 4) as i16;
            let offset = fill_trim
                .checked_sub(stroke_trim)
                .ok_or("invalid text stroke origin")?;
            origin[axis / 2] = -i32::from(offset);
            stroke_payload.extend_from_slice(&offset.to_le_bytes());
        }
        stroke_payload.extend_from_slice(pixels);
        if repair {
            fill_outline_interior(
                &mut stroke_payload[16..],
                read_u16(pixels, 0),
                read_u16(pixels, 2),
                &raster[4..],
                read_u16(raster, 0),
                read_u16(raster, 2),
                (origin[0], origin[1]),
            );
        }
        glyph.sections.push(Section {
            kind: OUTLINE_LAYER,
            level,
            payload: &stroke_payload,
        });
        glyph.sections.push(Section {
            kind: FILLED_OUTLINE,
            level,
            payload: &FILLED_OUTLINE_SCOPE,
        });
    }
    if text_mask {
        glyph.sections.push(Section {
            kind: TEXT_MASK,
            level,
            payload: &[1, 0, 0, 0],
        });
    }
    if let Some(payload) = outline_paint {
        glyph.sections.push(Section {
            kind: OUTLINE_PAINT,
            level,
            payload,
        });
    }
    if let Some(payload) = inner_shadow {
        glyph.sections.push(Section {
            kind: INNER_SHADOW,
            level,
            payload,
        });
    }
    if let Some(payload) = pattern_payload {
        glyph.sections.push(Section {
            kind: PATTERN_FILL,
            level,
            payload,
        });
    }
    rebuild_level(
        glyph,
        level,
        outline.map(|(width, color)| OutlineSettings { width, color }),
        shadow,
        gradient,
        filled_outline,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glyph_binary::{create_basic_glyph, extract_composite_layer};
    use crate::shadow::apply_inner_shadow_rgba;

    #[test]
    fn image_bounds_cover_rounded_shadow_without_rejecting_asymmetric_crops() {
        assert_eq!(
            super::image_bounds(2, 3, 0.0, 0.1, 0.6, 0.0),
            Some([6, 7, 2, 0, 1, 1])
        );
        assert_eq!(
            super::image_bounds(4095, 1, 0.0, 0.0, -1.0, 0.0),
            Some([4097, 3, 1, 0, 0, 1])
        );
        assert_eq!(
            super::image_bounds(4095, 1, 0.5, 0.0, 0.0, 0.0).unwrap()[5],
            0
        );
        assert!(super::image_bounds(2, 3, 0.0, f32::NAN, 0.0, 0.0).is_none());
    }

    #[test]
    fn clips_offset_stroke_fill_to_the_independent_crop() {
        let mut outline = [0; 3 * 3 * 4];
        fill_outline_interior(&mut outline, 3, 3, &[255; 2 * 2 * 4], 2, 2, (-1, 2));
        assert_eq!(&outline[24..28], &[255; 4]);
        assert_eq!(outline.iter().filter(|&&byte| byte != 0).count(), 4);
    }

    #[test]
    fn rejects_invalid_outline_paints() {
        assert!(validate_outline_paint(&[]).is_err());
        assert!(validate_outline_paint(&[3]).is_err());
        assert!(validate_outline_paint(&[1; 17]).is_err());
        assert!(validate_outline_paint(&[2, 0]).is_err());
        let mut paint = vec![2];
        paint.extend_from_slice(&1f32.to_le_bytes());
        paint.extend_from_slice(&PATTERN_IMAGE_OVERLAY.to_le_bytes());
        paint.extend_from_slice(&[1, 0, 1, 0, 255, 0, 0, 255]);
        assert!(validate_outline_paint(&paint).is_err());
    }

    #[test]
    fn pattern_overlay_preserves_image_and_rebuilds_after_replacement() {
        let basic = create_basic_glyph(65, &[1, 0, 1, 0, 0, 0, 255, 255]).unwrap();
        let mut pattern = Vec::from(1f32.to_le_bytes());
        pattern.extend_from_slice(&(PATTERN_IMAGE_OVERLAY | 3).to_le_bytes());
        pattern.extend_from_slice(&[1, 0, 1, 0, 255, 0, 0, 128]);
        let filled = set_pattern_fill_glyph(&basic, Some(&pattern)).unwrap();
        assert_eq!(&extract_preview(&filled)[8..], &[128, 0, 127, 255]);
        assert_eq!(
            &extract_composite_layer(&filled, 0, PATTERN_LAYER).unwrap()[4..],
            &[255, 0, 0, 128]
        );
        let changed = replace_basic_raster(&filled, &[1, 0, 1, 0, 0, 255, 0, 255]).unwrap();
        assert_eq!(&extract_preview(&changed)[8..], &[128, 127, 0, 255]);
        pattern[4] |= 4;
        assert!(set_pattern_fill_glyph(&basic, Some(&pattern)).is_err());
    }

    #[test]
    fn pattern_fill_is_retained_rebaked_and_cleared() {
        let basic = create_basic_glyph('P' as u32, &[1, 0, 1, 0, 255, 255, 255, 128]).unwrap();
        let mut pattern = Vec::new();
        pattern.extend_from_slice(&1.0f32.to_le_bytes());
        pattern.extend_from_slice(&0u32.to_le_bytes());
        pattern.extend_from_slice(&[1, 0, 1, 0, 20, 40, 60, 128]);
        let filled = set_pattern_fill_glyph(&basic, Some(&pattern)).unwrap();
        let decoded = GlyphBinary::decode(&filled).unwrap();
        assert_eq!(
            decoded
                .sections
                .iter()
                .find(|s| s.kind == PATTERN_FILL)
                .unwrap()
                .payload,
            pattern
        );
        assert_eq!(&extract_preview(&filled)[8..], &[20, 40, 60, 64]);
        assert_eq!(
            extract_composite_layer(&filled, 0, PATTERN_LAYER).unwrap(),
            [1, 0, 1, 0, 20, 40, 60, 64]
        );
        let replaced = replace_basic_raster(&filled, &[1, 0, 1, 0, 255, 255, 255, 255]).unwrap();
        assert_eq!(&extract_preview(&replaced)[8..], &[20, 40, 60, 128]);
        assert_eq!(
            &extract_composite_layer(&replaced, 0, PATTERN_LAYER).unwrap()[4..],
            &[20, 40, 60, 128]
        );
        let cleared = set_pattern_fill_glyph(&replaced, None).unwrap();
        assert!(!GlyphBinary::decode(&cleared)
            .unwrap()
            .sections
            .iter()
            .any(|s| s.kind == PATTERN_FILL));
        assert_eq!(&extract_preview(&cleared)[8..], &[255, 255, 255, 255]);
        assert!(extract_composite_layer(&cleared, 0, PATTERN_LAYER).is_err());
        pattern[..4].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(set_pattern_fill_glyph(&basic, Some(&pattern)).is_err());
    }

    fn extract_preview(binary: &[u8]) -> Vec<u8> {
        crate::glyph_binary::extract_baked_preview(binary, 0).unwrap()
    }

    #[test]
    fn inner_shadow_rebuilds_from_basic_and_can_be_cleared() {
        let source = [2, 0, 1, 0, 70, 80, 90, 255, 70, 80, 90, 255];
        let basic = create_basic_glyph(65, &source).unwrap();
        let shadowed =
            set_inner_shadow_glyph(&basic, Some((0.0, 1.0, 0.0, [0, 0, 0, 255]))).unwrap();
        let glyph = GlyphBinary::decode(&shadowed).unwrap();
        assert!(glyph.sections.iter().any(|s| s.kind == INNER_SHADOW));
        let baked = glyph
            .sections
            .iter()
            .find(|s| s.kind == BAKED_RASTER)
            .unwrap();
        let expected =
            apply_inner_shadow_rgba(&source[4..], 2, 1, 0.0, 1.0, 0.0, [0, 0, 0, 255]).unwrap();
        assert_eq!(&baked.payload[8..], expected);
        let mask = inner_shadow_rgba(&source[4..], 2, 1, 0.0, 1.0, 0.0).unwrap();
        assert_eq!(
            &extract_composite_layer(&shadowed, 0, INNER_SHADOW_LAYER).unwrap()[4..],
            mask
        );

        let replacement = [2, 0, 1, 0, 20, 40, 60, 255, 20, 40, 60, 128];
        let updated = replace_basic_raster(&shadowed, &replacement).unwrap();
        let glyph = GlyphBinary::decode(&updated).unwrap();
        let baked = glyph
            .sections
            .iter()
            .find(|s| s.kind == BAKED_RASTER)
            .unwrap();
        let expected =
            apply_inner_shadow_rgba(&replacement[4..], 2, 1, 0.0, 1.0, 0.0, [0, 0, 0, 255])
                .unwrap();
        assert_eq!(&baked.payload[8..], expected);
        let updated_mask = inner_shadow_rgba(&replacement[4..], 2, 1, 0.0, 1.0, 0.0).unwrap();
        assert_eq!(
            &extract_composite_layer(&updated, 0, INNER_SHADOW_LAYER).unwrap()[4..],
            updated_mask
        );

        let cleared = set_inner_shadow_glyph(&updated, None).unwrap();
        let glyph = GlyphBinary::decode(&cleared).unwrap();
        assert!(!glyph.sections.iter().any(|s| s.kind == INNER_SHADOW));
        assert!(extract_composite_layer(&cleared, 0, INNER_SHADOW_LAYER).is_err());
        let baked = glyph
            .sections
            .iter()
            .find(|s| s.kind == BAKED_RASTER)
            .unwrap();
        assert_eq!(&baked.payload[8..], &replacement[4..]);
    }

    #[test]
    fn shadow_and_outline_survive_each_others_updates() {
        let source = [1, 0, 1, 0, 70, 80, 90, 255];
        let basic = create_basic_glyph(65, &source).unwrap();
        let outlined = set_outline_glyph(&basic, 1.0, [200, 10, 20, 255]).unwrap();
        let shadowed = set_shadow_glyph(
            &outlined,
            Some(ShadowSettings {
                blur: 0.0,
                offset_x: 2.0,
                offset_y: 0.0,
                color: [0, 0, 0, 255],
                base_only: false,
            }),
        )
        .unwrap();
        let glyph = GlyphBinary::decode(&shadowed).unwrap();
        assert_eq!(
            glyph.sections.iter().map(|s| s.kind).collect::<Vec<_>>(),
            [1, 2, 3, 4]
        );
        let baked = glyph.sections[2].payload;
        assert_eq!(&baked[..8], &[255, 255, 255, 255, 5, 0, 3, 0]);
        let updated = set_outline_glyph(&shadowed, 0.0, [0; 4]).unwrap();
        let glyph = GlyphBinary::decode(&updated).unwrap();
        assert_eq!(
            glyph.sections.iter().map(|s| s.kind).collect::<Vec<_>>(),
            [1, 3, 4]
        );
        let cleared = set_shadow_glyph(&updated, None).unwrap();
        let glyph = GlyphBinary::decode(&cleared).unwrap();
        assert_eq!(
            glyph.sections.iter().map(|s| s.kind).collect::<Vec<_>>(),
            [1, 3]
        );
        assert_eq!(&glyph.sections[1].payload[4..], source);
    }

    #[test]
    fn gradient_levels_bake_and_survive_outline_updates() {
        let source = [
            3, 0, 1, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
        ];
        let basic = create_basic_glyph(65, &source).unwrap();
        let settings = GradientSettings {
            kind: 0,
            angle: 0.0,
            image_overlay: false,
            stops: vec![
                GradientStop {
                    offset: 0.0,
                    color: [255, 0, 0, 255],
                },
                GradientStop {
                    offset: 1.0,
                    color: [0, 0, 255, 255],
                },
            ],
        };
        let filled = set_gradient_glyph(&basic, Some(settings)).unwrap();
        let glyph = GlyphBinary::decode(&filled).unwrap();
        assert_eq!(
            glyph
                .sections
                .iter()
                .map(|section| section.kind)
                .collect::<Vec<_>>(),
            [1, 3, 5]
        );
        let baked = glyph.sections[1].payload;
        assert!(baked[8] > baked[10]);
        assert!(baked[16] < baked[18]);
        let outlined = set_outline_glyph(&filled, 1.0, [0, 255, 0, 255]).unwrap();
        let glyph = GlyphBinary::decode(&outlined).unwrap();
        assert_eq!(
            glyph
                .sections
                .iter()
                .map(|section| section.kind)
                .collect::<Vec<_>>(),
            [1, 2, 3, 5]
        );
        let cleared = set_gradient_glyph(&outlined, None).unwrap();
        let glyph = GlyphBinary::decode(&cleared).unwrap();
        assert_eq!(
            glyph
                .sections
                .iter()
                .map(|section| section.kind)
                .collect::<Vec<_>>(),
            [1, 2, 3]
        );
    }

    #[test]
    fn rejects_unsorted_gradient_command_stops() {
        let mut command = vec![0u8; 32];
        command[..4].copy_from_slice(&1u32.to_le_bytes());
        command[12..14].copy_from_slice(&2u16.to_le_bytes());
        command[16..20].copy_from_slice(&0.8f32.to_le_bytes());
        command[24..28].copy_from_slice(&0.2f32.to_le_bytes());
        assert!(parse_gradient_command(&command).is_err());
    }

    #[test]
    fn replacing_basic_pixels_rebuilds_effects_and_keeps_other_levels() {
        let first = [1, 0, 1, 0, 40, 80, 120, 255];
        let base = create_basic_glyph(65, &first).unwrap();
        let mut glyph = GlyphBinary::decode(&base).unwrap();
        let mip = [1, 0, 1, 0, 12, 24, 36, 255];
        let mip_baked = [0, 0, 0, 0, 1, 0, 1, 0, 12, 24, 36, 255];
        glyph.sections.push(Section {
            kind: BASIC_RASTER,
            level: 1,
            payload: &mip,
        });
        glyph.sections.push(Section {
            kind: BAKED_RASTER,
            level: 1,
            payload: &mip_baked,
        });
        let multi = glyph.encode().unwrap();
        let outlined = set_outline_glyph(&multi, 1.0, [200, 10, 20, 255]).unwrap();
        let shadowed = set_shadow_glyph(
            &outlined,
            Some(ShadowSettings {
                blur: 0.5,
                offset_x: 1.0,
                offset_y: 0.0,
                color: [0, 0, 0, 128],
                base_only: false,
            }),
        )
        .unwrap();
        let filled = set_gradient_glyph(
            &shadowed,
            Some(GradientSettings {
                kind: 0,
                angle: 0.0,
                image_overlay: false,
                stops: vec![
                    GradientStop {
                        offset: 0.0,
                        color: [255, 0, 0, 255],
                    },
                    GradientStop {
                        offset: 1.0,
                        color: [0, 0, 255, 255],
                    },
                ],
            }),
        )
        .unwrap();
        let replacement = [2, 0, 1, 0, 90, 30, 10, 255, 10, 60, 150, 255];
        let updated = replace_basic_raster(&filled, &replacement).unwrap();
        let result = GlyphBinary::decode(&updated).unwrap();
        assert_eq!(
            result
                .sections
                .iter()
                .map(|section| (section.level, section.kind))
                .collect::<Vec<_>>(),
            [(0, 1), (0, 2), (0, 3), (0, 4), (0, 5), (1, 1), (1, 3)]
        );
        assert_eq!(result.sections[0].payload, replacement);
        assert_eq!(result.sections[5].payload, mip);
        assert_eq!(result.sections[6].payload, mip_baked);
        let gradient = result.sections[4].payload;
        assert_eq!(&gradient[28..32], &[2, 0, 1, 0]);
        assert_ne!(
            result.sections[2].payload,
            GlyphBinary::decode(&filled).unwrap().sections[2].payload
        );
    }

    #[test]
    fn empty_and_colored_image_rasters_survive_replacement() {
        let empty = create_basic_glyph(' ' as u32, &[0, 0, 0, 0]).unwrap();
        let outlined = set_outline_glyph(&empty, 1.0, [255, 0, 0, 255]).unwrap();
        let shadowed = set_shadow_glyph(
            &outlined,
            Some(ShadowSettings {
                blur: 1.0,
                offset_x: 0.0,
                offset_y: 0.0,
                color: [0, 0, 0, 255],
                base_only: false,
            }),
        )
        .unwrap();
        let filled = set_gradient_glyph(
            &shadowed,
            Some(GradientSettings {
                kind: 1,
                angle: 0.0,
                image_overlay: false,
                stops: vec![GradientStop {
                    offset: 0.5,
                    color: [0, 255, 0, 255],
                }],
            }),
        )
        .unwrap();
        let glyph = GlyphBinary::decode(&filled).unwrap();
        assert_eq!(&glyph.sections[2].payload, &[0; 8]);
        let colored = [1, 0, 1, 0, 10, 40, 90, 200];
        let updated = replace_basic_raster(&filled, &colored).unwrap();
        let glyph = GlyphBinary::decode(&updated).unwrap();
        assert_eq!(glyph.sections[0].payload, colored);
        assert_eq!(glyph.sections.len(), 5);
        let emptied = replace_basic_raster(&updated, &[0, 0, 0, 0]).unwrap();
        let glyph = GlyphBinary::decode(&emptied).unwrap();
        assert_eq!(&glyph.sections[2].payload, &[0; 8]);
        let plain = create_basic_glyph('★' as u32, &colored).unwrap();
        let second = [1, 0, 1, 0, 90, 40, 10, 128];
        let replaced = replace_basic_raster(&plain, &second).unwrap();
        assert_eq!(
            &GlyphBinary::decode(&replaced).unwrap().sections[1].payload[4..],
            second
        );
    }
}
