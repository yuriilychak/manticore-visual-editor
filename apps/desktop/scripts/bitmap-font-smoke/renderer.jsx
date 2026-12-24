import { getFontSnapshot } from 'src/file/export/sharedFontFamily';
import { runFontJob } from 'src/workers/fontPool';
import { getFontMipSizes, layoutGlyphPreview } from '@snowb/export-core/compositor-wasm';
import React, { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import App from 'src/app/App';
import {
  addImages,
  applyImageGlyphConfig,
  clearAllImageGlyphs,
  FillType,
  GradientType,
  setUseStroke,
  setUseShadow,
  setUseInnerShadow,
  setShadowOffset,
  setInnerShadowOffset,
  setStrokeFillType,
  setStrokeGradientType,
  setFillType,
  setPatternImage,
  getExportProjectData,
  projectStore$,
  getPackCanvases,
  glyphStore$,
  setFontSizeRange,
  setCompositFont,
  styleStore$,
  setGlyphGroups,
  setText,
  setPreviewText,
  setPreviewTransform,
  setShowBaselines,
  packStyle,
  uiStore$
} from 'src/store/legend';
import { createGlyphGroup } from 'src/store/legend/glyphGroups';
import fontUrl from '../../../../packages/project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf?url';

// Inspect straight RGBA before Chromium premultiplies it for the display surface.
const uploads = new WeakMap();
const putImageData = CanvasRenderingContext2D.prototype.putImageData;
CanvasRenderingContext2D.prototype.putImageData = function (image, ...args) {
  if (this.canvas.matches('canvas[aria-label="Bitmap font preview"]')) uploads.set(this.canvas, image.data.slice());
  return putImageData.call(this, image, ...args);
};

const root = createRoot(document.getElementById('root'));
const ref = createRef();
let saved;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const digest = async (data) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).join('.');
async function applyEffects(composit) {
  clearAllImageGlyphs();
  const canvas = new OffscreenCanvas(12, 12);
  const context = canvas.getContext('2d');
  context.fillStyle = '#1477aaba';
  context.fillRect(1, 2, 9, 8);
  context.fillStyle = '#ffaa00';
  context.fillRect(3, 3, 3, 3);
  const buffer = await (await canvas.convertToBlob()).arrayBuffer();
  await addImages([{ fileName: 'star.png', fileType: 'image/png', letter: '★', buffer }]);
  if (glyphStore$.imageGlyphs.get().length !== 1) throw new Error('Image glyph failed to load');
  setPatternImage(buffer);
  const start = performance.now();
  while (!styleStore$.style.fill.patternTexture.src.get()) {
    if (performance.now() - start > 5000) throw new Error('Pattern failed to load');
    await delay(20);
  }
  setFillType(FillType.IMAGE);
  setUseStroke(true);
  setStrokeFillType(FillType.GRADIENT);
  setStrokeGradientType(composit ? GradientType.RADIAL : GradientType.LINEAR);
  setUseShadow(true);
  setShadowOffset(1.5, -0.25);
  setUseInnerShadow(true);
  setInnerShadowOffset(-0.5, 1);
  applyImageGlyphConfig(0, { letter: '★', selected: true, scale: 1.25, xOffset: 0.25, yOffset: -0.5, effectFlags: 15 });
}
async function run() {
  const buffer = await (await fetch(fontUrl)).arrayBuffer();
  const fonts = [{ id: 1, name: 'NotoSansLycian-Regular.ttf', buffer }];
  async function open(data, strictFonts, key) {
    await new Promise((resolve, reject) =>
      root.render(
        <App
          key={key}
          ref={ref}
          embeddedProject={{ name: 'Smoke', fonts, data }}
          strictFonts={strictFonts}
          onReady={resolve}
          onError={reject}
          onSave={async (bytes) => {
            saved = bytes.slice().buffer;
          }}
        />
      )
    );
  }
  for (const composit of [false, true]) {
    await open(null, false, 'edit' + composit);
    console.log('Editor ready', composit);
    const previousPages = getPackCanvases();
    const size = styleStore$.outputFont.size.get();
    setCompositFont(composit);
    setFontSizeRange([Math.max(4, Math.round(size / 2)), size]);
    const groups = [createGlyphGroup('Latin', ' 𐊀𐊁'), { ...createGlyphGroup('Other', '𐊂★'), useOwnAtlas: true }];
    setGlyphGroups(groups);
    setText(' 𐊀𐊁𐊂★');
    setShowBaselines(false);
    setPreviewText('𐊀★');
    await applyEffects(composit);
    await packStyle();
    const deadline = performance.now() + 30000;
    const sizes = await getFontMipSizes(size, ...styleStore$.outputFont.sizeRange.get());
    let family;
    // Pattern loading and style setters can schedule a second group measurement.
    while (performance.now() < deadline) {
      await delay(100);
      if (uiStore$.ui.packFailed.get()) throw new Error('Preview failed ' + document.body.innerText.slice(-500));
      if (
        getPackCanvases() === previousPages ||
        getPackCanvases().length !== 2 ||
        glyphStore$.packing.isPacking.get() ||
        glyphStore$.packing.isRenderingGlyphs.get()
      )
        continue;
      try {
        family = await getFontSnapshot(getExportProjectData(), sizes, projectStore$.glyphGroups.get());
        if (family.atlases === getPackCanvases()) break;
      } catch (error) {
        if (!error.message.includes('preview')) throw error;
      }
    }
    if (!family) throw new Error('No matching preview was published');
    const pages = getPackCanvases();
    if (family.levels.length !== 2 || family.atlases !== pages) throw new Error('Missing shared multi-size preview');
    for (const level of family.levels) {
      const star = level.glyphList.find((glyph) => glyph.letter === '★');
      if (!star || star.type !== 'image' || !star.width || star.page !== 1 || (composit && star.effects?.size !== 5))
        throw new Error('Missing image effects on side page');
      const space = level.glyphList.find((glyph) => glyph.letter === ' ');
      if (
        !space ||
        space.width ||
        space.height ||
        space.trimOffsetLeft !== 0 ||
        space.trimOffsetTop !== 0 ||
        !(space.fontWidth > 0)
      )
        throw new Error('Invalid empty glyph measurements');
    }
    await ref.current.save();
    // Verify the visible canvas, including a zoom that switches to the smaller mip.
    for (const level of [1, 0]) {
      const scale = size / sizes[level];
      setPreviewTransform({ previewScale: 1 / scale, previewOffsetX: 0, previewOffsetY: 0 });
      setPreviewText('𐊁★');
      await delay(20);
      const text = level ? '𐊀★' : '𐊀★𐊂';
      setPreviewText(text);
      const lineHeight = styleStore$.outputFont.lineHeight.get();
      const layout = await layoutGlyphPreview(family.levels[level], text, scale, lineHeight, size);
      const request = { layout, level, scale, drawYOffset: Math.max(0, (lineHeight - size) / 2) };
      const frame = await runFontJob('preview', request);
      if (!frame.pixels.some((value, index) => index % 4 === 3 && value)) throw new Error('Empty frame');
      const expectedHash = await digest(frame.pixels);
      const timeout = performance.now() + 5000;
      for (;;) {
        await delay(40);
        const canvas = document.querySelector('canvas[aria-label="Bitmap font preview"]');
        if (
          canvas &&
          canvas.width === frame.width &&
          canvas.height === frame.height &&
          uploads.has(canvas) &&
          (await digest(uploads.get(canvas))) === expectedHash
        )
          break;
        if (performance.now() > timeout)
          throw new Error(
            'Live preview did not match worker at level ' + level + ' ' + canvas?.width + 'x' + canvas?.height
          );
      }
      const started = performance.now();
      for (let i = 0; i < 20; i++) await runFontJob('preview', request);
      console.log('20 warm worker frames', level, (performance.now() - started).toFixed(1), 'ms');
    }
    const before = await ref.current.generate(() => {});
    if (before.length !== 8) throw new Error('Incomplete export');
    for (const [index, page] of pages.entries()) {
      const png = before.find((file) => file.name === (index ? 'font-1.png' : 'font.png'));
      const image = await createImageBitmap(new Blob([png.data], { type: 'image/png' }));
      const copy = new OffscreenCanvas(image.width, image.height);
      const ctx = copy.getContext('2d');
      ctx.drawImage(image, 0, 0);
      image.close();
      const rgba = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      const pixels = rgba(page);
      if (!pixels.some((value) => value) || (await digest(pixels)) !== (await digest(rgba(copy))))
        throw new Error('Preview and PNG differ on page ' + index);
    }
    await open(saved, true, 'generate' + composit);
    const after = await ref.current.generate(() => {});
    if (after.length !== before.length) throw new Error('Missing files after restore');
    for (const [index, file] of before.entries()) {
      if (file.name !== after[index].name || (await digest(file.data)) !== (await digest(after[index].data)))
        throw new Error('Changed ' + file.name);
    }
    console.log(composit ? 'Composite passed' : 'Baked passed');
  }
  for (const version of [1, 2]) {
    const legacy = saved.slice(0);
    new Uint8Array(legacy)[4] = version;
    try {
      await open(legacy, false, 'unsupported' + version);
      throw new Error('Editor opened a legacy project');
    } catch (error) {
      if (!error.message.includes('Expected MBFP version 3')) throw error;
    }
  }
  console.log('Legacy projects rejected');
  root.unmount();
}
run().then(
  () => console.log('SMOKE_PASS'),
  (error) => console.error('SMOKE_FAIL ' + error.stack)
);
