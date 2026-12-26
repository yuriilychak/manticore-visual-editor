import { BitmapFontEngine } from '@snowb/font-engine';
import { getPatternImage } from 'src/store/legend/stores/style-setter-factory';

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
