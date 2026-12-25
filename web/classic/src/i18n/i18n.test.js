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

import { expect, test } from 'bun:test';
import { createInstance } from 'i18next';
import { createLanguageController } from './i18n';

const french = { translation: { 首页: 'Accueil' } };

async function fixture(loaders = {}, initialLanguage = 'en') {
  const instance = createInstance();
  await instance.init({
    resources: {},
    lng: 'zh-CN',
    load: 'currentOnly',
    fallbackLng: 'zh-CN',
  });
  const remembered = [];
  const changes = [];
  const { initialize, requestLanguage } = createLanguageController(
    instance,
    {
      'zh-CN': () => import('./locales/zh-CN.json'),
      en: () => import('./locales/en.json'),
      ja: () => import('./locales/ja.json'),
      fr: async () => french,
      ...loaders,
    },
    (lang) => remembered.push(lang),
  );
  if (initialLanguage) await initialize(initialLanguage);
  instance.on('languageChanged', (lang) => changes.push(lang));
  return { instance, initialize, requestLanguage, remembered, changes };
}

for (const lastChoice of ['zh-CN', 'en']) {
  test(`a late French bundle cannot override a final choice of ${lastChoice}`, async () => {
    const slow = Promise.withResolvers();
    const { instance, requestLanguage, changes, remembered } = await fixture({
      fr: () => slow.promise,
    });
    const saved = [];
    const pending = requestLanguage('fr', { save: (lang) => saved.push(lang) });
    await requestLanguage(lastChoice);
    slow.resolve(french);

    expect(await pending).toBe(false);
    expect(instance.language).toBe(lastChoice);
    expect(instance.resolvedLanguage).toBe(lastChoice);
    expect(changes).toEqual(lastChoice === 'en' ? [] : [lastChoice]);
    expect(remembered).toEqual([lastChoice]);
    expect(saved).toEqual([]);
  });
}

test('a failed save cannot roll back a newer choice, and queued saves coalesce', async () => {
  const { instance, requestLanguage, changes, remembered } = await fixture();
  const started = Promise.withResolvers();
  const first = Promise.withResolvers();
  const saved = [];
  const save = (lang) => {
    saved.push(lang);
    if (lang === 'fr') {
      started.resolve();
      return first.promise;
    }
  };

  const old = requestLanguage('fr', { save });
  await started.promise;
  const changed = Promise.withResolvers();
  instance.on('languageChanged', changed.resolve);
  const intermediate = requestLanguage('zh-CN', { save });
  await changed.promise;
  const latest = requestLanguage('ja', { save });
  const ready = Promise.withResolvers();
  instance.on('languageChanged', ready.resolve);
  await ready.promise;
  expect(saved).toEqual(['fr']);
  first.reject(new Error('save failed'));

  expect(await Promise.all([old, intermediate, latest])).toEqual([
    false,
    false,
    true,
  ]);
  expect(saved).toEqual(['fr', 'ja']);
  expect(changes).toEqual(['fr', 'zh-CN', 'ja']);
  expect(instance.language).toBe('ja');
  expect(remembered.at(-1)).toBe('ja');
});

test('only the current save can roll back the language and local preference', async () => {
  const { instance, requestLanguage, remembered } = await fixture();
  const save = async () => {
    throw new Error('save failed');
  };
  await expect(requestLanguage('fr', { save })).rejects.toThrow('save failed');
  expect(instance.language).toBe('en');
  expect(remembered).toEqual(['fr', 'en']);
});

test('an account preference cannot supersede an explicit selection in flight', async () => {
  const slow = Promise.withResolvers();
  const { instance, requestLanguage, remembered } = await fixture({
    fr: () => slow.promise,
  });
  const pending = requestLanguage('fr');
  await requestLanguage('zh-CN', { fromUserSettings: true });
  slow.resolve(french);
  await pending;
  expect(instance.language).toBe('fr');
  expect(remembered).toEqual(['fr']);
});

