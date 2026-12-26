import type { ComponentType } from 'react';

import type { ControlData, ControlProps, ControlType } from '../types';

import SliceRangeControl from './slice-range-control';
import SliderControl from './slider-control';
import ToggleControl from './toggle-control';

export const CONTROL_BY_TYPE: Record<ControlType, ComponentType<ControlProps<ControlData>>> = {
  sliceRange: SliceRangeControl,
  slider: SliderControl,
  toggle: ToggleControl
};
