import type { RuntimeKerningPair } from './compositorWasm.js';
import type { ExportProjectData } from './type.js';

type SourceFont = NonNullable<ExportProjectData['style']['font']['opentype']>;
export interface KerningGroup {
  font: SourceFont;
  text: string;
  size: number;
  variationSettings?: Record<string, number>;
}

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

export async function getRuntimeKerningWithRust(
  project: ExportProjectData,
  resolve: (group: KerningGroup) => Promise<ReturnType<typeof sourceKerningRows>> = async (group) =>
    sourceKerningRows(group)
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
      groups.map((group) =>
        group.opentype
          ? resolve({
              text: group.text,
              size: group.size,
              font: group.opentype,
              variationSettings: group.opentype === opentype ? variationSettings : undefined
            })
          : []
      )
    )
  ).flat();
  const { combineRuntimeKerning } = await import('@snowb/export-core/compositor-wasm');
  return combineRuntimeKerning(manual, source);
}