test('a newer account preference can cancel a pending sync by returning to English', async () => {
  const slow = Promise.withResolvers();
  const { instance, requestLanguage, remembered } = await fixture({
    fr: () => slow.promise,
  });
  const options = { fromUserSettings: true };
  const pending = requestLanguage('fr', options);
  await requestLanguage('en', options);
  slow.resolve(french);
  expect(await pending).toBe(false);
  expect(instance.resolvedLanguage).toBe('en');
  expect(remembered).toEqual(['en']);
});

test('a failed Japanese import leaves English active and retries on reselection', async () => {
  let reads = 0;
  const { instance, requestLanguage, remembered, changes } = await fixture({
    ja: async () => {
      if (++reads === 1) throw new Error('offline');
      return import('./locales/ja.json');
    },
  });
  const saved = [];
  const save = (lang) => saved.push(lang);
  await expect(requestLanguage('ja', { save })).rejects.toThrow('offline');
  expect(instance.language).toBe('en');
  expect(instance.t('首页')).toBe('Home');
  expect(instance.hasResourceBundle('ja', 'translation')).toBe(false);
  expect(remembered).toEqual([]);
  expect(saved).toEqual([]);

  await requestLanguage('ja', { save });
  expect(reads).toBe(2);
  expect(instance.language).toBe('ja');
  expect(instance.resolvedLanguage).toBe('ja');
  expect(instance.t('首页')).toBe('ホーム');
  expect(changes).toEqual(['ja']);
  expect(remembered).toEqual(['ja']);
  expect(saved).toEqual(['ja']);
});

test('concurrent requests share the same import and only the latest commits', async () => {
  let reads = 0;
  const slow = Promise.withResolvers();
  const { requestLanguage, changes, remembered } = await fixture({
    fr: () => {
      reads++;
      return slow.promise;
    },
  });
  const first = requestLanguage('fr');
  const second = requestLanguage('fr');
  slow.resolve(french);
  expect(await Promise.all([first, second])).toEqual([false, true]);
  expect(reads).toBe(1);
  expect(changes).toEqual(['fr']);
  expect(remembered).toEqual(['fr']);
});

test('startup falls back on an empty bundle and allows an explicit retry', async () => {
  let reads = 0;
  const { instance, requestLanguage, remembered } = await fixture(
    {
      ja: async () =>
        ++reads === 1 ? { translation: {} } : import('./locales/ja.json'),
    },
    'ja',
  );
  await requestLanguage('ja', { fromUserSettings: true });
  expect(instance.language).toBe('zh-CN');
  expect(instance.resolvedLanguage).toBe('zh-CN');
  expect(remembered).toEqual([]);
  await requestLanguage('ja');
  expect(reads).toBe(2);
  expect(instance.t('首页')).toBe('ホーム');
});

test('startup can retry after both target and fallback failed', async () => {
  let offline = true;
  const load = async () => {
    if (offline) throw new Error('offline');
    return french;
  };
  const { instance, initialize } = await fixture(
    { fr: load, 'zh-CN': load },
    null,
  );
  await expect(initialize('fr')).rejects.toThrow('offline');
  offline = false;
  await initialize('fr');
  expect(instance.resolvedLanguage).toBe('fr');
  expect(instance.t('首页')).toBe('Accueil');
});

test('two failed saves roll back to the last confirmed language', async () => {
  const { instance, requestLanguage, remembered } = await fixture();
  const started = Promise.withResolvers();
  const first = Promise.withResolvers();
  const old = requestLanguage('fr', {
    save: () => {
      started.resolve();
      return first.promise;
    },
  });
  await started.promise;
  const latest = requestLanguage('zh-CN', {
    save: async () => {
      throw new Error('save failed');
    },
  });
  first.reject(new Error('old save failed'));
  expect(await old).toBe(false);
  await expect(latest).rejects.toThrow('save failed');
  expect(instance.language).toBe('en');
  expect(remembered.at(-1)).toBe('en');
});
