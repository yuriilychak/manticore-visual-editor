import type { RuntimeKerningPair } from './compositorWasm.js';
import { getGlyphBaseAdvance } from './getGlyphBaseAdvance.js';
import type { ExportGlyphData, ExportProjectData } from './type.js';

const round = (value: number): number => Math.round(value * 100) / 100;

export function getRuntimeGlyphMetrics(level: ExportProjectData, glyph: ExportGlyphData) {
  const visible = glyph.width > 0 && glyph.height > 0;
  return {
    advance: round(getGlyphBaseAdvance(glyph) + level.globalAdjustMetric.xAdvance + glyph.adjustMetric.xAdvance),
    xOffset: round(
      level.globalAdjustMetric.xOffset + glyph.adjustMetric.xOffset - (visible ? glyph.trimOffsetLeft : 0)
    ),
    yOffset: round(
      level.globalAdjustMetric.yOffset +
        glyph.adjustMetric.yOffset -
        (visible ? glyph.trimOffsetTop : 0) +
        (glyph.groupYOffset ?? 0)
    )
  };
}

function collectKerning(project: ExportProjectData): { manual: RuntimeKerningPair[]; source: RuntimeKerningPair[] } {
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

/** Combine editor pair overrides with source-font kerning at the base size. */
export function getRuntimeKerning(project: ExportProjectData): Map<number, Array<{ target: number; amount: number }>> {
  const { manual, source } = collectKerning(project);
  const pairs = new Map<string, number>();
  for (const { first, target, amount } of manual) pairs.set(`${first}:${target}`, round(amount));
  for (const { first, target, amount: rawAmount } of source) {
    const amount = round(rawAmount);
    if (!amount) continue;
    const key = `${first}:${target}`;
    const total = round((pairs.get(key) ?? 0) + amount);
    if (total) pairs.set(key, total);
    else pairs.delete(key);
  }

  const result = new Map<number, Array<{ target: number; amount: number }>>();
  for (const [key, amount] of pairs) {
    const [first, target] = key.split(':').map(Number);
    const outgoing = result.get(first) ?? [];
    outgoing.push({ target, amount });
    result.set(first, outgoing);
  }
  for (const outgoing of result.values()) outgoing.sort((a, b) => a.target - b.target);
  return result;
}

/** Gets raw pair values from the adapted font and combines them in Rust. */
export async function getRuntimeKerningWithRust(
  project: ExportProjectData
): Promise<Map<number, Array<{ target: number; amount: number }>>> {
  const { manual, source } = collectKerning(project);
  const { combineRuntimeKerning } = await import('@snowb/export-core/compositor-wasm');
  return combineRuntimeKerning(manual, source);
}
