import { expect, test } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';

import RightBarSection from '../bitmap-font-details/edit-bitmap-font-dialog/editor/app/layout/right-bar/components/right-bar-section';

test('a section without a switch starts open and can be collapsed', () => {
  render(<RightBarSection title="Fill">Fill settings</RightBarSection>);

  const summary = screen.getByText('Fill', { selector: 'p' }).closest('[aria-expanded]');
  expect(summary).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(summary!);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
});

test('a switched section can be opened while disabled and follows toggle changes', () => {
  const SwitchedSection = () => {
    const [enabled, setEnabled] = useState(false);
    return (
      <RightBarSection
        enabled={enabled}
        title={
          <FormControlLabel
            control={<Switch checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />}
            label="Shadow"
            labelPlacement="start"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          />
        }
      >
        Shadow settings
      </RightBarSection>
    );
  };

  render(<SwitchedSection />);
  const summary = screen.getByText('Shadow').closest('[aria-expanded]');
  const toggle = screen.getByRole('switch', { name: 'Shadow' });

  expect(summary).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(summary!);
  expect(summary).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(summary!);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(toggle);
  expect(summary).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(toggle);
  expect(summary).toHaveAttribute('aria-expanded', 'false');
});
