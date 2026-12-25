// Worker-owned faces are released when the session terminates the worker.
export async function registerWorkerFace(family: string, bytes: ArrayBuffer) {
  const scope = self as typeof self & { fonts?: FontFaceSet };
  if (scope.fonts && typeof FontFace !== 'undefined') {
    try {
      const face = await new FontFace(family, bytes).load();
      scope.fonts.add(face);
    } catch {
      // Chromium may reject a source that fontkit can still render as outlines.
    }
  }
}
