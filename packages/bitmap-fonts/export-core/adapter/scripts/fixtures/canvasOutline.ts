import { createCanvas } from '@napi-rs/canvas';
import { type AdaptedFont, type Canvas2DContext, ctxDoPath, pathDoSharp } from '@snowb/font-core';
import { findAlphaBounds } from 'image-polygonizer/alpha-bounds';

// Preserve the original 72px Canvas reference independently of the Rust outline renderer.
export function canvasOutline(font: AdaptedFont, letters: string[], strokeWidth = 0) {
  const size = 72;
  const margin = size + Math.ceil(strokeWidth * 2);
  const cell = size + margin * 2;
  const columns = Math.ceil(Math.sqrt(letters.length));
  const canvas = createCanvas(cell * columns, cell * Math.ceil(letters.length / columns));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = ctx.strokeStyle = '#fff';
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.lineWidth = strokeWidth * 2;
  const baseline = Math.ceil((font.ascender * size) / font.unitsPerEm);
  const glyphs = new Map<
    string,
    { canvasX: number; canvasY: number; width: number; height: number; trimOffsetLeft: number; trimOffsetTop: number }
  >();
  for (const [index, letter] of letters.entries()) {
    const path = font.charToGlyph(letter).getPath(0, baseline, size);
    pathDoSharp(path, 0);
    const box = path.getBoundingBox();
    const x = (index % columns) * cell;
    const y = Math.floor(index / columns) * cell;
    const left = margin - Math.round(box.x1);
    const top = margin - Math.round(box.y1);
    ctx.save();
    ctx.translate(x + left, y + top);
    ctxDoPath(ctx as unknown as Canvas2DContext, path.commands);
    if (strokeWidth) {
      ctx.stroke();
      ctx.save();
      ctx.clip();
      ctx.clearRect(-left, -top, cell, cell);
      ctx.restore();
    }
    ctx.fill();
    ctx.restore();
    const pixels = ctx.getImageData(x, y, cell, cell);
    const bounds = findAlphaBounds(pixels.data, cell, { x: 0, y: 0, width: cell, height: cell });
    glyphs.set(letter, {
      canvasX: x + bounds.x,
      canvasY: y + bounds.y,
      width: bounds.width,
      height: bounds.height,
      trimOffsetLeft: left - bounds.x,
      trimOffsetTop: top - bounds.y
    });
  }
  return { canvas, glyphs };
}
