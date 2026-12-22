import type { RuntimeLayer } from '@snowb/export-core';

const RUNTIME_EDGE_MARGIN = 1;

/** Include one transparent pixel of the existing atlas gap in the runtime quad. */
export function extendRuntimeLayer(layer: RuntimeLayer): RuntimeLayer {
  return {
    ...layer,
    x: layer.x - RUNTIME_EDGE_MARGIN,
    y: layer.y - RUNTIME_EDGE_MARGIN,
    width: layer.width + RUNTIME_EDGE_MARGIN * 2,
    height: layer.height + RUNTIME_EDGE_MARGIN * 2
  };
}
