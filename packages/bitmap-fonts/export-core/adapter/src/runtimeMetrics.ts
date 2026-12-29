import type { ExportProjectData, KerningGroup, RuntimeKerningPair } from './types';

export function sourceKerningRows({ font, text, size, variationSettings }: KerningGroup, start = 0, end = Infinity) {
  const active =
    variationSettings && Object.keys(variationSettings).length ? font.getVariation(variationSettings) : font;
  const glyphs = Array.from(text, (letter) => ({
    index: active.charToGlyphIndex(letter),
    codePoint: letter.codePointAt(0)!
  }));
  const pairs = [];
  for (const first of glyphs.slice(start, end)) {
    if (!first.index) continue;
    for (const second of glyphs) {
      if (!second.index) continue;
      const amount = active.getKerningValue(first.index, second.index);
      if (amount)
        pairs.push({ first: first.codePoint, target: second.codePoint, amount, size, unitsPerEm: font.unitsPerEm });
    }
  }
  return pairs;
}

export async function getRuntimeKerningWithRust<Args extends unknown[] = []>(
  project: ExportProjectData,
  resolve?: (group: KerningGroup, ...args: Args) => Promise<ReturnType<typeof sourceKerningRows>>,
  ...args: Args
): Promise<Map<number, Array<{ target: number; amount: number }>>> {
  const manual: RuntimeKerningPair[] = [];

  for (const glyph of project.glyphList) {
    const first = glyph.letter.codePointAt(0);
    if (first === undefined) continue;
    for (const [letter, amount] of Object.entries(glyph.kerning)) {
      const second = letter.codePointAt(0);
      if (second !== undefined && amount) manual.push({ first, target: second, amount });
    }
  }

  const { opentype, size, variationSettings } = project.style.font;
  const groups = project.glyphFonts ?? [
    { text: project.glyphList.map((glyph) => glyph.letter).join(''), size, opentype }
  ];
  const source = (
    await Promise.all(
      groups.map((group) => {
        if (!group.opentype) return [];
        const request = {
          text: group.text,
          size: group.size,
          font: group.opentype,
          variationSettings: group.opentype === opentype ? variationSettings : undefined
        };
        return resolve ? resolve(request, ...args) : sourceKerningRows(request);
      })
    )
  ).flat();
  const { combineRuntimeKerning } = await import('@snowb/export-core/compositor-wasm');
  return combineRuntimeKerning(manual, source);
}
