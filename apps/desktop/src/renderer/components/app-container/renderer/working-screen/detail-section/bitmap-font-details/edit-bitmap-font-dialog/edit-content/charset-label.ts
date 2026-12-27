import type { TFunction } from 'i18next';

import { CHARSET_PRESETS } from './store/glyph-groups';

export function charsetLabel(t: TFunction, name: string): string {
  return Object.hasOwn(CHARSET_PRESETS, name) ? t(`bitmapFont.charsetNames.${name}`) : name;
}
