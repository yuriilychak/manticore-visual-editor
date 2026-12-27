import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';

import RightBarSection from '../bitmap-font-details/edit-bitmap-font-dialog/edit-content/right-bar/right-bar-section';

import '@bitmap-font/__tests__/editor-i18n';

test('a section without a switch starts open and can be collapsed', () => {
  render(<RightBarSection section="fill">Fill settings</RightBarSection>);

  const summary = screen.getByRole('button', { name: 'Fill' });
  expect(summary).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(summary);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
});

test('Apply is independent of the summary for mouse and keyboard users', async () => {
  const user = userEvent.setup();
  const onApply = jest.fn();
  const section = (disabled: boolean) => (
    <RightBarSection section="fill" onApply={onApply} applyDisabled={disabled}>
      Fill settings
    </RightBarSection>
  );
  const { rerender } = render(section(true));
  const summary = screen.getByRole('button', { name: 'Fill' });
  const apply = screen.getByRole('button', { name: 'Apply Fill' });
  expect(summary).not.toContainElement(apply);
  expect(apply).toBeDisabled();

  rerender(section(false));
  await user.click(apply);
  expect(summary).toHaveAttribute('aria-expanded', 'true');
  await user.click(summary);
  expect(onApply).toHaveBeenCalledTimes(1);
  await user.tab();
  expect(apply).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onApply).toHaveBeenCalledTimes(2);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
});

test('a switched section can be opened while disabled and follows toggle changes', async () => {
  const user = userEvent.setup();
  const SwitchedSection = () => {
    const [isEnabled, setEnabled] = useState(false);
    const toggle = () => setEnabled(!isEnabled);
    return (
      <RightBarSection section="shadow" enabled={isEnabled} onToggle={toggle}>
        Shadow settings
      </RightBarSection>
    );
  };

  render(<SwitchedSection />);
  const summary = screen.getByRole('button', { name: 'Shadow' });
  const toggle = screen.getByRole('switch', { name: 'Shadow' });

  expect(summary).not.toContainElement(toggle);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
  await user.click(summary);
  expect(summary).toHaveAttribute('aria-expanded', 'true');
  expect(toggle).not.toBeChecked();
  await user.click(summary);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
  await user.click(toggle);
  expect(toggle).toBeChecked();
  expect(summary).toHaveAttribute('aria-expanded', 'true');
  await user.keyboard(' ');
  expect(toggle).not.toBeChecked();
  expect(summary).toHaveAttribute('aria-expanded', 'false');
});
