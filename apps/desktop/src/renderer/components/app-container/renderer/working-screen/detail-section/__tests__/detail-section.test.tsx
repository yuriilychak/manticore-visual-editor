import { afterEach, describe, expect, jest, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';
import { fireEvent, render, screen } from '@testing-library/react';

import { AssetType, type ProjectActionHandler } from '../../../../../../../types';
import { ProjectStructureContext } from '../../../../project-structure-context';

import DetailSection from '../detail-section';
import { getSelectedImageIds } from '../helpers';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../bitmap-font-details/edit-bitmap-font-dialog/edit-content', () => ({ EditContent: () => null }));
jest.mock('../image-details', () => ({ ImageDetails: ({ item }: { item: ProjectContent }) => <canvas aria-label="details.imagePreview" data-image-id={item.id} /> }));
jest.mock('../image-details/multiple-image-details', () => ({ __esModule: true, default: ({ imageIds }: { imageIds: readonly number[] }) => <output aria-label="multiple-image-details">{imageIds.join(',')}</output> }));
jest.mock('../atlas-preview', () => ({ AtlasPreview: ({ atlasIds }: { atlasIds: readonly number[] }) => <output aria-label="details.atlasPreview">{atlasIds.join(',')}</output> }));

afterEach(() => {
  Object.defineProperty(window, 'manticore', { configurable: true, value: undefined });
});

const content: ProjectContent[] = [
  { id: 2, name: 'Assets', parentId: 0, type: AssetType.ProjectFolder, version: 0 },
  { id: 3, name: 'Game bundle', parentId: 2, type: AssetType.Bundle, version: 0 },
  { id: 4, name: 'Sprites', parentId: 3, type: AssetType.BundleFolder, version: 0 },
  { id: 5, name: 'Hero', parentId: 4, type: AssetType.Image, version: 0 },
  { id: 6, name: 'Atlas', parentId: 4, type: AssetType.TextureAtlas, version: 0 },
  { id: 7, name: 'Enemy', parentId: 6, type: AssetType.Image, version: 0 },
  { id: 8, name: 'UI font', parentId: 3, type: AssetType.Font, version: 0 },
  { id: 9, name: 'Loose image', parentId: 2, type: AssetType.Image, version: 0 },
  { id: 10, name: 'Empty folder', parentId: 0, type: AssetType.ProjectFolder, version: 0 },
  { id: 11, name: 'Images only', parentId: 0, type: AssetType.ProjectFolder, version: 0 },
  { id: 12, name: 'Logo', parentId: 11, type: AssetType.Image, version: 0 },
  { id: 14, name: 'Background', parentId: 11, type: AssetType.Image, version: 0 },
  { id: 13, name: 'Empty bundle', parentId: 2, type: AssetType.Bundle, version: 0 },
  { id: 15, name: 'Effects', parentId: 0, type: AssetType.TextureAtlas, version: 0 }
];
const contentById = Object.fromEntries(content.map((item) => [item.id, item]));
const childrenIdsByParentId: Record<number, number[]> = Object.fromEntries(content.map((item) => [item.id, []]));
for (const item of content) (childrenIdsByParentId[item.parentId] ??= []).push(item.id);

const renderDetailSection = (selection: number[]) => render(
  <ProjectStructureContext.Provider value={{
    childrenIdsByParentId,
    contentById,
    expandedItemIds: new Set(),
    isPasting: false,
    onAction: jest.fn<ProjectActionHandler>(),
    projectName: 'Test project',
    projectPath: '/test',
    selection,
    visibleProjectItems: []
  }}>
    <DetailSection />
  </ProjectStructureContext.Provider>
);

describe('DetailSection', () => {
  test('opens an existing asset folder from the selected item ID', async () => {
    const hasAssetFolder = jest.fn<(projectPath: string, id: number) => Promise<boolean>>().mockResolvedValue(true);
    const openAssetFolder = jest.fn<(projectPath: string, id: number) => Promise<void>>().mockResolvedValue();
    Object.defineProperty(window, 'manticore', { configurable: true, value: { hasAssetFolder, openAssetFolder } });

    renderDetailSection([5]);
    fireEvent.click(await screen.findByRole('button', { name: 'details.openAssetFolder' }));
    expect(hasAssetFolder).toHaveBeenCalledWith('/test', 5);
    expect(openAssetFolder).toHaveBeenCalledWith('/test', 5);
  });

  test('keeps the ID as text when the selected item has no asset folder', () => {
    renderDetailSection([3]);
    expect(screen.getByText('#3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'details.openAssetFolder' })).not.toBeInTheDocument();
  });

  test('shows a folder name, type icon, and counts from nested content', () => {
    renderDetailSection([2]);

    const heading = screen.getByRole('heading', { name: 'Assets' });
    expect(heading.parentElement?.querySelector('svg')).toBeInTheDocument();
    expect(screen.getByText('details.images').parentElement?.parentElement).toHaveTextContent('3');
    expect(screen.getByText('details.textureAtlases').parentElement?.parentElement).toHaveTextContent('1');
    expect(screen.getByText('details.fonts').parentElement?.parentElement).toHaveTextContent('1');
  });

  test('shows counts for a bundle without including sibling files', () => {
    renderDetailSection([3]);

    const heading = screen.getByRole('heading', { name: 'Game bundle' });
    expect(heading.parentElement?.querySelector('svg')).toBeInTheDocument();
    expect(screen.getByText('details.images').parentElement?.parentElement).toHaveTextContent('2');
    expect(screen.getByText('details.textureAtlases').parentElement?.parentElement).toHaveTextContent('1');
    expect(screen.getByText('details.fonts').parentElement?.parentElement).toHaveTextContent('1');
  });

  test('shows a selected file name and icon without folder counts', () => {
    renderDetailSection([5]);

    const heading = screen.getByRole('heading', { name: 'Hero' });
    expect(heading.parentElement?.querySelector('svg')).toBeInTheDocument();
    expect(screen.getByLabelText('details.imagePreview')).toHaveAttribute('data-image-id', '5');
    expect(screen.queryByText('details.filesByType')).not.toBeInTheDocument();
  });

  test('shows the atlas preview for one or more selected atlases', () => {
    const { rerender } = renderDetailSection([6]);
    expect(screen.getByLabelText('details.atlasPreview')).toHaveTextContent('6');

    rerender(
      <ProjectStructureContext.Provider value={{ childrenIdsByParentId, contentById, expandedItemIds: new Set(), isPasting: false, onAction: jest.fn<ProjectActionHandler>(), projectName: 'Test project', projectPath: '/test', selection: [6, 15], visibleProjectItems: [] }}>
        <DetailSection />
      </ProjectStructureContext.Provider>
    );
    expect(screen.getByLabelText('details.atlasPreview')).toHaveTextContent('6,15');
  });

  test('hides zero counts for an empty folder', () => {
    renderDetailSection([10]);

    expect(screen.getByRole('heading', { name: 'Empty folder' })).toBeInTheDocument();
    expect(screen.getByText('details.folderEmpty')).toBeInTheDocument();
    expect(screen.queryByText('details.filesByType')).not.toBeInTheDocument();
    expect(screen.queryByText('details.images')).not.toBeInTheDocument();
  });

  test('shows the bundle empty message when a bundle has no items', () => {
    renderDetailSection([13]);

    expect(screen.getByRole('heading', { name: 'Empty bundle' })).toBeInTheDocument();
    expect(screen.getByText('details.bundleEmpty')).toBeInTheDocument();
    expect(screen.queryByText('details.filesByType')).not.toBeInTheDocument();
  });

  test('shows only file types with nonzero counts', () => {
    renderDetailSection([11]);

    expect(screen.getByText('details.images').parentElement?.parentElement).toHaveTextContent('2');
    expect(screen.queryByText('details.textureAtlases')).not.toBeInTheDocument();
    expect(screen.queryByText('details.fonts')).not.toBeInTheDocument();
  });

  test('shows bulk image details for image-only selections, including their selected container', () => {
    renderDetailSection([11, 12, 14]);

    expect(screen.getByLabelText('multiple-image-details')).toHaveTextContent('12,14');
    expect(screen.queryByLabelText('details.imagePreview')).not.toBeInTheDocument();
  });

  test('does not show bulk image details for selections with non-image leaves', () => {
    renderDetailSection([3, 4, 5, 6, 7, 8]);

    expect(screen.queryByLabelText('multiple-image-details')).not.toBeInTheDocument();
  });

  test('requires all descendants of a selected image-only container to be selected', () => {
    expect(getSelectedImageIds(childrenIdsByParentId, contentById, [11])).toEqual([]);
    expect(getSelectedImageIds(childrenIdsByParentId, contentById, [11, 12, 14])).toEqual([12, 14]);
  });
});
