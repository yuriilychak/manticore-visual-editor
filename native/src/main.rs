mod compress;
mod export;
mod fonts;
mod import;
mod metadata;
mod packing;
mod page;
mod source;
mod sprite;
use rayon::prelude::*;
use serde::Deserialize;
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};

#[derive(Deserialize)]
struct Page {
    base: std::path::PathBuf,
    width: u32,
    height: u32,
    font: bool,
    margins: Option<Vec<[u16; 4]>>,
}

#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "snake_case")]
enum Command {
    ComposeFont {
        operation: String,
        lengths: Vec<usize>,
    },
    OpenFont {
        length: usize,
        fallback: Option<String>,
        validate: bool,
    },
    RasterGlyphs {
        job: fonts::Batch,
    },
    FontPairs {
        job: fonts::Pairs,
    },
    PrepareImage {
        job: import::Transform,
    },
    EncodePages {
        pages: Vec<Page>,
    },
    InspectFonts {
        tasks: Vec<fonts::inspect::Task>,
        blocks: Vec<(String, u32, u32)>,
        samples: Vec<String>,
    },
    AlphaCrops {
        images: Vec<import::LegacyImage>,
    },
    InspectImages {
        paths: Vec<std::path::PathBuf>,
    },
    ImportImages {
        tasks: Vec<import::Task>,
    },
    PackAtlas {
        images: Vec<packing::Image>,
        #[serde(default)]
        algorithm: packing::Algorithm,
    },
    RenderSprites {
        job: sprite::Job,
    },
}

fn reply(
    line: &str,
    fonts: &mut fonts::Fonts,
    buffers: &mut Vec<Vec<u8>>,
    input: &mut impl io::Read,
    report: impl Fn(Value) -> io::Result<()> + Sync,
) -> Value {
    let Ok(request) = serde_json::from_str::<Value>(line) else {
        return json!({"id":null,"error":"Invalid JSON"});
    };
    let Some(id) = request["id"].as_u64() else {
        return json!({"id":null,"error":"Invalid request ID"});
    };
    let progress = |id, step: &str| report(json!({"id":id,"step":step}));
    let font_reply = |result: Result<Value, &str>| match result {
        Ok(value) => json!({"id":id,"result":value}),
        Err(error) => json!({"id":id,"error":error}),
    };
    match serde_json::from_value::<Command>(request) {
        Ok(Command::OpenFont {
            length,
            fallback,
            validate,
        }) => font_reply(fonts.open(input, length, fallback.as_deref(), validate)),
        Ok(Command::ComposeFont { operation, lengths }) => {
            match fonts::compose(fonts, input, &operation, &lengths) {
                Ok(output) => {
                    *buffers = output;
                    json!({"id":id,"buffers":buffers.iter().map(Vec::len).collect::<Vec<_>>()})
                }
                Err(error) => json!({"id":id,"error":error}),
            }
        }
        Ok(Command::RasterGlyphs { job }) => font_reply(fonts.raster(job)),
        Ok(Command::FontPairs { job }) => font_reply(fonts.pairs(job)),
        Ok(Command::InspectFonts {
            tasks,
            blocks,
            samples,
        }) => {
            if tasks.is_empty() || tasks.len() > 16 || blocks.len() > 256 || samples.len() > 64 {
                return json!({"id":id,"error":"Invalid font inspection request"});
            }
            *buffers = fonts.inspections.run(&tasks, &blocks, &samples);
            json!({"id":id,"buffers":buffers.iter().map(Vec::len).collect::<Vec<_>>()})
        }
        Ok(Command::AlphaCrops { images }) if images.len() <= 16 => {
            json!({"id":id,"result":import::alpha_crops(&images)})
        }
        Ok(Command::AlphaCrops { .. }) => json!({"id":id,"error":"Invalid crop batch"}),
        Ok(Command::InspectImages { paths }) => json!({"id":id,"result":import::inspect(&paths)}),
        Ok(Command::ImportImages { tasks }) => {
            json!({"id":id,"result":import::materialize(&tasks)})
        }
        Ok(Command::PrepareImage { job }) => match job.prepare() {
            Ok(result) => json!({"id":id,"result":result}),
            Err(error) => json!({"id":id,"error":error.to_string()}),
        },
        Ok(Command::EncodePages { pages }) => {
            // Read the whole bounded batch before writing any files. A failed encoder
            // must leave stdin positioned at the next request header.
            if !(1..=4).contains(&pages.len())
                || pages
                    .iter()
                    .any(|p| p.width.min(p.height) == 0 || p.width.max(p.height) > 16383)
                || pages.len() > 1
                    && pages
                        .iter()
                        .map(|p| u64::from(p.width) * u64::from(p.height))
                        .sum::<u64>()
                        > 16 * 1024 * 1024
            {
                return json!({"id":id,"error":"Invalid page batch"});
            }
            let mut jobs = Vec::with_capacity(pages.len());
            for page in pages {
                let mut pixels = vec![0; (page.width * page.height * 4) as usize];
                if let Err(error) = input.read_exact(&mut pixels) {
                    return json!({"id":id,"error":error.to_string()});
                }
                jobs.push((page, pixels));
            }
            let result =
                jobs.into_par_iter()
                    .enumerate()
                    .try_for_each(|(index, (page, pixels))| {
                        let records = page.margins.map(|rects| {
                            rects
                                .into_iter()
                                .flatten()
                                .flat_map(u16::to_le_bytes)
                                .collect::<Vec<_>>()
                        });
                        page::encode(
                            &page.base,
                            pixels,
                            records.as_deref(),
                            page.width,
                            page.height,
                            page.font,
                            |step| report(json!({"id":id,"step":step,"page":index})),
                        )
                    });
            match result {
                Ok(()) => json!({"id":id,"result":true}),
                Err(error) => json!({"id":id,"error":error.to_string()}),
            }
        }
        Ok(Command::RenderSprites { job }) => match job.render(
            |step| progress(id, step),
            |rect, pixels| {
                report(json!({"id":id,"decode":rect}))?;
                let mut flags = [0];
                input.read_exact(&mut flags)?;
                input.read_exact(pixels)?;
                Ok(u32::from(flags[0]))
            },
        ) {
            Ok(rendered) => json!({"id":id,"result":rendered}),
            Err(error) => json!({"id":id,"error":error.to_string()}),
        },
        Ok(Command::PackAtlas { images, algorithm }) => {
            match packing::pack(images, algorithm, |iteration| {
                let _ = progress(id, &iteration.to_string());
            }) {
                Ok(layout) => json!({"id":id,"result":layout}),
                Err(error) => json!({"id":id,"error":error}),
            }
        }
        Err(error) => json!({"id":id,"error":error.to_string()}),
    }
}

