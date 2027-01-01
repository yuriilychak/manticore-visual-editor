//! Low-level pixel and section probes for the independent TypeScript parity
//! suite. These requests are intentionally absent from the editor protocol.
use bitmap_font_compositor::{self as core, glyph_binary as glyph};
use std::io::{Read, Write};

fn main() {
    let mut args = std::env::args().skip(1);
    let operation = args.next().unwrap();
    let values: Vec<String> = args.collect();
    let number = |i: usize| values[i].parse::<u32>().unwrap();
    let scalar = |i: usize| values[i].parse::<f32>().unwrap();
    let mut data = Vec::new();
    std::io::stdin().read_to_end(&mut data).unwrap();
    let bytes = match operation.as_str() {
        "layer" => glyph::extract_composite_layer(&data, number(0) as u16, number(1) as u16),
        "descriptor" => {
            glyph::extract_composite_effect_descriptor(&data, number(0) as u16, number(1) as u16)
        }
        "gradientLayer" => {
            glyph::extract_composite_gradient_layer(&data, number(0) as u16, number(1) as u16)
        }
        "fills" => glyph::extract_composite_fill_layers(&data, number(0) as u16),
        "gradients" => glyph::extract_composite_gradient_layers(&data, number(0) as u16),
        "drawList" => core::extract_preview_draw_list(&data),
        "baked" => core::pack_baked_levels(&data)
            .and_then(|page| page.map(|(pixels, _)| pixels).ok_or("empty baked page")),
        "composite" => core::pack_composite(&data),
        "raster" => core::rasterize_text(&data),
        _ => {
            let w = number(0) as usize;
            let h = number(1) as usize;
            let pixels = match operation.as_str() {
                "outline" => core::outline_rgba(&data, w, h, scalar(2)),
                "blur" | "blurComposite" => {
                    core::shadow::blur_rgba(&data, w, h, scalar(2)).map(|mut pixels| {
                        if operation == "blurComposite" {
                            core::shadow::whiten(&mut pixels);
                        }
                        pixels
                    })
                }
                "inner" => {
                    core::shadow::inner_shadow_rgba(&data, w, h, scalar(2), scalar(3), scalar(4))
                }
                "color" => core::shadow::apply_inner_shadow_rgba(
                    &data,
                    w,
                    h,
                    scalar(2),
                    scalar(3),
                    scalar(4),
                    number(5).to_be_bytes(),
                ),
                "pattern" => {
                    let (mask, pattern) = data.split_at(w * h * 4);
                    core::pattern::fill(
                        mask,
                        w,
                        h,
                        pattern,
                        number(2) as usize,
                        number(3) as usize,
                        scalar(4),
                        number(5),
                    )
                }
                "gradient" => {
                    let stops: Vec<_> = (5..values.len()).map(scalar).collect();
                    core::gradient_rgba(
                        &data,
                        w,
                        h,
                        number(2),
                        scalar(3),
                        &stops,
                        number(4) as usize,
                    )
                }
                _ => None,
            };
            pixels.ok_or("invalid pixel fixture")
        }
    };
    match bytes {
        Ok(bytes) => std::io::stdout().write_all(&bytes).unwrap(),
        Err(message) => {
            eprintln!("{message}");
            std::process::exit(1);
        }
    }
}
