use png::{BitDepth, ColorType};
use std::fs::File;
use std::io::BufReader;
use std::path::Path;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub struct Pixels {
    pub width: u32,
    pub height: u32,
    pub data: Vec<u8>,
    pub channels: usize,
}

pub(crate) fn decode_image(
    mut decoder: impl image::ImageDecoder,
    expected: Option<(u32, u32)>,
) -> Result<Option<Pixels>> {
    if decoder.icc_profile()?.is_some()
        || decoder.orientation()? != image::metadata::Orientation::NoTransforms
    {
        return Ok(None);
    }
    let (width, height) = decoder.dimensions();
    if width.max(height) > 4096 {
        return Ok(None);
    }
    if expected.is_some_and(|size| size != (width, height)) {
        return Err("Image dimensions changed".into());
    }
    let data = image::DynamicImage::from_decoder(decoder)?
        .into_rgba8()
        .into_raw();
    Ok(Some(Pixels {
        width,
        height,
        data,
        channels: 4,
    }))
}

pub fn decode(path: &Path, format: &str, expected: Option<(u32, u32)>) -> Result<Option<Pixels>> {
    let file = File::open(path)?;
    let reader = BufReader::new(file);
    match format {
        "jpg" | "jpeg" => {
            return decode_image(image::codecs::jpeg::JpegDecoder::new(reader)?, expected);
        }
        "bmp" => {
            return decode_image(image::codecs::bmp::BmpDecoder::new(reader)?, expected);
        }
        "webp" => {
            let decoder = image::codecs::webp::WebPDecoder::new(reader)?;
            if decoder.has_animation() {
                return Ok(None);
            }
            return decode_image(decoder, expected);
        }
        "png" => (),
        _ => return Ok(None),
    }
    let mut decoder = png::Decoder::new(reader);
    decoder.set_transformations(png::Transformations::EXPAND);
    let mut reader = decoder.read_info()?;
    let info = reader.info();
    if info.animation_control.is_some()
        || info.icc_profile.is_some()
        || info.exif_metadata.is_some()
        || info.bit_depth == BitDepth::Sixteen
        || (info.srgb.is_none() && (info.gama_chunk.is_some() || info.chrm_chunk.is_some()))
    {
        return Ok(None);
    }
    let (width, height) = (info.width, info.height);
    if width.max(height) > 4096 {
        return Ok(None);
    }
    if expected.is_some_and(|size| size != (width, height)) {
        return Err("PNG dimensions changed".into());
    }
    let mut data = vec![0; reader.output_buffer_size()];
    let frame = reader.next_frame(&mut data)?;
    let channels = match frame.color_type {
        ColorType::Rgb => 3,
        ColorType::Rgba => 4,
        _ => return Ok(None),
    };
    Ok(Some(Pixels {
        width,
        height,
        data,
        channels,
    }))
}
