import { expect, jest, test } from '@jest/globals';

import { GlyphReuse } from '../../glyphReuse';

const font = { fonts: [{ id: 1 }], size: 16, lineHeight: 1, sharp: 0 };
const chunks = (text: string) => [{ letters: Array.from(text), start: 0, end: Array.from(text).length }];

test('a scalar replacement preserves the original grid and reuses every other cell across mip sizes', async () => {
  const cache = new GlyphReuse<string>();
  const run = jest.fn(
    async ({ letters, start, end }: ReturnType<typeof chunks>[number]) =>
      new Map(letters.slice(start, end).map((l) => [l, l]))
  );
  const base = chunks('A𐊀C');
  await cache.render(base, { font }, run);
  await cache.render(base, { font: { ...font, size: 8 } }, run);
  const edited = chunks('ABC');
  const records = await cache.render(edited, { font }, run);
  expect([...records.keys()]).toEqual(['A', 'B', 'C']);
  expect(run).toHaveBeenLastCalledWith({ ...edited[0], start: 1, end: 2 });
  await cache.render(base, { font: { ...font, size: 8 } }, run);
  expect(run).toHaveBeenCalledTimes(3);
  await cache.render(edited, { font: { ...font, variationSettings: { wght: 800 } } }, run);
  await cache.render(edited, { font: { ...font, fonts: [{ id: 2 }] } }, run);
  cache.clear();
  await cache.render(edited, { font }, run);
  expect(run).toHaveBeenCalledTimes(6);
});
test('failed work retries and empty glyphs are retained until the paint changes', async () => {
  const cache = new GlyphReuse<string>();
  const run = jest.fn(async () => new Map<string, string>()).mockRejectedValueOnce(new Error('cancelled'));
  const style = { font, settings: { pattern: { scale: 1, repetition: 0 as const, raster: new Uint8Array([1]) } } };
  await expect(cache.render(chunks(' '), style, run)).rejects.toThrow('cancelled');
  await cache.render(chunks(' '), style, run);
  await cache.render(chunks(' '), style, run);
  expect(run).toHaveBeenCalledTimes(2);
  style.settings.pattern.raster = new Uint8Array([2]);
  await cache.render(chunks(' '), style, run);
  expect(run).toHaveBeenCalledTimes(3);
});
