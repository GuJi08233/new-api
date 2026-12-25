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

const fallbackLanguage = 'zh-CN';

export function createLanguageController(instance, loaders, rememberLanguage) {
  const loading = new Map();
  let revision = 0;
  let selecting = false;
  let lastSave = Promise.resolve();
  let preferredLanguage;
  let confirmedLanguage;

  async function ensureLocale(language) {
    if (instance.hasResourceBundle(language, 'translation')) return;
    if (!loading.has(language)) {
      const pending = loaders[language]()
        .then((mod) => {
          const { translation } = mod.default || mod;
          if (
            !translation ||
            typeof translation !== 'object' ||
            Array.isArray(translation) ||
            !Object.keys(translation).length
          ) {
            throw new Error(`Invalid locale: ${language}`);
          }
          instance.addResourceBundle(language, 'translation', translation);
        })
        .finally(() => loading.delete(language));
      loading.set(language, pending);
    }
    return loading.get(language);
  }

  async function initialize(language) {
    preferredLanguage = language;
    const [target, fallback] = await Promise.allSettled([
      ensureLocale(language),
      ensureLocale(fallbackLanguage),
    ]);
    if (target.status === 'rejected' && fallback.status === 'rejected') {
      throw target.reason;
    }
    confirmedLanguage =
      target.status === 'fulfilled' ? language : fallbackLanguage;
    await instance.changeLanguage(confirmedLanguage);
  }

  async function requestLanguage(language, { save, fromUserSettings } = {}) {
    const target = resolveSupportedLocale(language);
    if (!target) return false;
    if (fromUserSettings) {
      if (selecting) return false;
      if (preferredLanguage === target) {
        if (instance.resolvedLanguage === target) rememberLanguage(target);
        return false;
      }
      preferredLanguage = target;
    }

    // Even reselecting the current language cancels an older pending load.
    const request = ++revision;
    selecting = !fromUserSettings;
    try {
      await ensureLocale(target);
      if (request !== revision) return false;
      if (target !== instance.resolvedLanguage) {
        await instance.changeLanguage(target);
        if (request !== revision) return false;
      }
      rememberLanguage(target);
      if (save) {
        // Serialize writes and skip choices superseded while waiting in line.
        const saving = lastSave.then(async () => {
          if (request !== revision) return false;
          if (target === confirmedLanguage && target === preferredLanguage) {
            return false;
          }
          await save(target);
          // A completed write is the rollback point for the next queued save.
          confirmedLanguage = target;
          return true;
        });
        lastSave = saving.catch(() => {});
        if (!(await saving) || request !== revision) return false;
      } else {
        confirmedLanguage = target;
      }
      preferredLanguage = target;
      return true;
    } catch (error) {
      if (request !== revision) return false;
      if (
        instance.resolvedLanguage === target &&
        confirmedLanguage !== target
      ) {
        await instance.changeLanguage(confirmedLanguage);
        if (request !== revision) return false;
        rememberLanguage(confirmedLanguage);
      }
      throw error;
    } finally {
      if (request === revision) selecting = false;
    }
  }

  return { initialize, requestLanguage };
}

const initialLanguage = detectInitialLanguage();
const controller = createLanguageController(i18n, localeLoaders, (language) => {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem('i18nextLng', language);
  }
});

export const requestLanguage = controller.requestLanguage;
export const retryInitialLanguage = () =>
  controller.initialize(initialLanguage);

// Load bundles explicitly so changeLanguage never starts a delayed backend read.
export const i18nReady = i18n
  .use(initReactI18next)
  .init({
    resources: {},
    lng: fallbackLanguage,
    load: 'currentOnly',
    supportedLngs: supportedLanguages,
    fallbackLng: fallbackLanguage,
    ns: ['translation'],
    defaultNS: 'translation',
    nsSeparator: false,
    interpolation: {
      escapeValue: false,
    },
    react: {
      useSuspense: false,
    },
  })
  .then(retryInitialLanguage);

if (typeof window !== 'undefined') {
  window.__i18n = i18n;
}

export default i18n;
