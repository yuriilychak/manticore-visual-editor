import { engine } from '@bitmap-font/engine';
import { generateRuntimeFont } from '@bitmap-font/export/generate-runtime-font';
import { generateSavedFont } from '@bitmap-font/export/generate-saved-font';
import { GenerationInput } from '@bitmap-font/export/generation-input';
import {
  addImages,
  applyImageGlyphConfig,
  clearAllImageGlyphs,
  FillType,
  getExportProjectData,
  getOpentype,
  getPackCanvases,
  glyphStore$,
  GradientType,
  packStyle,
  projectStore$,
  setCompositFont,
  setFillType,
  setFontSizeRange,
  setGlyphGroups,
  setInnerShadowOffset,
  setPatternImage,
  setPreviewText,
  setShadowOffset,
  setStrokeFillType,
  setStrokeGradientType,
  setText,
  setUseInnerShadow,
  setUseShadow,
  setUseStroke,
  styleStore$
} from '@bitmap-font/store';
import { createGlyphGroup } from '@bitmap-font/store/glyph-groups';
import type { CanvasSource } from '@bitmap-font/store/types';
import { AssetType, type ProjectContent } from '@manticore/project/types';
import { projectCodec } from '@snowb/project-core';
import i18n from 'i18next';
import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { initReactI18next } from 'react-i18next';

import { CssBaseline, ThemeProvider } from '@mui/material';

import fontUrl from '../../../../packages/project/src/import-asset-file-pool/__tests__/fixtures/NotoSansLycian-Regular.ttf?url';

import ProjectProvider from '../../src/renderer/components/app-container/project-provider';
import type { ProjectStructureContextValue } from '../../src/renderer/components/app-container/project-structure-context';
import { EditContent } from '../../src/renderer/components/app-container/renderer/working-screen/detail-section/bitmap-font-details/edit-bitmap-font-dialog/edit-content';
import en from '../../src/renderer/public/locales/en.json';
import es from '../../src/renderer/public/locales/es.json';
import { THEME } from '../../src/renderer/theme';

import type { SmokeBridge } from './bridge';
import { verifyVariableFont } from './profile';

declare const __VARIABLE_FONT__: string;

declare global {
  interface Window {
    atlasSmoke: SmokeBridge;
  }
}

// Inspect straight RGBA before Chromium premultiplies it for the display surface.
const uploads = new WeakMap<HTMLCanvasElement, Uint8ClampedArray<ArrayBuffer>>();
const putImageData = CanvasRenderingContext2D.prototype.putImageData;
CanvasRenderingContext2D.prototype.putImageData = function (image: ImageData, x: number, y: number, ...args: number[]) {
  if (this.canvas.matches(`canvas[aria-label="${i18n.t('details.bitmapFontPreview')}"]`))
    uploads.set(this.canvas, image.data.slice());
  Reflect.apply(putImageData, this, [image, x, y, ...args]);
};

const root = createRoot(document.getElementById('root')!);
let saved: ArrayBuffer;
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// SHA-256 of the two mip frames and the main/side MBF files from the
// reference compositor, using the bundled Noto Sans Lycian fixture.
const REFERENCE = [
  [
    [
      'cc130fb318819bfc8de6f10af5dcef32547bd6720b6e9e96a495fdb063927851',
      '4749d1e644b6b2a52bd9ed6ae2e1b4ac45b1807837487ee5038d6d3f22f513fe'
    ],
    [
      '78751b106c451c3938caca247ad9add009c09b815e56d431662487c7726d62f2',
      '7967ce78fb1e989cd362bdb71d5cfdda8ee6e1a88daa53d9bb6e3ee37526ab96'
    ]
  ],
  [
    [
      '48e3018ffb68ff8d0ba5a6523d0084e006730cdffa842db39d4df4af993a3d9d',
      'c3aed243d6c253e282861bf5506f8603d7d7b52a862e0297b5cef3a8be641888'
    ],
    [
      'b7f7fc75818b76e9a7e3113129f682f9e3140ec993fe882ef8f55cf2e2790f6a',
      '59cc89215910cfb69b751ec74a896ae36f65fb6344dfc0ad7d231d56cef4ea32'
    ]
  ]
];
const digest = async (data: BufferSource) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');

