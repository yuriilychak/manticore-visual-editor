const SFNT_VERSION = 0x00010000
const TRUE_VERSION = 0x74727565
const CHECKSUM_MAGIC = 0xb1b0afba

type Table = { tag: number; data: Uint8Array }

const sumWords = (data: Uint8Array): number => {
  let total = 0
  for (let offset = 0; offset < data.length; offset += 4) {
    const word = ((data[offset] ?? 0) << 24) | ((data[offset + 1] ?? 0) << 16) |
      ((data[offset + 2] ?? 0) << 8) | (data[offset + 3] ?? 0)
    total = (total + (word >>> 0)) >>> 0
  }
  return total
}

const patchCmap = (data: Uint8Array): void => {
  if (data.length < 4) return
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const count = view.getUint16(2)
  if (4 + count * 8 > data.length) return
  for (let index = 0; index < count; index++) {
    const offset = view.getUint32(4 + index * 8 + 4)
    if (offset + 6 > data.length) continue
    const format = view.getUint16(offset)
    if (format === 0 || format === 2 || format === 4 || format === 6) view.setUint16(offset + 4, 0)
  }
}

const patchKern = (data: Uint8Array): void => {
  if (data.length < 4) return
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (view.getUint16(0) !== 0) return
  let offset = 4
  for (let index = 0, count = view.getUint16(2); index < count; index++) {
    if (offset + 6 > data.length) return
    const length = view.getUint16(offset + 2)
    const format = view.getUint16(offset + 4) >> 8
    if (length < 6 || offset + length > data.length) return
    if (format === 0 && length >= 14) {
      const pairs = view.getUint16(offset + 6)
      if (14 + pairs * 6 <= length) {
        let power = 1, selector = 0
        while (power * 2 <= pairs) { power *= 2; selector++ }
        if (pairs === 0) { power = 0; selector = 0 }
        view.setUint16(offset + 8, power * 6)
        view.setUint16(offset + 10, selector)
        view.setUint16(offset + 12, pairs * 6 - power * 6)
      }
    }
    offset += length
  }
}

/** Rebuilds malformed legacy sfnt tables for browsers with strict OTS parsing. */
export function repairLegacyTrueType(source: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (source.length < 12) return null
  const input = new DataView(source.buffer, source.byteOffset, source.byteLength)
  const version = input.getUint32(0)
  if (version !== SFNT_VERSION && version !== TRUE_VERSION) return null
  const count = input.getUint16(4)
  if (!count || count > 128 || 12 + count * 16 > source.length) return null
  const tables: Table[] = []
  for (let index = 0; index < count; index++) {
    const directory = 12 + index * 16
    const offset = input.getUint32(directory + 8)
    const length = input.getUint32(directory + 12)
    if (offset > source.length || length > source.length - offset) return null
    const tag = input.getUint32(directory)
    const data = Uint8Array.from(source.subarray(offset, offset + length))
    if (tag === 0x68656164 && data.length >= 12) new DataView(data.buffer).setUint32(8, 0)
    if (tag === 0x636d6170) patchCmap(data)
    if (tag === 0x6b65726e) patchKern(data)
    tables.push({ tag, data })
  }
  if (!tables.some(({ tag }) => tag === 0x68656164)) return null
  const length = tables.reduce((total, table) => ((total + 3) & ~3) + table.data.length, 12 + count * 16)
  const result = new Uint8Array(length)
  const view = new DataView(result.buffer)
  let power = 1, selector = 0
  while (power * 2 <= count) { power *= 2; selector++ }
  view.setUint32(0, version)
  view.setUint16(4, count)
  view.setUint16(6, power * 16)
  view.setUint16(8, selector)
  view.setUint16(10, count * 16 - power * 16)
  let cursor = 12 + count * 16
  let headOffset = -1
  tables.forEach(({ tag, data }, index) => {
    cursor = (cursor + 3) & ~3
    result.set(data, cursor)
    const directory = 12 + index * 16
    view.setUint32(directory, tag)
    view.setUint32(directory + 4, sumWords(data))
    view.setUint32(directory + 8, cursor)
    view.setUint32(directory + 12, data.length)
    if (tag === 0x68656164) headOffset = cursor
    cursor += data.length
  })
  view.setUint32(headOffset + 8, (CHECKSUM_MAGIC - sumWords(result)) >>> 0)
  return result
}
