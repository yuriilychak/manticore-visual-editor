import { BitmapFontEngine } from '@snowb/font-engine';

import { getPatternImage } from './store/legend/stores/style-setter-factory';

let active: BitmapFontEngine | undefined;

export function mountEngine() {
  const session = new BitmapFontEngine(getPatternImage);
  session.initialize();
  active = session;
  return () => {
    if (active === session) active = undefined;
    session.dispose();
  };
}
export function engine() {
  if (!active) throw new Error('Font editor is closed');
  return active;
}
