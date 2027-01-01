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
