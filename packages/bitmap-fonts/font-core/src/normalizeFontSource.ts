const SFNT = new Set([0x00010000, 0x4f54544f, 0x74727565, 0x74797031]);
const WOFF = 0x774f4646;
const WOFF2 = 0x774f4632;

/** Convert an IPC font payload into bytes accepted by FontFace and fontkit. */
export function normalizeFontSource(source: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  const bytes =
    source instanceof ArrayBuffer
      ? new Uint8Array(source)
      : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  if (bytes.byteLength < 4) throw new Error('Font source is empty or truncated.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = view.getUint32(0);
  if (SFNT.has(signature) || signature === WOFF || signature === WOFF2 || signature === 0x74746366)
    return bytes.slice().buffer;

  // EOT keeps the sfnt payload at the end. Import supports EOT, but FontFace
  // does not accept the wrapper itself.
  if (bytes.byteLength >= 12) {
    const fontSize = view.getUint32(4, true);
    const start = bytes.byteLength - fontSize;
    if (fontSize >= 4 && start >= 8 && SFNT.has(view.getUint32(start))) return bytes.slice(start).buffer;
  }
  throw new Error('Unsupported or invalid font source.');
}
