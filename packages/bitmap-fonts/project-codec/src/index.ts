/** UI-independent binary primitives used by project format codecs. */
export { ensureUint8Array, uint8ArrayToArrayBuffer } from './bufferUtils'
export { base64ToArrayBuffer } from './base64'
export { default as getVersionNumber } from './getVersionNumber'
export { default as validateLittera } from './littera/schema/index.js'
export * from './littera/schema/index.js'
