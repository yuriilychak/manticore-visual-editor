//! Versioned editor font metadata. Glyph pixel binaries remain separate.

const MAGIC: &[u8; 4] = b"MFNT";
const VERSION: u16 = 1;
const HEADER_SIZE: usize = 32;
const LEVEL_SIZE: usize = 8;
const GROUP_HEADER_SIZE: usize = 8;
const GLYPH_SIZE: usize = 8;
const CONFIG_HEADER_SIZE: usize = 4;

#[derive(Debug, PartialEq)]
pub struct FontLevel {
    pub size: u16,
    pub line_height: f32,
}

#[derive(Debug, PartialEq)]
pub struct CharsetGroup<'a> {
    pub id: u16,
    pub own_atlas: bool,
    pub name: &'a str,
}

#[derive(Debug, PartialEq, Eq)]
pub struct GlyphReference {
    pub glyph_id: u32,
    pub group_id: u16,
}

#[derive(Debug, PartialEq, Eq)]
pub struct SharedConfig<'a> {
    pub kind: u16,
    pub payload: &'a [u8],
}

#[derive(Debug, PartialEq)]
pub struct FontBinary<'a> {
    pub is_composit: bool,
    pub base_size: u16,
    pub min_size: u16,
    pub max_size: u16,
    pub levels: Vec<FontLevel>,
    pub groups: Vec<CharsetGroup<'a>>,
    pub glyphs: Vec<GlyphReference>,
    pub shared_config: Vec<SharedConfig<'a>>,
}

fn read_u16(bytes: &[u8], cursor: &mut usize) -> Result<u16, &'static str> {
    let end = cursor.checked_add(2).ok_or("font offset overflow")?;
    let value = u16::from_le_bytes(
        bytes
            .get(*cursor..end)
            .ok_or("truncated font binary")?
            .try_into()
            .unwrap(),
    );
    *cursor = end;
    Ok(value)
}

fn read_u32(bytes: &[u8], cursor: &mut usize) -> Result<u32, &'static str> {
    let end = cursor.checked_add(4).ok_or("font offset overflow")?;
    let value = u32::from_le_bytes(
        bytes
            .get(*cursor..end)
            .ok_or("truncated font binary")?
            .try_into()
            .unwrap(),
    );
    *cursor = end;
    Ok(value)
}

fn take<'a>(bytes: &'a [u8], cursor: &mut usize, length: usize) -> Result<&'a [u8], &'static str> {
    let end = cursor.checked_add(length).ok_or("font offset overflow")?;
    let value = bytes.get(*cursor..end).ok_or("truncated font binary")?;
    *cursor = end;
    Ok(value)
}

