import { getFontSnapshot } from 'src/file/export/sharedFontFamily';
import { getFontMipSizes } from '@snowb/export-core/compositor-wasm';
import React, { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import App from 'src/app/App';
import {
  getExportProjectData,
  projectStore$,
  getPackCanvases,
  glyphStore$,
  setFontSizeRange,
  setCompositFont,
  styleStore$,
  setGlyphGroups,
  setText,
  packStyle,
  uiStore$
} from 'src/store/legend';
import { createGlyphGroup } from 'src/store/legend/glyphGroups';
import fontUrl from '../../../../packages/project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf?url';

const root = createRoot(document.getElementById('root'));
const ref = createRef();
let saved;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const digest = async (data) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data))).join('.');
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
    const groups = [createGlyphGroup('Latin', ' 𐊀𐊁'), { ...createGlyphGroup('Other', '𐊂'), useOwnAtlas: true }];
    setGlyphGroups(groups);
    setText(' 𐊀𐊁𐊂');
    await packStyle();
    const deadline = performance.now() + 30000;
    while (
      getPackCanvases() === previousPages ||
      getPackCanvases().length !== 2 ||
      glyphStore$.packing.isPacking.get() ||
      glyphStore$.packing.isRenderingGlyphs.get()
    ) {
      if (uiStore$.ui.packFailed.get() || performance.now() > deadline)
        throw new Error('Preview failed ' + document.body.innerText.slice(-500));
      await delay(100);
    }
    const pages = getPackCanvases();
    const sizes = await getFontMipSizes(size, ...styleStore$.outputFont.sizeRange.get());
    const family = await getFontSnapshot(getExportProjectData(), sizes, projectStore$.glyphGroups.get());
    if (family.levels.length !== 2 || family.atlases !== pages) throw new Error('Missing shared multi-size preview');
    for (const level of family.levels) {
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
  root.unmount();
}
run().then(
  () => console.log('SMOKE_PASS'),
  (error) => console.error('SMOKE_FAIL ' + error.stack)
);
