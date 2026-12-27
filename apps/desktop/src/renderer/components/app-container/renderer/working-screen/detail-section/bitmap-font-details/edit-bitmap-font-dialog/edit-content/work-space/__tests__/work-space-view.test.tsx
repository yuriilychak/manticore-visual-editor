import { expect, jest, test } from '@jest/globals';
import { render } from '@testing-library/react';

import { createGlyphGroup } from '../../store/glyph-groups';

import PackView from '../pack-view/pack-view';
import PreviewCanvas from '../preview/preview-canvas';
import { INITIAL_WORKSPACE, workspaceReducer } from '../reducer';
import WorkSpaceView from '../work-space-view';

import '@bitmap-font/__tests__/editor-i18n';

jest.mock('../main-view/use-combined-font-preview', () => ({
  useCombinedFontPreview: () => ({ font: null, error: null })
}));
jest.mock('../pack-view/pack-view', () => jest.fn(() => null));
jest.mock('../preview/preview-canvas', () => jest.fn(() => null));
jest.mock('../preview/preview-kerning', () => () => null);
jest.mock('../preview/preview-metric', () => () => null);
jest.mock('../preview/preview-text', () => () => null);
jest.mock('@bitmap-font/store', () => ({
  useLayout: () => ({ packWidth: 128 }),
  usePackFailed: () => false,
  useOutputFont: () => ({ size: 24, lineHeight: 30 }),
  usePreviewText: () => 'ABC',
  useGlyphDataVersion: () => 0,
  useImageGlyphs: () => []
}));

test('panning either canvas skips the other section', () => {
  const groups = [createGlyphGroup('Latin')];
  const dispatch = jest.fn();
  const { rerender } = render(<WorkSpaceView groups={groups} workspace={INITIAL_WORKSPACE} dispatch={dispatch} />);
  expect(PackView).toHaveBeenCalledTimes(1);
  expect(PreviewCanvas).toHaveBeenCalledTimes(1);
  const moved = workspaceReducer(INITIAL_WORKSPACE, { type: 'pan', canvas: 'atlas', offsetX: 12, offsetY: 0 });
  rerender(<WorkSpaceView groups={groups} workspace={moved} dispatch={dispatch} />);
  expect(PackView).toHaveBeenCalledTimes(2);
  expect(PreviewCanvas).toHaveBeenCalledTimes(1);
  const preview = workspaceReducer(moved, { type: 'pan', canvas: 'preview', offsetX: 1, offsetY: 0 });
  rerender(<WorkSpaceView groups={groups} workspace={preview} dispatch={dispatch} />);
  expect(PackView).toHaveBeenCalledTimes(2);
  expect(PreviewCanvas).toHaveBeenCalledTimes(2);
});
