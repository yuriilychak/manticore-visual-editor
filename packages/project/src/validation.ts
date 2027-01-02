import { MAX_U16, MAX_U32 } from './constants';

const ASSET_NAME_PATTERN = /^[\x20-\x7e]{1,32}$/;

export const isAssetName = (value: unknown, allowEmpty = false): value is string =>
  typeof value === 'string' && ((allowEmpty && value === '') || ASSET_NAME_PATTERN.test(value));

export const isU16 = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_U16;

export const isU32 = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_U32;
