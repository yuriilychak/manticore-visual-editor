import { isColor, resolve } from '@asamuzakjp/css-color';

/** RGBA bytes packed in display order: 0xRRGGBBAA. */
const byte = (value: number): number => Math.max(0, Math.min(255, Math.round(value)));

export function packTint(value: string): number {
  let red: number;
  let green: number;
  let blue: number;
  let alpha: number;
  if (value === 'transparent') {
    red = green = blue = alpha = 0;
  } else if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (![3, 4, 6, 8].includes(hex.length) || !/^[0-9a-f]+$/i.test(hex))
      throw new Error(`Unsupported glyph tint: ${value}`);
    const expanded = hex.length <= 4 ? Array.from(hex, (digit) => digit + digit).join('') : hex;
    red = parseInt(expanded.slice(0, 2), 16);
    green = parseInt(expanded.slice(2, 4), 16);
    blue = parseInt(expanded.slice(4, 6), 16);
    alpha = expanded.length === 8 ? parseInt(expanded.slice(6, 8), 16) : 255;
  } else {
    const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(value);
    if (!match) {
      const hex = isColor(value) && resolve(value, { format: 'hexAlpha' });
      if (typeof hex !== 'string' || !/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex))
        throw new Error(`Unsupported glyph tint: ${value}`);
      return packTint(hex);
    }
    red = byte(Number(match[1]));
    green = byte(Number(match[2]));
    blue = byte(Number(match[3]));
    alpha = match[4] === undefined ? 255 : byte(Number(match[4]) * 255);
  }
  return ((red << 24) | (green << 16) | (blue << 8) | alpha) >>> 0;
}

export const tintToCss = (packed: number): string => `#${packed.toString(16).padStart(8, '0')}`;
