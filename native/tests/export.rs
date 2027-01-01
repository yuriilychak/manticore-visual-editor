use std::{fs, process::Command};
const TOOL: &str = env!("CARGO_BIN_EXE_manticore-tools");

#[test]
fn exports_main_and_legacy_font_pages_without_overwriting() {
    let root = std::env::temp_dir().join(format!("manticore-export-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let input = root.join("generated");
    fs::create_dir(&input).unwrap();
    for (name, ext) in [("font", "preview.png"), ("font-1", "png")] {
        fs::write(input.join(format!("{name}.mbf")), [1]).unwrap();
        let mut png = png::Encoder::new(
            fs::File::create_new(input.join(format!("{name}.{ext}"))).unwrap(),
            3,
            1,
        );
        png.set_color(png::ColorType::Rgba);
        png.set_depth(png::BitDepth::Eight);
        let mut writer = png.write_header().unwrap();
        writer
            .write_image_data(&[255, 100, 0, 128, 0, 0, 0, 0, 1, 2, 3, 255])
            .unwrap();
        writer.finish().unwrap();
    }
    let run = || {
        Command::new(TOOL)
            .env("INIT_CWD", &root)
            .args(["export-webp", "font", ".", "out"])
            .output()
            .unwrap()
    };
    let first = run();
    assert!(first.status.success(), "{:?}", first.stderr);
    assert!(!run().status.success());
    for name in ["font", "font-1"] {
        let bytes = fs::read(root.join(format!("out/{name}.webp"))).unwrap();
        let decoded = webp::Decoder::new(&bytes).decode().unwrap();
        assert_eq!(&*decoded, &[128, 50, 0, 128, 0, 0, 0, 0, 1, 2, 3, 255]);
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn compresses_padded_runtime_pages_without_double_premultiplication() {
    use texcompress::{dxt5::Dxt5Engine, etc2::Etc2Engine, shared::TextureEngine};
    let root = std::env::temp_dir().join(format!("manticore-compress-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let input = root.join("atlas.webp");
    let run = || {
        Command::new(TOOL)
            .env("INIT_CWD", &root)
            .args(["compress", "atlas.webp", "gpu"])
            .output()
            .unwrap()
    };
    let write = |color: [u8; 4]| {
        let rgba = color.repeat(5 * 3);
        let encoded = webp::Encoder::from_rgba(&rgba, 5, 3).encode_lossless();
        fs::write(&input, &*encoded).unwrap();
    };
    write([254, 0, 0, 128]);
    assert!(!run().status.success());
    assert!(!root.join("gpu").exists());
    write([120, 64, 0, 128]);
    let output = run();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let dimensions: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(
        dimensions,
        serde_json::json!({"width":5,"height":3,"textureWidth":8,"textureHeight":4})
    );
    let read = |ext: &str| {
        let bytes = fs::read(root.join(format!("gpu/atlas.{ext}"))).unwrap();
        assert_eq!(bytes.len(), 32);
        bytes
    };
    for pixels in [
        Dxt5Engine::decompress(&read("dxt5"), 8, 4),
        Etc2Engine::decompress(&read("etc2"), 8, 4),
    ] {
        for pixel in pixels.chunks_exact(4) {
            for (c, expected) in pixel.iter().zip([120, 64, 0, 128]) {
                assert!(c.abs_diff(expected) < 9, "{pixel:?}");
            }
        }
    }
    assert!(!run().status.success());
    fs::remove_dir_all(root).unwrap();
}
