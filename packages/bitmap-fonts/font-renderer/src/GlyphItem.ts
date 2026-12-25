import type { LetterSize } from '@snowb/font-core';

import type { GlyphMetrics } from './types';

export class GlyphItem implements GlyphMetrics {
  readonly letter: string;
  width: number;
  height: number;
  readonly fontWidth: number;
  readonly fontHeight: number;
  trimOffsetTop: number;
  trimOffsetLeft: number;
  canvasX = 0;
  canvasY = 0;

  constructor(size: LetterSize) {
    this.letter = size.letter;
    this.width = size.width;
    this.height = size.height;
    this.fontWidth = size.fontWidth;
    this.fontHeight = size.fontHeight;
    this.trimOffsetTop = size.trimOffsetTop;
    this.trimOffsetLeft = size.trimOffsetLeft;
  }

  get visible(): boolean {
    return this.width > 0 && this.height > 0;
  }

  get right(): number {
    return this.canvasX + this.width;
  }

  get bottom(): number {
    return this.canvasY + this.height;
  }
}
