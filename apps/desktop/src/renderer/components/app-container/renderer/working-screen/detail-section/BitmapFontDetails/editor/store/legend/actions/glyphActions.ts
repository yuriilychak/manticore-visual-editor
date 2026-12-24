import { batch, opaqueObject } from '@legendapp/state'
import { TrimInfo } from '@snowb/browser-core'

import { getGroupsText, includeCharactersInLatin } from '../glyphGroups'
import {
  addGlyph,
  createFontGlyph,
  generateImageGlyphUid,
  glyphStore$,
  incrementGlyphDataVersion,
  setPackCanvases,
} from '../glyphStore'
import { getProjectText, projectStore$, setGlyphGroups, setProjectText } from '../projectStore'
import type { FontGlyphData, ImageGlyphData } from '../types'

import { packStyle, refreshImageGlyph, throttlePack } from './packingActions'

// Types

export interface ImageFileInfo {
  letter?: string
  fileName: string
  fileType: string
  buffer: ArrayBuffer
}

export interface KerningUpdate {
  letter: string
  nextLetter: string
  value: number
}

export interface MetricAdjustment {
  // `letter` identifies the glyph but is not used when passed as Partial<MetricAdjustment>
  // to setGlyphAdjustMetric/setImageGlyphAdjustMetric (letter is a separate parameter).
  // Retained for batch update scenarios where letter must travel with the adjustment.
  letter: string
  xAdvance?: number
  xOffset?: number
  yOffset?: number
}

// Text and Glyph Synchronization

/**
 * Set project text and synchronize glyphs.
 * This is the main entry point for text changes.
 */
export function setText(newText: string, changedGroupName?: string): void {
  const oldText = getProjectText()
  setProjectText(newText)
  syncGlyphsWithTextChange(oldText, changedGroupName)
}

/**
 * Synchronize glyphs based on text change.
 * Uses Set-based O(n) diff algorithm to add new glyphs and remove obsolete ones.
 */
export function syncGlyphsWithTextChange(oldText: string = '', changedGroupName?: string): void {
  const currentText = getProjectText()

  const currentSet = new Set(currentText)
  currentSet.add(' ')

  // For first-time initialization (no old text), add all current characters
  if (!oldText) {
    const allCurrent = Array.from(currentSet)
    batch(() => {
      allCurrent.forEach((letter) => {
        if (!glyphStore$.glyphs[letter].get()) {
          glyphStore$.glyphs[letter].set(createFontGlyph(letter))
        }
      })
    })
    packStyle(changedGroupName)
    return
  }

  const oldSet = new Set(oldText)

  const toAdd: string[] = []
  currentSet.forEach((char) => {
    if (!oldSet.has(char)) {
      toAdd.push(char)
    }
  })

  const toRemove: string[] = []
  oldSet.forEach((char) => {
    if (!currentSet.has(char)) {
      toRemove.push(char)
    }
  })

  if (toAdd.length === 0 && toRemove.length === 0) {
    if (changedGroupName) packStyle(changedGroupName)
    return
  }

  batch(() => {
    toAdd.forEach((letter) => {
      if (!glyphStore$.glyphs[letter].get()) {
        glyphStore$.glyphs[letter].set(createFontGlyph(letter))
      }
    })

    toRemove.forEach((letter) => {
      glyphStore$.glyphs[letter].delete()
    })
  })

  packStyle(changedGroupName)
}

export function initializeGlyphsFromText(text: string): void {
  const charList = Array.from(new Set(Array.from(` ${text}`)))

  batch(() => {
    glyphStore$.glyphs.set({})
    charList.forEach((letter) => {
      glyphStore$.glyphs[letter].set(createFontGlyph(letter))
    })
  })
}

export function ensureSpaceGlyph(): void {
  if (!glyphStore$.glyphs[' '].get()) {
    addGlyph(' ')
  }
}

// Image Glyph Management

export async function addImages(fileList: ImageFileInfo[]): Promise<void> {
  const results = await Promise.allSettled(
    fileList.map(async (fileInfo) => {
      const imageGlyph = createImageGlyphFromFile(fileInfo)
      await initializeImageGlyphOffStore(imageGlyph, fileInfo.buffer)
      return imageGlyph
    }),
  )

  const initializedGlyphs: ImageGlyphData[] = []
  results.forEach((result) => {
    if (result.status === 'fulfilled') {
      initializedGlyphs.push(result.value)
    } else {
      console.warn(`[GlyphActions] ${result.reason}`)
    }
  })

  if (initializedGlyphs.length === 0) {
    return
  }

  batch(() => {
    initializedGlyphs.forEach((glyph) => {
      glyphStore$.imageGlyphs.push(glyph)
    })
    incrementGlyphDataVersion()
  })
}

