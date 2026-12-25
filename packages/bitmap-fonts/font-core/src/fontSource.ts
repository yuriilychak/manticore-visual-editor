import { createAdaptedFont } from './adapter';
import { normalizeFontSource } from './normalizeFontSource';
import { extractTtfFromTtc, isTtcFile } from './ttc';

export function parseFontSource(source: ArrayBuffer | ArrayBufferView, fallback?: string) {
  const normalized = normalizeFontSource(source);
  const font = isTtcFile(normalized) ? extractTtfFromTtc(normalized, 0) : normalized;
  const opentype = createAdaptedFont(font);
  const { names } = opentype;
  const family =
    [names.fullName, names.postScriptName, names.fontFamily]
      .map((entry) => entry?.[Object.keys(entry)[0]])
      .find(Boolean) || fallback;
  if (!family) throw new Error('Font has no identifiable name.');
  const variationAxes = opentype.variationAxes.length ? opentype.variationAxes : undefined;
  const variationInstances = opentype.variationInstances.length ? opentype.variationInstances : undefined;
  const defaultVariationSettings = Object.fromEntries(
    opentype.variationAxes.map((axis) => [axis.tag, axis.defaultValue])
  );
  return { font, family, opentype, variationAxes, variationInstances, defaultVariationSettings };
}
