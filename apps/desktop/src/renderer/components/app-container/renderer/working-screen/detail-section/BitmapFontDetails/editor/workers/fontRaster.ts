import { sourceKerningRows, type KerningGroup } from '@snowb/export-core';
import { createAdaptedFont } from '@snowb/font-core';
import { type FontRenderConfig, getFontGlyphs } from '@snowb/font-renderer';

import type { ChunkFont } from './fontChunks';

const parsed = new Map<number, ReturnType<typeof createAdaptedFont>>();

export async function register({ id, bytes, family }: { id: number; bytes: ArrayBuffer; family: string }) {
  const font = createAdaptedFont(bytes);
  const scope = self as typeof self & { fonts?: FontFaceSet };
  if (scope.fonts && typeof FontFace !== 'undefined') {
    try {
      const face = await new FontFace(family, bytes).load();
      scope.fonts.add(face);
    } catch {
      // Chromium may reject a source that fontkit can still render as outlines.
    }
  }
  parsed.set(id, font);
}

export interface CharacterChunk {
  letters: string[];
  start: number;
  end: number;
  font: ChunkFont;
}

export function rasterize({ letters, font, start, end }: CharacterChunk) {
  const resolved: FontRenderConfig = {
    ...font,
    fonts: font.fonts.map(({ id, variationAxes }) => {
      const opentype = parsed.get(id);
      if (!opentype) throw new Error('Unregistered bitmap font source');
      return { opentype, variationAxes };
    })
  };
  const rendered = getFontGlyphs(
    letters,
    {
      font: resolved,
      fill: {
        type: 0,
        color: 'rgba(255,255,255,1)',
        gradient: { type: 0, angle: 0, palette: [] },
        patternTexture: { repetition: 'repeat', scale: 1 }
      }
    },
    { start, end }
  );
  return { font: resolved, rendered };
}

export function measure(chunk: CharacterChunk) {
  return rasterize(chunk).rendered.glyphs;
}

export function kerning({
  id,
  start,
  end,
  ...group
}: Omit<KerningGroup, 'font'> & { id: number; start: number; end: number }) {
  const font = parsed.get(id);
  if (!font) throw new Error('Unregistered kerning source');
  return { pairs: sourceKerningRows({ ...group, font }, start, end) };
}