function checkSidebarScrolling() {
  for (const section of ['glyphs', 'fill']) {
    const title = i18n.t(`bitmapFont.sections.${section}`);
    const summary = document.querySelector(`button[aria-label="${title}"]`);
    const accordion = summary?.closest<HTMLElement>('.MuiAccordion-root');
    if (!accordion || summary?.getAttribute('aria-expanded') !== 'true') throw new Error(`Missing open ${title}`);
    let panel = accordion.parentElement;
    while (panel && getComputedStyle(panel).overflowY !== 'auto') panel = panel.parentElement;
    if (!panel) throw new Error(`Missing scroll panel for ${title}`);

    const height = accordion.offsetHeight;
    const originalHeight = panel.style.height;
    try {
      panel.style.height = '100px';
      panel.scrollTop = 50;
      if (panel.scrollTop !== 50 || accordion.offsetHeight !== height)
        throw new Error(`${title} must keep its height while the parent panel scrolls`);
    } finally {
      panel.scrollTop = 0;
      panel.style.height = originalHeight;
    }
  }
}

async function checkPreviewCheckerboard() {
  const preview = document.querySelector(`canvas[aria-label="${i18n.t('details.bitmapFontPreview')}"]`)!;
  const canvas = preview.parentElement!.parentElement!.querySelector<HTMLCanvasElement>('canvas[aria-hidden="true"]')!;
  const toggle = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${i18n.t('bitmapFont.togglePreviewBackground')}"]`
  )!;
  const checkTiles = async (base: number, square: number) => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight)
      throw new Error('Preview checkerboard must cover the viewport');
    const context = canvas.getContext('2d')!;
    const sample = (x: number, y: number) => context.getImageData(x, y, 1, 1).data[0];
    if (sample(5, 5) !== square || sample(15, 5) !== base || sample(15, 15) !== square || sample(25, 5) !== square)
      throw new Error('Incorrect preview checkerboard pattern');
  };
  await checkTiles(255, 224);
  toggle.click();
  await checkTiles(42, 80);
  toggle.click();
  await checkTiles(255, 224);
}

async function checkAtlasViewport() {
  const canvas = document.querySelector<HTMLCanvasElement>(`canvas[aria-label="${i18n.t('bitmapFont.atlasCanvas')}"]`)!;
  const rect = canvas.getBoundingClientRect();
  const nextPaint = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const snapshot = async () => {
    await nextPaint();
    if (
      !canvas.width ||
      !canvas.height ||
      Math.abs(canvas.width - rect.width * devicePixelRatio) > 1 ||
      Math.abs(canvas.height - rect.height * devicePixelRatio) > 1 ||
      getComputedStyle(canvas).transform !== 'none'
    )
      throw new Error('Atlas canvas must stay sized to its viewport');
    const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d', { willReadFrequently: true })!;
    copy.drawImage(canvas, 0, 0);
    return digest(copy.getImageData(0, 0, canvas.width, canvas.height).data);
  };
  const light = await snapshot();
  const background = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${i18n.t('bitmapFont.toggleBackground')}"]`
  )!;
  background.click();
  if (light === (await snapshot())) throw new Error('Atlas checkerboard did not change');
  background.click();
  if (light !== (await snapshot())) throw new Error('Atlas checkerboard was not restored');

  const center = { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, bubbles: true };
  canvas.dispatchEvent(new WheelEvent('wheel', { ...center, deltaY: -1000 * Math.log(2) }));
  const zoomed = await snapshot();
  if (light === zoomed) throw new Error('Atlas zoom did not redraw the viewport');
  canvas.dispatchEvent(new MouseEvent('mousedown', center));
  await nextPaint();
  window.dispatchEvent(new MouseEvent('mousemove', { ...center, clientX: center.clientX + 15 }));
  window.dispatchEvent(new MouseEvent('mouseup', center));
  if (zoomed === (await snapshot())) throw new Error('Atlas drag did not redraw the viewport');
}

