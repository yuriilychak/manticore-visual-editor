import type { Glyph, PathCommand as FontkitPathCommand } from 'fontkit';

import type { AdaptedPath, PathCommand } from './types';

export class FontkitPathAdapter implements AdaptedPath {
  commands: PathCommand[];
  strokeWidth = 0;
  readonly #bounds: ReturnType<AdaptedPath['getBoundingBox']>;

  constructor(glyph: Glyph, x: number, y: number, scale: number) {
    this.commands = FontkitPathAdapter.#scaleCommands(glyph.path.commands, x, y, scale);
    // Fontkit uses infinite bounds for paths with no ink, including spaces.
    if (!this.commands.length) {
      this.#bounds = { x1: 0, y1: 0, x2: 0, y2: 0 };
      return;
    }
    const { minX, minY, maxX, maxY } = glyph.bbox;
    this.#bounds = {
      x1: x + minX * scale,
      y1: y - maxY * scale,
      x2: x + maxX * scale,
      y2: y - minY * scale
    };
  }

  getBoundingBox() {
    return { ...this.#bounds };
  }

  // Fontkit uses font units with Y up. Canvas uses pixels with Y down.
  static #scaleCommands(
    fkCommands: FontkitPathCommand[],
    originX: number,
    originY: number,
    scale: number
  ): PathCommand[] {
    const sx = (v: number) => originX + v * scale;
    const sy = (v: number) => originY - v * scale;

    return fkCommands.map((cmd): PathCommand => {
      switch (cmd.command) {
        case 'moveTo':
          return { type: 'M', x: sx(cmd.args[0]), y: sy(cmd.args[1]) };
        case 'lineTo':
          return { type: 'L', x: sx(cmd.args[0]), y: sy(cmd.args[1]) };
        case 'quadraticCurveTo':
          return {
            type: 'Q',
            x1: sx(cmd.args[0]),
            y1: sy(cmd.args[1]),
            x: sx(cmd.args[2]),
            y: sy(cmd.args[3])
          };
        case 'bezierCurveTo':
          return {
            type: 'C',
            x1: sx(cmd.args[0]),
            y1: sy(cmd.args[1]),
            x2: sx(cmd.args[2]),
            y2: sy(cmd.args[3]),
            x: sx(cmd.args[4]),
            y: sy(cmd.args[5])
          };
        case 'closePath':
          return { type: 'Z' };
        default:
          return { type: 'Z' };
      }
    });
  }
}