fn main() -> export::Result<()> {
    let args = std::env::args().skip(1).collect::<Vec<_>>();
    match args.as_slice() {
        [cmd] if cmd == "serve" => serve().map_err(Into::into),
        [cmd,input,output] if cmd=="compress"=>compress::runtime(&export::resolve(input),&export::resolve(output)),
        [cmd, kind, input, output] if cmd == "export-webp" => {
            export::webp(kind, &export::resolve(input), &export::resolve(output))
        }
        _ => Err(
            "Usage: manticore-tools serve | compress <runtime.webp> <new-directory> | export-webp sprite|font <asset> <new-directory>".into(),
        ),
    }
}

fn serve() -> io::Result<()> {
    let mut fonts = fonts::Fonts::default();
    let mut input = io::stdin().lock();
    let mut line = String::new();
    while input.read_line(&mut line)? != 0 {
        let mut buffers = Vec::new();
        let response = reply(&line, &mut fonts, &mut buffers, &mut input, |event| {
            let mut out = io::stdout().lock();
            writeln!(out, "{event}")?;
            out.flush()
        });
        line.clear();
        let mut out = io::stdout().lock();
        writeln!(out, "{response}")?;
        for bytes in buffers {
            out.write_all(&bytes)?;
        }
        out.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(line: &str) -> Value {
        super::reply(
            line,
            &mut Default::default(),
            &mut Vec::new(),
            &mut io::empty(),
            |_| panic!("unexpected progress"),
        )
    }

    #[test]
    fn errors_preserve_request_ids_and_do_not_end_the_session() {
        assert!(reply("bad")["error"].is_string());
        let invalid =
            reply(r#"{"id":7,"command":"pack_atlas","images":[{"id":1,"width":-1,"height":5}]}"#);
        assert_eq!(invalid["id"], 7);
        assert!(invalid["error"].is_string());
        assert_eq!(
            reply(r#"{"id":8,"command":"pack_atlas","images":[]}"#),
            json!({"id":8,"result":null})
        );
    }
}
