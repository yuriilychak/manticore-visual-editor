import { afterEach, expect, jest, test } from '@jest/globals';

import { AssetType } from '../../../../../types';

import { ContentAction } from '../../common';

import { FontStrategy } from '../font-strategy';

afterEach(() => {
  delete window.manticore;
});

test('deletes font assets through the project API and completes the modal action', async () => {
  const deleteProjectContent = jest
    .fn<(projectPath: string, ids: number[]) => Promise<number[]>>()
    .mockResolvedValue([7]);
  window.manticore = { deleteProjectContent } as unknown as typeof window.manticore;

  const strategy = new FontStrategy();
  expect(strategy.contentType).toBe(AssetType.Font);
  const result = await strategy.handle(new ContentAction(7, 'delete', [7]), '/tmp/project');

  expect(deleteProjectContent).toHaveBeenCalledWith('/tmp/project', [7]);
  expect(result?.getResult()).toEqual({ type: 'delete-completed', payload: { deletedIds: [7] } });
});
