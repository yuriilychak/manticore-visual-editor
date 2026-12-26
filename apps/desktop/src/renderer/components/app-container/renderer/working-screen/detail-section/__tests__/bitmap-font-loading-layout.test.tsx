import { expect, jest, test } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import Wrap from '../bitmap-font-details/editor/app/layout/wrap/wrap';

jest.mock('../bitmap-font-details/editor/app/layout/left-bar', () => ({
  __esModule: true,
  default: () => <div>Font settings</div>
}));
jest.mock('../bitmap-font-details/editor/app/layout/right-bar', () => ({
  __esModule: true,
  default: () => <div>Style settings</div>
}));
jest.mock('../bitmap-font-details/editor/app/layout/work-space', () => ({
  __esModule: true,
  default: () => <div data-testid="font-workspace" />
}));
jest.mock('../bitmap-font-details/editor/app/layout/wrap/loading-layout', () => ({
  __esModule: true,
  default: ({ label }: { label: string }) => <div role="status" aria-label={label} />
}));

test('keeps the font workspace mounted behind the loading layout', () => {
  const { rerender } = render(<Wrap isLoading loadingLabel="Loading font" />);
  expect(screen.getByRole('status', { name: 'Loading font' })).toBeInTheDocument();
  expect(screen.getByTestId('font-workspace')).toBeInTheDocument();

  rerender(<Wrap loadingLabel="Loading font" />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByTestId('font-workspace')).toBeInTheDocument();
});