async function applyEffects(composit: boolean) {
  clearAllImageGlyphs();
  const canvas = new OffscreenCanvas(12, 12);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#1477aaba';
  context.fillRect(1, 2, 9, 8);
  context.fillStyle = '#ffaa00';
  context.fillRect(3, 3, 3, 3);
  const buffer = await (await canvas.convertToBlob()).arrayBuffer();
  await addImages([{ fileName: 'star.png', fileType: 'image/png', letter: '★', buffer }]);
  if (glyphStore$.imageGlyphs.get().length !== 1) throw new Error('Image glyph failed to load');
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const thumbnail = document.querySelector<HTMLCanvasElement>('canvas[aria-label="star.png"]');
  if (!thumbnail || thumbnail.clientWidth !== 64 || thumbnail.clientHeight !== 64)
    throw new Error('Missing image glyph thumbnail');
  const copy = new OffscreenCanvas(64, 64).getContext('2d')!;
  copy.drawImage(thumbnail, 0, 0, 64, 64);
  const pixels = copy.getImageData(0, 0, 64, 64).data;
  const red = (x: number, y: number) => pixels[4 * (64 * y + x)];
  if (red(5, 1) !== 80 || red(15, 1) !== 42 || red(22, 22) !== 255)
    throw new Error('Image glyph thumbnail must center the trimmed image over the dark checkerboard');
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
const fixture = window.atlasSmoke.fixture();

async function run() {
  const longTasks: number[] = [];
  const observer = new PerformanceObserver((list) =>
    longTasks.push(...list.getEntries().map((entry) => entry.duration))
  );
  observer.observe({ type: 'longtask' });
  const buffer = await (await fetch(fontUrl)).arrayBuffer();
  const fonts = [{ id: 1, name: 'NotoSansLycian-Regular.ttf', buffer }];
  await i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: false,
    resources: { en: { translation: en }, es: { translation: es } },
    interpolation: { escapeValue: false }
  });
  const { id, projectPath } = await fixture;
  const item: ProjectContent = { id, name: 'Smoke', type: AssetType.BitmapFont, version: 0, parentId: 2 };
  const structure: ProjectStructureContextValue = {
    projectName: 'Smoke',
    selection: [id],
    expandedItemIds: new Set(),
    visibleProjectItems: [],
    isPasting: false,
    onAction: () => {},
    projectPath,
    childrenIdsByParentId: { [id]: [1] },
    contentById: { 1: { id: 1, name: fonts[0].name, type: AssetType.Font, parentId: id, version: 0 } }
  };
  const documentStyles = () => [
    getComputedStyle(document.documentElement).fontSize,
    getComputedStyle(document.body).userSelect,
    getComputedStyle(document.getElementById('root')!).minWidth
  ];
  function renderDesktop(content: React.ReactNode) {
    root.render(
      <ThemeProvider theme={THEME}>
        <CssBaseline />
        {content}
      </ThemeProvider>
    );
  }
  flushSync(() => renderDesktop(null));
  const initialStyles = documentStyles();
  let finishSave: () => void;
  const closeEditor = () => finishSave();
  const ignoreStatus = () => {};
  let previewUploads = 0;
  const operations = new Set<string>();
  async function open(data: ArrayBuffer | null, key: string) {
    const bridge: Partial<NonNullable<Window['manticore']>> = {
      nativeFonts: {
        ...window.atlasSmoke.nativeFonts,
        compose(operation, requests) {
          operations.add(operation);
          if (operation === 'previewSource') previewUploads++;
          return window.atlasSmoke.nativeFonts.compose(operation, requests);
        }
      },
      loadBitmapFontData: async () => data,
      loadFontSource: async () => buffer,
      saveBitmapFontData: async (_path, _id, bytes) => {
        saved = bytes.slice().buffer;
      }
    };
    Object.assign(window, { manticore: bridge });
    await new Promise<void>((resolve, reject) => {
      const onLoadingChange = (loading: boolean) => {
        if (loading) return;
        const error = document.querySelector('[role="alert"]');
        if (error) reject(new Error(error.textContent ?? 'Editor failed'));
        else resolve();
      };
      renderDesktop(
        <ProjectProvider value={structure}>
          <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
            <EditContent
              key={key}
              item={item}
              onLoadingChange={onLoadingChange}
              onClose={closeEditor}
              onStatusChange={ignoreStatus}
            />
          </div>
        </ProjectProvider>
      );
    });
  }
  for (const composit of [false, true]) {
    // Exercise both locales without doubling the rendering workload.
    await i18n.changeLanguage(composit ? 'es' : 'en');
    const opened = performance.now();
    operations.clear();
    await open(null, 'edit' + composit);
    if (documentStyles().some((value, index) => value !== initialStyles[index]))
      throw new Error('Opening the font editor changed global styles');
    console.log('PROFILE editor ready', composit, (performance.now() - opened).toFixed(1));
    const face = getOpentype();
    if (!face || !('nativeId' in face)) throw new Error('Imported source did not reach the native worker');
    checkSidebarScrolling();
    const previousPages = getPackCanvases();
    const size = styleStore$.outputFont.size.get();
    setCompositFont(composit);
    setFontSizeRange([Math.max(4, Math.round(size / 2)), size]);
    const groups = [createGlyphGroup('Latin', ' 𐊀𐊁'), { ...createGlyphGroup('Other', '𐊂★'), useOwnAtlas: true }];
    setGlyphGroups(groups);
    setText(' 𐊀𐊁𐊂★');
    const baselines = document.querySelector<HTMLElement>(`[title="${i18n.t('bitmapFont.toggleBaselines')}"]`)!;
    baselines.click();
    setPreviewText('𐊀★');
    await applyEffects(composit);
    const rebuilding = performance.now();
    await Promise.all([packStyle(), packStyle(), packStyle()]);
    const pendingRevision = glyphStore$.packing.previewRevision.get();
    const deadline = performance.now() + 30000;
    const { sizes, selectIndex } = await engine().mipPlan(size, ...styleStore$.outputFont.sizeRange.get());
    let family;
    // Pattern loading and style setters can schedule a second group measurement.
    while (performance.now() < deadline) {
      await delay(100);
      if (glyphStore$.packing.packFailed.get())
        throw new Error('Preview failed ' + document.body.innerText.slice(-500));
      if (
        glyphStore$.packing.previewRevision.get() === pendingRevision ||
        getPackCanvases() === previousPages ||
        getPackCanvases().length !== 2 ||
        glyphStore$.packing.isPacking.get() ||
        glyphStore$.packing.isRenderingGlyphs.get()
      )
        continue;
      try {
        family = await engine().currentFamily(
          new GenerationInput(getExportProjectData(), sizes, projectStore$.glyphGroups.get())
        );
        if (family.atlases === getPackCanvases()) break;
      } catch (error) {
        if (!(error instanceof Error) || !error.message.includes('preview')) throw error;
      }
    }
    if (!family) throw new Error('No matching preview was published');
    console.log('PROFILE rebuild including polling', composit, (performance.now() - rebuilding).toFixed(1));
    if (!composit) {
      await checkAtlasViewport();
      await checkPreviewCheckerboard();
    }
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
    await new Promise<void>((resolve) => {
      finishSave = resolve;
      const save = document.querySelector<HTMLButtonElement>('button#save');
      if (!save || save.disabled) throw new Error('Save action unavailable');
      save.click();
    });
    if (
      (await engine().currentFamily(
        new GenerationInput(getExportProjectData(), sizes, projectStore$.glyphGroups.get())
      )) !== family
    )
      throw new Error('Snapshot replaced on save');
    // Verify the visible canvas, including a zoom that switches to the smaller mip.
    const [frames, files] = REFERENCE[Number(composit)];
    const source = { ...family, sizes, selectIndex };
    let previewScale = 1;
    for (const level of [1, 0]) {
      const scale = size / sizes[level];
      baselines.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, deltaY: 1000 * Math.log(scale * previewScale) })
      );
      previewScale = 1 / scale;
      setPreviewText('𐊁★');
      await delay(20);
      const text = level ? '𐊀★' : '𐊀★𐊂';
      setPreviewText(text);
      const lineHeight = styleStore$.outputFont.lineHeight.get();
      const geometry = {
        levelIndex: level,
        level: family.levels[level],
        layerScale: scale,
        lineHeight,
        sizeRatio: 1,
        drawYOffset: Math.max(0, (lineHeight - size) / 2)
      };
      const expectedHash = frames[level];
      const timeout = performance.now() + 5000;
      for (;;) {
        await delay(40);
        const canvas = document.querySelector<HTMLCanvasElement>(
          `canvas[aria-label="${i18n.t('details.bitmapFontPreview')}"]`
        );
        if (
          canvas &&
          canvas.width > 0 &&
          canvas.height > 0 &&
          uploads.has(canvas) &&
          (await digest(uploads.get(canvas)!)) === expectedHash
        )
          break;
        if (performance.now() > timeout)
          throw new Error(
            'Live preview did not match worker at level ' + level + ' ' + canvas?.width + 'x' + canvas?.height
          );
      }
      const started = performance.now();
      await engine().preview.render(source, geometry, text, size);
      const uploadsBefore = previewUploads;
      const samples = [];
      for (let i = 0; i < 20; i++) {
        const start = performance.now();
        await engine().preview.render(source, geometry, text, size);
        samples.push(performance.now() - start);
      }
      samples.sort((a, b) => a - b);
      console.log('PROFILE warm frame median/p95 ms', (samples[9] + samples[10]) / 2, samples[18]);
      if (uploadsBefore !== previewUploads) throw new Error('Repeated preview uploaded the atlas again');
      console.log('20 warm preview frames', level, (performance.now() - started).toFixed(1), 'ms');
    }

    const before = await exportFiles(generateRuntimeFont);
    for (const op of [
      'encodeProject',
      'editorFont',
      'previewSource',
      'layout',
      'preview',
      'mips',
      'imageGlyph',
      'textGlyph',
      'metrics',
      'directory',
      composit ? 'composite' : 'baked',
      'runtime'
    ]) {
      if (!operations.has(op)) throw new Error('Missing native font operation ' + op + ' among ' + [...operations]);
    }
    if (before.length !== 10) throw new Error('Incomplete export');
    for (const [index, page] of pages.entries()) {
      const name = index ? 'font-1' : 'font';
      const mbf = before.find((file) => file.name === name + '.mbf');
      if (!mbf || (await digest(mbf.data)) !== files[index])
        throw new Error('Runtime binary differs from the reference for ' + name);
      for (const ext of ['etc2', 'dxt5']) {
        if (
          before.find((file) => file.name === name + '.' + ext)?.data.byteLength !==
          Math.ceil(page.width / 4) * Math.ceil(page.height / 4) * 16
        )
          throw new Error('Invalid ' + ext + ' length');
      }
      const webp = before.find((file) => file.name === name + '.webp');
      if (!webp) throw new Error('Missing runtime WebP');
      const runtime = await createImageBitmap(new Blob([webp.data], { type: 'image/webp' }));
      if (runtime.width !== page.width || runtime.height !== page.height) throw new Error('Invalid WebP dimensions');
      runtime.close();
      const png = before.find((file) => file.name === name + '.preview.png');
      if (!png) throw new Error('Missing atlas PNG');
      const image = await createImageBitmap(new Blob([png.data], { type: 'image/png' }));
      const copy = new OffscreenCanvas(image.width, image.height);
      const ctx = copy.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      image.close();
      const rgba = (canvas: CanvasSource) => {
        const context = canvas.getContext('2d');
        if (!context || !('getImageData' in context)) throw new Error('Missing atlas context');
        return context.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const pixels = rgba(page);
      const decoded = rgba(copy);
      // Canvas readback rounds premultiplied channels.
      if (
        !pixels.some(Boolean) ||
        pixels.length !== decoded.length ||
        pixels.some((value, i) => {
          if (i % 4 === 3) return value !== decoded[i];
          const alpha = pixels[i | 3];
          return Math.abs(Math.round((value * alpha) / 255) - Math.round((decoded[i] * alpha) / 255)) > 1;
        })
      )
        throw new Error('Displayed preview differs from PNG on page ' + index);
    }
    const dirty = performance.now();
    const initial = getPackCanvases();
    for (const delta of [1, 2, 3]) {
      setGlyphGroups([{ ...groups[0], size: groups[0].size + delta * 4 }, groups[1]]);
      void packStyle('Latin');
    }
    const expires = dirty + 10000;
    while (getPackCanvases()[0] === initial[0] && performance.now() < expires) await delay(20);
    const refreshed = getPackCanvases();
    if (refreshed[0] === initial[0]) throw new Error('Dirty page unchanged');
    if (refreshed[1] !== initial[1]) throw new Error('Dirty group lost the clean page');
    console.log('PROFILE dirty group', composit, (performance.now() - dirty).toFixed(1));

    const referenceProject = projectCodec.encode(projectCodec.decode(saved));
    if ((await digest(referenceProject.slice())) !== (await digest(saved))) throw new Error('MBFP v3 bytes differ');
    operations.clear();
    const after = await exportFiles((id) => generateSavedFont(id, saved, fonts));
    for (const op of [
      'decodeProject',
      'editorFont',
      'validateGlyph',
      'validateAtlas',
      'validateMetrics',
      'validateKerning'
    ]) {
      if (!operations.has(op)) throw new Error('Missing native snapshot operation ' + op + ' among ' + [...operations]);
    }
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
      await open(legacy, 'unsupported' + version);
      throw new Error('Editor opened a legacy project');
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('Expected MBFP version 3')) throw error;
    }
  }
  console.log('Legacy projects rejected');
  root.unmount();
  if (__VARIABLE_FONT__) await verifyVariableFont(__VARIABLE_FONT__);
  observer.disconnect();
  console.log('PROFILE UI tasks over 50ms', longTasks.length, 'longest', Math.max(0, ...longTasks).toFixed(1));
}
run().then(
  () => console.log('SMOKE_PASS'),
  (error) => console.error('SMOKE_FAIL ' + error.stack)
);

async function exportFiles(generate: typeof generateRuntimeFont) {
  const { projectPath, id } = await fixture;
  const { files, jobs } = await generate(id, () => {});
  let completed: number | undefined;
  const status = await window.atlasSmoke.save(projectPath, id, 1, files, jobs, (event) => {
    completed = event.completed;
  });
  if (status.generatedVersion !== 1 || completed !== jobs.length) throw new Error('Missing atlas storage or progress');
  return window.atlasSmoke.read();
}
