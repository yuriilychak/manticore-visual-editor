import type { CheckFunction } from '../type'

import { getVersion } from './codec'

export { getVersion }

export function isBitmapFontProjectFile(input: unknown): boolean {
  return getVersion(input) > 0
}

export const check: CheckFunction = isBitmapFontProjectFile
