import type { CheckFunction } from '../type'

import { getVersion, VERSION } from './codec'

export { getVersion }

export function isBitmapFontProjectFile(input: unknown): boolean {
  return getVersion(input) === VERSION
}

export const check: CheckFunction = isBitmapFontProjectFile
