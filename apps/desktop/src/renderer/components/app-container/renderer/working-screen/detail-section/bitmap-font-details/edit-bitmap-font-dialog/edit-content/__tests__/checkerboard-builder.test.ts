import { expect, jest, test } from '@jest/globals';
import { createCanvas } from '@napi-rs/canvas';

import { CheckerboardBuilder } from '../checkerboard-builder';

Object.defineProperty(globalThis, 'OffscreenCanvas', { value: createCanvas, configurable: true });

test('reuses a tile across contexts and keeps the palettes separate', () => {
  const first = { createPattern: jest.fn<CanvasRenderingContext2D['createPattern']>(() => null) };
  const second = { createPattern: jest.fn<CanvasRenderingContext2D['createPattern']>(() => null) };

  expect(CheckerboardBuilder.dark.build(first)).toBe('#2a2a2a');
  CheckerboardBuilder.dark.build(second);
  expect(CheckerboardBuilder.light.build(second)).toBe('#ffffff');

  const [tile, repetition] = first.createPattern.mock.calls[0];
  expect(repetition).toBe('repeat');
  expect(second.createPattern.mock.calls[0][0]).toBe(tile);
  expect(second.createPattern.mock.calls[1][0]).not.toBe(tile);
});
