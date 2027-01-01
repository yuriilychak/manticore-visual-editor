import { BitmapFontEngine } from '@snowb/font-engine';
import { t } from 'i18next';

import { getPatternImage } from './store/style-setter-factory';

let active: BitmapFontEngine | undefined;

export function mountEngine() {
  const session = new BitmapFontEngine(getPatternImage,window.manticore?.nativeFonts);
  session.initialize();
  active = session;
  return () => {
    if (active === session) active = undefined;
    session.dispose();
  };
}
export function engine() {
  if (!active) throw new Error(t('bitmapFont.editorClosed'));
  return active;
}
