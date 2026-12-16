import type { ValidateFunction } from 'ajv'

import type { LitteraData } from './schema.js'
import compiledValidate from './validator.js'

export * from './glow.js'
export * from './fill.js'
export * from './settings.js'
export * from './shadow.js'
export * from './stroke.js'
export * from './background.js'
export * from './bevel.js'
export * from './glyphs.js'
export * from './font.js'

export type { LitteraData } from './schema.js'

export const validate = compiledValidate as ValidateFunction<LitteraData>

export default validate
