import type { FontReference, LetterSize } from '@snowb/font-core';

import type { GlyphItem } from './GlyphItem';

export interface FontRenderConfig {
  fonts: Array<{
    opentype: FontReference;
    variationAxes?: Array<{ tag: string; defaultValue: number }>;
  }>;
  size: number;
  lineHeight: number;
  sharp: number;
  family?: string;
  variationSettings?: Record<string, number>;
}

export interface GlyphRenderOptions {
  start?: number;
  end?: number;
}

export interface GlyphMetrics extends LetterSize {
  canvasX: number;
  canvasY: number;
}

export interface GlyphInfo {
  canvas: OffscreenCanvas;
  glyphs: Map<string, GlyphItem>;
}
