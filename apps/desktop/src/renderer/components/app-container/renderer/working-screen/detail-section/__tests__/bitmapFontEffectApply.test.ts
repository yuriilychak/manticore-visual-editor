import { applyEffectDraft, effectDraft$, fillDraftActions, resetEffectDraft, setEffectDraft, setEffectEnabled } from '../BitmapFontDetails/editor/store/legend/stores/effectDraftStore'
import { resetStyleStore, styleStore$ } from '../BitmapFontDetails/editor/store/legend/stores/styleStore'

jest.mock('@snowb/project-codec', () => ({
  base64ToArrayBuffer: () => new ArrayBuffer(0),
}))
jest.mock('@snowb/font-core', () => ({}))
jest.mock('@snowb/browser-core', () => ({}))

beforeEach(() => {
  resetStyleStore()
  resetEffectDraft()
})

test('fill edits stay in the draft until Apply', () => {
  const original = styleStore$.style.fill.color.get()
  fillDraftActions.setColor('#ff0000')

  expect(effectDraft$.fill.color.get()).toBe('#ff0000')
  expect(styleStore$.style.fill.color.get()).toBe(original)
  expect(effectDraft$.dirty.fill.get()).toBe(true)

  applyEffectDraft('fill')
  expect(styleStore$.style.fill.color.get()).toBe('#ff0000')
  expect(effectDraft$.dirty.fill.get()).toBe(false)
})

test('enabling a shadow and editing it commit together', () => {
  const original = styleStore$.style.shadow.blur.get()
  setEffectEnabled('shadow', true)
  setEffectDraft('shadow', { blur: 12 })

  expect(styleStore$.style.useShadow.get()).toBe(false)
  expect(styleStore$.style.shadow.blur.get()).toBe(original)

  applyEffectDraft('shadow')
  expect(styleStore$.style.useShadow.get()).toBe(true)
  expect(styleStore$.style.shadow.blur.get()).toBe(12)
})
