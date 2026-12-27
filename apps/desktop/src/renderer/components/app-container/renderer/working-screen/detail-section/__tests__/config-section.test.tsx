import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';

import ConfigSection from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/components/config-section';

import '@bitmap-font/__tests__/editor-i18n';

test('font settings can be collapsed and expanded', () => {
  render(<ConfigSection section="font">Font settings</ConfigSection>);

  const summary = screen.getByRole('button', { name: 'Font' });
  expect(summary).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(summary);
  expect(summary).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(summary);
  expect(summary).toHaveAttribute('aria-expanded', 'true');
});

test('Apply is a separate button and does not toggle the font settings', () => {
  const onApply = jest.fn();
  const section = (disabled: boolean) => (
    <ConfigSection section="font" onApply={onApply} applyDisabled={disabled}>
      Font settings
    </ConfigSection>
  );
  const { rerender } = render(section(true));
  const summary = screen.getByRole('button', { name: 'Font' });
  const apply = screen.getByRole('button', { name: 'Apply Font changes' });
  expect(summary).not.toContainElement(apply);
  expect(apply).toBeDisabled();

  rerender(section(false));
  fireEvent.click(apply);
  expect(onApply).toHaveBeenCalledTimes(1);
  expect(summary).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(summary);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
  expect(onApply).toHaveBeenCalledTimes(1);
});
