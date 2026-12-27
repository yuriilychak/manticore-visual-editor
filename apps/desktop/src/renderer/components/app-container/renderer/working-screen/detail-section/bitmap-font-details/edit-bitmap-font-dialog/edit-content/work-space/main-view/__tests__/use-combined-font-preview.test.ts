import { engine } from '@bitmap-font/engine';
import { generationInput } from '@bitmap-font/export/shared-font-family';
import { setPackCanvases, setPackFailed, setPackingState, setPackSize, usePreviewRevision } from '@bitmap-font/store';
import { createGlyphGroup } from '@bitmap-font/store/glyph-groups';
import { expect, jest, test } from '@jest/globals';
import { act, renderHook, waitFor } from '@testing-library/react';

import { useCombinedFontPreview } from '../use-combined-font-preview';

jest.mock('@bitmap-font/engine', () => {
  const session = { generate: jest.fn(), mipPlan: async () => ({ sizes: [8], selectIndex: () => 0 }) };
  return { engine: () => session };
});
jest.mock('@bitmap-font/export/shared-font-family', () => ({ generationInput: jest.fn() }));
jest.mock('@bitmap-font/store', () => {
  return {
    useGlyphDataVersion: () => 1,
    usePreviewRevision: jest.fn(),
    useIsRenderingGlyphs: () => false,
    useCurrentProject: () => ({ id: 1 }),
    useOutputFont: () => ({ size: 8, sizeRange: [8, 8], composit: false }),
    getExportProjectData: () => ({}),
    setPackingState: jest.fn(),
    setPackFailed: jest.fn(),
    layoutStore$: { layout: { page: { set: jest.fn() } } },
    setPackSize: jest.fn(),
    setPackCanvases: jest.fn()
  };
});

type Family = Awaited<ReturnType<ReturnType<typeof engine>['generate']>>;
function family(width: number): Family {
  const atlas = { width, height: width } as OffscreenCanvas;
  return { atlas, atlases: [atlas], atlasNames: ['Latin'] } as unknown as Family;
}

test('publishes only the latest packed revision and reuses its pages after failure', async () => {
  const revision = jest.mocked(usePreviewRevision);
  const build = jest.mocked(engine().generate);
  let finish!: (value: Family) => void;
  const stale = new Promise<Family>((resolve) => {
    finish = resolve;
  });
  const current = family(16);
  build
    .mockReturnValueOnce(stale)
    .mockResolvedValueOnce(current)
    .mockRejectedValueOnce(new Error('atlas full'))
    .mockResolvedValueOnce(current);
  revision.mockReturnValue(0);
  const groups = [createGlyphGroup('Latin')];
  const { result, rerender } = renderHook(() => useCombinedFontPreview(groups));
  expect(build).not.toHaveBeenCalled();
  revision.mockReturnValue(1);
  rerender();
  await waitFor(() => expect(build).toHaveBeenCalledTimes(1));
  expect(jest.mocked(generationInput).mock.calls[0][2]).toBe(groups);
  revision.mockReturnValue(2);
  rerender();
  await waitFor(() => expect(result.current.font?.atlas).toBe(current.atlas));
  await act(async () => {
    finish(family(8));
    await stale;
  });
  expect(setPackCanvases).toHaveBeenCalledTimes(1);
  expect(jest.mocked(setPackCanvases).mock.calls[0][0]).toBe(current.atlases);
  expect(setPackSize).toHaveBeenCalledWith(16, 16);
  expect(setPackingState).toHaveBeenLastCalledWith(false);
  revision.mockReturnValue(3);
  rerender();
  await waitFor(() => expect(result.current.error).toBe('atlas full'));
  expect(setPackFailed).toHaveBeenLastCalledWith(true);
  expect(setPackCanvases).toHaveBeenCalledTimes(1);
  revision.mockReturnValue(4);
  rerender();
  await waitFor(() => expect(setPackCanvases).toHaveBeenCalledTimes(2));
  expect(build.mock.calls[3][1]).toEqual({ atlases: current.atlases, pages: new Set([0]) });
  expect(result.current.error).toBeNull();
});
