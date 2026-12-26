import type { GradientColor } from '@snowb/font-engine'

export interface GradientPreset {
  id: string // 'builtin-xxx' | 'user-{timestamp}'
  name: string
  palette: GradientColor[] // { offset, color } without id
  isBuiltin: boolean
}
