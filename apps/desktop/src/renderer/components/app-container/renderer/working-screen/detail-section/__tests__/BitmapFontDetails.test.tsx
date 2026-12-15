import { expect, jest, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';
import { render, screen } from '@testing-library/react';

import { AssetType, type ProjectActionHandler } from '../../../../../../../types';
import { ProjectStructureContext } from '../../../../ProjectStructureContext';

import BitmapFontDetails from '../BitmapFontDetails/BitmapFontDetails';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

test('shows a bitmap font preview panel with an edit button', () => {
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
});
