import { readFileSync, writeFileSync } from 'node:fs';
import { supportedLanguages } from '../src/i18n/language.js';

const noteKey = /^wendao\.riddle\.(q\d+)\.explanation$/;

// Vite 在解析 JSON 之前去掉注疏，语言包与源码映射都不应带上谜底。
export const daoRiddleLocales = {
  name: 'wendao-public-locales',
  enforce: 'pre',
  load(id) {
    const file = id.split('?')[0];
    if (!/\/src\/i18n\/locales\/[^/]+\.json$/.test(file)) return null;
    const locale = JSON.parse(readFileSync(file, 'utf8'));
    for (const key of Object.keys(locale.translation)) {
      if (noteKey.test(key)) delete locale.translation[key];
    }
    return JSON.stringify(locale);
  },
};

// 改动注疏后用 go generate ./pkg/wendao 更新后端内嵌的七语小词表。
if (import.meta.main) {
  const notes = {};
  for (const lang of supportedLanguages) {
    const file = new URL(`../src/i18n/locales/${lang}.json`, import.meta.url);
    const { translation } = JSON.parse(readFileSync(file, 'utf8'));
    for (const [key, value] of Object.entries(translation)) {
      const match = noteKey.exec(key);
      if (match) (notes[match[1]] ??= {})[lang] = value;
    }
  }
  writeFileSync(
    new URL('../../../pkg/wendao/dao_riddle_notes.json', import.meta.url),
    JSON.stringify(notes, null, 2) + '\n',
  );
}
