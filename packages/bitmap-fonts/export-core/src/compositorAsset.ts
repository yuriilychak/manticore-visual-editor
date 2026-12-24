const WASM_URL = new URL('../core/target/wasm32-unknown-unknown/release/bitmap_font_compositor.wasm', import.meta.url);

export async function loadCompositorBytes(): Promise<ArrayBuffer> {
  const response = await fetch(WASM_URL);
  if (!response.ok) throw new Error(`Could not load bitmap font compositor: ${response.status}`);
  return response.arrayBuffer();
}
