import { engine, mountEngine } from '@bitmap-font/engine';
import { addFont, addGlyphGroup, cleanupListeners, glyphStore$, initializeProject, styleStore$ } from '@bitmap-font/store';
import { applyPackingBatch } from '@bitmap-font/store/actions/packing-actions';
import { applyFontDraft } from '@bitmap-font/store/font-draft';
import CanvasSpinner from '@bitmap-font/work-space/canvas-spinner';
import WorkSpaceView from '@bitmap-font/work-space/work-space-view';
import { expect, jest, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode } from 'react';

import { AssetType, type ProjectActionHandler } from '../../../../../../../types';
import { ProjectStructureContext } from '../../../../project-structure-context';

import BitmapFontDetails from '../bitmap-font-details/bitmap-font-details';

jest.mock('@bitmap-font/export/generate-saved-font', () => ({
  generateSavedFont: async () => ({ files: [{ name: 'font.mbf', data: new Uint8Array([1]) }], jobs: [] })
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@bitmap-font/right-bar/fill-config', () => ({ FillConfig: () => null }));
jest.mock('@bitmap-font/right-bar/stroke-config', () => ({ StrokeConfig: () => null }));
jest.mock('@bitmap-font/right-bar/shadow-config', () => ({ ShadowConfig: () => null }));
jest.mock('@bitmap-font/store/effect-drafts', () => ({ readEffects: () => ({}), applyEffect: jest.fn() }));
jest.mock('@bitmap-font/right-bar/image-glyph-config', () => ({ ImageGlyphConfig: () => null }));
jest.mock('@bitmap-font/work-space/work-space-view', () => ({
  __esModule: true,
  default: jest.fn(() => (
    <div data-testid="editor-workspace">
      <CanvasSpinner canvas="atlas" loading={false} />
      <CanvasSpinner canvas="preview" loading={false} />
    </div>
  ))
}));
jest.mock('@bitmap-font/engine', () => {
  const session = {
    reset: jest.fn(),
    mipSizes: async () => [16],
    project: { open: jest.fn(() => ({})), save: async () => new Uint8Array([5, 6]) }
  };
  return { engine: () => session, mountEngine: jest.fn(() => jest.fn()) };
});
jest.mock('@bitmap-font/export/generation-input', () => ({ GenerationInput: jest.fn() }));
jest.mock('@bitmap-font/store', () => ({
  addFont: jest.fn(),
  addGlyphGroup: jest.fn(),
  CHARSET_PRESETS: { Latin: 'ABC' },
  MAX_ADDITIONAL_CHARSETS: 64,
  styleStore$: jest.requireActual<typeof import('@legendapp/state')>('@legendapp/state').observable({
    style: { font: { fonts: [] } },
    globalAdjustMetric: { xAdvance: 12, xOffset: 3, yOffset: 4 }
  }),
  cleanupListeners: jest.fn(),
  getExportProjectData: () => ({ outputFont: { size: 16, sizeRange: [16, 16] } }),
  glyphStore$: jest.requireActual<typeof import('@legendapp/state')>('@legendapp/state').observable({
    packing: { stylePending: false, pendingImages: 0, packScheduled: false, isPacking: false, isRenderingGlyphs: false, packFailed: false }
  }),
  initializeProject: jest.fn(),
  isInitializing: () => false,
  layoutStore$: { layout: { packWidth: { get: () => 128 } } },
  packStyle: jest.fn(),
  projectStore$: jest.requireActual<typeof import('@legendapp/state')>('@legendapp/state').observable({ glyphGroups: [] }),
  resetStyleStore: jest.fn(),
  serializeProject: () => ({ glyphImages: [] }),
  setInitializing: jest.fn(),
  setupAutoRunListeners: jest.fn()
}));
jest.mock('@bitmap-font/store/font-draft', () => ({
  readFontDraft: () => ({ size: 16, lineHeight: 20, sizeRange: [16, 16], composit: false, variationSettings: {}, dirty: false }),
  applyFontDraft: jest.fn()
}));
jest.mock('@bitmap-font/store/actions/packing-actions', () => ({ applyPackingBatch: jest.fn((apply: () => void) => apply()) }));
jest.mock('@bitmap-font/store/actions/glyph-actions', () => ({}));
jest.mock('@bitmap-font/store/actions/glyph-group-actions', () => ({}));
jest.mock('@bitmap-font/store/glyph-store', () => ({ glyphStore$: { imageGlyphs: { get: () => [] } } }));
jest.mock('@bitmap-font/store/project-store', () => ({ projectStore$: { glyphGroups: { get: () => [] } } }));
jest.mock('@bitmap-font/store/persistence', () => ({ deserializeProject: jest.fn(), initializeImageGlyphSources: jest.fn() }));

function expectEditorCloseBlocked(isSaving = false) {
  const dialog = screen.getByRole('dialog', { name: 'bitmapFont.editorTitle' });
  expect(screen.getByRole('button', { name: 'common.close' })).toBeDisabled();
  for (const id of ['cancel', 'applyAll', 'save']) {
    const button = screen.getByRole('button', { name: `common.${id}` });
    expect(button).toHaveAttribute('id', id);
    expect(button).toBeDisabled();
    if (isSaving) expect(within(button).queryByRole('progressbar')).toBeNull();
    else within(button).getByRole('progressbar');
  }
  fireEvent.keyDown(dialog, { key: 'Escape' });
  const backdrop = dialog.parentElement!;
  fireEvent.mouseDown(backdrop);
  fireEvent.click(backdrop);
  expect(dialog).toBeInTheDocument();
}

test('mounts the editor panels while font sources are pending and defers project controls', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const font: ProjectContent = { id: 4, name: 'UI font', parentId: 3, type: AssetType.Font, version: 0 };
  let resolveSource!: (source: ArrayBuffer) => void;
  const loadFontSource = jest.fn<() => Promise<ArrayBuffer>>(() => new Promise((resolve) => { resolveSource = resolve; }));
  Object.defineProperty(window, 'manticore', { configurable: true, value: { loadFontSource } });
  render(
    <ProjectStructureContext.Provider value={{
      childrenIdsByParentId: { 3: [4], 4: [] },
      contentById: { 3: item, 4: font },
      expandedItemIds: new Set(),
      isPasting: false,
      onAction: jest.fn<ProjectActionHandler>(),
      projectName: 'Project',
      projectPath: '/project',
      selection: [3],
      visibleProjectItems: []
    }}>
      <BitmapFontDetails item={item} />
    </ProjectStructureContext.Provider>
  );

  expect(loadFontSource).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  screen.getByText('0% · bitmapFont.readingFiles');
  expectEditorCloseBlocked();
  expect(screen.getByRole('status', { name: 'bitmapFont.editorLoading' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled();
  expect(screen.queryByTestId('editor-workspace')).not.toBeInTheDocument();

  const headers = ['bitmapFont.sections.fontConfig', 'bitmapFont.sections.styleConfig', 'bitmapFont.sections.imageGlyphs'].map((title) => screen.getByText(title));
  expect(within(screen.getByRole('status')).getAllByRole('progressbar', { hidden: true })).toHaveLength(2);
  expect(screen.queryByLabelText('bitmapFont.fontSize')).not.toBeInTheDocument();
  resolveSource(new Uint8Array([1, 2]).buffer);
  await screen.findByTestId('editor-workspace');
  expect(screen.queryByText(/bitmapFont.readingFiles/)).toBeNull();
  headers.forEach((header) => expect(header).toBeVisible());
  expect(screen.queryByRole('progressbar', { hidden: true })).not.toBeInTheDocument();
  expect(screen.getByLabelText('bitmapFont.fontSize')).toBeVisible();
  expect(addFont).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole('status', { name: 'bitmapFont.editorLoading' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  Object.defineProperty(window, 'manticore', { configurable: true, value: undefined });
});

test('opens the bitmap font editor from the preview and initializes once per opening', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const details = (font: ProjectContent) => (
    <ProjectStructureContext.Provider value={{
      childrenIdsByParentId: { 3: [] },
      contentById: { 3: font },
      expandedItemIds: new Set(),
      isPasting: false,
      onAction: jest.fn<ProjectActionHandler>(),
      projectName: 'Project',
      projectPath: '/project',
      selection: [3],
      visibleProjectItems: []
    }}>
      <BitmapFontDetails item={font} />
    </ProjectStructureContext.Provider>
  );

  const { rerender } = render(details(item));
  expect(initializeProject).not.toHaveBeenCalled();
  const preview = screen.getByRole('region', { name: 'details.bitmapFontPreview' });
  expect(preview).toHaveTextContent('details.bitmapFontPreviewUnavailable');
  expect(screen.getByRole('button', { name: 'common.edit' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'common.generate' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  expect(screen.getByRole('dialog', { name: 'bitmapFont.editorTitle' })).toBeInTheDocument();
  await screen.findByTestId('editor-workspace');
  expect(initializeProject).toHaveBeenCalledWith({ name: 'UI bitmap', deferPack: true });
  rerender(details({ ...item, version: 1 }));
  expect(initializeProject).toHaveBeenCalledTimes(1);
  const offset = screen.getByLabelText('bitmapFont.xOffset');
  expect(offset).toHaveValue(3);
  fireEvent.change(offset, { target: { value: '-5' } });
  expect(styleStore$.globalAdjustMetric.xOffset.get()).toBe(-5);
  expect(offset).toHaveValue(-5);
  act(() => {
    styleStore$.globalAdjustMetric.xOffset.set(3);
  });
  expect(offset).toHaveValue(3);
  const charsets = screen.getByRole('combobox', { name: 'bitmapFont.charsets' });
  fireEvent.change(charsets, { target: { value: ' Smiles ' } });
  fireEvent.keyDown(charsets, { key: 'Enter' });
  expect(addGlyphGroup).toHaveBeenCalledWith('Smiles');
  const size = screen.getByLabelText('bitmapFont.fontSize');
  const apply = screen.getByRole('button', { name: 'bitmapFont.applySectionChanges' });
  expect(size).toHaveValue(16);
  expect(apply).toBeDisabled();
  jest.mocked(WorkSpaceView).mockClear();
  fireEvent.change(size, { target: { value: '32' } });
  expect(WorkSpaceView).not.toHaveBeenCalled();
  expect(applyFontDraft).not.toHaveBeenCalled();
  fireEvent.click(apply);
  expect(applyFontDraft).toHaveBeenCalledWith(expect.objectContaining({ size: 32, sizeRange: [32, 32] }));
  expect(apply).toBeDisabled();
  fireEvent.change(screen.getByLabelText('bitmapFont.minSize'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('button', { name: 'common.applyAll' }));
  expect(applyFontDraft).toHaveBeenLastCalledWith(expect.objectContaining({ sizeRange: [12, 32] }));
  expect(apply).toBeDisabled();
  expect(applyPackingBatch).toHaveBeenCalledTimes(1);
  const save = screen.getByRole('button', { name: 'common.save' });
  const packing = glyphStore$.packing;
  for (const [flag, message] of [
    [packing.stylePending, '0% · bitmapFont.applyingChanges'],
    [packing.isRenderingGlyphs, '25% · bitmapFont.renderingGlyphs'],
    [packing.packScheduled, '75% · bitmapFont.buildingPreview'],
    [packing.isPacking, '75% · bitmapFont.buildingPreview']
  ] as const) {
    act(() => { flag.set(true); });
    screen.getByText(message);
    expect(size).toBeVisible();
    expect(size).toBeDisabled();
    expect(save).toBeDisabled();
    act(() => { flag.set(false); });
    expect(screen.queryByText(message)).toBeNull();
    expect(size).toBeEnabled();
    expect(save).toBeEnabled();
  }
  expect(screen.queryByTitle('UI bitmap')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  expect(screen.queryByRole('button', { name: 'common.edit' })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  expectEditorCloseBlocked();
  await screen.findByTestId('editor-workspace');
  expect(initializeProject).toHaveBeenCalledTimes(2);
});

test('passes child fonts and saved settings to the editor and saves updates', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const font: ProjectContent = { id: 4, name: 'UI font', parentId: 3, type: AssetType.Font, version: 0 };
  const source = new Uint8Array([1, 2]).buffer;
  const saved = new Uint8Array([3, 4]).buffer;
  const loadFontSource = jest.fn<(projectPath: string, id: number) => Promise<ArrayBuffer>>(async () => source);
  const loadBitmapFontData = jest.fn<(projectPath: string, id: number) => Promise<ArrayBuffer>>(async () => saved);
  const loadBitmapFontStatus = jest.fn<(projectPath: string, id: number) => Promise<{ hasProject: boolean; projectVersion: number; generatedVersion: number | null }>>(async () => ({ hasProject: true, projectVersion: 2, generatedVersion: 1 }));
  const saveBitmapFontData = jest.fn<(projectPath: string, id: number, data: Uint8Array, images?: unknown[]) => Promise<void>>(async () => undefined);
  Object.defineProperty(window, 'manticore', { configurable: true, value: { loadFontSource, loadBitmapFontData, loadBitmapFontStatus, saveBitmapFontData } });
  render(
    <ProjectStructureContext.Provider value={{
      childrenIdsByParentId: { 3: [4], 4: [] },
      contentById: { 3: item, 4: font },
      expandedItemIds: new Set(),
      isPasting: false,
      onAction: jest.fn<ProjectActionHandler>(),
      projectName: 'Project',
      projectPath: '/project',
      selection: [3],
      visibleProjectItems: []
    }}>
      <BitmapFontDetails item={item} />
    </ProjectStructureContext.Provider>
  );

  await waitFor(() => expect(screen.getByRole('button', { name: 'common.generate' })).toBeEnabled());
  expect(screen.getByText('details.bitmapFontOutdated')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  await screen.findByTestId('editor-workspace');
  expect(addFont).toHaveBeenCalledTimes(1);
  expect(engine().project.open).toHaveBeenCalledWith(saved);
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(cleanupListeners).toHaveBeenCalledTimes(1);
  expect(jest.mocked(mountEngine).mock.results[0].value).toHaveBeenCalledTimes(1);
  expect(saveBitmapFontData).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  await screen.findByTestId('editor-workspace');
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(saveBitmapFontData).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  await screen.findByTestId('editor-workspace');
  await waitFor(() => expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(saveBitmapFontData).toHaveBeenCalledWith('/project', 3, new Uint8Array([5, 6]), []));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'common.generate' })).toBeEnabled();
  expect(loadFontSource).toHaveBeenCalledWith('/project', 4);
  expect(loadBitmapFontData).toHaveBeenCalledWith('/project', 3);
  Object.defineProperty(window, 'manticore', { configurable: true, value: undefined });
});

test('enables Generate only after the first project save', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const loadBitmapFontData = jest.fn<(projectPath: string, id: number) => Promise<ArrayBuffer | null>>(async () => null);
  let hasProject = false;
  const loadBitmapFontStatus = jest.fn<(projectPath: string, id: number) => Promise<{ hasProject: boolean; projectVersion: number; generatedVersion: number | null }>>(async () => ({ hasProject, projectVersion: hasProject ? 1 : 0, generatedVersion: null }));
  const saveBitmapFontData = jest.fn<(projectPath: string, id: number, data: Uint8Array, images?: unknown[]) => Promise<void>>(async () => { hasProject = true; });
  Object.defineProperty(window, 'manticore', { configurable: true, value: { loadBitmapFontData, loadBitmapFontStatus, saveBitmapFontData } });
  render(
    <ProjectStructureContext.Provider value={{
      childrenIdsByParentId: { 3: [] },
      contentById: { 3: item },
      expandedItemIds: new Set(),
      isPasting: false,
      onAction: jest.fn<ProjectActionHandler>(),
      projectName: 'Project',
      projectPath: '/project',
      selection: [3],
      visibleProjectItems: []
    }}>
      <BitmapFontDetails item={item} />
    </ProjectStructureContext.Provider>
  );

  await waitFor(() => expect(loadBitmapFontStatus).toHaveBeenCalledWith('/project', 3));
  expect(screen.getByRole('button', { name: 'common.generate' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'common.generate' })).toBeEnabled();
  Object.defineProperty(window, 'manticore', { configurable: true, value: undefined });
});

test('generates saved bitmap font files and clears the outdated warning', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const loadBitmapFontData = jest.fn(async () => new Uint8Array([3]).buffer);
  const loadBitmapFontStatus = jest.fn(async () => ({ hasProject: true, projectVersion: 2, generatedVersion: 1 }));
  const saveBitmapFontGeneration = jest.fn<(_path: string, _id: number, _version: number, _files: Array<{ name: string; data: Uint8Array }>, _jobs: unknown[], _progress: unknown) => Promise<{ hasProject: boolean; projectVersion: number; generatedVersion: number }>>(async () => ({ hasProject: true, projectVersion: 2, generatedVersion: 2 }));
  Object.defineProperty(window, 'manticore', { configurable: true, value: { loadBitmapFontData, loadBitmapFontStatus, saveBitmapFontGeneration } });
  render(
    <ProjectStructureContext.Provider value={{
      childrenIdsByParentId: { 3: [] }, contentById: { 3: item }, expandedItemIds: new Set(),
      isPasting: false, onAction: jest.fn<ProjectActionHandler>(), projectName: 'Project',
      projectPath: '/project', selection: [3], visibleProjectItems: []
    }}>
      <StrictMode><BitmapFontDetails item={item} /></StrictMode>
    </ProjectStructureContext.Provider>
  );
  await waitFor(() => expect(screen.getByRole('button', { name: 'common.generate' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'common.generate' }));
  const dialog = screen.getByRole('dialog', { name: 'bitmapFont.generateTitle' });
  const backdrop = dialog.parentElement!;
  fireEvent.mouseDown(backdrop);
  fireEvent.click(backdrop);
  expect(screen.getByRole('button', { name: 'common.close' })).toBeDisabled();
  expect(screen.queryByTestId('editor-workspace')).not.toBeInTheDocument();
  await waitFor(() => expect(saveBitmapFontGeneration).toHaveBeenCalledWith('/project', 3, 2, [{ name: 'font.mbf', data: new Uint8Array([1]) }], [], expect.any(Function)));
  expect(loadBitmapFontData).toHaveBeenCalledTimes(1);
  expect(saveBitmapFontGeneration).toHaveBeenCalledTimes(1);
  expect(dialog).toHaveTextContent('Generation complete');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(dialog).toBeInTheDocument();
  expect(screen.queryByText('details.bitmapFontOutdated')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: 'common.generate' }));
  expect(screen.getByRole('button', { name: 'common.close' })).toBeDisabled();
  await screen.findByText('Generation complete');
  expect(screen.getByRole('button', { name: 'common.close' })).toBeEnabled();
  expect(loadBitmapFontData).toHaveBeenCalledTimes(2);
  expect(saveBitmapFontGeneration).toHaveBeenCalledTimes(2);
});

test('a generation failure does not prevent editing with the available fonts', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const font: ProjectContent = { id: 4, name: 'Missing font', parentId: 3, type: AssetType.Font, version: 0 };
  const api = {
    loadBitmapFontData: async () => new Uint8Array([3]).buffer,
    loadBitmapFontStatus: async () => ({ hasProject: true, projectVersion: 2, generatedVersion: null }),
    loadFontSource: async () => {
      throw new Error('Missing source');
    },
    saveBitmapFontGeneration: jest.fn()
  };
  Object.defineProperty(window, 'manticore', { configurable: true, value: api });
  try {
    render(
      <ProjectStructureContext.Provider
        value={{
          childrenIdsByParentId: { 3: [4], 4: [] },
          contentById: { 3: item, 4: font },
          expandedItemIds: new Set(),
          isPasting: false,
          onAction: jest.fn<ProjectActionHandler>(),
          projectName: 'Project',
          projectPath: '/project',
          selection: [3],
          visibleProjectItems: []
        }}
      >
        <BitmapFontDetails item={item} />
      </ProjectStructureContext.Provider>
    );

    const generate = screen.getByRole('button', { name: 'common.generate' });
    await waitFor(() => expect(generate).toBeEnabled());
    fireEvent.click(generate);
    await screen.findByText('Could not load the saved bitmap font and all its font sources.');
    expect(api.saveBitmapFontGeneration).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
    await screen.findByTestId('editor-workspace');
    expect(addFont).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  } finally {
    Object.defineProperty(window, 'manticore', { configurable: true, value: undefined });
  }
});

test('releases the close guard after load and save failures and allows a save retry', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const loadBitmapFontData = jest.fn<() => Promise<ArrayBuffer | null>>()
    .mockRejectedValueOnce(new Error('Load failed'))
    .mockResolvedValue(null);
  let rejectSave!: (error: Error) => void;
  const saveBitmapFontData = jest.fn<() => Promise<void>>()
    .mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject; }))
    .mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(window, 'manticore');
  Object.defineProperty(window, 'manticore', { configurable: true, value: { loadBitmapFontData, saveBitmapFontData } });
  try {
    render(
      <ProjectStructureContext.Provider value={{
        childrenIdsByParentId: { 3: [] }, contentById: { 3: item }, expandedItemIds: new Set(),
        isPasting: false, onAction: jest.fn<ProjectActionHandler>(), projectName: 'Project',
        projectPath: '/project', selection: [3], visibleProjectItems: []
      }}>
        <BitmapFontDetails item={item} />
      </ProjectStructureContext.Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
    const headers = ['bitmapFont.sections.fontConfig', 'bitmapFont.sections.styleConfig', 'bitmapFont.sections.imageGlyphs'].map((title) => screen.getByText(title));
    const spinners = within(screen.getByRole('status')).getAllByRole('progressbar', { hidden: true });
    await screen.findByText('Load failed');
    headers.forEach((header) => expect(header).toBeVisible());
    spinners.forEach((spinner) => expect(spinner).toBeInTheDocument());
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByTestId('editor-workspace')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('bitmapFont.fontSize')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.close' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'common.applyAll' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
    const workspace = await screen.findByTestId('editor-workspace');
    const settings = screen.getByLabelText('bitmapFont.fontSize');
    fireEvent.change(settings, { target: { value: '24' } });
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    expectEditorCloseBlocked(true);
    screen.getByRole('status', { name: 'bitmapFont.editorLoading' });
    expect(workspace).toBeVisible();
    expect(within(workspace).getAllByRole('progressbar')).toHaveLength(2);
    expect(workspace.closest('fieldset')).toHaveAttribute('inert');
    expect(settings).toBeVisible();
    expect(settings).toBeDisabled();
    await waitFor(() => expect(saveBitmapFontData).toHaveBeenCalledTimes(1));
    await screen.findByText('50% · bitmapFont.writingFiles');
    rejectSave(new Error('Save failed'));
    await screen.findByText('Save failed');
    expect(screen.queryByText(/bitmapFont.writingFiles/)).toBeNull();
    expect(workspace).toBeVisible();
    expect(settings).toBeVisible();
    expect(settings).toBeEnabled();
    expect(settings).toHaveValue(24);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'common.cancel' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'common.close' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(loadBitmapFontData).toHaveBeenCalledTimes(2);
    expect(saveBitmapFontData).toHaveBeenCalledTimes(2);
  } finally {
    if (original) Object.defineProperty(window, 'manticore', original);
    else Reflect.deleteProperty(window, 'manticore');
  }
});
