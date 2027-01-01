use crate::page;
use std::{
    env, fs,
    io::{BufReader, Write},
    path::{Path, PathBuf},
};

pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

pub fn resolve(name: &str) -> PathBuf {
    env::var_os("INIT_CWD")
        .map(PathBuf::from)
        .unwrap_or_default()
        .join(name)
}

fn read_png(path: &Path) -> Result<(Vec<u8>, u32, u32)> {
    let mut decoder = png::Decoder::new(BufReader::new(fs::File::open(path)?));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info()?;
    let (width, height) = reader.info().size();
    if width.max(height) > 16383 || u64::from(width) * u64::from(height) > 64 * 1024 * 1024 {
        return Err("Preview exceeds the native page limit".into());
    }
    let mut bytes = vec![0; reader.output_buffer_size()];
    let frame = reader.next_frame(&mut bytes)?;
    use png::ColorType::*;
    let rgba = match frame.color_type {
        Rgba => bytes,
        Rgb => bytes
            .chunks_exact(3)
            .flat_map(|p| [p[0], p[1], p[2], 255])
            .collect(),
        Grayscale => bytes.into_iter().flat_map(|v| [v, v, v, 255]).collect(),
        GrayscaleAlpha => bytes
            .chunks_exact(2)
            .flat_map(|p| [p[0], p[0], p[0], p[1]])
            .collect(),
        Indexed => return Err("Unexpanded palette".into()),
    };
    Ok((rgba, width, height))
}

pub fn webp(kind: &str, asset: &Path, output: &Path) -> Result<()> {
    let (input, pages) = match kind {
        "sprite" => (asset.to_path_buf(), vec!["atlas".to_string()]),
        "font" => {
            let input = asset.join("generated");
            let mut pages = Vec::new();
            for entry in fs::read_dir(&input)? {
                let name = entry?.file_name();
                if let Some(stem) = name.to_str().and_then(|s| s.strip_suffix(".mbf")) {
                    if stem.is_empty() {
                        return Err("Invalid font page name".into());
                    }
                    pages.push(stem.to_owned());
                }
            }
            if pages.is_empty() {
                return Err("No generated bitmap font pages".into());
            }
            pages.sort();
            (input, pages)
        }
        _ => return Err("Expected sprite or font".into()),
    };
    fs::create_dir(output)?;
    for name in pages {
        let preview = input.join(format!("{name}.preview.png"));
        let font = kind == "font";
        let source = if font && !preview.try_exists()? {
            input.join(format!("{name}.png"))
        } else {
            preview
        };
        let (pixels, width, height) = read_png(&source)?;
        let encoded = page::runtime(pixels, width, height, font)?;
        let path = output.join(format!("{name}.webp"));
        fs::File::create_new(&path)?.write_all(&encoded)?;
        println!("{}", path.display());
    }
    Ok(())
}
