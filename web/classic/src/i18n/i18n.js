/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { normalizeLanguage, supportedLanguages } from './language';

const localeLoaders = {
  'zh-CN': () => import('./locales/zh-CN.json'),
  'zh-TW': () => import('./locales/zh-TW.json'),
  en: () => import('./locales/en.json'),
  fr: () => import('./locales/fr.json'),
  ru: () => import('./locales/ru.json'),
  ja: () => import('./locales/ja.json'),
  vi: () => import('./locales/vi.json'),
};

function resolveSupportedLocale(language) {
  if (!language) {
    return null;
  }
  const normalized = normalizeLanguage(language);
  if (localeLoaders[normalized]) {
    return normalized;
  }
  const base = String(normalized).split('-')[0].toLowerCase();
  const matched = supportedLanguages.find(
    (lang) => lang.toLowerCase() === base,
  );
  return matched || null;
}

function detectInitialLanguage() {
  if (typeof window === 'undefined') {
    return 'zh-CN';
  }
  try {
    const rawUser = window.localStorage.getItem('user');
    if (rawUser) {
      const user = JSON.parse(rawUser);
      if (user?.setting) {
        const settings = JSON.parse(user.setting);
        const userLang = resolveSupportedLocale(settings?.language);
        if (userLang) {
          return userLang;
        }
      }
    }
  } catch {
    // Ignore storage/parse errors
  }

  try {
    const saved = resolveSupportedLocale(
      window.localStorage.getItem('i18nextLng'),
    );
    if (saved) {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }

  if (typeof navigator !== 'undefined') {
    const candidates = Array.isArray(navigator.languages)
      ? navigator.languages
      : [navigator.language];
    for (const candidate of candidates) {
      const matched = resolveSupportedLocale(candidate);
      if (matched) {
        return matched;
      }
    }
  }

  return 'zh-CN';
}

const lazyLocaleBackend = {
  type: 'backend',
  init() {},
  read(language, _namespace, callback) {
    const target = resolveSupportedLocale(language) || 'zh-CN';
    const loader = localeLoaders[target] || localeLoaders['zh-CN'];
    loader()
      .then((mod) => {
        const payload = mod?.default || mod;
        callback(null, payload?.translation || payload || {});
      })
      .catch((error) => {
        callback(error, null);
      });
  },
};

const initialLanguage = detectInitialLanguage();

export const i18nReady = i18n
  .use(lazyLocaleBackend)
  .use(initReactI18next)
  .init({
    lng: initialLanguage,
    load: 'currentOnly',
    supportedLngs: supportedLanguages,
    fallbackLng: 'zh-CN',
    ns: ['translation'],
    defaultNS: 'translation',
    nsSeparator: false,
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  });

if (typeof window !== 'undefined') {
  window.__i18n = i18n;
}

export default i18n;
