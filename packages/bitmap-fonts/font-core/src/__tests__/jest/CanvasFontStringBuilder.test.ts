import { expect, test } from '@jest/globals';

import { CanvasFontStringBuilder } from '../../CanvasFontStringBuilder';

test('uses defaults for missing or invalid values', () => {
  expect(new CanvasFontStringBuilder().build()).toBe('16px Arial, sans-serif');
  const builder = new CanvasFontStringBuilder({
    fontSize: '20',
    lineHeight: -1,
    fontFamily: '  '
  });
  expect(builder.build()).toBe('16px Arial, sans-serif');
});

test('orders optional properties and keeps CSS units across repeated builds', () => {
  const builder = new CanvasFontStringBuilder({
    fontStyle: 'italic',
    fontVariant: 'small-caps',
    fontWeight: 700,
    fontSize: ' 1.2em ',
    lineHeight: ' 120% ',
    fontFamily: ' Helvetica, sans-serif '
  });
  const expected = 'italic small-caps 700 1.2em/120% Helvetica, sans-serif';
  expect(builder.build()).toBe(expected);
  expect(builder.build()).toBe(expected);
});

test('adds pixels to numeric sizes and omits normal properties', () => {
  const builder = new CanvasFontStringBuilder({
    fontStyle: 'normal',
    fontVariant: 'normal',
    fontWeight: 400,
    fontSize: 24,
    lineHeight: 1.5,
    fontFamily: 'Arial'
  });
  expect(builder.build()).toBe('24px/1.5 Arial');
});
