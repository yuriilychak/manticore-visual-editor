import type { ExportProjectData } from '@snowb/export-core';
import type { GlyphGroup } from 'src/store/legend/glyphGroups';
import { getAtlasPageByLetter } from 'src/store/legend/glyphGroups';
import { projectStore$ } from 'src/store/legend/projectStore';
import { styleStore$ } from 'src/store/legend/stores/styleStore';
import type { CanvasSource } from 'src/store/legend/types';
import { createTextureAtlasClusterizer, type TextureAtlasSprite } from 'texture-atlas-clusterizer';

import { buildFontFamily } from './buildFontFamily';

type FontFamily = Awaited<ReturnType<typeof buildFontFamily>>;
type Reuse = { atlases: CanvasSource[]; pages: ReadonlySet<number> };

interface Snapshot {
  key: string;
  sources: CanvasSource[];
  result: Promise<FontFamily>;
}

let snapshot: Snapshot | null = null;

async function finishAtlasPages(family: FontFamily, groups: GlyphGroup[]): Promise<FontFamily> {
  if ('marginsApplied' in family && family.marginsApplied) return family;
  const pageByLetter = getAtlasPageByLetter(groups);
  const clusterizer = await createTextureAtlasClusterizer();
  try {
    const atlases = await Promise.all(
      family.atlases.map(async (atlas, page) => {
        const canvas = new OffscreenCanvas(Math.max(4, atlas.width), Math.max(4, atlas.height));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not prepare the font atlas preview.');
        context.drawImage(atlas, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
        const sprites = new Map<string, TextureAtlasSprite>();
        for (const level of family.levels)
          for (const glyph of level.glyphList) {
            if ((pageByLetter.get(glyph.letter) ?? 0) !== page) continue;
            const quads = glyph.effects
              ? Array.from(glyph.effects.values()).flatMap((layers) =>
                  layers.map(({ x, y, width, height }) => ({ x, y, width, height }))
                )
              : glyph.width && glyph.height
                ? [
                    {
                      x: glyph.x + level.layout.padding,
                      y: glyph.y + level.layout.padding,
                      width: glyph.width,
                      height: glyph.height
                    }
                  ]
                : [];
            for (const quad of quads)
              if (quad.width && quad.height)
                sprites.set(`${quad.x}:${quad.y}:${quad.width}:${quad.height}`, { ...quad, scaleFix: false });
          }
        if (sprites.size) {
          await clusterizer.applyColorMargins(pixels.data, canvas.width, [...sprites.values()]);
          context.putImageData(pixels, 0, 0);
        }
        return canvas;
      })
    );
    return { ...family, atlas: atlases[0], atlases };
  } finally {
    clusterizer.terminate();
  }
}

function matchesSources(a: CanvasSource[], b: CanvasSource[]): boolean {
  return a.length === b.length && a.every((source, index) => source === b[index]);
}

/** Share the in-flight or completed atlas build between preview, Save, and Generate. */
export function getSharedFontFamily(
  project: ExportProjectData,
  sizes: number[],
  groups: GlyphGroup[],
  reuse?: Reuse
): Promise<FontFamily> {
  const output = styleStore$.outputFont.get();
  const style = styleStore$.style.get();
  const key = JSON.stringify({
    projectId: projectStore$.current.id.get(),
    name: project.name,
    sizes,
    composit: output.composit,
    output,
    groups,
    glyphs: project.glyphList,
    layout: project.layout,
    metric: project.globalAdjustMetric,
    fontSize: project.style.font.size,
    fontTop: project.style.font.top,
    fontAlphabetic: project.style.font.alphabetic,
    style: { ...style, font: { ...style.font, fonts: style.font.fonts.map(({ sourceIndex }) => sourceIndex) } }
  });
  const sources = project.packCanvases ?? [];
  if (snapshot?.key === key && matchesSources(snapshot.sources, sources)) return snapshot.result;

  const result = buildFontFamily(project, sizes, groups, reuse).then((family) => finishAtlasPages(family, groups));
  const next = { key, sources: [...sources], result };
  snapshot = next;
  void result.catch(() => {
    if (snapshot === next) snapshot = null;
  });
  return result;
}

export function clearSharedFontFamily(): void {
  snapshot = null;
}
