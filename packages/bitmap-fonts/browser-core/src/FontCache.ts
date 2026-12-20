import { repairLegacyTrueType } from './repairLegacyTrueType.js'

export default class FontCache {
  static readonly instance = new FontCache()

  readonly #fontFaces = new Map<string, FontFace>()

  private constructor() {}

  clear(): void {
    this.#fontFaces.forEach((face) => document.fonts.delete(face))
    this.#fontFaces.clear()
  }

  /** Register a browser font face and wait until it is available. */
  async load(
    name: string,
    source: ArrayBuffer | Uint8Array,
    isVariable = false,
  ): Promise<void> {
    const bytes = new Uint8Array(source)
    const descriptors = isVariable ? { weight: '1 999', stretch: '25% 200%' } : {}
    let face = new FontFace(
      name,
      bytes,
      descriptors,
    )
    try {
      await face.load()
    } catch (error) {
      const repaired = repairLegacyTrueType(bytes)
      if (!repaired) throw error
      face = new FontFace(name, repaired, descriptors)
      await face.load()
    }

    document.fonts.add(face)
    const previous = this.#fontFaces.get(name)
    if (previous) document.fonts.delete(previous)
    this.#fontFaces.set(name, face)
  }
}
