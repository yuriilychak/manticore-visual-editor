import { afterEach, expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

import { AssetType, type ProjectActionHandler } from '../../../../../../types';
import type { ImportAssets } from '../../../common/import-assets';

import ImportAssetsDialog from '../import-assets-dialog';

jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('image-polygonizer', () => ({
  ImagePolygonizer: class {
    cancel() {}
  }
}));

const originalApi = window.manticore;

afterEach(() => {
  window.manticore = originalApi;
  jest.restoreAllMocks();
});

test('requires valid names for all images and fonts, including filtered rows, and preserves source paths', async () => {
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(360);
  jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800);
  const longName = 'a'.repeat(33);
  const paths = ['/files/猫.png', `/files/${longName}.ttf`];
  window.manticore = { selectImportFiles: async () => paths } as Window['manticore'];
  const onAction = jest.fn<ProjectActionHandler>();
  render(
    <ImportAssetsDialog
      bundleId={2}
      bundles={[{ id: 2, name: 'Bundle', type: AssetType.Bundle, parentId: 1, version: 0 }]}
      errors={[]}
      isOpen
      onAction={onAction}
      type="import-asset"
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'importAssets.addFiles' }));
  const image = await screen.findByDisplayValue('猫');
  const submit = screen.getByRole('button', { name: 'common.import' });
  expect(submit).toBeDisabled();
  const warnings = screen.getAllByLabelText('importAssets.invalidName');
  expect(warnings).toHaveLength(2);
  fireEvent.mouseOver(warnings[0]);
  expect(await screen.findByRole('tooltip')).toHaveTextContent('importAssets.invalidName');
  fireEvent.change(image, { target: { value: 'Hero' } });
  const search = screen.getByPlaceholderText('importAssets.search');
  fireEvent.change(search, { target: { value: '.png' } });
  expect(screen.queryByDisplayValue(longName)).toBeNull();
  expect(submit).toBeDisabled();
  fireEvent.change(search, { target: { value: '' } });
  const font = screen.getByDisplayValue(longName);
  fireEvent.change(font, { target: { value: '' } });
  expect(submit).toBeDisabled();
  fireEvent.change(font, { target: { value: 'A'.repeat(32) } });
  expect(submit).toBeEnabled();
  fireEvent.click(submit);
  const payload = onAction.mock.calls[0][3] as ImportAssets;
  expect(payload.assets).toEqual([
    { filePath: paths[0], name: 'Hero' },
    { filePath: paths[1], name: 'A'.repeat(32) }
  ]);
});
