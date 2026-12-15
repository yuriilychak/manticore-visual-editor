export const INDEX_BYTES = 2;
export const MAX_WORKER_INDEX = 0xffff;

export const EOT_FONT_DATA_SIZE_OFFSET = 4;
export const EOT_HEADER_BYTES = 8;
export const EOT_MIN_FONT_DATA_BYTES = 4;

export const FONT_INFO_VERSION = 1;
export const FONT_PREVIEW_SIZE = 256;
export const FONT_PREVIEW_CONTENT_SIZE = 192;
export const FONT_PREVIEW_COLOR = '#ffffff';
export const FONT_SAMPLE_MIN_CODE_POINT = 0x21;
export const FONT_FALLBACK_SAMPLE_LENGTH = 2;

export const FONT_PREVIEW_SAMPLES = ['Aa', 'Бб', 'Αα', 'אב', 'اب', 'अआ', 'あア', '가나'] as const;

export const FONT_UNICODE_BLOCKS = [
  ['Basic Latin', 0x0020, 0x007e],
  ['Latin-1 Supplement', 0x00a0, 0x00ff],
  ['Latin Extended-A', 0x0100, 0x017f],
  ['Latin Extended-B', 0x0180, 0x024f],
  ['Greek and Coptic', 0x0370, 0x03ff],
  ['Cyrillic', 0x0400, 0x04ff],
  ['Cyrillic Supplement', 0x0500, 0x052f],
  ['Hebrew', 0x0590, 0x05ff],
  ['Arabic', 0x0600, 0x06ff],
  ['Devanagari', 0x0900, 0x097f],
  ['Thai', 0x0e00, 0x0e7f],
  ['Greek Extended', 0x1f00, 0x1fff],
  ['Cyrillic Extended-A', 0x2de0, 0x2dff],
  ['Hiragana', 0x3040, 0x309f],
  ['Katakana', 0x30a0, 0x30ff],
  ['CJK Unified Ideographs', 0x4e00, 0x9fff],
  ['Cyrillic Extended-B', 0xa640, 0xa69f],
  ['Hangul Syllables', 0xac00, 0xd7af],
  ['Lycian', 0x10280, 0x1029f]
] as const;
