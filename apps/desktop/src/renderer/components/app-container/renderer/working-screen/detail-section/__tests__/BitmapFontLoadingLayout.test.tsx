import { expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import Wrap from '../BitmapFontDetails/editor/app/layout/Wrap/Wrap';

jest.mock('../BitmapFontDetails/editor/app/layout/LeftBar', () => ({ __esModule: true, default: () => <div>Font settings</div> }));
jest.mock('../BitmapFontDetails/editor/app/layout/RightBar', () => ({ __esModule: true, default: () => <div>Style settings</div> }));
jest.mock('../BitmapFontDetails/editor/app/layout/WorkSpace', () => ({ __esModule: true, default: () => <div data-testid="font-workspace" /> }));
jest.mock('../BitmapFontDetails/editor/app/layout/Wrap/LoadingLayout', () => ({ __esModule: true, default: ({ label }: { label: string }) => <div role="status" aria-label={label} /> }));
jest.mock('../BitmapFontDetails/editor/app/layout/Wrap/UpdateToast', () => ({ __esModule: true, default: () => null }));

test('keeps the font workspace mounted behind the loading layout', () => {
  const { rerender } = render(<Wrap embedded isLoading loadingLabel="Loading font" />);
  expect(screen.getByRole('status', { name: 'Loading font' })).toBeInTheDocument();
  expect(screen.getByTestId('font-workspace')).toBeInTheDocument();

  rerender(<Wrap embedded loadingLabel="Loading font" />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByTestId('font-workspace')).toBeInTheDocument();
});
