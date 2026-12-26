import { expect, jest, test } from '@jest/globals';
import type { ProjectFontDetails } from '@manticore/project';
import type { ProjectContent } from '@manticore/project/types';
import { render, screen, waitFor } from '@testing-library/react';

import { AssetType, type ProjectActionHandler } from '../../../../../../../types';
import { ProjectStructureContext } from '../../../../project-structure-context';

import FontDetails from '../font-details/font-details';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

test('shows a saved font preview and supported Unicode blocks', async () => {
  const item: ProjectContent = { id: 3, name: 'Sample font', parentId: 2, type: AssetType.Font, version: 0 };
  const loadFontDetails = jest.fn<(projectPath: string, id: number) => Promise<ProjectFontDetails>>().mockResolvedValue({
    info: {
      version: 1,
      familyName: 'Sample',
      subfamilyName: 'Regular',
      postscriptName: 'Sample-Regular',
      glyphCount: 120,
      codePointRanges: [[0x20, 0x7e], [0x10280, 0x10282]],
      unicodeBlocks: [
        { name: 'Basic Latin', glyphCount: 95 },
        { name: 'Lycian', glyphCount: 3 },
        { name: 'Cyrillic', glyphCount: 0 }
      ]
    },
    preview: new ArrayBuffer(8)
  });
  const createObjectURL = jest.fn<(blob: Blob) => string>().mockReturnValue('blob:font-preview');
  const revokeObjectURL = jest.fn<(url: string) => void>();
  Object.defineProperty(window, 'manticore', { configurable: true, value: { loadFontDetails } });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });

  const { unmount } = render(
    <ProjectStructureContext.Provider value={{
      childrenIdsByParentId: {}, contentById: { 3: item }, expandedItemIds: new Set(), isPasting: false,
      onAction: jest.fn<ProjectActionHandler>(), projectName: 'Project', projectPath: '/project',
      selection: [3], visibleProjectItems: []
    }}>
      <FontDetails item={item} />
    </ProjectStructureContext.Provider>
  );

  await waitFor(() => expect(screen.getByRole('img', { name: 'Sample font' })).toHaveAttribute('src', 'blob:font-preview'));
  expect(screen.getByLabelText('details.fontPreview')).toHaveStyle({ height: '132px', width: '100%' });
  expect(screen.getByLabelText('details.fontPreview')).toHaveStyle({ backgroundSize: '32px 32px' });
  expect(screen.getByRole('img', { name: 'Sample font' })).toHaveStyle({ height: '128px', width: '128px' });
  expect(loadFontDetails).toHaveBeenCalledWith('/project', 3);
  expect(screen.getByText('details.fontCharacters').nextElementSibling).toHaveTextContent('98');
  expect(screen.getByText('Basic Latin').nextElementSibling).toHaveTextContent('95');
  expect(screen.getByText('Lycian').nextElementSibling).toHaveTextContent('3');
  expect(screen.queryByText('Cyrillic')).not.toBeInTheDocument();
  unmount();
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:font-preview');
});
