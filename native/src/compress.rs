use crate::export::Result;
use ctt_etcpak::{Surface, bc3, etc2_rgba};
use image::ImageDecoder;
use rayon::prelude::*;
use std::{
    fs,
    io::{BufReader, Write},
    path::Path,
};
use texcompress::shared::texture::{pad_to_texture, texture_dim};

// Both formats use sixteen bytes per 4x4 block. Partition on block rows
// so each worker writes a disjoint section in GPU upload order.
fn encode_blocks(pixels: &[u8], width: u32, height: u32, output: &mut [u8], etc: bool) {
    let rows = 16 * width as usize;
    output
        .par_chunks_mut(rows)
        .zip(pixels.par_chunks(rows * 4))
        .for_each(|(blocks, rgba)| {
            let h = height.min((blocks.len() / width as usize) as u32);
            if etc {
                let mut bgra = rgba.to_vec();
                for pixel in bgra.chunks_exact_mut(4) {
                    pixel.swap(0, 2)
                }
                etc2_rgba::compress_blocks_into(&Surface::new(&bgra, width, h), false, blocks);
            } else {
                bc3::compress_blocks_into(&Surface::new(rgba, width, h), blocks);
            }
        });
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
    let name = source.file_name().ok_or("Missing input file name")?;
    fs::create_dir(output)?;
    let (tw, th) = textures(&rgba, width, height, &output.join(name))?;
    println!(
        "{}",
        serde_json::json!({"width":width,"height":height,"textureWidth":tw,"textureHeight":th})
    );
    Ok(())
}

pub fn textures(rgba: &[u8], width: u32, height: u32, destination: &Path) -> Result<(u32, u32)> {
    let (tw, th) = (texture_dim(width), texture_dim(height));
    let padded;
    let pixels = if (width, height) == (tw, th) {
        rgba
    } else {
        padded = pad_to_texture(rgba, width, height, tw, th);
        &padded
    };
    let mut blocks = vec![0; tw as usize * th as usize];
    for (ext, etc) in [("dxt5", false), ("etc2", true)] {
        encode_blocks(pixels, tw, th, &mut blocks, etc);
        fs::File::create_new(destination.with_extension(ext))?.write_all(&blocks)?;
    }
    Ok((tw, th))
}

#[cfg(test)]
mod tests {
    use super::*;
    use texcompress::{dxt5::Dxt5Engine, etc2::Etc2Engine, shared::TextureEngine};

    #[test]
    fn decode_runtime_blocks_with_independent_engines() {
        let input = [111, 54, 12, 128].repeat(12 * 20);
        let mut output = vec![0; 12 * 20];
        for etc in [false, true] {
            encode_blocks(&input, 12, 20, &mut output, etc);
            let decoded = if etc {
                Etc2Engine::decompress(&output, 12, 20)
            } else {
                Dxt5Engine::decompress(&output, 12, 20)
            };
            assert!(
                decoded
                    .iter()
                    .zip(&input)
                    .all(|(a, b)| a.abs_diff(*b) <= 10),
                "{etc} {:?}",
                &decoded[..4]
            );
        }
    }
}
