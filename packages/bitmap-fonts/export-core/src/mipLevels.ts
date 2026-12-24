export interface BitmapFontLevel {
  size: number
  lineHeight: number
  file: string
}

export interface BitmapFontFamily {
  version: 1
  baseSize: number
  selection: 'nearest-logarithmic'
  atlas: string
  levels: BitmapFontLevel[]
}
