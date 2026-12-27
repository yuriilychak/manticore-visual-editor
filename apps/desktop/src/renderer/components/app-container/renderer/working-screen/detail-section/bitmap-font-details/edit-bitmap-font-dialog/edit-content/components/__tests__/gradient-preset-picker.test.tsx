import { expect, jest, test } from '@jest/globals';
import { FillType, type GradientPaletteItem } from '@snowb/font-engine';
import { projectCodec } from '@snowb/project-core';
import { fireEvent, render, screen } from '@testing-library/react';

import { applyEffectDraft, fillDraftActions } from '../../store/effect-draft-store';
import { type DecodedProject, deserializeProject } from '../../store/persistence/deserialize';
import { serializeProject } from '../../store/persistence/serialize';
import { resetStyleStore, styleStore$ } from '../../store/style-store';

import GradientPresetPicker from '../gradient-preset-picker';

jest.mock('@snowb/font-core', () => ({
  getFontBaselinesFromCanvas: () => ({
    lineHeight: 1,
    middle: 0,
    hanging: 0,
    top: 0,
    alphabetic: 0,
    ideographic: 0,
    bottom: 0
  })
}));

test('each application gives Fill and Stroke independent editable copies of the preset', () => {
  const fill = jest.fn<(palette: GradientPaletteItem[]) => void>();
  const stroke = jest.fn<(palette: GradientPaletteItem[]) => void>();
  render(
    <>
      <GradientPresetPicker onApply={fill} />
      <GradientPresetPicker onApply={stroke} />
    </>
  );

  const [fillButton, strokeButton] = screen.getAllByRole('button', { name: 'Sunset' });
  fireEvent.click(fillButton);
  fireEvent.click(strokeButton);
  const palette = fill.mock.calls[0][0];
  expect(new Set(palette.map((stop) => stop.id)).size).toBe(3);
  palette[1].color = '#123456';
  palette[1].offset = 0.25;
  palette.pop();

  fireEvent.click(fillButton);
  for (const copy of [stroke.mock.calls[0][0], fill.mock.calls[1][0]]) {
    expect(copy).toHaveLength(3);
    expect(copy[1]).toMatchObject({ color: 'rgba(255,149,0,1)', offset: 0.5 });
  }
});

test('the saved font restores an edited palette without a preset library', async () => {
  fillDraftActions.setType(FillType.GRADIENT);
  render(<GradientPresetPicker onApply={fillDraftActions.updateGradientPalette} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ocean' }));
  applyEffectDraft('fill');
  const edited = styleStore$.style.fill.gradient.palette
    .get()
    .map((stop, index) => (index === 1 ? { ...stop, color: '#123456', offset: 0.3 } : stop));
  fillDraftActions.updateGradientPalette(edited);
  applyEffectDraft('fill');

  // Omit the unrelated default image texture so jsdom does not need to decode a blob URL.
  styleStore$.style.fill.patternTexture.buffer.set(new ArrayBuffer(0));
  const bytes = projectCodec.encode(serializeProject());
  resetStyleStore();
  const decoded = projectCodec.decode(bytes.buffer as ArrayBuffer);
  await deserializeProject(decoded as DecodedProject);
  expect(styleStore$.style.fill.gradient.palette.get()).toEqual(edited);
});
