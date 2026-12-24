import type { ExportGlyphData, ExportProjectData } from '@snowb/export-core';
import { renderGlyphGroups } from 'src/store/legend/actions/packingActions';
import { getGlyphList } from 'src/store/legend/glyphStore';
import { getProjectText } from 'src/store/legend/projectStore';
import type { CanvasSource } from 'src/store/legend/types';

export interface ImageMipSource {
  canvas: CanvasSource;
  padding: number;
}

const scaled = (value: number, scale: number): number => Math.round(value * scale * 100) / 100;

export async function renderMipLevel(
  base: ExportProjectData,
  size: number,
  imageSources: ReadonlyMap<string, ImageMipSource> = new Map()
): Promise<ExportProjectData> {
  const baseSize = base.outputFont?.size ?? base.style.font.size;
  const scale = size / baseSize;
  const { glyphs } = await renderGlyphGroups(scale);
  const originalGlyphs = getGlyphList(getProjectText());
  const dimensions = new Map<
    string,
    {
      width: number;
      height: number;
      image?: boolean;
      trimOffsetLeft?: number;
      trimOffsetTop?: number;
    }
  >();

  for (const glyph of originalGlyphs) {
    if (glyph.type === 'image') {
      const image = imageSources.get(glyph.letter);
      dimensions.set(glyph.letter, {
        width: image?.canvas.width ?? Math.round(glyph.width * scale),
        height: image?.canvas.height ?? Math.round(glyph.height * scale),
        image: true,
        trimOffsetLeft: image
          ? Math.round(glyph.naturalTrimOffsetLeft * glyph.scale * scale) + image.padding
          : scaled(glyph.trimOffsetLeft, scale),
        trimOffsetTop: image
          ? Math.round(glyph.naturalTrimOffsetTop * glyph.scale * scale) + image.padding
          : scaled(glyph.trimOffsetTop, scale)
      });
    } else {
      const rendered = glyphs.get(glyph.letter);
      dimensions.set(glyph.letter, {
        width: rendered?.width ?? 0,
        height: rendered?.height ?? 0
      });
    }
  }

  const glyphList: ExportGlyphData[] = base.glyphList.map((glyph) => {
    const item = dimensions.get(glyph.letter);
    const rendered = glyphs.get(glyph.letter);
    return {
      ...glyph,
      x: 0,
      y: 0,
      page: 0,
      width: item?.width ?? 0,
      height: item?.height ?? 0,
      fontWidth: item?.image ? scaled(glyph.fontWidth, scale) : (rendered?.fontWidth ?? scaled(glyph.fontWidth, scale)),
      trimOffsetTop: item?.image
        ? (item.trimOffsetTop ?? scaled(glyph.trimOffsetTop, scale))
        : (rendered?.trimOffsetTop ?? 0),
      trimOffsetLeft: item?.image
        ? (item.trimOffsetLeft ?? scaled(glyph.trimOffsetLeft, scale))
        : (rendered?.trimOffsetLeft ?? 0),
      groupYOffset: scaled(glyph.groupYOffset ?? 0, scale),
      adjustMetric: {
        xAdvance: scaled(glyph.adjustMetric.xAdvance, scale),
        xOffset: scaled(glyph.adjustMetric.xOffset, scale),
        yOffset: scaled(glyph.adjustMetric.yOffset, scale)
      },
      kerning: Object.fromEntries(
        Object.entries(glyph.kerning).map(([letter, amount]) => [letter, scaled(amount, scale)])
      )
    };
  });

  return {
    ...base,
    glyphList,
    glyphFonts: base.glyphFonts?.map((font) => ({ ...font, size: scaled(font.size, scale) })),
    outputFont: { size, lineHeight: Math.max(1, Math.round((base.outputFont?.lineHeight ?? size) * scale)) },
    style: {
      font: {
        ...base.style.font,
        size: scaled(base.style.font.size, scale),
        top: scaled(base.style.font.top, scale),
        alphabetic: scaled(base.style.font.alphabetic, scale)
      }
    },
    globalAdjustMetric: {
      xAdvance: scaled(base.globalAdjustMetric.xAdvance, scale),
      xOffset: scaled(base.globalAdjustMetric.xOffset, scale),
      yOffset: scaled(base.globalAdjustMetric.yOffset, scale)
    },
    packCanvases: []
  };
}
