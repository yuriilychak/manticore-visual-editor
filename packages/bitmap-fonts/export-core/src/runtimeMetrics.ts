import type { RuntimeKerningPair } from './compositorWasm.js';
import type { ExportProjectData } from './type.js';

export function collectKerning(project: ExportProjectData): { manual: RuntimeKerningPair[]; source: RuntimeKerningPair[] } {
  const manual: RuntimeKerningPair[] = [];
  const source: RuntimeKerningPair[] = [];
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
  for (const group of groups) {
    if (!group.opentype) continue;
    const font =
      group.opentype === opentype && variationSettings && Object.keys(variationSettings).length
        ? group.opentype.getVariation(variationSettings)
        : group.opentype;
    const scale = group.size / group.opentype.unitsPerEm;
    const glyphs = Array.from(group.text).flatMap((letter) => {
      const index = font.charToGlyphIndex(letter);
      return index ? [{ index, codePoint: letter.codePointAt(0)! }] : [];
    });
    for (const first of glyphs)
      for (const second of glyphs) {
        const amount = font.getKerningValue(first.index, second.index) * scale;
        if (amount) source.push({ first: first.codePoint, target: second.codePoint, amount });
      }
  }

  return { manual, source };
}

/** Gets raw pair values from the adapted font and combines them in Rust. */
export async function getRuntimeKerningWithRust(
  project: ExportProjectData
): Promise<Map<number, Array<{ target: number; amount: number }>>> {
  const { manual, source } = collectKerning(project);
  const { combineRuntimeKerning } = await import('@snowb/export-core/compositor-wasm');
  return combineRuntimeKerning(manual, source);
}
