import type { JTDSchemaType } from 'ajv/dist/jtd'

import background, { type BackgroundData } from './background.js'
import bevel, { type BevelData } from './bevel.js'
import fill, { type FillData } from './fill.js'
import font, { type FontData } from './font.js'
import glow, { type GlowData } from './glow.js'
import glyphs, { type GlyphsData } from './glyphs.js'
import settings, { type SettingsData } from './settings.js'
import shadow, { type ShadowData } from './shadow.js'
import stroke, { type StrokeData } from './stroke.js'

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

export const schema: JTDSchemaType<LitteraData> = {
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