export function ensureImageGlyphCharacters(): boolean {
  const groups = projectStore$.glyphGroups.get()
  const characters = glyphStore$.imageGlyphs.get()
    .filter((glyph) => glyph.selected && glyph.letter)
    .map((glyph) => glyph.letter)
  const updated = includeCharactersInLatin(groups, characters)
  if (updated === groups) return false
  setGlyphGroups(updated)
  setText(getGroupsText(updated))
  return true
}

function createImageGlyphFromFile(fileInfo: ImageFileInfo): ImageGlyphData {
  return {
    type: 'image' as const,
    letter: fileInfo.letter || '',
    uid: generateImageGlyphUid(),
    selected: false,
    pendingApply: true,
    scale: 1,
    effectFlags: 0,
    rawSource: null,
    source: null,
    naturalWidth: 0,
    naturalHeight: 0,
    naturalTrimOffsetLeft: 0,
    naturalTrimOffsetTop: 0,
    x: 0,
    y: 0,
    page: -1,
    width: 0,
    height: 0,
    fontWidth: 0,
    fontHeight: 0,
    trimOffsetTop: 0,
    trimOffsetLeft: 0,
    canvasX: 0,
    canvasY: 0,
    kerning: {},
    adjustMetric: { xAdvance: 0, xOffset: 0, yOffset: 0 },
    fileName: fileInfo.fileName,
    fileType: fileInfo.fileType,
    buffer: opaqueObject(fileInfo.buffer),
    src: '',
  }
}

/**
 * Initialize image glyph off-store by loading and processing the image.
 * Mutates the provided glyph object directly (before it's added to store).
 */
async function initializeImageGlyphOffStore(
  imageGlyph: ImageGlyphData,
  buffer: ArrayBuffer,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(new Blob([buffer], { type: imageGlyph.fileType || 'application/octet-stream' }))
    const image = new Image()

    image.onload = async () => {
      try {
        const { naturalWidth, naturalHeight } = image
        const trimInfo = new TrimInfo(image)
        const previewUrl = URL.createObjectURL(await trimInfo.canvas.convertToBlob())

        imageGlyph.naturalWidth = naturalWidth
        imageGlyph.naturalHeight = naturalHeight
        imageGlyph.naturalTrimOffsetLeft = trimInfo.trimOffsetLeft
        imageGlyph.naturalTrimOffsetTop = trimInfo.trimOffsetTop
        imageGlyph.source =
          trimInfo.width > 0 && trimInfo.height > 0
            ? opaqueObject(trimInfo.canvas)
            : null
        imageGlyph.rawSource = imageGlyph.source
        imageGlyph.width = Math.round(trimInfo.width * imageGlyph.scale)
        imageGlyph.height = Math.round(trimInfo.height * imageGlyph.scale)
        imageGlyph.fontWidth = Math.round(naturalWidth * imageGlyph.scale)
        imageGlyph.fontHeight = Math.round(naturalHeight * imageGlyph.scale)
        imageGlyph.trimOffsetLeft = Math.round(trimInfo.trimOffsetLeft * imageGlyph.scale)
        imageGlyph.trimOffsetTop = Math.round(trimInfo.trimOffsetTop * imageGlyph.scale)
        imageGlyph.src = previewUrl
        resolve()
      } catch (error) {
        reject(error)
      } finally {
        URL.revokeObjectURL(src)
      }
    }

    image.onerror = () => {
      URL.revokeObjectURL(src)
      reject(new Error(`Failed to load image: ${imageGlyph.fileName}`))
    }

    image.src = src
  })
}

export function removeImage(index: number): void {
  const imageGlyphs = glyphStore$.imageGlyphs.get()

  if (index >= 0 && index < imageGlyphs.length) {
    const imageGlyph = imageGlyphs[index]
    if (imageGlyph.src) {
      URL.revokeObjectURL(imageGlyph.src)
    }
    glyphStore$.imageGlyphs.set(imageGlyphs.filter((_, i) => i !== index))
    incrementGlyphDataVersion()
    if (imageGlyph.selected) throttlePack()
  }
}

