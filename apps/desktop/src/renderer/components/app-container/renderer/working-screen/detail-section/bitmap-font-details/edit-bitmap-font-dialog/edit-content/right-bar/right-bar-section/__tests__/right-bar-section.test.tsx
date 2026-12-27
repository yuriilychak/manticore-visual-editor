import { expect, jest, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, useState } from 'react';

import RightBarSection from '../right-bar-section';

import '@bitmap-font/__tests__/editor-i18n';

function ControlledSection(props: Omit<ComponentProps<typeof RightBarSection>, 'expanded' | 'onExpand'>) {
  const [expanded, setExpanded] = useState(props.enabled ?? true);
  const onToggle =
    props.onToggle &&
    (() => {
      setExpanded(!props.enabled);
      props.onToggle?.();
    });
  return <RightBarSection {...props} onToggle={onToggle} expanded={expanded} onExpand={setExpanded} />;
}

test('an always-on section starts open and can be collapsed', () => {
  render(<ControlledSection section="fill">Fill settings</ControlledSection>);

  const summary = screen.getByRole('button', { name: 'Fill' });
  expect(summary).toHaveAttribute('aria-expanded', 'true');

  const checkbox = screen.getByRole('checkbox', { name: 'Fill' });
  expect(checkbox).toBeChecked();
  expect(checkbox).toBeDisabled();
  fireEvent.click(screen.getByText('Fill'));
  expect(summary).toHaveAttribute('aria-expanded', 'false');
});

test('Apply is independent of the summary for mouse and keyboard users', async () => {
  const user = userEvent.setup();
  const onApply = jest.fn();
  const section = (disabled: boolean) => (
    <ControlledSection section="fill" onApply={onApply} applyDisabled={disabled}>
      Fill settings
    </ControlledSection>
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
  await user.tab({ shift: true });
  expect(apply).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onApply).toHaveBeenCalledTimes(2);
  await user.tab();
  expect(summary).toHaveFocus();
  expect(summary).toHaveAttribute('aria-expanded', 'false');
});

test('an optional section can be opened while disabled and follows toggle changes', async () => {
  const user = userEvent.setup();
  const SwitchedSection = () => {
    const [isEnabled, setEnabled] = useState(false);
    const toggle = () => setEnabled(!isEnabled);
    return (
      <ControlledSection section="shadow" enabled={isEnabled} onToggle={toggle}>
        Shadow settings
      </ControlledSection>
    );
  };

  render(<SwitchedSection />);
  const summary = screen.getByRole('button', { name: 'Shadow' });
  const toggle = screen.getByRole('checkbox', { name: 'Shadow' });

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
