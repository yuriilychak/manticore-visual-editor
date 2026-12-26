import { expect, test } from '@jest/globals';

import { AssetType } from '../../../../../types';

import { FontStrategy } from '../font-strategy';
import { BitmapFontStrategy } from '../bitmap-font-strategy';
import { CONTENT_STRATEGIES } from '../index';

test('registers the font content strategy', () => {
  expect(CONTENT_STRATEGIES.get(AssetType.Font)).toBeInstanceOf(FontStrategy);
  expect(CONTENT_STRATEGIES.get(AssetType.BitmapFont)).toBeInstanceOf(BitmapFontStrategy);
});