export interface ImageGlyphConfig {
  letter: string
  selected: boolean
  scale: number
  xOffset: number
  yOffset: number
  effectFlags: number
}

export function applyImageGlyphConfig(index: number, config: ImageGlyphConfig): void {
  const glyph = glyphStore$.imageGlyphs[index]
  const previous = glyph?.get()
  if (!previous || !Number.isFinite(config.scale) || config.scale < 0.01 || config.scale > 10 ||
      !Number.isFinite(config.xOffset) || !Number.isFinite(config.yOffset)) return
  const letter = Array.from(config.letter)[0] ?? ''
  const needsRender = previous.scale !== config.scale || previous.effectFlags !== (config.effectFlags & 15)
  const needsPack = previous.selected !== config.selected || previous.letter !== letter || previous.pendingApply
  batch(() => {
    glyph.letter.set(letter)
    glyph.selected.set(config.selected)
    glyph.scale.set(config.scale)
    glyph.fontWidth.set(Math.round(previous.naturalWidth * config.scale))
    glyph.fontHeight.set(Math.round(previous.naturalHeight * config.scale))
    glyph.adjustMetric.xOffset.set(config.xOffset)
    glyph.adjustMetric.yOffset.set(config.yOffset)
    glyph.effectFlags.set(config.effectFlags & 15)
    glyph.pendingApply.set(false)
    incrementGlyphDataVersion()
  })
  const charsetChanged = config.selected && ensureImageGlyphCharacters()
  if (charsetChanged) return
  if (needsRender) {
    void refreshImageGlyph(index)
    if (previous.selected && !config.selected) throttlePack()
  }
  else if (needsPack) throttlePack()
}

export function removeImageByData(imageGlyph: ImageGlyphData): void {
  const imageGlyphs = glyphStore$.imageGlyphs.get()
  const index = imageGlyphs.findIndex(
    (img) =>
      img.letter === imageGlyph.letter && img.fileName === imageGlyph.fileName,
  )

  if (index !== -1) {
    removeImage(index)
  }
}

export function setImageGlyphLetter(index: number, letter: string): void {
  const imageGlyphs = glyphStore$.imageGlyphs.get()

  if (index >= 0 && index < imageGlyphs.length) {
    glyphStore$.imageGlyphs[index].letter.set(Array.from(letter)[0] || '')
    ensureImageGlyphCharacters()
    incrementGlyphDataVersion()
    throttlePack()
  }
}

export function setImageGlyphSelected(index: number, selected: boolean): void {
  const imageGlyphs = glyphStore$.imageGlyphs.get()

  if (index >= 0 && index < imageGlyphs.length) {
    glyphStore$.imageGlyphs[index].selected.set(selected)
    if (selected) ensureImageGlyphCharacters()
    incrementGlyphDataVersion()
    throttlePack()
  }
}

export function setImageGlyphScale(index: number, scale: number): void {
  const glyph = glyphStore$.imageGlyphs[index]
  const image = glyph?.get()
  if (!image || !Number.isFinite(scale) || scale <= 0) return
  const nextScale = Math.max(0.01, Math.min(scale, 10))
  glyph.scale.set(nextScale)
  glyph.fontWidth.set(Math.round(image.naturalWidth * nextScale))
  glyph.fontHeight.set(Math.round(image.naturalHeight * nextScale))
  void refreshImageGlyph(index)
}

export function setImageGlyphEffectFlags(index: number, flags: number): void {
  if (!glyphStore$.imageGlyphs[index].get()) return
  glyphStore$.imageGlyphs[index].effectFlags.set(flags & 15)
  void refreshImageGlyph(index)
}

export function findImageGlyphIndex(letter: string): number {
  const imageGlyphs = glyphStore$.imageGlyphs.get()
  return imageGlyphs.findIndex((img) => img.letter === letter && img.selected)
}

// Glyph Property Modifications

function updateKerningOnNode(
  kerningNode: { set: (v: Record<string, number>) => void },
  currentKerning: Record<string, number>,
  nextLetter: string,
  value: number,
): void {
  const newKerning = { ...currentKerning }
  if (value === 0) {
    delete newKerning[nextLetter]
  } else {
    newKerning[nextLetter] = value
  }
  kerningNode.set(newKerning)
  incrementGlyphDataVersion()
}

