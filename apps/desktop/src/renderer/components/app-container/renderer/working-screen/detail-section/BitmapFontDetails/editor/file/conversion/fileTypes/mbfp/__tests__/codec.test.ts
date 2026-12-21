import { expect, test } from '@jest/globals';

import decode from '../decode';
import encode from '../encode';
import { getVersion, isBitmapFontProjectFile } from '../utils';

test('project file preserves metadata and raw binary assets', () => {
  const id = 1796226084421;
  const source = {
    id,
    name: 'Test',
    text: 'A',
    glyphs: { A: { letter: 'A', kerning: { V: -2 } } },
    glyphImages: [{ letter: '★', buffer: new Uint8Array([0, 1, 128, 255]) }],
    style: {
      font: { fonts: [{ font: new Uint8Array([4, 5, 6]) }] },
      fill: { patternTexture: { buffer: new Uint8Array([7, 8]).buffer } }
    }
  };
  const data = encode(source);
  const buffer = data.slice().buffer;
  const restored = decode(buffer);

  expect(isBitmapFontProjectFile(buffer)).toBe(true);
  expect(getVersion(buffer)).toBe(1);
  expect(restored.id).toBe(id);
  expect(restored.name).toBe('Test');
  expect(restored.glyphs?.A.kerning?.V).toBe(-2);
  expect(restored.glyphImages?.[0].buffer).toEqual(source.glyphImages[0].buffer);
  expect(restored.style?.font?.fonts?.[0].font).toEqual(source.style.font.fonts[0].font);
  expect(restored.style?.fill?.patternTexture?.buffer).toEqual(new Uint8Array([7, 8]));
});

test('project file rejects truncated or unsupported data', () => {
  const data = encode({ id: 1 });
  expect(() => decode(data.slice(0, 8).buffer)).toThrow();
  const unsupported = data.slice();
  unsupported[4] = 2;
  expect(() => decode(unsupported.buffer)).toThrow('Unsupported');
  expect(isBitmapFontProjectFile(new TextEncoder().encode('SnowBambooBMF').buffer)).toBe(false);
});
