import { afterEach, expect, jest, test } from '@jest/globals';
import type { ProjectContent } from '@manticore/project/types';
import { render, screen } from '@testing-library/react';

import { AssetType } from '../../../../../../../../../types';

import AtlasImagesSection from '../atlas-images-section';
import SelectedSpritesSection from '../selected-sprites-section';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(() => {
  jest.restoreAllMocks();
});

test('mounts only a window of available images and selected frames', () => {
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(360);
  jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(272);
  const images: ProjectContent[] = Array.from({ length: 1000 }, (_, index) => ({
    id: index + 3,
    parentId: 2,
    data: null,
    version: 0,
    type: AssetType.Image,
    name: 'Image ' + index
  }));
  const noop = jest.fn<() => void>();
  render(
    <>
      <AtlasImagesSection
        images={images}
        checkedIds={new Set([3])}
        projectPath="/demo"
        onCheckedChange={noop}
        onSearchChange={noop}
        search=""
      />
      <SelectedSpritesSection
        contentById={Object.fromEntries(images.map((image) => [image.id, image]))}
        projectPath="/demo"
        spriteIds={images.map((image) => image.id)}
        selectedIds={new Set([3])}
        onDragStart={noop}
        onDrop={noop}
        onRemove={noop}
        onSelect={noop}
      />
    </>
  );
  expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
  expect(screen.getAllByRole('option')[0]).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByRole('checkbox').length).toBeLessThan(25);
  expect(screen.getAllByRole('option').length).toBeLessThan(25);
});
