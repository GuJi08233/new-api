/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLASSIC_ROOT = path.resolve(__dirname, '../..');
const LOCALES = ['en', 'fr', 'ja', 'ru', 'vi', 'zh-CN', 'zh-TW'];
const GAME_START_KEY = '+1 · {{count}}连吃';
const GAME_END_KEY = '黄忠';
const EXPECTED_GAME_KEY_COUNT = 63;
const INTERPOLATION_RE = /{{\s*([^{}]+?)\s*}}/g;

const skipWhitespace = (source, index) => {
  while (/\s/.test(source[index] ?? '')) {
    index += 1;
  }
  return index;
};

const findDuplicateKeys = (source) => {
  const duplicates = [];
  let index = 0;

  const parseString = () => {
    const start = index;
    index += 1;
    while (index < source.length) {
      if (source[index] === '\\') {
        index += 2;
        continue;
      }
      if (source[index] === '"') {
        index += 1;
        return JSON.parse(source.slice(start, index));
      }
      index += 1;
    }
    throw new SyntaxError('Unterminated JSON string');
  };

  const parseValue = () => {
    index = skipWhitespace(source, index);
    if (source[index] === '{') {
      parseObject();
      return;
    }
    if (source[index] === '[') {
      parseArray();
      return;
    }
    if (source[index] === '"') {
      parseString();
      return;
    }
    while (index < source.length && !/[,\]}\s]/.test(source[index])) {
      index += 1;
    }
  };

  const parseObject = () => {
    index += 1;
    const keys = new Set();
    index = skipWhitespace(source, index);
    if (source[index] === '}') {
      index += 1;
      return;
    }
    while (index < source.length) {
      index = skipWhitespace(source, index);
      if (source[index] !== '"') {
        throw new SyntaxError('Expected JSON object key');
      }
      const key = parseString();
      if (keys.has(key)) {
        duplicates.push(key);
      }
      keys.add(key);
      index = skipWhitespace(source, index);
      if (source[index] !== ':') {
        throw new SyntaxError('Expected JSON object separator');
      }
      index += 1;
      parseValue();
      index = skipWhitespace(source, index);
      if (source[index] === '}') {
        index += 1;
        return;
      }
      if (source[index] !== ',') {
        throw new SyntaxError('Expected JSON object delimiter');
      }
      index += 1;
    }
    throw new SyntaxError('Unterminated JSON object');
  };

  const parseArray = () => {
    index += 1;
    index = skipWhitespace(source, index);
    if (source[index] === ']') {
      index += 1;
      return;
    }
    while (index < source.length) {
      parseValue();
      index = skipWhitespace(source, index);
      if (source[index] === ']') {
        index += 1;
        return;
      }
      if (source[index] !== ',') {
        throw new SyntaxError('Expected JSON array delimiter');
      }
      index += 1;
    }
    throw new SyntaxError('Unterminated JSON array');
  };

  parseValue();
  index = skipWhitespace(source, index);
  if (index !== source.length) {
    throw new SyntaxError('Unexpected JSON content');
  }
  return duplicates;
};

const readLocale = (lang) => {
  const filePath = path.join(CLASSIC_ROOT, 'src/i18n/locales', `${lang}.json`);
  const source = fs.readFileSync(filePath, 'utf8');
  return {
    data: JSON.parse(source),
    duplicates: findDuplicateKeys(source),
  };
};

const gameKeysFrom = (translation) => {
  const keys = Object.keys(translation);
  const start = keys.indexOf(GAME_START_KEY);
  const end = keys.indexOf(GAME_END_KEY);
  if (start < 0 || end < start) {
    throw new Error(`Game locale block is missing in ${GAME_START_KEY}`);
  }
  return keys.slice(start, end + 1);
};

const interpolationVariables = (value) =>
  [
    ...new Set([...value.matchAll(INTERPOLATION_RE)].map((match) => match[1])),
  ].sort();

describe('game locale parity invariants', () => {
  test('all seven locale JSON files have no duplicate keys', () => {
    for (const lang of LOCALES) {
      expect(readLocale(lang).duplicates).toEqual([]);
    }
  });

  test('all seven locales expose the same 63 game keys with non-empty values', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    const englishKeys = gameKeysFrom(locales.en);

    expect(englishKeys).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const lang of LOCALES) {
      const gameKeys = gameKeysFrom(locales[lang]);
      expect([...gameKeys].sort()).toEqual([...englishKeys].sort());
      for (const key of englishKeys) {
        expect(typeof locales[lang][key]).toBe('string');
        expect(locales[lang][key].trim().length).toBeGreaterThan(0);
      }
    }
  });

  test('game translations preserve the English interpolation variable set', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    const englishKeys = gameKeysFrom(locales.en);

    for (const lang of LOCALES) {
      for (const key of englishKeys) {
        expect(interpolationVariables(locales[lang][key])).toEqual(
          interpolationVariables(locales.en[key]),
        );
      }
    }
  });
});
