import type { PathCommand } from '@snowb/font-core';

export interface TextOutlineRequest {
  width: number;
  height: number;
  strokeWidth: number;
  lineCap: 'butt' | 'round' | 'square';
  lineJoin: 'miter' | 'round' | 'bevel';
  commands: PathCommand[];
  translateX: number;
  translateY: number;
}

/** Encodes a snapped glyph path in local raster coordinates as GPTH v1. */
export function encodeTextOutlineRequest(request: TextOutlineRequest): Uint8Array {
  const { width, height, strokeWidth, commands, translateX, translateY } = request;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 4096 ||
    height > 4096 ||
    !Number.isFinite(strokeWidth) ||
    strokeWidth < 0 ||
    strokeWidth > 1024 ||
    !Number.isFinite(translateX) ||
    !Number.isFinite(translateY) ||
    commands.length < 1 ||
    commands.length > 65536
  )
    throw new RangeError('Invalid text outline request');
  const caps = { butt: 0, round: 1, square: 2 };
  const joins = { miter: 0, round: 1, bevel: 2 };
  if (!(request.lineCap in caps) || !(request.lineJoin in joins)) throw new RangeError('Invalid path stroke');
  const binary = new Uint8Array(24 + commands.length * 28);
  const view = new DataView(binary.buffer);
  binary.set([71, 80, 84, 72]); // GPTH
  view.setUint16(4, 1, true);
  view.setUint16(6, caps[request.lineCap] | (joins[request.lineJoin] << 2), true);
  view.setUint16(8, width, true);
  view.setUint16(10, height, true);
  view.setFloat32(12, strokeWidth, true);
  view.setUint32(16, commands.length, true);
  view.setUint32(20, binary.length, true);
  let hasMove = false;
  commands.forEach((command, index) => {
    const offset = 24 + index * 28;
    const coords =
      command.type === 'Z'
        ? []
        : command.type === 'M' || command.type === 'L'
          ? [command.x + translateX, command.y + translateY]
          : command.type === 'Q'
            ? [command.x1 + translateX, command.y1 + translateY, command.x + translateX, command.y + translateY]
            : [
                command.x1 + translateX,
                command.y1 + translateY,
                command.x2 + translateX,
                command.y2 + translateY,
                command.x + translateX,
                command.y + translateY
              ];
    if (command.type !== 'M' && !hasMove) throw new RangeError('Path must start with move');
    if (command.type === 'M') hasMove = true;
    binary[offset] = { M: 0, L: 1, Q: 2, C: 3, Z: 4 }[command.type];
    coords.forEach((value, coordinate) => {
      if (!Number.isFinite(value) || Math.abs(value) > 8192) throw new RangeError('Invalid path coordinate');
      view.setFloat32(offset + 4 + coordinate * 4, value, true);
    });
  });
  return binary;
}

/** GPTH v2 asks Rust to choose the cropped raster bounds and origin. */
export function encodeTextOutlineAutoRequest(
  request: Omit<TextOutlineRequest, 'width' | 'height' | 'translateX' | 'translateY'>
): Uint8Array {
  const binary = encodeTextOutlineRequest({ ...request, width: 1, height: 1, translateX: 0, translateY: 0 });
  const view = new DataView(binary.buffer);
  view.setUint16(4, 2, true);
  view.setUint16(8, 0, true);
  view.setUint16(10, 0, true);
  return binary;
}
