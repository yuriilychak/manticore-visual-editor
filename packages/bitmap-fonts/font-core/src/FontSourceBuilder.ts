import { FontkitFontAdapter } from './FontkitFontAdapter';
import { TtfFromTtcBuilder } from './TtfFromTtcBuilder';

export class FontSourceBuilder {
  static readonly #SFNT = new Set([0x00010000, 0x4f54544f, 0x74727565, 0x74797031]);
  static readonly #WOFF = 0x774f4646;
  static readonly #WOFF2 = 0x774f4632;

  readonly #source: ArrayBuffer | ArrayBufferView;
  readonly #fallback?: string;

  constructor(source: ArrayBuffer | ArrayBufferView, fallback?: string) {
    this.#source = source;
    this.#fallback = fallback;
  }

  build() {
    const font = this.#normalizeFontSource();
    const opentype = FontkitFontAdapter.create(font);
    const { names } = opentype;
    const family =
      [names.fullName, names.postScriptName, names.fontFamily]
        .map((entry) => entry?.[Object.keys(entry)[0]])
        .find(Boolean) || this.#fallback;
    if (!family) throw new Error('Font has no identifiable name.');

    const variationAxes = opentype.variationAxes.length ? opentype.variationAxes : undefined;
    const variationInstances = opentype.variationInstances.length ? opentype.variationInstances : undefined;
    const defaultVariationSettings = Object.fromEntries(
      opentype.variationAxes.map((axis) => [axis.tag, axis.defaultValue])
    );
    return { font, family, opentype, variationAxes, variationInstances, defaultVariationSettings };
  }

  /** Convert an IPC payload into a single font accepted by FontFace and fontkit. */
  #normalizeFontSource(): ArrayBuffer {
    const source = this.#source;
    const bytes =
      source instanceof ArrayBuffer
        ? new Uint8Array(source)
        : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
    if (bytes.byteLength < 4) throw new Error('Font source is empty or truncated.');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const signature = view.getUint32(0);
    if (
      FontSourceBuilder.#SFNT.has(signature) ||
      signature === FontSourceBuilder.#WOFF ||
      signature === FontSourceBuilder.#WOFF2
    )
      return bytes.slice().buffer;

    if (TtfFromTtcBuilder.isTtcFile(view)) return new TtfFromTtcBuilder(view).build();

    // EOT stores its sfnt payload at the end. FontFace cannot load the wrapper.
    if (bytes.byteLength >= 12) {
      const fontSize = view.getUint32(4, true);
      const start = bytes.byteLength - fontSize;
      if (fontSize >= 4 && start >= 8 && FontSourceBuilder.#SFNT.has(view.getUint32(start))) {
        return bytes.slice(start).buffer;
      }
    }
    throw new Error('Unsupported or invalid font source.');
  }
}
