mod compress;
mod export;
mod import;
mod metadata;
mod page;
mod source;
mod sprite;
use maxrects_packer::atlas::pack_rotated_square;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{self, BufRead, Write};

const PADDING: u16 = 2;
const MAX_SIDE: u16 = 4096;

#[derive(Deserialize)]
struct Image {
    id: u64,
    width: u32,
    height: u32,
}

#[derive(Deserialize)]
#[serde(tag = "command", rename_all = "snake_case")]
enum Command {
    PrepareImage {
        job: import::Transform,
    },
    EncodePage {
        base: std::path::PathBuf,
        margins: Option<Vec<[u16; 4]>>,
        width: u32,
        height: u32,
    },
    InspectImages {
        paths: Vec<std::path::PathBuf>,
    },
    ImportImages {
        tasks: Vec<import::Task>,
    },
    PackPolygons {
        side: u16,
        polygons: Vec<Vec<i32>>,
    },
    RenderSprites {
        job: sprite::Job,
    },
    PackQuad {
        images: Vec<Image>,
    },
}

#[derive(Serialize)]
struct Layout {
    width: u16,
    height: u16,
    items: Vec<Value>,
}

fn pack_quad(images: &[Image]) -> Result<Option<Layout>, &'static str> {
    if images.len() > 32768 {
        return Err("Too many rectangles");
    }
    if images.is_empty() {
        return Ok(None);
    }
    let mut dimensions = Vec::with_capacity(images.len());
    let mut area = 0u64;
    let mut side = 32u16;
    for image in images {
        if image.width.max(image.height) > u32::from(MAX_SIDE - 2 * PADDING) {
            return Ok(None);
        }
        let width = image.width as u16 + 2 * PADDING;
        let height = image.height as u16 + 2 * PADDING;
        dimensions.push((width, height));
        area += u64::from(width) * u64::from(height);
        side = side.max(width.max(height).next_power_of_two());
    }
    while side <= MAX_SIDE {
        if u64::from(side).pow(2) >= area
            && let Some(placements) = pack_rotated_square(&dimensions, side)
        {
            let items = placements
                .into_iter()
                .map(|p| {
                    json!({
                        "id": images[usize::from(p.id)].id, "rotated": p.rotated,
                        "localX": 0, "localY": 0, "x": p.x + PADDING, "y": p.y + PADDING
                    })
                })
                .collect();
            return Ok(Some(Layout {
                width: side,
                height: side,
                items,
            }));
        }
        side *= 2;
    }
    Ok(None)
}

fn reply(
    line: &str,
    input: &mut impl io::Read,
    mut progress: impl FnMut(u64, &str) -> io::Result<()>,
) -> Value {
    let Ok(request) = serde_json::from_str::<Value>(line) else {
        return json!({"id":null,"error":"Invalid JSON"});
    };
    let Some(id) = request["id"].as_u64() else {
        return json!({"id":null,"error":"Invalid request ID"});
    };
    match serde_json::from_value::<Command>(request) {
        Ok(Command::InspectImages { paths }) => json!({"id":id,"result":import::inspect(&paths)}),
        Ok(Command::ImportImages { tasks }) => {
            json!({"id":id,"result":import::materialize(&tasks)})
        }
        Ok(Command::PrepareImage { job }) => match job.prepare() {
            Ok(result) => json!({"id":id,"result":result}),
            Err(error) => json!({"id":id,"error":error.to_string()}),
        },
        Ok(Command::EncodePage {
            base,
            margins,
            width,
            height,
        }) => {
            if width == 0
                || height == 0
                || width.max(height) > 16383
                || u64::from(width) * u64::from(height) > 64 * 1024 * 1024
            {
                return json!({"id":id,"error":"Invalid atlas page dimensions"});
            }
            let mut pixels = vec![0; (width * height * 4) as usize];
            if let Err(error) = input.read_exact(&mut pixels) {
                return json!({"id":id,"error":error.to_string()});
            }
            let font = margins.is_none();
            if let Some(rects) = margins {
                let records = rects
                    .into_iter()
                    .flatten()
                    .flat_map(u16::to_le_bytes)
                    .collect::<Vec<_>>();
                if !texture_atlas_clusterizer_algo::apply_page_margins(
                    &mut pixels,
                    width as u16,
                    height as u16,
                    &records,
                ) {
                    return json!({"id":id,"error":"Invalid sprite margins"});
                }
                if let Err(error) = progress(id, "colorMargins") {
                    return json!({"id":id,"error":error.to_string()});
                }
            }
            match page::encode(&base, pixels, width, height, font, |step| {
                progress(id, step)
            }) {
                Ok(()) => json!({"id":id,"result":true}),
                Err(error) => json!({"id":id,"error":error.to_string()}),
            }
        }
        Ok(Command::RenderSprites { job }) => match job.render(|step| progress(id, step)) {
            Ok(rendered) => json!({"id":id,"result":rendered}),
            Err(error) => json!({"id":id,"error":error.to_string()}),
        },
        Ok(Command::PackPolygons { side, polygons }) => {
            let layout = poygon_pack_algo::native::pack_square(side, &polygons, |iteration| {
                let _ = progress(id, &iteration.to_string());
            });
            let result = layout.map(|parts| {
                parts
                    .into_iter()
                    .map(|p| {
                        json!({
                            "id":p.index,"rotation":p.rotation,"x":p.x,"y":p.y
                        })
                    })
                    .collect::<Vec<_>>()
            });
            json!({"id":id,"result":result})
        }
        Ok(Command::PackQuad { images }) => match pack_quad(&images) {
            Ok(layout) => json!({"id":id,"result":layout}),
            Err(error) => json!({"id":id,"error":error}),
        },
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
    let mut out = io::stdout().lock();
    let mut input = io::stdin().lock();
    let mut line = String::new();
    while input.read_line(&mut line)? != 0 {
        let response = reply(&line, &mut input, |id, step| {
            writeln!(out, "{}", json!({"id":id,"step":step}))?;
            out.flush()
        });
        line.clear();
        writeln!(out, "{response}")?;
        out.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(line: &str) -> Value {
        super::reply(line, &mut io::empty(), |_, _| panic!("unexpected progress"))
    }

    #[test]
    fn errors_preserve_request_ids_and_do_not_end_the_session() {
        assert!(reply("bad")["error"].is_string());
        let invalid =
            reply(r#"{"id":7,"command":"pack_quad","images":[{"id":1,"width":-1,"height":5}]}"#);
        assert_eq!(invalid["id"], 7);
        assert!(invalid["error"].is_string());
        assert_eq!(
            reply(r#"{"id":8,"command":"pack_quad","images":[]}"#),
            json!({"id":8,"result":null})
        );
    }
}
