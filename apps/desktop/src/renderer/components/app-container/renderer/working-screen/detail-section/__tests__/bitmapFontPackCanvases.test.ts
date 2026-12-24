import {
  getPackCanvases,
  glyphStore$,
  resetGlyphStore,
  setPackCanvases
} from '../BitmapFontDetails/editor/store/legend/glyphStore';

jest.mock('../BitmapFontDetails/editor/store/legend/config', () => ({
  DEBUG_CONFIG: { logBatchUpdates: false },
  PERFORMANCE_THRESHOLDS: {}
}));

afterEach(() => {
  resetGlyphStore();
  jest.restoreAllMocks();
});

test('publishes new pages without invalidating in-flight atlas snapshots', () => {
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const pages = [document.createElement('canvas'), document.createElement('canvas')];
  const nextPages = [document.createElement('canvas'), document.createElement('canvas')];
  const dimensions = (items: HTMLCanvasElement[]) => items.map(({ width, height }) => [width, height]);
  const original = dimensions(pages);
  const next = dimensions(nextPages);
  const previousVersion = glyphStore$.packing.packCanvasesVersion.get();

  setPackCanvases(pages);

  expect(getPackCanvases()).toBe(pages);
  expect(glyphStore$.packing.packCanvasesVersion.get()).toBe(previousVersion + 1);

  setPackCanvases(nextPages);

  expect(getPackCanvases()).toBe(nextPages);
  expect(warning).not.toHaveBeenCalled();
  expect(dimensions(pages)).toEqual(original);

  setPackCanvases([]);
  expect(dimensions(nextPages)).toEqual(next);
  setPackCanvases(pages);
  resetGlyphStore();
  expect(dimensions(pages)).toEqual(original);
});
