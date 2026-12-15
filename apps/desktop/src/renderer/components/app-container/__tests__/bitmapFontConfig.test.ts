import { expect, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';

import { AssetType } from '../../../../types';

import { getProjectItemConfig, PROJECT_ITEM_CONFIG } from '../constants';
import { canMoveSelection } from '../helpers';

test('offers bitmap font creation only in bundles and their folders', () => {
  const items: ProjectContent[] = [
    { id: 1, name: '', parentId: 0, type: AssetType.Folder, version: 0 },
    { id: 2, name: 'Bundle', parentId: 1, type: AssetType.Bundle, version: 0 },
    { id: 3, name: 'Bundle folder', parentId: 2, type: AssetType.Folder, version: 0 },
    { id: 4, name: 'Project folder', parentId: 1, type: AssetType.Folder, version: 0 },
    { id: 5, name: 'Atlas', parentId: 2, type: AssetType.TextureAtlas, version: 0 },
    { id: 6, name: 'Atlas folder', parentId: 5, type: AssetType.Folder, version: 0 },
    { id: 7, name: 'Bitmap', parentId: 2, type: AssetType.BitmapFont, version: 0 },
    { id: 8, name: 'Font', parentId: 2, type: AssetType.Font, version: 0 },
    { id: 9, name: 'Image', parentId: 2, type: AssetType.Image, version: 0 }
  ];
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  const hasCreateAction = (id: number) => getProjectItemConfig(byId[id], byId).actions?.some(({ action }) => action === 'add-bitmap-font');

  expect(PROJECT_ITEM_CONFIG[AssetType.Bundle].actions?.some(({ action }) => action === 'add-bitmap-font')).toBe(true);
  expect(hasCreateAction(3)).toBe(true);
  expect(hasCreateAction(4)).toBe(false);
  expect(hasCreateAction(6)).toBe(false);
  expect(Object.values(PROJECT_ITEM_CONFIG[AssetType.BitmapFont].dropTargets ?? {})).toEqual([AssetType.Font]);
  const state = { childrenIdsByParentId: Object.fromEntries(items.map(({ id }) => [id, []])), contentById: byId };
  expect(canMoveSelection(state, [8], 7)).toBe(true);
  expect(canMoveSelection(state, [9], 7)).toBe(false);
  expect(canMoveSelection(state, [8], 5)).toBe(false);
});
