import { afterAll, expect, jest, test } from '@jest/globals';
import { sourceKerningRows } from '@snowb/export-core';
import { FontkitFontAdapter } from '@snowb/font-core';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { BitmapFontEngine } from '../../index';

jest.mock('@snowb/font-core', () => ({ FontkitFontAdapter: { create: jest.fn() } }));

const engine = new BitmapFontEngine();
engine.initialize();
afterAll(() => engine.dispose());

test('worker row ranges include cross-slot pairs and invalidate on axes, size and charset', async () => {
  const getKerningValue = jest.fn((a: number, b: number) => a - b);
  const font = {
    unitsPerEm: 1000,
    charToGlyphIndex: (s: string) => s.codePointAt(0),
    getKerningValue,
    getVariation: jest.fn(() => font)
  } as unknown as ReturnType<typeof FontkitFontAdapter.create>;
  jest.mocked(FontkitFontAdapter.create).mockReturnValue(font);
  const source = { font: new ArrayBuffer(1), family: 'Fixture' };
  const workerKerning = (group: Parameters<BitmapFontEngine['sourcePairs']>[1]) =>
    engine.sourcePairs(source, group);
  const group = { font, text: 'A𐊀V', size: 24 };
  const { sourcePairs } = engine;
  const first = sourcePairs(source, group);
  expect(workerKerning(group)).toBe(first);
  const rows = await first;
  expect(getKerningValue).toHaveBeenCalledTimes(9);
  expect(rows).toEqual(sourceKerningRows(group));
  expect(rows).toHaveLength(6);
  await workerKerning({ ...group, variationSettings: { wght: 700 } });
  await workerKerning({ ...group, size: 12 });
  await workerKerning({ ...group, text: 'AV' });
  expect(getKerningValue).toHaveBeenCalledTimes(40);
});

test('a supported source with no pairs stays in Rust across worker row boundaries', async () => {
  const path = resolve(
    process.cwd(),
    '../../packages/project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf'
  );
  const bytes = Uint8Array.from(await readFile(path)).buffer;
  const font = {
    charToGlyphIndex: jest.fn(() => {
      throw new Error('Unexpected fontkit fallback');
    })
  } as unknown as ReturnType<typeof FontkitFontAdapter.create>;
  jest.mocked(FontkitFontAdapter.create).mockReturnValue(font);
  expect(await engine.sourcePairs({ font: bytes, family: 'Lycian' }, { text: '𐊀𐊁?', size: 24 })).toEqual([]);
  expect(font.charToGlyphIndex).not.toHaveBeenCalled();
});