impl<'a> FontBinary<'a> {
    fn validate(&self) -> Result<(), &'static str> {
        if !(4..=128).contains(&self.min_size)
            || self.min_size > self.base_size
            || self.base_size > self.max_size
            || self.max_size > 128
        {
            return Err("invalid font size range");
        }
        if self.levels.is_empty() || self.levels.len() > u16::MAX as usize {
            return Err("invalid font level count");
        }
        let mut previous_size = 0;
        let mut has_base = false;
        for level in &self.levels {
            if level.size <= previous_size
                || level.size < self.min_size
                || level.size > self.max_size
                || !level.line_height.is_finite()
                || level.line_height <= 0.0
            {
                return Err("invalid font level");
            }
            previous_size = level.size;
            has_base |= level.size == self.base_size;
        }
        if !has_base {
            return Err("font levels omit base size");
        }
        if self.groups.is_empty() || self.groups.len() > u16::MAX as usize || self.groups[0].id != 0
        {
            return Err("font must have a main charset group");
        }
        let mut previous_group = None;
        for group in &self.groups {
            if previous_group.is_some_and(|id| group.id <= id)
                || group.name.is_empty()
                || group.name.len() > u16::MAX as usize
            {
                return Err("invalid charset group");
            }
            previous_group = Some(group.id);
        }
        if self.glyphs.len() > u32::MAX as usize {
            return Err("too many font glyphs");
        }
        let mut previous_glyph = None;
        for glyph in &self.glyphs {
            if char::from_u32(glyph.glyph_id).is_none()
                || previous_glyph.is_some_and(|id| glyph.glyph_id <= id)
                || self
                    .groups
                    .binary_search_by_key(&glyph.group_id, |group| group.id)
                    .is_err()
            {
                return Err("invalid font glyph reference");
            }
            previous_glyph = Some(glyph.glyph_id);
        }
        if self.shared_config.len() > u16::MAX as usize {
            return Err("too many config sections");
        }
        let mut previous_kind = 0;
        for section in &self.shared_config {
            if section.kind <= previous_kind || section.payload.len() > u16::MAX as usize {
                return Err("invalid font config section");
            }
            previous_kind = section.kind;
        }
        Ok(())
    }

    pub fn decode(bytes: &'a [u8]) -> Result<Self, &'static str> {
        if bytes.get(..4) != Some(MAGIC) {
            return Err("invalid font magic");
        }
        let mut cursor = 4;
        if read_u16(bytes, &mut cursor)? != VERSION {
            return Err("unsupported font version");
        }
        let flags = read_u16(bytes, &mut cursor)?;
        if flags & !1 != 0 {
            return Err("unknown font flags");
        }
        if read_u32(bytes, &mut cursor)? as usize != bytes.len() {
            return Err("font length mismatch");
        }
        let base_size = read_u16(bytes, &mut cursor)?;
        let min_size = read_u16(bytes, &mut cursor)?;
        let max_size = read_u16(bytes, &mut cursor)?;
        let level_count = read_u16(bytes, &mut cursor)? as usize;
        let group_count = read_u16(bytes, &mut cursor)? as usize;
        let config_count = read_u16(bytes, &mut cursor)? as usize;
        let glyph_count = read_u32(bytes, &mut cursor)? as usize;
        if read_u32(bytes, &mut cursor)? != 0 {
            return Err("nonzero font reserved field");
        }
        if cursor != HEADER_SIZE {
            return Err("invalid font header");
        }
        let fixed_min = level_count
            .checked_mul(LEVEL_SIZE)
            .and_then(|n| {
                group_count
                    .checked_mul(GROUP_HEADER_SIZE)
                    .and_then(|g| n.checked_add(g))
            })
            .and_then(|n| {
                glyph_count
                    .checked_mul(GLYPH_SIZE)
                    .and_then(|g| n.checked_add(g))
            })
            .and_then(|n| {
                config_count
                    .checked_mul(CONFIG_HEADER_SIZE)
                    .and_then(|g| n.checked_add(g))
            })
            .and_then(|n| n.checked_add(HEADER_SIZE))
            .ok_or("font counts overflow")?;
        if fixed_min > bytes.len() {
            return Err("font counts exceed length");
        }
        let mut levels = Vec::with_capacity(level_count);
        for _ in 0..level_count {
            let size = read_u16(bytes, &mut cursor)?;
            if read_u16(bytes, &mut cursor)? != 0 {
                return Err("nonzero level reserved field");
            }
            let line_height = f32::from_bits(read_u32(bytes, &mut cursor)?);
            levels.push(FontLevel { size, line_height });
        }
        let mut groups = Vec::with_capacity(group_count);
        for _ in 0..group_count {
            let id = read_u16(bytes, &mut cursor)?;
            let group_flags = read_u16(bytes, &mut cursor)?;
            if group_flags & !1 != 0 {
                return Err("unknown group flags");
            }
            let name_length = read_u16(bytes, &mut cursor)? as usize;
            if read_u16(bytes, &mut cursor)? != 0 {
                return Err("nonzero group reserved field");
            }
            let name = std::str::from_utf8(take(bytes, &mut cursor, name_length)?)
                .map_err(|_| "invalid charset group name")?;
            groups.push(CharsetGroup {
                id,
                own_atlas: group_flags & 1 != 0,
                name,
            });
        }
        let mut glyphs = Vec::with_capacity(glyph_count);
        for _ in 0..glyph_count {
            let glyph_id = read_u32(bytes, &mut cursor)?;
            let group_id = read_u16(bytes, &mut cursor)?;
            if read_u16(bytes, &mut cursor)? != 0 {
                return Err("nonzero glyph reference reserved field");
            }
            glyphs.push(GlyphReference { glyph_id, group_id });
        }
        let mut shared_config = Vec::with_capacity(config_count);
        for _ in 0..config_count {
            let kind = read_u16(bytes, &mut cursor)?;
            let length = read_u16(bytes, &mut cursor)? as usize;
            shared_config.push(SharedConfig {
                kind,
                payload: take(bytes, &mut cursor, length)?,
            });
        }
        if cursor != bytes.len() {
            return Err("trailing font bytes");
        }
        let font = Self {
            is_composit: flags & 1 != 0,
            base_size,
            min_size,
            max_size,
            levels,
            groups,
            glyphs,
            shared_config,
        };
        font.validate()?;
        Ok(font)
    }

    pub fn encode(&self) -> Result<Vec<u8>, &'static str> {
        self.validate()?;
        let total = self
            .levels
            .len()
            .checked_mul(LEVEL_SIZE)
            .and_then(|n| {
                self.groups.iter().try_fold(n, |n, group| {
                    n.checked_add(GROUP_HEADER_SIZE)?
                        .checked_add(group.name.len())
                })
            })
            .and_then(|n| {
                self.glyphs
                    .len()
                    .checked_mul(GLYPH_SIZE)
                    .and_then(|g| n.checked_add(g))
            })
            .and_then(|n| {
                self.shared_config.iter().try_fold(n, |n, section| {
                    n.checked_add(CONFIG_HEADER_SIZE)?
                        .checked_add(section.payload.len())
                })
            })
            .and_then(|n| n.checked_add(HEADER_SIZE))
            .ok_or("font binary too large")?;
        let total = u32::try_from(total).map_err(|_| "font binary too large")?;
        let mut bytes = Vec::with_capacity(total as usize);
        bytes.extend_from_slice(MAGIC);
        bytes.extend_from_slice(&VERSION.to_le_bytes());
        bytes.extend_from_slice(&(self.is_composit as u16).to_le_bytes());
        bytes.extend_from_slice(&total.to_le_bytes());
        bytes.extend_from_slice(&self.base_size.to_le_bytes());
        bytes.extend_from_slice(&self.min_size.to_le_bytes());
        bytes.extend_from_slice(&self.max_size.to_le_bytes());
        bytes.extend_from_slice(&(self.levels.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&(self.groups.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&(self.shared_config.len() as u16).to_le_bytes());
        bytes.extend_from_slice(&(self.glyphs.len() as u32).to_le_bytes());
        bytes.extend_from_slice(&0u32.to_le_bytes());
        for level in &self.levels {
            bytes.extend_from_slice(&level.size.to_le_bytes());
            bytes.extend_from_slice(&0u16.to_le_bytes());
            bytes.extend_from_slice(&level.line_height.to_bits().to_le_bytes());
        }
        for group in &self.groups {
            bytes.extend_from_slice(&group.id.to_le_bytes());
            bytes.extend_from_slice(&(group.own_atlas as u16).to_le_bytes());
            bytes.extend_from_slice(&(group.name.len() as u16).to_le_bytes());
            bytes.extend_from_slice(&0u16.to_le_bytes());
            bytes.extend_from_slice(group.name.as_bytes());
        }
        for glyph in &self.glyphs {
            bytes.extend_from_slice(&glyph.glyph_id.to_le_bytes());
            bytes.extend_from_slice(&glyph.group_id.to_le_bytes());
            bytes.extend_from_slice(&0u16.to_le_bytes());
        }
        for section in &self.shared_config {
            bytes.extend_from_slice(&section.kind.to_le_bytes());
            bytes.extend_from_slice(&(section.payload.len() as u16).to_le_bytes());
            bytes.extend_from_slice(section.payload);
        }
        Ok(bytes)
    }
}

/// Convert UI-ordered size, charset, and glyph records to canonical MFNT bytes.
pub fn from_request(bytes: &[u8]) -> Result<Vec<u8>, &'static str> {
    if bytes.get(..4) != Some(b"FBR1") {
        return Err("invalid font request");
    }
    let mut cursor = 4;
    let mode = read_u16(bytes, &mut cursor)?;
    let base_size = read_u16(bytes, &mut cursor)?;
    let min_size = read_u16(bytes, &mut cursor)?;
    let max_size = read_u16(bytes, &mut cursor)?;
    let level_count = read_u16(bytes, &mut cursor)?;
    let group_count = read_u16(bytes, &mut cursor)?;
    if mode > 1 || level_count > 125 {
        return Err("invalid font request settings");
    }
    let mut levels = Vec::new();
    for _ in 0..level_count {
        levels.push(FontLevel {
            size: read_u16(bytes, &mut cursor)?,
            line_height: f32::from_bits(read_u32(bytes, &mut cursor)?),
        });
    }
    let mut groups = Vec::new();
    for id in 0..group_count {
        let flags = read_u16(bytes, &mut cursor)?;
        if flags > 1 {
            return Err("invalid group flags");
        }
        let length = read_u16(bytes, &mut cursor)? as usize;
        let name = std::str::from_utf8(take(bytes, &mut cursor, length)?)
            .map_err(|_| "invalid charset name")?;
        groups.push(CharsetGroup {
            id,
            own_atlas: flags == 1,
            name,
        });
    }
    let mut glyphs = Vec::new();
    while cursor < bytes.len() {
        if glyphs.len() == 65535 {
            return Err("too many font glyphs");
        }
        glyphs.push(GlyphReference {
            glyph_id: read_u32(bytes, &mut cursor)?,
            group_id: read_u16(bytes, &mut cursor)?,
        });
    }
    glyphs.sort_unstable_by_key(|glyph| glyph.glyph_id);
    FontBinary {
        is_composit: mode == 1,
        base_size,
        min_size,
        max_size,
        levels,
        groups,
        glyphs,
        shared_config: Vec::new(),
    }
    .encode()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn example<'a>() -> FontBinary<'a> {
        FontBinary {
            is_composit: true,
            base_size: 24,
            min_size: 12,
            max_size: 48,
            levels: vec![
                FontLevel {
                    size: 12,
                    line_height: 15.5,
                },
                FontLevel {
                    size: 24,
                    line_height: 30.0,
                },
                FontLevel {
                    size: 48,
                    line_height: 60.0,
                },
            ],
            groups: vec![
                CharsetGroup {
                    id: 0,
                    own_atlas: false,
                    name: "Latin",
                },
                CharsetGroup {
                    id: 2,
                    own_atlas: true,
                    name: "Кирилиця",
                },
            ],
            glyphs: vec![
                GlyphReference {
                    glyph_id: 'A' as u32,
                    group_id: 0,
                },
                GlyphReference {
                    glyph_id: 'Я' as u32,
                    group_id: 2,
                },
            ],
            shared_config: vec![SharedConfig {
                kind: 100,
                payload: &[1, 2, 3],
            }],
        }
    }

    #[test]
    fn round_trips_font_metadata() {
        let font = example();
        let bytes = font.encode().unwrap();
        assert_eq!(&bytes[..4], b"MFNT");
        assert_eq!(FontBinary::decode(&bytes).unwrap(), font);
        assert_eq!(FontBinary::decode(&bytes).unwrap().encode().unwrap(), bytes);
    }

    #[test]
    fn rejects_bad_counts_lengths_flags_and_utf8() {
        let mut bytes = example().encode().unwrap();
        bytes[18..20].copy_from_slice(&u16::MAX.to_le_bytes());
        assert!(FontBinary::decode(&bytes).is_err());
        let mut bytes = example().encode().unwrap();
        bytes[6] = 2;
        assert!(FontBinary::decode(&bytes).is_err());
        let mut bytes = example().encode().unwrap();
        bytes[HEADER_SIZE + 3 * LEVEL_SIZE + GROUP_HEADER_SIZE] = 255; // first group name
        assert!(FontBinary::decode(&bytes).is_err());
        let mut bytes = example().encode().unwrap();
        bytes[8] = 0;
        assert!(FontBinary::decode(&bytes).is_err());
    }

    #[test]
    fn rejects_unsorted_or_unknown_references() {
        let mut font = example();
        font.glyphs[1].group_id = 4;
        assert!(font.encode().is_err());
        font.glyphs[1].group_id = 2;
        font.glyphs[1].glyph_id = 'A' as u32;
        assert!(font.encode().is_err());
        font.glyphs[1].glyph_id = 'Я' as u32;
        font.levels[0].line_height = f32::NAN;
        assert!(font.encode().is_err());
    }
}
