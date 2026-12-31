import { expect, jest, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';
import { render, screen } from '@testing-library/react';

import { AssetType } from '../../../../../../../../../../types';

import AnimationPreview from '../animation-preview';
import { getInputValues } from '../helpers';

jest.mock('../../helpers', () => ({
  loadPreviewUrl: async (project: string, id: number) => `${project}/${id}.png`
}));

test('starts at the selected frame and clears its image when the sprite disappears', async () => {
  const contentById: Record<number, ProjectContent> = {
    7: { data: null, id: 7, name: 'Idle', parentId: 2, type: AssetType.Image, version: 0 },
    8: { data: null, id: 8, name: 'Run', parentId: 2, type: AssetType.Image, version: 0 }
  };
  const props = {
    contentById,
    frames: [
      { id: 1, offsetX: 0, offsetY: 0, spriteId: 7 },
      { id: 2, offsetX: 0, offsetY: 0, spriteId: 8 }
    ],
    inputValues: { ...getInputValues(), height: 32, width: 32 },
    playing: false,
    projectPath: '/project',
    selectedFrameIndex: 1
  };
  const { rerender } = render(<AnimationPreview {...props} />);
  expect(await screen.findByRole('img', { name: 'Run' })).toHaveAttribute('src', '/project/8.png');

  rerender(<AnimationPreview {...props} contentById={{}} />);
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});
