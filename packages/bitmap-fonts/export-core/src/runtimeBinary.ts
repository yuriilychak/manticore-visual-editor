import { getMipSizes } from './mipLevels.js'

export type RuntimeLayerKind = 'fill' | 'outline' | 'shadow' | 'innerShadow' | 'image'
export type RuntimeBlend = 'normal' | 'additive' | 'overlay'

export interface RuntimeLayer {
  kind: RuntimeLayerKind
  blend?: RuntimeBlend
  x: number
  y: number
  width: number
  height: number
  xOffset: number
  yOffset: number
}

export interface RuntimeGlyphLevel {
  advance: number
  xOffset: number
  yOffset: number
  layers: RuntimeLayer[]
}

export interface RuntimeGlyph {
  codePoint: number
  binaryId: number
  levels: RuntimeGlyphLevel[]
  kerning: Array<{ target: number; amount: number }>
}

export interface RuntimeFont {
  name: string
  composit: boolean
  baseSize: number
  minSize: number
  maxSize: number
  lineHeights: number[]
  letterSpacing?: number
  sideBinaryIds: number[]
  glyphs: RuntimeGlyph[]
}

export interface RuntimeFontBinaries {
  main: Uint8Array
  sides: Array<{ id: number; data: Uint8Array }>
}

const MAGIC = [0x4d, 0x42, 0x46, 0x31] // MBF1
const FORMAT_VERSION = 1
const HEADER_SIZE = 6
const KIND: Record<RuntimeLayerKind, number> = { fill: 0, outline: 1, shadow: 2, innerShadow: 3, image: 4 }
const BLEND: Record<RuntimeBlend, number> = { normal: 0, additive: 1, overlay: 2 }

class Bytes {
  readonly data: number[] = []
  u8(value: number): void { this.data.push(value) }
  u16(value: number): void { this.u8(value & 255); this.u8((value >>> 8) & 255) }
  u32(value: number): void {
    this.u16(value & 65535)
    this.u16((value >>> 16) & 65535)
  }
  append(value: Uint8Array | readonly number[]): void { for (const byte of value) this.u8(byte) }
  varuint(value: number): void {
    do {
      const byte = value & 127
      value = Math.floor(value / 128)
      this.u8(byte | (value ? 128 : 0))
    } while (value)
  }
  finish(): Uint8Array { return Uint8Array.from(this.data) }
}

class Bits {
  readonly bytes = new Bytes()
  private current = 0
  private used = 0
  unsigned(value: number, width: number): void {
    for (let bit = 0; bit < width; bit++) {
      this.current |= ((value >>> bit) & 1) << this.used++
      if (this.used === 8) this.align()
    }
  }
  signed(value: number, width: number): void { this.unsigned(value & ((1 << width) - 1), width) }
  align(): void {
    if (this.used) this.bytes.u8(this.current)
    this.current = 0
    this.used = 0
  }
  finish(): Uint8Array { this.align(); return this.bytes.finish() }
}

