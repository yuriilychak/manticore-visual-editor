import Ajv, { JTDSchemaType } from 'ajv/dist/jtd'

import background, { type BackgroundData } from './background.js'
import bevel, { type BevelData } from './bevel.js'
import fill, { type FillData } from './fill.js'
import font, { type FontData } from './font.js'
import glow, { type GlowData } from './glow.js'
import glyphs, { type GlyphsData } from './glyphs.js'
import settings, { type SettingsData } from './settings.js'
import shadow, { type ShadowData } from './shadow.js'
import stroke, { type StrokeData } from './stroke.js'

const ajv = new Ajv()

export interface LitteraData {
  glow: GlowData
  fill: FillData
  settings: SettingsData
  shadow: ShadowData
  stroke: StrokeData
  background: BackgroundData
  bevel: BevelData
  glyphs: GlyphsData
  font: FontData
  fallbackfont?: string
}

const schema: JTDSchemaType<LitteraData> = {
  properties: {
    glow,
    fill,
    settings,
    shadow,
    stroke,
    background,
    bevel,
    glyphs,
    font,
  },
  optionalProperties: {
    fallbackfont: { type: 'string' },
  },
}

export * from './glow.js'
export * from './fill.js'
export * from './settings.js'
export * from './shadow.js'
export * from './stroke.js'
export * from './background.js'
export * from './bevel.js'
export * from './glyphs.js'
export * from './font.js'

export const validate = ajv.compile(schema)

export default validate
