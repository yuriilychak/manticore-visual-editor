import { beforeAll } from '@jest/globals';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from '../../../../../../../../../public/locales/en.json';
import es from '../../../../../../../../../public/locales/es.json';

beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: false,
    resources: { en: { translation: en }, es: { translation: es } },
    interpolation: { escapeValue: false }
  });
});