export function setKerning(
  letter: string,
  nextLetter: string,
  value: number,
): void {
  // Image glyph first (consistent with getGlyphForLetter priority)
  const imageGlyphs = glyphStore$.imageGlyphs.get()
  const idx = imageGlyphs.findIndex(
    (img) => img.letter === letter && img.selected,
  )
  if (idx >= 0) {
    updateKerningOnNode(
      glyphStore$.imageGlyphs[idx].kerning,
      imageGlyphs[idx].kerning,
      nextLetter,
      value,
    )
    return
  }

  // Fallback: font glyph
  const glyph = glyphStore$.glyphs[letter].get()
  if (glyph) {
    updateKerningOnNode(
      glyphStore$.glyphs[letter].kerning,
      glyph.kerning,
      nextLetter,
      value,
    )
  }
}

export function batchSetKerning(updates: KerningUpdate[]): void {
  batch(() => {
    updates.forEach(({ letter, nextLetter, value }) => {
      setKerning(letter, nextLetter, value)
    })
  })
}

export function getKerning(letter: string, nextLetter: string): number {
  // Image glyph first (consistent with getGlyphForLetter priority)
  const imageGlyph = glyphStore$.imageGlyphs
    .get()
    .find((img) => img.letter === letter && img.selected)
  if (imageGlyph) {
    return imageGlyph.kerning[nextLetter] || 0
  }
  const glyph = glyphStore$.glyphs[letter].get()
  if (glyph) {
    return glyph.kerning[nextLetter] || 0
  }
  return 0
}

/**
 * Apply metric adjustments to an observable adjustMetric node.
 * Shared helper for both font and image glyph metric updates.
 */
function applyMetricUpdate(
  adjustMetricNode: {
    xAdvance: { set: (v: number) => void }
    xOffset: { set: (v: number) => void }
    yOffset: { set: (v: number) => void }
  },
  metric: Partial<MetricAdjustment>,
): void {
  batch(() => {
    if (metric.xAdvance !== undefined) {
      adjustMetricNode.xAdvance.set(metric.xAdvance)
    }
    if (metric.xOffset !== undefined) {
      adjustMetricNode.xOffset.set(metric.xOffset)
    }
    if (metric.yOffset !== undefined) {
      adjustMetricNode.yOffset.set(metric.yOffset)
    }
  })
}

export function setGlyphAdjustMetric(
  letter: string,
  metric: Partial<MetricAdjustment>,
): void {
  const glyph = glyphStore$.glyphs[letter].get()

  if (glyph) {
    applyMetricUpdate(glyphStore$.glyphs[letter].adjustMetric, metric)
    incrementGlyphDataVersion()
  }
}

export function setImageGlyphAdjustMetric(
  index: number,
  metric: Partial<MetricAdjustment>,
): void {
  const imageGlyphs = glyphStore$.imageGlyphs.get()

  if (index >= 0 && index < imageGlyphs.length) {
    applyMetricUpdate(glyphStore$.imageGlyphs[index].adjustMetric, metric)
    incrementGlyphDataVersion()
  }
}

// Glyph Data Access

export function getFontGlyph(letter: string): FontGlyphData | undefined {
  return glyphStore$.glyphs[letter].get()
}

export function getImageGlyph(index: number): ImageGlyphData | undefined {
  const imageGlyphs = glyphStore$.imageGlyphs.get()
  return imageGlyphs[index]
}

export function getAllFontGlyphs(): Record<string, FontGlyphData> {
  return glyphStore$.glyphs.get()
}

export function getAllImageGlyphs(): ImageGlyphData[] {
  return glyphStore$.imageGlyphs.get()
}

export function getSelectedImageGlyphs(): ImageGlyphData[] {
  return glyphStore$.imageGlyphs.get().filter((img) => img.selected)
}

export function getTotalGlyphCount(): number {
  const fontCount = Object.keys(glyphStore$.glyphs.get()).length
  const imageCount = glyphStore$.imageGlyphs
    .get()
    .filter((img) => img.selected).length
  return fontCount + imageCount
}

// Cleanup

export function clearAllImageGlyphs(): void {
  const imageGlyphs = glyphStore$.imageGlyphs.get()

  imageGlyphs.forEach((img) => {
    if (img.src) {
      URL.revokeObjectURL(img.src)
    }
  })

  glyphStore$.imageGlyphs.set([])
}

export function resetAllGlyphs(): void {
  clearAllImageGlyphs()
  batch(() => {
    glyphStore$.packing.previewRevision.set(0)
    setPackCanvases([])
    glyphStore$.glyphs.set({})
  })
}
