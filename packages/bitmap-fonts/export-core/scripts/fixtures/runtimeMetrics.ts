import { getGlyphBaseAdvance } from './getGlyphBaseAdvance.js';
import { collectKerning } from '../../src/runtimeMetrics.js';
import type { ExportGlyphData, ExportProjectData } from '../../src/type.js';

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
