import { getPatternImage } from '@bitmap-font/store/style-setter-factory';
import { BitmapFontEngine } from '@snowb/font-engine';

let session: BitmapFontEngine | undefined;
export function engine() {
  if (!session) {
    session = new BitmapFontEngine((target) => getPatternImage(target));
    session.initialize();
  }
  return session;
}
export function mountEngine() {
  const current = engine();
  return () => {
    current.dispose();
    session = undefined;
  };
}