function integer(value: number, min: number, max: number, label: string): number {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label} must be ${min}..${max}`)
  return value
}

function tenths(value: number, min: number, max: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(`${label} must be finite`)
  const encoded = Math.round(value * 10)
  if (encoded < min || encoded > max) throw new Error(`${label} must be ${min / 10}..${max / 10} px`)
  return encoded
}

function scalar(value: number, label: string): number {
  integer(value, 0, 0x10ffff, label)
  if (value >= 0xd800 && value <= 0xdfff) throw new Error(`${label} is a surrogate, not a Unicode scalar`)
  return value
}

function record(glyph: RuntimeGlyph, levelCount: number, indexByCodePoint: Map<number, number>): Uint8Array {
  if (glyph.levels.length !== levelCount) throw new Error(`Glyph U+${glyph.codePoint.toString(16)} has the wrong number of levels`)
  const bytes = new Bytes()
  for (const level of glyph.levels) {
    const bits = new Bits()
    bits.signed(tenths(level.advance, -4096, 4095, 'Glyph advance'), 13)
    bits.signed(tenths(level.xOffset, -2048, 2047, 'Glyph x offset'), 12)
    bits.signed(tenths(level.yOffset, -2048, 2047, 'Glyph y offset'), 12)
    integer(level.layers.length, 0, 255, 'Layer count')
    bits.unsigned(level.layers.length, 8)
    for (const layer of level.layers) {
      bits.unsigned(KIND[layer.kind], 3)
      bits.unsigned(BLEND[layer.blend ?? 'normal'], 2)
      bits.unsigned(integer(layer.x, 0, 4095, 'Atlas x'), 12)
      bits.unsigned(integer(layer.y, 0, 4095, 'Atlas y'), 12)
      bits.unsigned(integer(layer.width, 0, 1023, 'Quad width'), 10)
      bits.unsigned(integer(layer.height, 0, 1023, 'Quad height'), 10)
      bits.signed(tenths(layer.xOffset, -2048, 2047, 'Layer x offset'), 12)
      bits.signed(tenths(layer.yOffset, -2048, 2047, 'Layer y offset'), 12)
    }
    bytes.append(bits.finish())
  }
  const pairs = glyph.kerning.flatMap(({ target, amount }) => {
    const index = indexByCodePoint.get(scalar(target, 'Kerning target'))
    if (index === undefined || amount === 0) return []
    return [{ index, amount: tenths(amount, -128, 127, 'Kerning amount') }]
  }).sort((a, b) => a.index - b.index)
  bytes.varuint(pairs.length)
  let previous = -1
  for (const pair of pairs) {
    if (pair.index <= previous) throw new Error('Duplicate kerning target')
    bytes.varuint(pair.index - previous)
    bytes.u8(pair.amount & 255)
    previous = pair.index
  }
  return bytes.finish()
}

function fileHeader(kind: number): Bytes {
  const bytes = new Bytes()
  bytes.append(MAGIC)
  bytes.u8(FORMAT_VERSION)
  bytes.u8(kind)
  return bytes
}

/** Serializes one font directory and its local and lazily loaded side records. */
export function writeRuntimeFont(font: RuntimeFont): RuntimeFontBinaries {
  const nameLength = [...font.name].length
  integer(nameLength, 1, 32, 'Font name length')
  const name = new TextEncoder().encode(font.name)
  integer(name.length, 1, 255, 'Font name UTF-8 length')
  const base = integer(font.baseSize, 4, 128, 'Base size')
  const min = integer(font.minSize, 4, base, 'Minimum size')
  const max = integer(font.maxSize, base, 128, 'Maximum size')
  const sizes = getMipSizes(base, min, max)
  if (font.lineHeights.length !== sizes.length) throw new Error('Line height count does not match generated levels')
  const sideIds = font.sideBinaryIds
  integer(sideIds.length, 0, 64, 'Side binary count')
  const uniqueIds = new Set(sideIds)
  if (uniqueIds.size !== sideIds.length) throw new Error('Side binary IDs must be unique')
  for (const id of sideIds) integer(id, 1, 0xffffffff, 'Side binary ID')
  integer(font.glyphs.length, 0, 65535, 'Character count')
  const glyphs = [...font.glyphs].sort((a, b) => a.codePoint - b.codePoint)
  const indexByCodePoint = new Map<number, number>()
  glyphs.forEach((glyph, index) => {
    scalar(glyph.codePoint, 'Character key')
    if (indexByCodePoint.has(glyph.codePoint)) throw new Error('Character keys must be unique')
    indexByCodePoint.set(glyph.codePoint, index)
    integer(glyph.binaryId, 0, sideIds.length, 'Binary reference')
  })

  const records = glyphs.map((glyph) => record(glyph, sizes.length, indexByCodePoint))
  const header = fileHeader(0)
  header.u8(name.length)
  header.append(name)
  header.u8(font.composit ? 1 : 0)
  header.u8(base - 1)
  header.u8(min - 1)
  header.u8(max - 1)
  header.u8(tenths(font.letterSpacing ?? 0, 0, 255, 'Letter spacing'))
  for (const height of font.lineHeights) header.u8(integer(height, 1, 255, 'Line height'))
  header.u8(sideIds.length)
  for (const id of sideIds) header.u32(id)
  header.u16(glyphs.length)

  const references = new Bits()
  for (const glyph of glyphs) references.unsigned(glyph.binaryId, 7)
  const refBytes = references.finish()
  const directorySize = glyphs.length * 12 + refBytes.length
  const offsets = new Map<number, number>([[0, header.data.length + directorySize]])
  sideIds.forEach((_, index) => offsets.set(index + 1, HEADER_SIZE))
  const directory = new Bytes()
  glyphs.forEach((glyph, index) => {
    const data = records[index]
    const offset = offsets.get(glyph.binaryId)!
    directory.u32(glyph.codePoint)
    directory.u32(offset)
    directory.u32(data.length)
    offsets.set(glyph.binaryId, offset + data.length)
  })
  header.append(directory.finish())
  header.append(refBytes)
  glyphs.forEach((glyph, index) => { if (glyph.binaryId === 0) header.append(records[index]) })
  const sides = sideIds.map((id, index) => {
    const bytes = fileHeader(1)
    glyphs.forEach((glyph, glyphIndex) => { if (glyph.binaryId === index + 1) bytes.append(records[glyphIndex]) })
    return { id, data: bytes.finish() }
  })
  return { main: header.finish(), sides }
}
