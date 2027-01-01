use crate::export::Result;
use image::ImageDecoder;
use std::{
    fs,
    io::{BufReader, Write},
    path::Path,
};
use texcompress::{
    dxt5::Dxt5Engine,
    etc2::Etc2Engine,
    shared::{
        TextureEngine,
        texture::{pad_to_texture, texture_dim},
    },
};

fn blocks<E: TextureEngine>(
    pixels: &[u8],
    width: u32,
    height: u32,
    destination: &Path,
) -> Result<()> {
    E::init();
    // The runtime WebP already contains coverage-weighted RGB. Both native
    // engines accept false to disable the additional alpha mask.
    let result = E::compress(pixels, width, height, false, 0);
    if result.data.len() != E::compressed_size(width, height) {
        return Err("Invalid compressed size".into());
    }
    let path = destination.with_extension(E::file_extension());
    fs::File::create_new(&path)?.write_all(&result.data)?;
    Ok(())
}

pub fn runtime(source: &Path, output: &Path) -> Result<()> {
    let decoder = image::codecs::webp::WebPDecoder::new(BufReader::new(fs::File::open(source)?))?;
    let (width, height) = decoder.dimensions();
    if decoder.has_animation() || width.max(height) > 8192 || width.min(height) == 0 {
        return Err("Expected a static runtime WebP up to 8192 pixels per axis".into());
    }
    let rgba = image::DynamicImage::from_decoder(decoder)?
        .into_rgba8()
        .into_raw();
    if rgba
        .chunks_exact(4)
        .any(|px| px[..3].iter().any(|&c| c > px[3]))
    {
        return Err("Expected a premultiplied runtime WebP".into());
    }
    let (tw, th) = (texture_dim(width), texture_dim(height));
    let pixels = if (width, height) == (tw, th) {
        rgba
    } else {
        pad_to_texture(&rgba, width, height, tw, th)
    };
    let name = source.file_name().ok_or("Missing input file name")?;
    fs::create_dir(output)?;
    let destination = output.join(name);
    blocks::<Dxt5Engine>(&pixels, tw, th, &destination)?;
    blocks::<Etc2Engine>(&pixels, tw, th, &destination)?;
    println!(
        "{}",
        serde_json::json!({"width":width,"height":height,"textureWidth":tw,"textureHeight":th})
    );
    Ok(())
}
