import { expect, jest, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';

import { AssetType, type ProjectActionHandler } from '../../../../../../../types';
import { ProjectStructureContext } from '../../../../project-structure-context';

import BitmapFontDetails from '../bitmap-font-details/bitmap-font-details';

jest.mock('src/file/export/generate-saved-font', () => ({
  generateSavedFont: async () => ({ files: [{ name: 'font.mbf', data: new Uint8Array([1]) }], jobs: [] })
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../bitmap-font-details/editor/app/app', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const MockBitmapFontApp = React.forwardRef(({ embeddedProject, isLoading, loadingLabel, onReady, onSave }: {
    embeddedProject: { name: string; fonts: unknown[]; data: ArrayBuffer | null } | null;
    isLoading: boolean;
    loadingLabel: string;
    onReady: () => void;
    onSave: (data: Uint8Array) => Promise<void>;
  }, ref) => {
    React.useImperativeHandle(ref, () => ({
      save: () => onSave(new Uint8Array([5, 6]))
    }));
    React.useEffect(() => { if (embeddedProject) onReady(); }, [embeddedProject, onReady]);
    if (isLoading) return <div aria-label={loadingLabel} role="status" />;
    return <div data-byte-length={embeddedProject?.data?.byteLength ?? 0} data-font-count={embeddedProject?.fonts.length} data-name={embeddedProject?.name} data-testid="bitmap-font-app" />;
  });
  MockBitmapFontApp.displayName = 'MockBitmapFontApp';
  return {
    __esModule: true,
    default: MockBitmapFontApp
  };
});

test('shows an editor loading layout while font sources are pending', async () => {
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

  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  expect(screen.getByRole('status', { name: 'bitmapFont.editorLoading' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'common.save' })).toBeDisabled();
  expect(screen.queryByTestId('bitmap-font-app')).not.toBeInTheDocument();

  resolveSource(new Uint8Array([1, 2]).buffer);
  await waitFor(() => expect(screen.getByTestId('bitmap-font-app')).toHaveAttribute('data-font-count', '1'));
  await waitFor(() => expect(screen.queryByRole('status', { name: 'bitmapFont.editorLoading' })).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled();
  Object.defineProperty(window, 'manticore', { configurable: true, value: undefined });
});

test('shows a bitmap font preview panel with an edit button', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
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

  const preview = screen.getByRole('region', { name: 'details.bitmapFontPreview' });
  expect(preview).toHaveTextContent('details.bitmapFontPreviewUnavailable');
  expect(screen.getByRole('button', { name: 'common.edit' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'common.generate' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  expect(screen.getByRole('dialog', { name: 'bitmapFont.editorTitle' })).toBeInTheDocument();
  expect(await screen.findByTestId('bitmap-font-app')).toHaveAttribute('data-name', 'UI bitmap');
  expect(screen.queryByTitle('UI bitmap')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});

test('passes child fonts and saved settings to the editor and saves updates', async () => {
  const item: ProjectContent = { id: 3, name: 'UI bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 };
  const font: ProjectContent = { id: 4, name: 'UI font', parentId: 3, type: AssetType.Font, version: 0 };
  const source = new Uint8Array([1, 2]).buffer;
  const saved = new Uint8Array([3, 4]).buffer;
  const loadFontSource = jest.fn<(projectPath: string, id: number) => Promise<ArrayBuffer>>(async () => source);
  const loadBitmapFontData = jest.fn<(projectPath: string, id: number) => Promise<ArrayBuffer>>(async () => saved);
  const loadBitmapFontStatus = jest.fn<(projectPath: string, id: number) => Promise<{ hasProject: boolean; projectVersion: number; generatedVersion: number | null }>>(async () => ({ hasProject: true, projectVersion: 2, generatedVersion: 1 }));
  const saveBitmapFontData = jest.fn<(projectPath: string, id: number, data: Uint8Array) => Promise<void>>(async () => undefined);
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
  await waitFor(() => expect(screen.getByTestId('bitmap-font-app')).toHaveAttribute('data-font-count', '1'));
  expect(screen.getByTestId('bitmap-font-app')).toHaveAttribute('data-byte-length', '2');
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(saveBitmapFontData).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  await screen.findByTestId('bitmap-font-app');
  fireEvent.click(screen.getByRole('button', { name: 'common.cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(saveBitmapFontData).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
  await screen.findByTestId('bitmap-font-app');
  await waitFor(() => expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'common.save' }));
  await waitFor(() => expect(saveBitmapFontData).toHaveBeenCalledWith('/project', 3, new Uint8Array([5, 6])));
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
  const saveBitmapFontData = jest.fn<(projectPath: string, id: number, data: Uint8Array) => Promise<void>>(async () => { hasProject = true; });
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
  expect(screen.queryByTestId('bitmap-font-app')).not.toBeInTheDocument();
  await waitFor(() => expect(saveBitmapFontGeneration).toHaveBeenCalledWith('/project', 3, 2, [{ name: 'font.mbf', data: new Uint8Array([1]) }], [], expect.any(Function)));
  expect(loadBitmapFontData).toHaveBeenCalledTimes(1);
  expect(saveBitmapFontGeneration).toHaveBeenCalledTimes(1);
  expect(dialog).toHaveTextContent('Generation complete');
  fireEvent.keyDown(dialog, { key: 'Escape' });
  expect(dialog).toBeInTheDocument();
  expect(screen.queryByText('details.bitmapFontOutdated')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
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

    fireEvent.click(screen.getByRole('button', { name: 'common.edit' }));
    expect(await screen.findByTestId('bitmap-font-app')).toHaveAttribute('data-font-count', '0');
    expect(screen.getByRole('button', { name: 'common.save' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  } finally {
    Object.defineProperty(window, 'manticore', { configurable: true, value: undefined });
  }
});
