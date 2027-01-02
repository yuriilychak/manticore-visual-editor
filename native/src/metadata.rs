//! MTA1 writer for the validated runtime records from project storage.
//! Keep ordering and shortest-stream tie breaking identical to the editor.
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};

#[derive(Deserialize)]
pub struct Metadata {
    size: u16,
    sprites: Vec<Sprite>,
    characters: Vec<Named<Character>>,
}

#[derive(Deserialize)]
struct Sprite {
    id: u32,
    name: Option<String>,
    width: u16,
    height: u16,
    #[serde(flatten)]
    geometry: Geometry,
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
enum Geometry {
    Quad {
        border: bool,
        slice9: Option<Slice>,
        x: u16,
        y: u16,
        rotation: u16,
    },
    Pieces {
        box_x: i8,
        box_y: i8,
        pieces: Vec<Piece>,
    },
}
#[derive(Deserialize)]
struct Slice {
    left: u16,
    top: u16,
    right: u16,
    bottom: u16,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Piece {
    mesh: bool,
    rotation: u16,
    x: u16,
    y: u16,
    offset_x: u32,
    offset_y: u32,
    points: Vec<u16>,
    indices: Vec<u8>,
}

#[derive(Deserialize)]
struct Named<T> {
    key: u8,
    name: String,
    #[serde(flatten)]
    data: T,
}
#[derive(Deserialize)]
struct Character {
    width: u16,
    height: u16,
    skins: Vec<Named<Skin>>,
}
#[derive(Deserialize)]
struct Skin {
    clips: Vec<Named<Clip>>,
}
#[derive(Deserialize)]
struct Clip {
    fps: u16,
    frames: Vec<Frame>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Frame {
    sprite_id: u32,
    x: i32,
    y: i32,
}

type Result<T> = std::result::Result<T, &'static str>;
#[derive(Default)]
struct Writer(Vec<u8>);
impl Writer {
    fn u(&mut self, mut value: u32) {
        while value >= 128 {
            self.0.push(value as u8 | 128);
            value >>= 7;
        }
        self.0.push(value as u8);
    }
    fn signed(&mut self, value: i32) {
        self.u(((value << 1) ^ (value >> 31)) as u32);
    }
    fn xy(&mut self, x: u16, y: u16) -> Result<()> {
        if x > 4095 || y > 4095 {
            return Err("Invalid MTA coordinate");
        }
        self.0
            .extend([x as u8, ((x >> 8) | (y << 4)) as u8, (y >> 4) as u8]);
        Ok(())
    }
    fn name(&mut self, name: &str) -> Result<()> {
        if !(1..=32).contains(&name.len()) || !name.bytes().all(|b| (32..=126).contains(&b)) {
            return Err("Invalid MTA name");
        }
        self.0.extend_from_slice(name.as_bytes());
        *self.0.last_mut().unwrap() |= 128;
        Ok(())
    }
    fn group<T>(
        &mut self,
        items: &mut [Named<T>],
        mut encode: impl FnMut(&mut Writer, &mut T) -> Result<()>,
    ) -> Result<()> {
        self.0
            .push(u8::try_from(items.len()).map_err(|_| "Too many animation keys")?);
        items.sort_by_key(|item| item.key);
        for item in items {
            self.0.push(item.key);
            self.name(&item.name)?;
            encode(self, &mut item.data)?;
        }
        Ok(())
    }
    fn piece(&mut self, p: &Piece) -> Result<()> {
        let offset = p.offset_x != 0 || p.offset_y != 0;
        let n = p.points.len() / 2;
        if !(3..=256).contains(&n)
            || !p.points.len().is_multiple_of(2)
            || !p.indices.len().is_multiple_of(3)
        {
            return Err("Invalid MTA piece");
        }
        self.xy(p.x, p.y)?;
        self.0.extend([
            (p.rotation / 90) as u8 | (p.mesh as u8) << 3 | (offset as u8) << 4,
            (n - 3) as u8,
        ]);
        if offset {
            self.u(p.offset_x);
            self.u(p.offset_y);
        }
        for &[x, y] in p.points.as_chunks::<2>().0 {
            self.xy(x, y)?;
        }
        self.u((p.indices.len() / 3) as u32);
        if n > 32 {
            self.0.extend_from_slice(&p.indices);
        } else {
            for &[a, b, c] in p.indices.as_chunks::<3>().0 {
                let packed = u16::from(a) << 10 | u16::from(b) << 5 | u16::from(c);
                self.0.extend(packed.to_le_bytes());
            }
        }
        Ok(())
    }
    fn sprite(&mut self, s: &Sprite) -> Result<()> {
        let flags = if s.name.is_some() { 32 } else { 0 };
        match &s.geometry {
            Geometry::Quad {
                border,
                slice9,
                x,
                y,
                rotation,
            } => {
                self.0.push(
                    flags
                        | (rotation / 90) as u8
                        | (slice9.is_some() as u8) << 3
                        | (*border as u8) << 7,
                );
                let pad = if *border { 2 } else { 0 };
                self.u(u32::from(s.width) + pad);
                self.u(u32::from(s.height) + pad);
                if let Some(name) = &s.name {
                    self.name(name)?;
                }
                if let Some(slice) = slice9 {
                    self.xy(slice.left, slice.top)?;
                    self.xy(slice.right, slice.bottom)?;
                }
                self.xy(*x, *y)?;
            }
            Geometry::Pieces {
                box_x,
                box_y,
                pieces,
            } => {
                self.0.push(flags | 16);
                if let Some(name) = &s.name {
                    self.name(name)?;
                }
                self.0.extend([*box_x as u8 ^ 128, *box_y as u8 ^ 128]);
                self.xy(
                    s.width.checked_sub(1).ok_or("Empty sprite")?,
                    s.height.checked_sub(1).ok_or("Empty sprite")?,
                )?;
                self.u(pieces.len() as u32);
                for p in pieces {
                    self.piece(p)?;
                }
            }
        }
        Ok(())
    }
    fn clip(&mut self, clip: &Clip, sprites: &[Sprite]) -> Result<()> {
        if !(1..=256).contains(&clip.fps) || !(1..=65535).contains(&clip.frames.len()) {
            return Err("Invalid clip");
        }
        self.0.push((clip.fps - 1) as u8);
        self.0.extend((clip.frames.len() as u16).to_le_bytes());
        let ids = clip
            .frames
            .iter()
            .map(|f| {
                sprites
                    .binary_search_by_key(&f.sprite_id, |s| s.id)
                    .map(|i| i as u32)
                    .map_err(|_| "Unknown frame sprite")
            })
            .collect::<Result<Vec<_>>>()?;
        let refs = references(&ids, sprites.len());
        let x = axis(clip.frames.iter().map(|f| f.x).collect());
        let y = axis(clip.frames.iter().map(|f| f.y).collect());
        self.0.push(refs.0 | x.0 << 2 | y.0 << 4);
        for (_, bytes) in [refs, x, y] {
            self.0.extend(bytes);
        }
        Ok(())
    }
}

type Stream = (u8, Vec<u8>);

fn references(ids: &[u32], count: usize) -> Stream {
    let mut delta = Writer::default();
    delta.u(ids[0]);
    let consecutive = ids.windows(2).all(|p| p[1] == p[0] + 1);
    if !consecutive {
        for pair in ids.windows(2) {
            delta.signed(pair[1] as i32 - pair[0] as i32);
        }
    }
    let bits = (count - 1).checked_ilog2().map_or(0, |n| n + 1);
    let mut packed = Vec::new();
    let (mut pending, mut used) = (0, 0);
    for id in ids {
        pending |= id << used;
        used += bits;
        while used >= 8 {
            packed.push(pending as u8);
            pending >>= 8;
            used -= 8;
        }
    }
    if used > 0 {
        packed.push(pending as u8);
    }
    if packed.len() < delta.0.len() {
        (2, packed)
    } else {
        (u8::from(!consecutive), delta.0)
    }
}

fn axis(values: Vec<i32>) -> Stream {
    let mut counts = BTreeMap::new();
    for &value in &values {
        *counts.entry(value).or_insert(0usize) += 1;
    }
    // In a tie choose the smallest signed value.
    let (&common, &max) = counts.iter().rev().max_by_key(|(_, n)| *n).unwrap();
    let mut sparse = Writer::default();
    if counts.len() == 1 {
        if common == 0 {
            return (0, vec![]);
        }
        sparse.signed(common);
        return (1, sparse.0);
    }
    sparse.signed(common);
    sparse.u((values.len() - max) as u32);
    let mut from = 0;
    let mut delta = Writer::default();
    let mut previous = 0;
    let mut fits = true;
    for (i, value) in values.into_iter().enumerate() {
        if value != common {
            sparse.u((i - from) as u32);
            sparse.signed(value);
            from = i + 1;
        }
        if i > 0 && value.abs_diff(previous) > i32::MAX as u32 {
            fits = false;
        }
        delta.signed(value.wrapping_sub(previous));
        previous = value;
    }
    if fits && delta.0.len() <= sparse.0.len() {
        (2, delta.0)
    } else {
        (3, sparse.0)
    }
}

fn placement(
    side: u16,
    x: u16,
    y: u16,
    rotation: u16,
    mut width: u16,
    mut height: u16,
) -> Result<()> {
    if !matches!(rotation, 0 | 90 | 180 | 270) || width == 0 || height == 0 {
        return Err("Invalid atlas placement");
    }
    if rotation == 90 || rotation == 270 {
        std::mem::swap(&mut width, &mut height);
    }
    if x.saturating_add(width) > side || y.saturating_add(height) > side {
        return Err("Sprite outside atlas");
    }
    Ok(())
}

impl Sprite {
    fn validate(&self, side: u16) -> Result<()> {
        if !(1..=4096).contains(&self.width) || !(1..=4096).contains(&self.height) {
            return Err("Invalid sprite dimensions");
        }
        match &self.geometry {
            Geometry::Quad {
                border,
                slice9,
                x,
                y,
                rotation,
            } => {
                let pad = if *border { 2 } else { 0 };
                placement(side, *x, *y, *rotation, self.width + pad, self.height + pad)?;
                if slice9.as_ref().is_some_and(|s| {
                    s.left.saturating_add(s.right) > self.width
                        || s.top.saturating_add(s.bottom) > self.height
                }) {
                    return Err("Invalid Slice9");
                }
            }
            Geometry::Pieces { pieces, .. } => {
                if !pieces.iter().any(|p| p.offset_x == 0)
                    || !pieces.iter().any(|p| p.offset_y == 0)
                {
                    return Err("Invalid piece origins");
                }
                for piece in pieces {
                    let (points, tail) = piece.points.as_chunks::<2>();
                    if !tail.is_empty()
                        || !(3..=256).contains(&points.len())
                        || !points.iter().any(|p| p[0] == 0)
                        || !points.iter().any(|p| p[1] == 0)
                    {
                        return Err("Invalid piece coordinates");
                    }
                    if piece.indices.is_empty()
                        || !piece.indices.len().is_multiple_of(3)
                        || piece
                            .indices
                            .iter()
                            .any(|&index| usize::from(index) >= points.len())
                    {
                        return Err("Invalid triangle indices");
                    }
                    let width = points.iter().map(|p| p[0]).max().unwrap();
                    let height = points.iter().map(|p| p[1]).max().unwrap();
                    placement(side, piece.x, piece.y, piece.rotation, width, height)?;
                }
            }
        }
        Ok(())
    }
}

fn check_group<T>(items: &[Named<T>], used: &mut [bool; 256]) -> Result<()> {
    let mut names = BTreeSet::new();
    if items.is_empty() {
        return Err("Empty spritesheet group");
    }
    for item in items {
        if item.key == 0
            || std::mem::replace(&mut used[item.key as usize], true)
            || !names.insert(&item.name)
        {
            return Err("Duplicate or invalid spritesheet key or name");
        }
    }
    Ok(())
}

impl Metadata {
    pub fn encode(mut self) -> Result<Vec<u8>> {
        if !(32..=4096).contains(&self.size) || !self.size.is_power_of_two() {
            return Err("Invalid MTA size");
        }
        let mut writer = Writer(b"MTA\x01".to_vec());
        let level = self.size.ilog2() as u8 - 5;
        writer
            .0
            .push(level << 2 | u8::from(!self.characters.is_empty()) << 1);
        self.sprites.sort_by_key(|s| s.id);
        writer.u(self.sprites.len() as u32);
        let mut previous = 0;
        let mut names = BTreeSet::new();
        for (i, sprite) in self.sprites.iter().enumerate() {
            if (i > 0 && previous == sprite.id)
                || sprite.name.as_ref().is_some_and(|name| !names.insert(name))
            {
                return Err("Duplicate sprite ID or public name");
            }
            sprite.validate(self.size)?;
            writer.u(sprite.id - previous);
            previous = sprite.id;
            writer.sprite(sprite)?;
        }
        if !self.characters.is_empty() {
            let mut used = [false; 256];
            check_group(&self.characters, &mut used)?;
            writer.group(&mut self.characters, |w, c| {
                if c.width == 0 || c.height == 0 {
                    return Err("Invalid character dimensions");
                }
                check_group(&c.skins, &mut used)?;
                w.u(c.width.into());
                w.u(c.height.into());
                w.group(&mut c.skins, |w, skin| {
                    check_group(&skin.clips, &mut used)?;
                    w.group(&mut skin.clips, |w, clip| w.clip(clip, &self.sprites))
                })
            })?;
        }
        Ok(writer.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotated_mesh_slice_and_animation_match_typescript_writer() {
        // Frozen encodeAtlasMetadata output for two out-of-order sprites.
        let mut input = serde_json::json!({
            "size": 128,
            "sprites": [
                {
                    "id": 9,
                    "kind": "quad",
                    "name": "Body",
                    "border": true,
                    "slice9": {
                        "left": 3,
                        "right": 4,
                        "top": 1,
                        "bottom": 2
                    },
                    "x": 5,
                    "y": 3,
                    "width": 14,
                    "height": 9,
                    "rotation": 90
                },
                {
                    "id": 4,
                    "kind": "pieces",
                    "width": 6,
                    "height": 8,
                    "boxX": -4,
                    "boxY": 3,
                    "pieces": [
                        {
                            "mesh": true,
                            "x": 50,
                            "y": 10,
                            "rotation": 270,
                            "offsetX": 0,
                            "offsetY": 0,
                            "points": [
                                0,
                                0,
                                6,
                                0,
                                6,
                                8,
                                0,
                                8,
                                3,
                                4
                            ],
                            "indices": [
                                0,
                                1,
                                4,
                                1,
                                2,
                                4,
                                2,
                                3,
                                4,
                                3,
                                0,
                                4
                            ]
                        }
                    ]
                }
            ],
            "characters": [
                {
                    "name": "Hero",
                    "key": 1,
                    "width": 32,
                    "height": 48,
                    "skins": [
                        {
                            "name": "Base",
                            "key": 2,
                            "clips": [
                                {
                                    "name": "Walk",
                                    "key": 3,
                                    "fps": 256,
                                    "frames": [
                                        {
                                            "spriteId": 9,
                                            "x": -2,
                                            "y": 7
                                        },
                                        {
                                            "spriteId": 4,
                                            "x": 0,
                                            "y": 7
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        });
        let encode = |value: &serde_json::Value| {
            serde_json::from_value::<Metadata>(value.clone())
                .unwrap()
                .encode()
        };
        assert_eq!(
            encode(&input).unwrap(),
            [
                77, 84, 65, 1, 10, 2, 4, 16, 124, 131, 5, 112, 0, 1, 50, 160, 0, 11, 2, 0, 0, 0, 6,
                0, 0, 6, 128, 0, 0, 128, 0, 3, 64, 0, 4, 36, 0, 68, 4, 100, 8, 4, 12, 5, 169, 16,
                11, 66, 111, 100, 249, 3, 16, 0, 4, 32, 0, 5, 48, 0, 1, 1, 72, 101, 114, 239, 32,
                48, 1, 2, 66, 97, 115, 229, 1, 3, 87, 97, 108, 235, 255, 2, 0, 26, 1, 3, 4, 14
            ]
        );
        for (path, invalid) in [
            ("/sprites/0/rotation", 45),
            ("/sprites/0/x", 122),
            ("/sprites/0/slice9/left", 14),
            ("/sprites/0/id", 4),
            ("/sprites/1/pieces/0/indices/0", 5),
            ("/sprites/1/pieces/0/offsetX", 1),
            ("/characters/0/skins/0/clips/0/key", 1),
            ("/characters/0/width", 0),
        ] {
            let old = std::mem::replace(input.pointer_mut(path).unwrap(), invalid.into());
            assert!(encode(&input).is_err(), "{path}");
            *input.pointer_mut(path).unwrap() = old;
        }
        input["sprites"][0]["id"] = u32::MAX.into();
        input["characters"][0]["skins"][0]["clips"][0]["frames"][0]["spriteId"] = u32::MAX.into();
        assert!(encode(&input).is_ok());
    }

    #[test]
    fn chooses_shortest_stream_with_stable_ties() {
        assert_eq!(references(&[0, 0, 0], 1), (2, vec![]));
        assert_eq!(references(&[0, 1], 2), (0, vec![0]));
        assert_eq!(references(&[1, 0, 1], 2), (2, vec![5]));
        assert_eq!(axis(vec![0; 3]), (0, vec![]));
        assert_eq!(axis(vec![-1; 3]), (1, vec![1]));
        assert_eq!(axis(vec![1, 2, 3]), (2, vec![2, 2, 2]));
        assert_eq!(axis(vec![0, 0, 0, 5, 0, 0]), (3, vec![0, 1, 3, 10]));
    }
}
