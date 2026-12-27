import { expect, jest, test } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react';

import ColorStopsHolder from '../color-stops-holder';

test('adds stops from the gradient and the strip, while existing stops remain draggable', () => {
  const palette = [{ id: 1, color: '#fff', offset: 0.25 }];
  const onAdd = jest.fn();
  const onSelect = jest.fn();
  const onUpdate = jest.fn();
  const { container } = render(
    <ColorStopsHolder palette={palette} activeId={1} onAdd={onAdd} onSelect={onSelect} onUpdate={onUpdate} />
  );
  const track = container.firstElementChild!;
  jest.spyOn(track, 'getBoundingClientRect').mockReturnValue(new DOMRect(40, 0, 200, 52));
  const bar = track.querySelector('svg rect')!;
  fireEvent.mouseDown(bar, { button: 0, clientX: 140 });
  fireEvent.mouseUp(window);
  expect(onAdd).toHaveBeenCalledWith(0.5);
  fireEvent.mouseDown(track.lastElementChild!, { button: 0, clientX: 190 });
  fireEvent.mouseUp(window);
  expect(onAdd).toHaveBeenLastCalledWith(0.75);
  fireEvent.mouseDown(bar, { button: 2, clientX: 90 });
  fireEvent.mouseDown(track.querySelector('[data-stop-id="1"]')!, { button: 0, clientX: 90 });
  expect(onSelect).toHaveBeenCalledWith(1);
  fireEvent.mouseMove(window, { buttons: 1, clientX: 110 });
  expect(onUpdate).toHaveBeenCalledWith({ offset: 0.35 });
  fireEvent.mouseUp(window);
  expect(onAdd).toHaveBeenCalledTimes(2);
});
