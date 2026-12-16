let fontTargetCache: HTMLStyleElement
let loadDiv: HTMLDivElement
const fontFaces = new Map<string, { url: string; isVariable: boolean }>()

export function clearFontFaces(): void {
  fontFaces.forEach(({ url }) => URL.revokeObjectURL(url))
  fontFaces.clear()
  if (fontTargetCache) fontTargetCache.textContent = ''
}

/** Register a browser font face and wait until it is available. */
export default async function updateFontFace(
  name: string,
  url: string,
  isVariable = false,
): Promise<void> {
  const previous = fontFaces.get(name)
  if (previous && previous.url !== url) URL.revokeObjectURL(previous.url)
  fontFaces.set(name, { url, isVariable })
  const css = Array.from(fontFaces, ([family, face]) => {
    const safeName = family.replace(/"/g, '\\"')
    const safeUrl = encodeURI(face.url)
    const fontWeightRule = face.isVariable ? '\n        font-weight: 1 999;' : ''
    const fontStretchRule = face.isVariable ? '\n        font-stretch: 25% 200%;' : ''
    return `@font-face {
        font-family: "${safeName}";
        src: url("${safeUrl}") format('truetype');${fontWeightRule}${fontStretchRule}
    }`
  }).join('\n')

  if (!fontTargetCache) {
    const textNode = document.createTextNode(`A`)
    fontTargetCache = document.createElement('style')
    loadDiv = document.createElement('div')
    document.head.appendChild(fontTargetCache)
    fontTargetCache.textContent = css
    loadDiv.appendChild(textNode)
    loadDiv.style.position = 'absolute'
    loadDiv.style.left = '-1000px'
    loadDiv.style.top = '-1000px'
    loadDiv.style.opacity = '0'
    loadDiv.style.fontSize = '12px'
    loadDiv.style.pointerEvents = 'none'
    document.body.appendChild(loadDiv)
  } else {
    fontTargetCache.textContent = css
  }
  loadDiv.style.fontFamily = name

  // Use FontFace API to detect when font is loaded
  try {
    await document.fonts.load(`12px "${name}"`)
  } catch {
    // Fallback: if fonts.load fails, wait briefly for the CSS @font-face to apply
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}
