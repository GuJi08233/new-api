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

import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getCodexText,
  getCodexTitleNames,
} from '../pages/Games/wendao/journey/text';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLASSIC_ROOT = path.resolve(__dirname, '../..');
const LOCALES = ['en', 'fr', 'ja', 'ru', 'vi', 'zh-CN', 'zh-TW'];
const GAME_START_KEY = '+1 · {{count}}连吃';
const GAME_END_KEY = '黄忠';
const EXPECTED_GAME_KEY_COUNT = 63;
const PYRAMID_KEY_COUNT = 63;
const KNIGHTS_TOUR_KEY_COUNT = 63;
const TAKUZU_KEY_COUNT = 63;
const PROTECTED_GAME_BLOCK_SHA256 = {
  en: '400d7a40c2d4b73c03549580ecb1db7c3c097066464d2fa72f1e77117175d596',
  fr: '9f85918385ecb70b00d271d6aa7c3e98b18f68fa22deb5087d3c94b46717b8d7',
  ja: '70fbac533f36a2b4d79fd8b5de745e4b3e5ec628090feaf3f28e110da921155c',
  ru: 'f2b6fb97329da424d7dc167f9d73b4850f2ec621f52a1c11098cd29156aa759c',
  vi: '6869d52cbf6102b44de73ab4d35de4f933dcd8f344b10014e34f8d7db4f77332',
  'zh-CN': '39e1082a7dade56a2937c7055a0685b8e3ec0a3699732a9b50240a780b8ed4af',
  'zh-TW': '55425edb96af2faf0fbe553d046179c2835b8292c3cc1f35507ada59ec28d177',
};
const ALLIANCE_VAULT_GUIDE_PREFIX = 'wendao.allianceVaultGuide.';
const ALLIANCE_VAULT_GUIDE_KEY_COUNT = 63;
const SECT_BRIEF_PREFIX = 'wendao.sectBrief.';
const SECT_BRIEF_KEY_COUNT = 63;
const BEAST_ADVISOR_PREFIX = 'wendao.beastAdvisor.';
const BEAST_ADVISOR_KEY_COUNT = 68;
const RIFT_CODEX_PREFIX = 'wendao.riftCodex.';
const ROAD_ADVISOR_PREFIX = 'games.wendao.roadAdvisor.';
const RIFT_CODEX_KEY_COUNT = 59;
const MEDITATION_ADVISOR_PREFIX = 'games.wendao.meditationAdvisor.';
const INTERPOLATION_RE = /{{\s*([^{}]+?)\s*}}/g;
const DAO_CARD_KEYS = [
  'wendao.daoCard.kicker',
  'wendao.daoCard.heading',
  'wendao.daoCard.shareTitle',
  'wendao.daoCard.shareRealm',
  'wendao.daoCard.shareClass',
  'wendao.daoCard.shareTitleLine',
  'wendao.daoCard.shareSeals',
  'wendao.daoCard.shareGear',
  'wendao.daoCard.shareBeast',
  'wendao.daoCard.shareTower',
  'wendao.daoCard.shareCodex',
  'wendao.daoCard.shareWins',
  'wendao.daoCard.unknown',
  'wendao.daoCard.noTitle',
  'wendao.daoCard.none',
  'wendao.daoCard.stage',
  'wendao.daoCard.layerSuffix',
  'wendao.daoCard.seals',
  'wendao.daoCard.sealLit',
  'wendao.daoCard.sealEmpty',
  'wendao.daoCard.gear',
  'wendao.daoCard.set',
  'wendao.daoCard.noSet',
  'wendao.daoCard.beast',
  'wendao.daoCard.awaken',
  'wendao.daoCard.resonance',
  'wendao.daoCard.tower',
  'wendao.daoCard.floor',
  'wendao.daoCard.weekFloor',
  'wendao.daoCard.codex',
  'wendao.daoCard.spiritTree',
  'wendao.daoCard.copyText',
  'wendao.daoCard.copy',
  'wendao.daoCard.copied',
  'wendao.daoCard.manual',
  'wendao.daoCard.loadFailed',
  'wendao.daoCard.contribution',
  'wendao.daoCard.shareAffiliation',
];
const BUILD_GUIDE_PREFIX = 'wendao.buildGuide.';
const ARTIFACT_COMPARE_PREFIX = 'wendao.artifactCompare.';
const ARTIFACT_COMPARE_KEYS = [
  'kicker',
  'title',
  'scope',
  'choose',
  'empty',
  'bagId',
  'current',
  'preview',
  'score',
  'emptySlot',
  'stats.attack',
  'stats.defense',
  'stats.hp',
  'stats.speed',
  'stats.crit',
  'stats.block',
  'scoreDelta',
  'ratingDelta',
  'setCurrent',
  'setPreview',
  'noSet',
  'setLabel',
  'setGain',
  'setLoss',
  'recommend',
  'equip',
  'clear',
  'emptyHint',
  'noCandidates',
].map((key) => ARTIFACT_COMPARE_PREFIX + key);

test('Snakegrid keeps its 63-key contract and native CJK typography', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const prefix = 'games.snakegrid.';
  const expected = Object.keys(locales.en).filter((key) =>
    key.startsWith(prefix),
  );
  expect(expected).toHaveLength(63);
  const traditionalResidues =
    /[灵脉扩顾问总级间锁满还储炉阶产炼锻兽达战后资优费给领个层栏仅时树摇额与统筹数静画库开实无门为将当现齐试态经对浇宝机缘顺选择够种]/u;
  for (const lang of LOCALES) {
    const translation = locales[lang];
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      expect(typeof value, `${lang} · ${key}`).toBe('string');
      expect(value.trim(), `${lang} · ${key}`).not.toBe('');
      expect(interpolationVariables(value), `${lang} · ${key}`).toEqual(
        interpolationVariables(locales.en[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      if (lang === 'ja') {
        expect(text, `${lang} · ${key}`).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, `${lang} · ${key}`).not.toMatch(traditionalResidues);
      }
    }
  }
  const japanese = expected.map((key) => locales.ja[key]).join('');
  expect(japanese).toMatch(/[\p{Script=Han}]/u);
  expect(japanese).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
});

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

// 各命名空间共用同一份只读译文，每种语言只需解析和检查重复键一次。
const localeFixtures = new Map();
const readLocale = (lang) => {
  if (localeFixtures.has(lang)) return localeFixtures.get(lang);
  const filePath = path.join(CLASSIC_ROOT, 'src/i18n/locales', `${lang}.json`);
  const source = fs.readFileSync(filePath, 'utf8');
  const locale = {
    data: JSON.parse(source),
    duplicates: findDuplicateKeys(source),
  };
  Object.freeze(locale.data.translation);
  localeFixtures.set(lang, locale);
  return locale;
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

test('the protected 63-key source range remains byte-for-byte unchanged', () => {
  for (const lang of LOCALES) {
    const source = fs.readFileSync(
      path.join(CLASSIC_ROOT, 'src/i18n/locales', `${lang}.json`),
    );
    const startMarker = Buffer.from(`"${GAME_START_KEY}"`);
    const endMarker = Buffer.from('"黄忠"');
    const start = source.indexOf(startMarker);
    const endKey = source.indexOf(endMarker, start);
    expect(start, lang).toBeGreaterThanOrEqual(0);
    expect(endKey, lang).toBeGreaterThan(start);
    const begin = source.lastIndexOf(0x0a, start) + 1;
    const end = source.indexOf(0x0a, endKey) + 1;
    const digest = createHash('sha256')
      .update(source.subarray(begin, end))
      .digest('hex');
    expect(digest, lang).toBe(PROTECTED_GAME_BLOCK_SHA256[lang]);
  }
});

test('Takuzu has a complete, native seven-language translation set', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const englishKeys = Object.keys(locales.en).filter((key) =>
    key.startsWith('games.takuzu.'),
  );
  expect(englishKeys).toHaveLength(TAKUZU_KEY_COUNT);
  for (const lang of LOCALES) {
    const context = `${lang} · games.takuzu`;
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith('games.takuzu.'),
    );
    expect([...keys].sort(), context).toEqual([...englishKeys].sort());
    for (const key of englishKeys) {
      const value = locales[lang][key];
      const keyContext = `${lang} · ${key}`;
      expect(typeof value, keyContext).toBe('string');
      expect(value.trim().length, keyContext).toBeGreaterThan(0);
      expect(interpolationVariables(value), keyContext).toEqual(
        interpolationVariables(locales.en[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, keyContext).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        const sharedJapaneseKanji = new Set([
          'games.takuzu.rows',
          'games.takuzu.columns',
          'games.takuzu.triples',
          'games.takuzu.empty',
          'games.takuzu.best',
        ]);
        if (!sharedJapaneseKanji.has(key)) {
          expect(value, keyContext).not.toBe(locales.en[key]);
          expect(value, keyContext).not.toBe(locales['zh-CN'][key]);
          expect(value, keyContext).not.toBe(locales['zh-TW'][key]);
        }
        expect(text, keyContext).not.toMatch(/[a-z]{2,}/i);
        expect(text, keyContext).not.toMatch(/游戏|规则|棋盘/);
      } else if (lang === 'zh-TW') {
        expect(text, keyContext).not.toMatch(
          /[个准击动励备奖尝师开当态戏择数无时显条标检横点环盘离竖线组终经绪胜获试说请败跃车轨载过进远连迹选销键间阶隐难]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, keyContext).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('all seven locales expose the 63 alliance vault guide strings', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const englishKeys = Object.keys(locales.en).filter((key) =>
    key.startsWith(ALLIANCE_VAULT_GUIDE_PREFIX),
  );
  expect(englishKeys).toHaveLength(ALLIANCE_VAULT_GUIDE_KEY_COUNT);
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith(ALLIANCE_VAULT_GUIDE_PREFIX),
    );
    expect([...keys].sort()).toEqual([...englishKeys].sort());
    for (const key of englishKeys) {
      expect(typeof locales[lang][key]).toBe('string');
      expect(locales[lang][key].trim().length).toBeGreaterThan(0);
      expect(interpolationVariables(locales[lang][key])).toEqual(
        interpolationVariables(locales.en[key]),
      );
    }
  }
  for (const lang of LOCALES.filter(
    (item) => !item.startsWith('zh-') && item !== 'ja',
  )) {
    for (const key of englishKeys) {
      expect(locales[lang][key]).not.toMatch(/[\u3400-\u9fff]/);
    }
  }
  const sharedJaKanji = new Set([
    'wendao.allianceVaultGuide.item.essence',
    'wendao.allianceVaultGuide.item.break',
    'wendao.allianceVaultGuide.item.fruit',
    'wendao.allianceVaultGuide.item.lotus',
    'wendao.allianceVaultGuide.source.banquet',
    'wendao.allianceVaultGuide.sourceDaily',
  ]);
  for (const key of englishKeys) {
    if (sharedJaKanji.has(key)) continue;
    expect(locales.ja[key]).not.toBe(locales['zh-CN'][key]);
    expect(locales.ja[key]).not.toBe(locales['zh-TW'][key]);
  }
});

test('BeastAdvisor has a complete native seven-language translation set', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const expected = Object.keys(locales.en).filter((key) =>
    key.startsWith(BEAST_ADVISOR_PREFIX),
  );
  expect(expected).toHaveLength(BEAST_ADVISOR_KEY_COUNT);
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith(BEAST_ADVISOR_PREFIX),
    );
    expect(keys, lang).toEqual(expected);
    const allKeys = Object.keys(locales[lang]);
    expect(allKeys.indexOf(keys[0]), lang).toBeGreaterThan(
      allKeys.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const context = `${lang} · ${key}`;
      const value = locales[lang][key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(locales.en[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales.en[key]);
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(text, context).not.toMatch(/[a-z]{2,}|[灵兽羁绊喂养觉阵战顾]/i);
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[个准击动励备奖尝师开当态戏择数无时显条标检横点环盘离竖线组终经绪胜获试说请败跃车轨载过进远连迹选销键间阶隐难灵兽羁绊喂养觉阵战顾级锁还亲历门验获达够]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
  expect(locales['zh-TW']['wendao.beastAdvisor.title']).not.toBe(
    locales['zh-CN']['wendao.beastAdvisor.title'],
  );
});

test('MeditationAdvisor has complete seven-language translations and native CJK text', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const expected = Object.keys(locales['zh-CN']).filter((key) =>
    key.startsWith(MEDITATION_ADVISOR_PREFIX),
  );
  expect(expected).toHaveLength(33);
  for (const lang of LOCALES) {
    const all = Object.keys(locales[lang]);
    const keys = all.filter((key) =>
      key.startsWith(MEDITATION_ADVISOR_PREFIX),
    );
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const context = `${lang} · ${key}`;
      const value = locales[lang][key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(locales['zh-CN'][key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
        expect(text, context).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        // 坐禅 and 霊石 use kanji shared with Chinese.
        expect(text, context).not.toMatch(
          /打坐|吐納|靈石|靈氣|[为产关兽务单围尝层应时暂槛气满灵础离约纳线绊经结维羁脉观议试辉达还钟长门闭问阴阵顾预鸣]/,
        );
      } else if (lang === 'zh-TW') {
        expect(text, context).not.toMatch(
          /[与为产会关兽内务单围尝层应当挂数无时暂机来槛气满灵础离签约纳线绊经结维羁脉虚观议试辉达还钟长门闭问阴阵静顾预鸣]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
  const title = locales.ja[`${MEDITATION_ADVISOR_PREFIX}title`];
  expect(title).toMatch(/\p{Script=Han}/u);
  expect(title).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
});

test('Pyramid Solitaire keeps 63 localized strings after the protected game block', () => {
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const expected = Object.keys(source).filter((key) =>
    key.startsWith('games.pyramid.'),
  );
  expect(expected).toHaveLength(PYRAMID_KEY_COUNT);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith('games.pyramid.'));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(/金字塔|配对|配對|牌库|牌庫|重翻/);
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[纸简标难开余库废销规两张点击对数按钮选盘挡过还请顶获经时奖]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Sect steward brief has 63 complete translations after the protected block', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const expected = Object.keys(locales['zh-CN']).filter((key) =>
    key.startsWith(SECT_BRIEF_PREFIX),
  );
  expect(expected).toHaveLength(SECT_BRIEF_KEY_COUNT);
  for (const lang of LOCALES) {
    const all = Object.keys(locales[lang]);
    const keys = all.filter((key) => key.startsWith(SECT_BRIEF_PREFIX));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const context = lang + ' · ' + key;
      const value = locales[lang][key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(locales['zh-CN'][key]),
      );
      if (lang === 'ja') {
        expect(text, context).not.toMatch(
          /[a-zA-Z]|[门执务领项办暂灵园奖赏两结归处阵调筑开导传协]/,
        );
        // 弟子、下院、仙盟等短名词在中日文中可以完全同形。
        if (!key.includes('.tab.') && !key.includes('.section.')) {
          expect(value, context).not.toBe(locales['zh-CN'][key]);
          expect(value, context).not.toBe(locales['zh-TW'][key]);
        }
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[门执检务领项办暂灵园奖赏两结归处参阵调筑开导传协据当对总览级该势学问获种炼护虫谜课诀远历练图鉴驻义决过气与]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Knight’s Tour keeps 63 localized strings after the protected game block', () => {
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) =>
    key.startsWith('games.knightstour.'),
  );
  expect(expected).toHaveLength(KNIGHTS_TOUR_KEY_COUNT);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith('games.knightstour.'));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toBe(english[key]);
        expect(text, context).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
        );
        expect(text, context).not.toMatch(
          /[a-z]{2,}|骑士|棋盘|起点|落点|周游/i,
        );
      } else if (lang === 'zh-TW') {
        expect(text, context).not.toMatch(
          /[两个准击动励备奖尝师开当态戏择数无时显条标检横点环盘离竖线组终经绪胜获试说请败跃车轨载过进远连迹选销键间阶隐难骑]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Dao Card keys and placeholders match in all seven locales without untranslated Chinese', () => {
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith('wendao.daoCard.'),
    );
    expect(keys.sort(), lang).toEqual([...DAO_CARD_KEYS].sort());
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

describe('Round 10 spirit beast patrol locale invariants', () => {
  test('all seven locales expose the same translated beast patrol namespace', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    const keys = Object.keys(locales.en).filter((key) =>
      key.startsWith('wendao.beastPatrol.'),
    );
    expect(keys).toHaveLength(23);
    for (const lang of LOCALES) {
      const ownKeys = Object.keys(locales[lang]).filter((key) =>
        key.startsWith('wendao.beastPatrol.'),
      );
      expect([...ownKeys].sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(typeof locales[lang][key]).toBe('string');
        expect(locales[lang][key].trim().length).toBeGreaterThan(0);
        expect(interpolationVariables(locales[lang][key])).toEqual(
          interpolationVariables(locales.en[key]),
        );
        // Japanese uses native kanji. Check for untranslated Chinese terms separately.
        if (lang === 'ja') {
          expect(locales[lang][key]).not.toMatch(
            /灵兽|靈獸|灵脉|靈脈|巡游|觉醒|游戏币|遊戲幣|宝藏|寶藏/,
          );
        } else if (lang !== 'zh-CN' && lang !== 'zh-TW') {
          expect(locales[lang][key]).not.toMatch(/[\u4e00-\u9fff]/);
        }
      }
    }
  });
});

describe('Round 12 Combat Build Guide locale invariants', () => {
  test('all seven locales expose the same non-empty build guide keys', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    const keys = Object.keys(locales.en).filter((key) =>
      key.startsWith(BUILD_GUIDE_PREFIX),
    );
    expect(keys.length).toBeGreaterThan(0);
    for (const lang of LOCALES) {
      const localeKeys = Object.keys(locales[lang]).filter((key) =>
        key.startsWith(BUILD_GUIDE_PREFIX),
      );
      expect([...localeKeys].sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(typeof locales[lang][key]).toBe('string');
        expect(locales[lang][key].trim().length).toBeGreaterThan(0);
        expect(interpolationVariables(locales[lang][key])).toEqual(
          interpolationVariables(locales.en[key]),
        );
      }
    }
  });
});

test('Rift Codex has a complete seven-language read-only translation set', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const expected = Object.keys(locales.en).filter((key) =>
    key.startsWith(RIFT_CODEX_PREFIX),
  );
  expect(expected).toHaveLength(RIFT_CODEX_KEY_COUNT);
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith(RIFT_CODEX_PREFIX),
    );
    const allKeys = Object.keys(locales[lang]);
    expect(allKeys.indexOf(keys[0]), lang).toBeGreaterThan(
      allKeys.indexOf(GAME_END_KEY),
    );
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(locales.en[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, context).not.toMatch(
        /[{}]|RiftLootOf|deriveRiftCodex|simulateRiftLoot|wendao\./i,
      );
      if (lang === 'ja') {
        expect(text, context).not.toMatch(
          /[a-z]|[图鉴战筛选项评暂读纯层间败胜补护输续灵剑门灾奖励]/i,
        );
        expect(text, context).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        // The class names 体修 and 法修 are shared across languages.
        if (!key.startsWith(RIFT_CODEX_PREFIX + 'class.')) {
          expect(value, context).not.toBe(locales['zh-CN'][key]);
          expect(value, context).not.toBe(locales['zh-TW'][key]);
        }
      } else if (lang === 'zh-TW') {
        expect(text, context).not.toMatch(
          /[与两个为于仅从优伤体关兽内冲准备击别剑动历参发变后围图场复宝层属币带应开弃当录总戏战护报拥择挡敌数无时暂术档槛没游灵灾现盘础种筛约级练绊给统续羁胜范荐装计记设评试请读负败赋轮较输达这连选鉴铁长门间韵项预领额齐]/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(text, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

describe('Round 22-BU sect economy locale invariants', () => {
  test('all seven locales expose the same 63 derived economy strings', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    const prefix = 'wendao.sectEconomy.';
    const keys = Object.keys(locales.en).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys).toHaveLength(63);
    for (const lang of LOCALES) {
      const ownKeys = Object.keys(locales[lang]).filter((key) =>
        key.startsWith(prefix),
      );
      expect([...ownKeys].sort(), lang).toEqual([...keys].sort());
      for (const key of keys) {
        const value = locales[lang][key];
        const context = `${lang} · ${key}`;
        expect(typeof value, context).toBe('string');
        expect(value.trim().length, context).toBeGreaterThan(0);
        expect(interpolationVariables(value), context).toEqual(
          interpolationVariables(locales.en[key]),
        );
        if (lang === 'ja') {
          expect(value, context).not.toBe(locales['zh-CN'][key]);
        } else if (lang !== 'zh-CN' && lang !== 'zh-TW') {
          expect(value, context).not.toMatch(/\p{Script=Han}/u);
        }
      }
    }
  });
});

describe('Round 18-BB sect patrol bounty locale invariants', () => {
  const keys = [
    'wendao.patrolBounty.kicker',
    'wendao.patrolBounty.title',
    'wendao.patrolBounty.subtitle',
    'wendao.patrolBounty.count',
    'wendao.patrolBounty.sector.east',
    'wendao.patrolBounty.sector.south',
    'wendao.patrolBounty.sector.north',
    'wendao.patrolBounty.omen',
    'wendao.patrolBounty.chooseDisciple',
    'wendao.patrolBounty.selectDisciple',
    'wendao.patrolBounty.recommend',
    'wendao.patrolBounty.preview',
    'wendao.patrolBounty.received',
    'wendao.patrolBounty.record',
    'wendao.patrolBounty.counter',
    'wendao.patrolBounty.base',
    'wendao.patrolBounty.start',
    'wendao.patrolBounty.claimed',
    'wendao.patrolBounty.noDisciple',
    'wendao.patrolBounty.milestones',
    'wendao.patrolBounty.full',
    'wendao.patrolBounty.stale',
    'wendao.patrolBounty.zeroCoins',
    'wendao.patrolBounty.element.metal',
    'wendao.patrolBounty.element.wood',
    'wendao.patrolBounty.element.water',
    'wendao.patrolBounty.element.fire',
    'wendao.patrolBounty.element.earth',
  ];

  test('all seven locales expose the same translated patrol namespace', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    for (const lang of LOCALES) {
      const ownKeys = Object.keys(locales[lang]).filter((key) =>
        key.startsWith('wendao.patrolBounty.'),
      );
      expect(ownKeys.sort(), lang).toEqual([...keys].sort());
      for (const key of keys) {
        const value = locales[lang][key];
        const context = `${lang} · ${key}`;
        expect(typeof value, context).toBe('string');
        expect(value.trim().length, context).toBeGreaterThan(0);
        expect(interpolationMultiset(value), context).toEqual(
          interpolationMultiset(locales.en[key]),
        );
        if (lang === 'ja' && !key.includes('.element.')) {
          expect(value, context).not.toBe(locales['zh-CN'][key]);
          expect(value, context).not.toBe(locales['zh-TW'][key]);
          expect(value, context).not.toMatch(
            /巡山|悬赏|懸賞|游戏币|遊戲幣|灵石|靈石/,
          );
        } else if (lang !== 'ja' && !lang.startsWith('zh-')) {
          expect(value, context).not.toMatch(/\p{Script=Han}/u);
        }
      }
    }
  });
});

describe('Round 24-CB meridian codex locale invariants', () => {
  test('all seven locales expose the 63 derived meridian planner strings', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    const prefix = 'wendao.meridianCodex.';
    const sourceKeys = Object.keys(locales['zh-CN']).filter((key) =>
      key.startsWith(prefix),
    );
    expect(sourceKeys).toHaveLength(63);
    const sharedJapanese = {
      [prefix + 'essence']: '器魂',
      [prefix + 'realm']: '境界',
    };
    for (const lang of LOCALES) {
      const ownKeys = Object.keys(locales[lang]).filter((key) =>
        key.startsWith(prefix),
      );
      expect(ownKeys.sort(), lang).toEqual([...sourceKeys].sort());
      for (const key of sourceKeys) {
        const value = locales[lang][key];
        const context = `${lang} · ${key}`;
        expect(typeof value, context).toBe('string');
        expect(value.trim().length, context).toBeGreaterThan(0);
        expect(interpolationMultiset(value), context).toEqual(
          interpolationMultiset(locales['zh-CN'][key]),
        );
        const text = value.replace(INTERPOLATION_RE, '');
        expect(text, context).not.toMatch(/[{}]/);
        expect(text.trim().length, context).toBeGreaterThan(0);
        if (lang === 'ja') {
          expect(value, context).not.toBe(locales.en[key]);
          expect(text, context).toMatch(
            /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
          expect(text, context).not.toMatch(
            /[经脉关库阶锁属灵战总规与图冲达锻]/,
          );
          if (sharedJapanese[key]) {
            expect(value, context).toBe(sharedJapanese[key]);
          } else {
            expect(value, context).not.toBe(locales['zh-CN'][key]);
            expect(value, context).not.toBe(locales['zh-TW'][key]);
          }
        } else if (lang === 'zh-TW') {
          expect(text, context).not.toMatch(
            /[与为价会余关兽冲决划则动单图处备实属币带库异当态总戏战执据数斗无时显暂权条档没游满灵点状独现经绪缘脉装规计议评费资达还进连鉴锁锻闭阶额鸣]/,
          );
        } else if (lang !== 'zh-CN') {
          expect(value, context).not.toMatch(/\p{Script=Han}/u);
        }
      }
    }
  });
});

// Keep the Round 7 key list independent of locale contents and ordering.
const ROUND7_KEYS = [
  '30秒测伤',
  '30秒测伤完成',
  '50000 气血玄木玉傀，静立不还手；30 秒自动收招，实时统计秒伤 DPS、连击与武器/法术/灵兽伤害占比',
  '{{author}} 撰',
  '{{count}} / {{max}} 部',
  '{{level}} / {{max}} 重',
  '{{n}} 连击',
  '丹室品质 +{{score}}',
  '丹道秘卷',
  '主殿 {{hall}} 级解锁藏经楼编纂：最多自创 {{max}} 部不同流派镇派秘卷，每部可研习至 {{lv}} 重。',
  '主殿升至 {{hall}} 级可开楼编纂镇派秘卷',
  '主角构筑',
  '仙器铸师',
  '代入当前主角构筑',
  '以天外星玉破除炼虚桎梏，踏入合体新境',
  '会话最佳：秒伤 {{dps}} · 总伤 {{dealt}} · 最高连击 {{combo}}',
  '伤害占比：法宝 {{w}}%，法术 {{s}}%，灵兽 {{b}}%',
  '体道',
  '体道秘卷',
  '全宗弟子修炼速度 +{{pct}}%',
  '全建筑灵石/灵草/玄铁产出 +{{pct}}%',
  '刷新最佳秒伤',
  '剑道',
  '剑道秘卷',
  '剩余 {{sec}}s',
  '历练成功率 +{{mission}}% · 受伤时长 -{{injury}}%',
  '历练成功率 +{{pct}}%',
  '双倍出丹概率 +{{pct}}%',
  '受伤时长 -{{pct}}%',
  '合体',
  '合体至尊',
  '合体道成，天外星玉引动星宫穹顶轰然洞开。内殿星门之前，无数坠落星屑化作杀伐大阵。',
  '在洞府器室将任意一件 +5 灵宝蜕变为仙器',
  '基础境界属性',
  '大比/论剑/远征战力 +{{pct}}%',
  '天外星宫炼虚古尊遗落的界外灵玉，破境合体要用',
  '天外星宫第二幕入口，星河倒卷、罡压如山，非合体境道躯不可立足，三大海渊魔将齐阵相拦。',
  '天外星玉',
  '太初星君',
  '太初星坛',
  '太初道尊',
  '太初问道',
  '已创',
  '已臻化境（{{max}} 重）',
  '已载入主角当前法器套装、奇经八脉、出战灵兽与流派配置，仅用于本地测伤切磋（不写存档、不耗灵石）。',
  '建筑产出 +{{pct}}%',
  '开启后将代入主角当前装备、奇经八脉、灵兽羁绊与出战灵兽，验证真实 BD 输出。',
  '归墟星宫最深处的合体阶太初星君（守阵古尊极境形态）。首通可获丰厚器魂，并必定掉落一件灵宝或仙器级本命法器。行囊已满时，该法器会自动熔炼为器魂。',
  '心魔木桩',
  '心魔木桩 · 测伤复盘',
  '总伤',
  '总伤害',
  '总命中',
  '战斗伤害复盘',
  '手动收招',
  '掌门自创镇派绝学，全宗永久共享',
  '敌方威势倍率',
  '敌方气血倍率',
  '斗法战力 +{{pct}}%',
  '新增 1 条仙器词条',
  '星宫内殿',
  '星门尽头是一座悬浮于混沌星海中的玉阶星坛。万千星宿光丝垂落，凝成一尊威严无比的太初星君虚影。',
  '最低词条进阶 +1 档',
  '最佳秒伤 {{dps}} · 最高连击 {{combo}}',
  '最高 {{n}}',
  '最高连击',
  '木桩击破',
  '本次会话最佳（{{name}}）：秒伤 {{dps}} · 总伤 {{dealt}} · 最高连击 {{combo}}',
  '每重全宗修炼 +5%',
  '每重全建筑产出 +4%',
  '每重历练 +3% · 伤势 -8%',
  '每重双倍出丹概率 +3% · 丹室品质 +2',
  '每重斗法战力 +4%',
  '气血 {{hp}}% · 威势 {{dmg}}%',
  '洞天极境',
  '洞天极尊',
  '洞府五间屋子累计总等级达到 50 级，洞天灵韵登峰造极',
  '消耗：器魂 {{ess}} · 灵石 {{stone}} · {{rare}} ×{{cnt}}（现有 {{have}}）',
  '灵宝蜕仙',
  '灵宝蜕仙 → 仙器（保留 +5 强化、灵纹与词条，主属性升至仙器阶并{{bonus}}）',
  '灵道',
  '灵道秘卷',
  '炼虚合道，方见太初。你既凭一己道心走到此处，便接下本君这最后一局星阵！',
  '界外星门',
  '矗立在归墟极渊之上的星辰古殿，炼虚阶守阵古尊镇守星门，击败可得突破合体所需的「天外星玉」。',
  '研习精进',
  '破境合体',
  '秒伤',
  '秒伤 DPS',
  '突破炼虚境可潜入归墟深海挑战天外星宫，突破合体境可再闯界外星门与太初星君',
  '精进至 {{next}} 重：{{effect}}',
  '结束测伤',
  '编纂新秘卷',
  '耗时 {{sec}}',
  '自定义试炼词缀与构筑',
  '藏经楼 · 自创镇派秘卷',
  '藏经楼自创镇派{{school}}（1 重）',
  '试剑台 · 心魔木桩与宗师试炼',
  '踏入归墟星宫第二幕，击败合体阶太初星君',
  '输入秘卷名号（最多 10 字）',
  '还可编纂 {{left}} 部 · 流派不可重复',
  '这门后透出来的灵压简直像一整片天幕压下来——三头魔将结阵守门，绝不可掉以轻心！',
  '选择秘卷流派',
  '镇派{{school}}研习精进至 {{level}} 重',
  '镇派总加成',
  '阵道',
  '阵道秘卷',
  '需突破合体境',
  '需突破合体境方可踏入星宫深处',
];

const interpolationMultiset = (value) =>
  [...value.matchAll(INTERPOLATION_RE)].map((match) => match[1]).sort();

test('rift synergy labels and build reports are localized in all seven languages', () => {
  const prefix = 'wendao.riftSynergy.';
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const keys = Object.keys(locales['zh-CN'])
    .filter((key) => key.startsWith(prefix))
    .sort();
  for (const field of [
    'sword',
    'thunder',
    'vital',
    'wind',
    'two',
    'three',
    'copy',
    'report',
  ]) {
    expect(keys).toContain(prefix + field);
  }
  for (const [lang, translation] of Object.entries(locales)) {
    expect(
      Object.keys(translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(locales['zh-CN'][key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('all seven locales preserve alliance report, tower jump, and bounty variables', () => {
  const fields = {
    'alliance.report.title': [],
    'alliance.report.summary': ['contributors', 'strokes'],
    'alliance.report.empty': [],
    'alliance.report.stroke': ['n'],
    'alliance.report.firstStrike': [],
    'alliance.report.killingBlow': [],
    'alliance.report.damage': ['damage'],
    'alliance.report.partial': [],
    'alliance.report.history': [],
    'towerJump.title': [],
    'towerJump.route': ['best', 'to'],
    'towerJump.rewards': ['essence', 'stone'],
    'towerJump.note': [],
    'towerJump.action': [],
    'towerJump.event': ['essence', 'stone', 'to'],
  };
  const bountyFields = [
    'title',
    'donate',
    'assist',
    'attack',
    'donations',
    'assists',
    'attacks',
    'refresh',
    'claimAll',
    'empty',
    'weeklyLimit',
    'participate',
    'completed',
    'ongoing',
    'contribution',
    'claimed',
    'claim',
  ];
  const checks = [
    ...Object.entries(fields).map(([field, variables]) => [
      `wendao.${field}`,
      variables,
    ]),
    ...bountyFields.map((field) => [
      `wendao.allianceBounty.${field}`,
      field === 'contribution' ? ['n'] : [],
    ]),
  ];
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const lang of LOCALES) {
    for (const [key, variables] of checks) {
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(variables);
      if (lang === 'ja') {
        // Japanese uses kanji, so check for untranslated Chinese strings.
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 20-BJ alchemy codex is complete in all seven locales', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const prefix = 'wendao.alchemyCodex.';
  const keys = Object.keys(locales.en)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(keys).toHaveLength(63);
  for (const lang of LOCALES) {
    const all = Object.keys(locales[lang]);
    const ownKeys = all.filter((key) => key.startsWith(prefix)).sort();
    expect(ownKeys, lang).toEqual(keys);
    expect(
      all.findIndex((key) => key.startsWith(prefix)),
      lang,
    ).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(locales.en[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
      } else if (lang !== 'zh-CN' && lang !== 'zh-TW') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 21-BN forge codex covers every grade, guide and material count in seven locales', () => {
  const prefix = 'wendao.forgeCodex.';
  const component = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/ForgeCodexPanel.jsx'),
    'utf8',
  );
  const keys = new Set(component.match(/wendao\.forgeCodex\.\w+\b(?!\.)/g));
  for (let q = 0; q < 5; q++) keys.add(prefix + 'grade.' + q);
  const variables = {
    level: ['n'],
    high: ['n'],
    pity: ['left', 'n'],
    limit: ['n'],
    available: ['free', 'n'],
    missing: ['n'],
    base: ['quality'],
    pieces: ['n'],
    enhance: ['pct', 'quality'],
    eligible: ['count', 'n'],
  };
  const zh = readLocale('zh-CN').data.translation;
  const tw = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const own = all.filter((key) => key.startsWith(prefix));
    expect(own.slice().sort(), lang).toEqual([...keys].sort());
    expect(all.indexOf(own[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of own) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(zh[key]);
        expect(value, context).not.toBe(tw[key]);
        expect(value, context).not.toMatch(/灵|靈|锻|图录|圖錄|蜕|级|阶/);
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(/[灵锻图录蜕级阶药宝装计]/);
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 22-BT talisman planner covers all seven locales and its material and comparison variables', () => {
  const prefix = 'wendao.talismanCodex.';
  const component = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/TalismanCodexPanel.jsx',
    ),
    'utf8',
  );
  const keys = [
    ...new Set(component.match(/wendao\.talismanCodex\.\w+/g)),
  ].sort();
  expect(keys).toHaveLength(46);
  const variables = {
    missing: ['n'],
    refineHint: ['n'],
    edge: ['max', 'step'],
    firstClear: ['node'],
    available: ['n'],
    chance: ['attempts', 'bless', 'n'],
    splash: ['damage'],
    ward: ['heal', 'ward'],
    forgeGate: ['cap', 'current', 'n'],
    stats: ['cooldown', 'cost', 'damage'],
    compare: ['name'],
    orClear: ['node'],
  };
  const english = readLocale('en').data.translation;
  const zh = readLocale('zh-CN').data.translation;
  const tw = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const own = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(own[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(own.sort(), lang).toEqual(keys);
    for (const key of keys) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang !== 'en') expect(value, context).not.toBe(english[key]);
      if (lang === 'ja') {
        expect(value, context).not.toBe(zh[key]);
        expect(value, context).not.toBe(tw[key]);
        expect(value, context).not.toMatch(/[灵靈阶级炼]/);
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(/[灵阶级炼宝锁计装术]/);
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 23-BY gear set progress, infusion and reforge estimates are localized in seven languages', () => {
  const prefix = 'wendao.gearSetCodex.';
  const component = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/GearSetCodexPanel.jsx',
    ),
    'utf8',
  );
  const keys = [
    ...new Set(component.match(/wendao\.gearSetCodex\.\w+/g)),
  ].sort();
  expect(keys).toHaveLength(26);
  const variables = {
    best: ['n', 'slot'],
    spares: ['n'],
    gap: ['n', 'target'],
    canFill: ['slots'],
    missingSlots: ['slots'],
    gain: ['n'],
    enhance: ['n'],
    keep: ['affix'],
    range: ['high', 'low'],
  };
  const zh = readLocale('zh-CN').data.translation;
  const tw = readLocale('zh-TW').data.translation;
  const en = readLocale('en').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const own = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(own[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(own.sort(), lang).toEqual(keys);
    for (const key of keys) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, context).toBeGreaterThan(0);
      expect(text, context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang !== 'en') expect(value, context).not.toBe(en[key]);
      if (lang === 'ja') {
        expect(value, context).not.toBe(zh[key]);
        expect(value, context).not.toBe(tw[key]);
        expect(text, context).toMatch(/[ぁ-ゖァ-ヺ]/);
        expect(text, context).not.toMatch(/[a-zA-Z灵靈练煉图圖锁鎖]/);
      } else if (lang === 'zh-TW') {
        expect(text, context).not.toMatch(
          /[装图鉴进灵练开后结较优评备还两档动据暂预词会随机锁变]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('all seven locales preserve the 109 Round 7 keys and their interpolations', () => {
  expect(ROUND7_KEYS).toHaveLength(109);
  expect(new Set(ROUND7_KEYS).size).toBe(109);

  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    for (const key of ROUND7_KEYS) {
      const context = `${lang} · ${key}`;
      expect(Object.hasOwn(translation, key), context).toBe(true);
      const value = translation[key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(key),
      );
      if (lang === 'zh-CN') {
        expect(value, context).toBe(key);
      }
    }
  }
});

// Keep the new UI and event keys independent of the locale files.
const ROUND8B_KEYS = [
  '觉醒',
  '觉醒 {{n}} 阶',
  '力道 +{{pct}}%',
  '下一阶力道 +{{pct}}%',
  '进化至圣兽（{{stage}} 阶）后可觉醒',
  '觉醒已满阶',
  '{{name}} × {{n}}',
  '还缺 {{n}}',
  '觉醒{{name}}至 {{n}} 阶',
  '{{name}}（#{{id}}）觉醒至 {{n}} 阶',
  '未知灵兽',
  '圣兽初醒',
  '首次在兽苑觉醒一只圣兽',
  '觉醒圆满',
  '将任意一只圣兽觉醒至满阶',
  '化形师',
  '万兽天尊',
  '唤醒圣兽沉睡的灵性，助其显露真形。',
  '与圣兽同修，令其觉醒之力臻于圆满。',
  '开炉时的秘卷加成：品质 +{{score}}',
  '出发时的秘卷加成：修为 +{{cult}}% · 成功率 +{{mission}}% · 受伤时长 -{{injury}}%',
];

test('Round 8B and all codex entries are translated with matching placeholders', () => {
  const source = (key) => key;
  const keys = new Set([
    ...ROUND8B_KEYS,
    ...Object.values(getCodexText(source)).flatMap(({ name, desc }) => [
      name,
      desc,
    ]),
    ...Object.values(getCodexTitleNames(source)),
  ]);

  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(key),
      );
      if (lang === 'zh-CN') expect(value, context).toBe(key);
      if (['en', 'fr', 'ru', 'vi'].includes(lang)) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
      if (
        lang === 'ja' &&
        ROUND8B_KEYS.includes(key) &&
        /\p{Script=Han}/u.test(key)
      ) {
        expect(value, context).not.toBe(key);
      }
    }
  }
});

test('Round 8F tribulation translations cover every seal and strike with matching placeholders', () => {
  const prefix = 'wendao.tribulation.';
  const source = readLocale('zh-CN').data.translation;
  const keys = Object.keys(source).filter((key) => key.startsWith(prefix));
  for (let i = 1; i <= 6; i++) {
    expect(keys).toContain(`${prefix}realm.${i}`);
    if (i <= 3) expect(keys).toContain(`${prefix}strike.${i}`);
  }
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const localKeys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(localKeys.sort()).toEqual([...keys].sort());
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Spirit Tree translations have the same keys and placeholders in all seven locales', () => {
  const treeKeys = (translation) =>
    Object.keys(translation)
      .filter((key) => key.startsWith('wendao.spiritTree.'))
      .sort();
  const source = readLocale('zh-CN').data.translation;
  const expected = treeKeys(source);
  expect(expected.length).toBeGreaterThan(0);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    expect(treeKeys(translation), lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('newbie track has all five goals and matching placeholders in all seven locales', () => {
  const prefix = 'wendao.newbie.';
  const expected = [
    'progress',
    'go',
    'collapse',
    'completed',
    'craft_or_brew.build',
    'craft_or_brew.refine',
    ...[
      'create_hero',
      'first_battle',
      'cave_awakening',
      'craft_or_brew',
      'enter_sect',
    ].flatMap((key) => [`${key}.title`, `${key}.hint`]),
  ]
    .map((key) => prefix + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;

  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const actual = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(actual.sort(), lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        key === prefix + 'progress' ? ['step', 'total'] : [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('wendao.spark.* covers all themes, choices and reward variants in seven locales', () => {
  const keys = [
    'title',
    'remaining',
    ...['array', 'immortal', 'spring', 'coffer'].map((key) => `theme.${key}`),
    ...['safe', 'growth', 'luck'].flatMap((key) => [
      `${key}.title`,
      `${key}.detail`,
    ]),
    ...['safe', 'growth', 'capped', 'critical', 'guarantee'].map(
      (key) => `harvest.${key}`,
    ),
  ]
    .map((key) => `wendao.spark.${key}`)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const localKeys = Object.keys(translation).filter((key) =>
      key.startsWith('wendao.spark.'),
    );
    expect(localKeys.sort(), lang).toEqual(keys);
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Build workbench covers all labels and placeholders in seven locales', () => {
  const keys = (translation) =>
    Object.keys(translation)
      .filter((key) => key.startsWith('wendao.workbench.'))
      .sort();
  const source = readLocale('zh-CN').data.translation;
  const expected = keys(source);
  for (const key of [
    'title',
    'apply',
    'practice',
    'style.resonance',
    'scope',
  ]) {
    expect(expected).toContain('wendao.workbench.' + key);
  }
  for (const lang of LOCALES) {
    const {
      data: { translation },
      duplicates,
    } = readLocale(lang);
    expect(duplicates, lang).toEqual([]);
    expect(keys(translation), lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Daily Divination covers all lots, verses and blessings in seven languages', () => {
  const keys = [
    'title',
    'gift',
    'draw',
    'reroll',
    'rerolled',
    'short',
    ...[1, 2, 3].flatMap((lot) => [`lot.${lot}`, `verse.${lot}`]),
    'blessing.cultivate',
    'blessing.travel',
    'blessing.forge',
    'blessing.alchemy',
  ]
    .map((key) => `wendao.divination.${key}`)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const actual = Object.keys(translation).filter((key) =>
      key.startsWith('wendao.divination.'),
    );
    expect(actual.sort(), lang).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 10 practice targets have complete translations and matching placeholders', () => {
  const prefix = 'wendao.practiceTarget.';
  const fields = [
    'title',
    'dummy',
    'dummyDesc',
    'armored',
    'armoredDesc',
    'swarm',
    'swarmDesc',
    'guard',
    'open',
    'recap',
    'defeated',
    'maxHit',
    'kills',
    'taken',
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const variables = { guard: ['pct'], recap: ['name'] };
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const [lang, translation] of Object.entries(locales)) {
    expect(
      Object.keys(translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
    ).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        variables[field] || [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Treasure Pavilion covers all goods and discounts in seven locales with matching placeholders', () => {
  const prefix = 'wendao.treasureShop.';
  const source = readLocale('zh-CN').data.translation;
  const keys = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  for (const item of [
    'herb',
    'ore',
    'essence',
    'rare_zhuguo',
    'rare_lingzhi',
    'rare_lotus',
    'pill_qi',
    'pill_peiyuan',
    'pill_marrow',
    'break_chest',
  ]) {
    expect(keys).toContain(`${prefix}item.${item}`);
  }
  for (const pct of [50, 60, 70, 80]) {
    expect(keys).toContain(`${prefix}discount.${pct}`);
  }
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    expect(
      Object.keys(translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Sect Banquet has all labels, blessings and reward variables in seven locales', () => {
  const fields = [
    'title',
    'count',
    'refresh',
    'tea',
    'reward',
    'tier',
    'claimed',
    'reached',
    'seats',
    'empty',
    'toast',
    'claim',
    'done',
    'limit',
    'blessing.0',
    'blessing.1',
    'blessing.2',
    'blessing.3',
  ];
  const variables = {
    count: ['n'],
    tier: ['n'],
    reward: ['herb', 'rep', 'stone'],
  };
  const prefix = 'wendao.banquet.';
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys.sort(), lang).toEqual(
      fields.map((field) => prefix + field).sort(),
    );
    for (const field of fields) {
      const key = prefix + field;
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[field] || [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R30-EF BanquetAdvisor has matching seven-language labels and safe placeholders', () => {
  const prefix = 'games.wendao.banquetAdvisor.';
  const fields = [
    'title',
    'statusReady',
    'statusClaimable',
    'statusWaiting',
    'statusComplete',
    'statusCrossDay',
    'statusJoin',
    'statusUnavailable',
    'progress',
    'attendLimit',
    'hostLimit',
    'cost',
    'free',
    'teaCost',
    'tier',
    'claimed',
    'reached',
    'remaining',
    'personal',
    'roi',
    'noRatio',
    'alliance',
    'allianceTotal',
    'bonuses',
    'bonusNone',
    'strategyAttend',
    'strategyClaim',
    'strategyInvite',
    'strategyDone',
    'strategyRefresh',
    'strategyJoin',
    'strategyUnavailable',
    'none',
  ];
  const variables = {
    progress: ['done', 'total'],
    attendLimit: ['remaining', 'used'],
    teaCost: ['reward'],
    tier: ['n'],
    remaining: ['n'],
    roi: ['value'],
    allianceTotal: ['reward'],
    strategyInvite: ['n'],
  };
  const expected = fields.map((field) => prefix + field).sort();
  for (const lang of LOCALES) {
    const values = readLocale(lang).data.translation;
    const all = Object.keys(values);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(values), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(keys.sort(), lang).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = values[key];
      const context = `${lang} · ${key}`;
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, context).toBeGreaterThan(0);
      expect(text, context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[field] || [],
      );
      if (lang === 'ja') {
        expect(text, context).toMatch(/\p{Script=Han}/u);
        expect(text, context).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, context).not.toMatch(
          /[灵气顾问领获满请无实达现动发规档]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, context).not.toMatch(
          /[灵气资贡领获进满请无实达现动发规顾问补属宾单还余举办独档个锁计费额项]/u,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Daily activity chests localize all tiers, sources and rewards in all seven languages', () => {
  const prefix = 'wendao.activityChests.';
  const keys = [
    'title',
    'details',
    'next',
    'complete',
    'claim',
    'claimed',
    'locked',
    'pillFull',
    'tier.30',
    'tier.60',
    'tier.100',
    'source.daily',
    'source.tide',
    'source.tree',
    'source.journey',
    'source.feed',
    'source.arena',
    'reward.stone',
    'reward.herb',
    'reward.ore',
    'reward.essence',
    'reward.qi',
  ]
    .map((key) => prefix + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    expect(
      Object.keys(translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Spirit Spring translations have the same keys and placeholders in all seven locales', () => {
  const prefix = 'wendao.spiritSpring.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected.length).toBeGreaterThan(0);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Combat mastery trials translate every goal, reward and graduation state in all seven locales', () => {
  const prefix = 'wendao.masteryTrials.';
  const keys = [
    'title',
    'intro',
    'practice',
    'footwork',
    'combo',
    'burst',
    'cleave',
    'goal.footwork',
    'goal.combo',
    'goal.burst',
    'goal.cleave',
    'hitsTaken',
    'reward',
    'gift',
    'start',
    'replay',
    'passed',
    'retry',
    'claim',
    'claimed',
    'seal',
    'locked',
    'back',
    'claimGift',
  ]
    .map((key) => prefix + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    expect(
      Object.keys(translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Sect courtyard themes cover all four scenes, actions and placeholders in seven languages', () => {
  const prefix = 'wendao.sectTheme.';
  const fields = [
    'title',
    'hint',
    ...['bamboo', 'crimson', 'frost', 'starlight'].flatMap((key) => [
      `name.${key}`,
      `scene.${key}`,
    ]),
    'hall',
    'current',
    'apply',
    'unlock',
    'short',
    'unlocked',
    'applied',
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const variables = { hall: ['level'], unlocked: ['name'], applied: ['name'] };
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[field] || [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Rift history and the four school guides are localized in all seven languages', () => {
  const prefix = 'wendao.riftHistory.';
  const fields = [
    'title',
    'subtitle',
    'empty',
    'floor',
    'rooms',
    'retreat',
    'noBond',
    'guide',
    'hint',
    'tip.sword',
    'tip.thunder',
    'tip.vital',
    'tip.wind',
  ];
  const keys = fields.map((field) => prefix + field).sort();
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const [lang, translation] of Object.entries(locales)) {
    expect(
      Object.keys(translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
      lang,
    ).toEqual(keys);
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        field === 'floor' || field === 'rooms' ? ['n'] : [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Suika has all eleven fruits, controls and matching placeholders in seven languages', () => {
  const keys = [
    'name',
    'description',
    'hero',
    'tagline',
    'score',
    'best',
    'next',
    'rules',
    'controls',
    'merge',
    'chain',
    'bonus',
    'line',
    'warning',
    'combo',
    'aim',
    'finish',
    'confirm',
    'over',
    'settled',
    'collection',
    ...Array.from({ length: 11 }, (_, tier) => `fruit.${tier}`),
  ]
    .map((field) => 'games.suika.' + field)
    .sort();
  const variables = {
    'games.suika.aim': ['fruit'],
    'games.suika.bonus': ['points'],
    'games.suika.combo': ['multiplier', 'points'],
  };
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('games.suika.')).sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[key] || [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Block Blast keys follow the legacy game block and preserve all placeholders in seven locales', () => {
  const prefix = 'games.blockblast.';
  const fields = [
    'name',
    'description',
    'lines',
    'combo',
    'bonus',
    'allClear',
    'piece',
    'board',
    'position',
    'invalid',
    'over',
    'hint',
    'keys',
    'deal',
    'points',
    'streak',
  ];
  const expected = fields.map((key) => prefix + key).sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Ballz has a separate, fully translated namespace in all seven languages', () => {
  const prefix = 'games.ballz.';
  const fields = [
    'name',
    'description',
    'score',
    'turn',
    'balls',
    'broken',
    'aim',
    'orb',
    'landing',
    'scoring',
    'recallHint',
    'board',
    'final',
    'again',
    'speed',
    'recall',
  ];
  const required = fields.map((field) => prefix + field).sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      required,
    );
    for (const key of required) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Triple Match has all game, tool and tile labels in seven locales', () => {
  const prefix = 'games.triplematch.';
  const fields = [
    'name',
    'description',
    'easy',
    'medium',
    'hard',
    'layout',
    'how',
    'tip',
    'comboRule',
    'remaining',
    'points',
    'combo',
    'reserve',
    'take',
    'undo',
    'stash',
    'shuffle',
    'undoHint',
    'stashHint',
    'shuffleHint',
    'warning',
    'won',
    'lost',
    'quit',
    'bell',
    'cloud',
    'lotus',
    'jade',
    'koi',
    'bamboo',
    'lingzhi',
    'stars',
    'moon',
    'fruit',
    'fan',
    'lantern',
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const variables = { layout: ['layers', 'tiles'], take: ['name'] };
  const simplified = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[field] || [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(simplified[key]);
        expect(value, context).not.toBe(traditional[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Klondike has complete localized copy outside the fixed game block', () => {
  const expected = [
    'name',
    'description',
    'classic',
    'challenge',
    'deal',
    'new',
    'replace',
    'undo',
    'moves',
    'auto',
    'draw',
    'recycle',
    'waste',
    'foundation',
    'column',
    'hint',
    'target',
    'noTarget',
    'blocked',
    'won',
    'rules.build',
    'rules.draw',
    'rules.collect',
    'rules.auto',
  ]
    .map((key) => 'games.solitaire.' + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(
      keys.filter((k) => k.startsWith('games.solitaire.')).sort(),
      lang,
    ).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

describe('Round 13 spirit beast bonds locale invariants', () => {
  test('all seven locales expose translated bond labels with matching placeholders', () => {
    const locales = Object.fromEntries(
      LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
    );
    const keys = Object.keys(locales.en)
      .filter((key) => key.startsWith('wendao.beastBonds.'))
      .sort();
    expect(keys.length).toBeGreaterThan(0);
    for (const lang of LOCALES) {
      const ownKeys = Object.keys(locales[lang])
        .filter((key) => key.startsWith('wendao.beastBonds.'))
        .sort();
      expect(ownKeys, lang).toEqual(keys);
      for (const key of keys) {
        const value = locales[lang][key];
        const context = `${lang} · ${key}`;
        expect(typeof value, context).toBe('string');
        expect(value.trim().length, context).toBeGreaterThan(0);
        expect(interpolationMultiset(value), context).toEqual(
          interpolationMultiset(locales.en[key]),
        );
        if (lang === 'ja') {
          expect(value, context).not.toBe(locales['zh-CN'][key]);
        } else if (!lang.startsWith('zh-')) {
          expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(
            /[\u4e00-\u9fff]/,
          );
        }
      }
    }
  });
});

test('Weekly Cultivation Digest has complete seven-locale translations and matching placeholders', () => {
  const prefix = 'wendao.digest.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected.length).toBeGreaterThan(30);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Wordle has a complete, separate translation set in all seven languages', () => {
  const keys = [
    'title',
    'description',
    'classic',
    'advanced',
    'hard',
    'classicHint',
    'advancedHint',
    'hardHint',
    'correct',
    'present',
    'absent',
    'how',
    'duplicates',
    'controls',
    'start',
    'again',
    'attempts',
    'board',
    'keyboard',
    'enter',
    'backspace',
    'short',
    'invalid',
    'greenRequired',
    'lettersRequired',
    'sync',
    'won',
    'lost',
    'answer',
    'share',
    'copied',
  ]
    .map((suffix) => `games.wordle.${suffix}`)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('games.wordle.')).sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /猜词|猜詞|字母|键盘|鍵盤|困难|困難|战绩|戰績/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Transmog wardrobe and affix codex match across seven locales outside the game key block', () => {
  const prefix = 'wendao.transmog.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(
    expected.filter((key) => key.startsWith(prefix + 'skin.')),
  ).toHaveLength(6);
  expect(
    expected.filter((key) => key.startsWith(prefix + 'goal.')),
  ).toHaveLength(5);
  expect(
    expected.filter((key) => key.startsWith(prefix + 'affix.')),
  ).toHaveLength(10);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    const end = keys.indexOf(GAME_END_KEY);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(end);
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /幻化衣橱|词条|詞條|法器品质|解锁|解鎖|穿戴|灵石|剑影|劍影/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Travel atlas covers every curio in seven languages with matching placeholders', () => {
  const prefix = 'wendao.atlas.';
  const curios = [
    'pine',
    'lamp',
    'maple',
    'ember',
    'sand',
    'shard',
    'frost',
    'scale',
    'echo',
    'bell',
    'leaf',
    'silk',
    'wick',
    'ink',
    'ferry',
    'shell',
    'lens',
    'star',
  ];
  const keys = [
    'title',
    'progress',
    'discovery',
    'ready',
    'hint',
    'unknown',
    'reward',
    'claim',
    'claimRegion',
    'sealed',
    ...curios.flatMap((id) => [id + '.name', id + '.source', id + '.story']),
  ]
    .map((suffix) => prefix + suffix)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      keys,
    );
    expect(
      new Set(curios.map((id) => translation[prefix + id + '.name'])).size,
      lang,
    ).toBe(curios.length);
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /收录|收錄|已钤|领取|領取|灵气|靈氣|灵石|靈石/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('师徒传功的七语文案、九句箴言与插值一致，非中文无中文残留', () => {
  const styles = ['dao', 'body', 'craft'];
  const keys = [
    'title',
    'ready',
    'done',
    'reset',
    'student',
    'choose',
    'candidate',
    'empty',
    'injured',
    'style',
    ...styles,
    'exp',
    'expFull',
    'daoEffect',
    'insightFull',
    'bodyEffect',
    'craftEffect',
    'teach',
    'insight',
    'morale',
    'scroll',
    ...styles.flatMap((style) => [1, 2, 3].map((n) => `quote.${style}.${n}`)),
  ]
    .map((suffix) => `wendao.mentor.${suffix}`)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const own = all.filter((key) => key.startsWith('wendao.mentor.'));
    expect(all.indexOf(own[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(own.sort(), lang).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /传功|傳功|讲经|講經|淬体|淬體|悟性|修为|修為|灵石|靈石|灵草|靈草|师门|師門/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Wandering merchants have matching translations after the game block in all seven locales', () => {
  const keys = [
    'title',
    'wallet',
    'rules',
    'goods.herb',
    'goods.ore',
    'goods.zhuguo',
    'goods.lingzhi',
    'current',
    'list',
    'floor',
    'saved',
    'patience',
    'gentle',
    'firm',
    'buy',
    'bought',
    'walked',
    'short',
    'hint.welcome',
    'hint.room',
    'hint.near',
    'hint.refused',
    'hint.walked',
    'hint.bought',
  ]
    .map((suffix) => `wendao.haggle.${suffix}`)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('wendao.haggle.')).sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /游商|议价|灵石|耐心|砍价|底价|收摊|掌门|拍板成交/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Alchemy hearth copy follows the game block in all seven languages', () => {
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const component = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/AlchemyHearthCard.jsx'),
    'utf8',
  );
  const keys = [...new Set(component.match(/wendao\.hearth\.[\w.]+/g))].sort();
  expect(keys).toContain('wendao.hearth.title');
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('wendao.hearth.')).sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /灵|靈|温养|溫養|收火礼|收火禮|闭关|閉關/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Dao Titles have eight translated seals, matching hints and placeholders in all seven locales', () => {
  const ids = [
    'dao_initiate',
    'dao_smith',
    'dao_alchemist',
    'dao_tamer',
    'dao_starwalker',
    'dao_pillar',
    'dao_roamer',
    'dao_evergreen',
  ];
  const keys = [
    'heading',
    'unlocked',
    'honor',
    'equip',
    'remove',
    'equipNamed',
    'removeNamed',
    ...ids.flatMap((id) => [`${id}.name`, `${id}.hint`]),
  ].map((suffix) => `wendao.titles.${suffix}`);
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('wendao.titles.')),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /佩戴|卸下|解锁|图鉴|炼器|灵兽|问道|奖励/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('每日问道签谜的 24 题、选项、注疏和界面在七种语言中齐全且无中文残留', () => {
  const prefix = 'wendao.riddle.';
  const ui = [
    'title',
    'hint',
    'streak',
    'correct',
    'wrong',
    'rightChoice',
    'yourChoice',
    'stone',
    'qi',
    'full',
    'third',
    'seventh',
    'note',
  ];
  const questions = Array.from(
    { length: 24 },
    (_, index) => `q${String(index + 1).padStart(2, '0')}`,
  );
  const parts = ['question', 'choice0', 'choice1', 'choice2', 'explanation'];
  const keys = [
    ...ui,
    ...questions.flatMap((q) => parts.map((part) => `${q}.${part}`)),
  ]
    .map((key) => prefix + key)
    .sort();
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const source = locales['zh-CN'];
  for (const [lang, translation] of Object.entries(locales)) {
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      keys,
    );
    const tail = new Set(all.slice(all.indexOf(GAME_END_KEY) + 1));
    for (const key of keys) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      expect(tail.has(key), context).toBe(true);
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value, context).not.toContain(prefix);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
        expect(value, context).toMatch(/[ぁ-ゖァ-ヺ]/);
        expect(value, context).not.toMatch(
          /灵|气|兽|剑|签|问|选择|连胜|炼|该|哪|这|获|阵|门/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
    expect(
      new Set(questions.map((q) => translation[`${prefix}${q}.question`])).size,
      lang,
    ).toBe(24);
    for (const q of questions) {
      const choices = [0, 1, 2].map(
        (i) => translation[`${prefix}${q}.choice${i}`],
      );
      expect(new Set(choices).size, lang + ' · ' + q).toBe(3);
    }
  }
});

test('问道签谜注疏仅随服务端答卷下发，公开语言包只保留题面、选项和界面', async () => {
  const { daoRiddleLocales } = await import('../../scripts/dao-riddle.mjs');
  const notes = JSON.parse(
    fs.readFileSync(
      path.join(CLASSIC_ROOT, '../../pkg/wendao/dao_riddle_notes.json'),
      'utf8',
    ),
  );
  expect(Object.keys(notes)).toHaveLength(24);
  for (const lang of LOCALES) {
    const file = path.join(CLASSIC_ROOT, 'src/i18n/locales', lang + '.json');
    const { translation } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const publicLocale = JSON.parse(
      daoRiddleLocales.load(file.replaceAll('\\', '/')),
    );
    for (let i = 1; i <= 24; i++) {
      const q = `q${String(i).padStart(2, '0')}`;
      const key = `wendao.riddle.${q}.explanation`;
      expect(notes[q][lang], lang + ' · ' + q).toBe(translation[key]);
      delete translation[key];
    }
    expect(publicLocale.translation, lang).toEqual(translation);
  }
});

test('Tower Defense has a complete translated namespace outside the legacy game block', () => {
  const prefix = 'games.towerdefense.';
  const fields = [
    'name',
    'description',
    'score',
    'lives',
    'gold',
    'wave',
    'boss',
    'cloud',
    'ice',
    'lava',
    'sword',
    'frost',
    'thunder',
    'cannon',
    'swordTip',
    'frostTip',
    'thunderTip',
    'cannonTip',
    'board',
    'choose',
    'blocked',
    'poor',
    'build',
    'upgrade',
    'sell',
    'max',
    'level',
    'cancel',
    'call',
    'early',
    'progress',
    'speed',
    'pause',
    'resume',
    'won',
    'lost',
    'ended',
    'final',
    'again',
    'how',
    'economy',
    'timing',
    'enemies',
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /灵阵|靈陣|阵心|陣心|灵石|靈石|寒霜塔|惊雷|驚雷|拆售|召波|升级|升級/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Spire translations cover every card, relic, enemy and action in all seven languages', () => {
  const prefix = 'games.spire.';
  const keys = [
    ...'name description score best start again won lost retry floor turn normal camp elite treasure boss hero intent attack block charge poison combo thorns weak vulnerable energy end deck draw discard close empty draftTitle skip treasureTitle campTitle rest upgrade upgradeHint now guide how status scoring'.split(
      ' ',
    ),
    ...'damage block energy draw combo vulnerable weak thorns bash poison burst'
      .split(' ')
      .map((id) => 'effect.' + id),
    ...Array.from({ length: 21 }, (_, i) => 'card' + i),
    ...Array.from({ length: 6 }, (_, i) => 'enemy' + i),
    ...Array.from({ length: 6 }, (_, i) => 'relic' + i),
  ]
    .map((key) => prefix + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((k) => k.startsWith(prefix)).sort(), lang).toEqual(keys);
    for (const key of keys) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /秘境尖塔|灵力|灵盾|连击|牌组|护甲|虚弱|毒蚀|回合|选牌|篝火/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Bubble Shooter has a separate, complete translation set in all seven languages', () => {
  const keys = [
    'name',
    'description',
    'score',
    'round',
    'combo',
    'board',
    'aim',
    'keys',
    'scoring',
    'pressure',
    'bonus',
    'swap',
    'misses',
    'final',
    'summary',
    'again',
    'cleared',
    'pushed',
    'avalanche',
  ]
    .map((key) => 'games.bubble.' + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('games.bubble.')).sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /泡泡|瞄准|瞄準|发射|换球|換球|掉落|连消|連消|清台|压顶|壓頂/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Garden almanac has matching seven-locale keys and no Chinese leftovers', () => {
  const prefix = 'wendao.almanac.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected.length).toBeGreaterThan(30);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(Object.keys(translation).indexOf(key), context).toBeGreaterThan(
        Object.keys(translation).indexOf(GAME_END_KEY),
      );
      if (lang === 'ja') {
        expect(value, context).not.toMatch(
          /灵田|靈田|灵植|靈植|春霖|夏阳|夏陽|冬霜/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Alliance Heartwish has all labels and matching placeholders in seven locales', () => {
  const prefix = 'wendao.allianceWish.';
  const fields = [
    'title',
    'subtitle',
    'refresh',
    'mine',
    'boostsLeft',
    'choose',
    'kind.stone',
    'kind.herb',
    'kind.aura',
    'publish',
    'published',
    'progress',
    'progressText',
    'claim',
    'claimed',
    'list',
    'limit',
    'boosted',
    'boost',
    'empty',
  ];
  const expected = fields.map((key) => prefix + key).sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Mahjong translations stay aligned and non-Chinese locales have no Chinese source fallback', () => {
  const keys = [
    'name',
    'description',
    'pagoda',
    'pyramid',
    'tortoise',
    'board',
    'remaining',
    'points',
    'combo',
    'undo',
    'shuffle',
    'hint',
    'showFree',
    'hideFree',
    'quit',
    'tip',
    'deadlock',
    'retry',
    'how',
    'freeRule',
    'shuffleRule',
    'undoRule',
    'won',
    'lost',
    'layout',
  ]
    .map((key) => `games.mahjong.${key}`)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('games.mahjong.')).sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /麻将|麻將|叠牌|疊牌|重排|撤回|自由牌|配对|配對|剩余|剩餘|连击|連擊|牌阵|牌陣/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 15-AG meridian resonance namespace is complete and translated in all seven locales', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const prefix = 'wendao.meridianResonance.';
  const sets = ['rendu', 'chongdai', 'yinyang', 'grand_cycle'];
  const nodes = [
    'du',
    'ren',
    'chong',
    'dai',
    'yangqiao',
    'yinqiao',
    'yangwei',
    'yinwei',
  ];
  const bonuses = ['cultivateBonus', 'travelBonus', 'feedBonus', 'basinBonus'];
  const fields = [
    'kicker',
    'title',
    'subtitle',
    'total',
    'chartLabel',
    'summary',
    'noBonus',
    'masterMark',
    'masterShort',
    'coreShort',
    'progress',
    'lockedHint',
    'state.locked',
    'state.nascent',
    'state.grand',
    ...bonuses,
    ...sets.flatMap((id) => [`set.${id}`, `desc.${id}`]),
    ...nodes.map((id) => `node.${id}`),
  ];
  const expected = fields.map((field) => prefix + field).sort();
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        bonuses.includes(field) ? ['n'] : [],
      );
      if (lang === 'ja') {
        // Keep Japanese kanji while rejecting untranslated Chinese labels and terms.
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
        expect(value, context).not.toMatch(
          /经脉|經脈|共鸣|共鳴圖|灵兽|靈獸|闭关|閉關|灵石|靈石|冲脉|沖脈/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Spirit Tree Dew has matching seven-language keys and no Chinese leftovers', () => {
  const prefix = 'wendao.treeDew.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected.length).toBeGreaterThan(10);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(
          /\p{Script=Han}/u,
        );
      }
    }
  }
});

test('器魂共鸣七语键完整、占位符一致，译文不残留中文', () => {
  const prefix = 'wendao.forgePity.';
  const keys = [
    'title',
    'rule',
    'ready',
    'guarantee',
    'free',
    'capped',
    'reward',
    'temper',
    'tempered',
    'reset',
    'triggered',
  ].map((name) => prefix + name);
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(value, context).not.toMatch(
          /共鸣|灵宝|锻造|引火温炉|灵石|玄铁|鍛出|引火溫爐|歸零/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('心魔镜的三境、评语和回执在七种语言中齐全，插值一致且无中文残留', () => {
  const prefix = 'wendao.heartMirror.';
  const scenes = ['greed', 'wrath', 'delusion', 'pride', 'doubt', 'illusion'];
  const keys = [
    'title',
    'score',
    'progress',
    'clear',
    'temper',
    'gift.basic',
    'gift.superior',
    'verdict.basic',
    'verdict.superior',
    'receipt',
    'rules',
    'reset',
    ...scenes.flatMap((id) => [
      `scene.${id}.name`,
      `scene.${id}.verse`,
      `comment.${id}.ripple`,
      `comment.${id}.still`,
    ]),
    'refresh',
  ].map((suffix) => prefix + suffix);
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value, context).not.toContain(prefix);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(value, context).not.toMatch(
          /心魔镜|心魔鏡|明心破妄|借力化煞|澄明心境|灵气|靈氣|灵石|靈石|闭关|閉關|三境|领取|領取|入账|入帳/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('仙途手札七语覆盖六种画像、五维星图与十章实绩，保持游戏键区间不变', () => {
  const prefix = 'wendao.memoir.';
  const personas = ['sword', 'alchemy', 'beast', 'sect', 'ranger', 'wanderer'];
  const chapters = [
    'realm',
    'tree',
    'relic',
    'alchemy',
    'beast',
    'atlas',
    'sect',
    'riddle',
    'alliance',
    'tower',
  ];
  const expected = [
    'heading',
    'chart',
    'timeline',
    'done',
    'pending',
    'shareTitle',
    'copy',
    'copied',
    'manual',
    'failed',
    'noHero',
    'noAlliance',
    'treeGoal',
    'noTitle',
    ...['realm', 'relic', 'beast', 'sect', 'experience'].map(
      (id) => 'axis.' + id,
    ),
    ...personas.flatMap((id) => ['persona.' + id, 'verse.' + id]),
    ...chapters.flatMap((id) => ['chapter.' + id, 'detail.' + id]),
  ]
    .map((key) => prefix + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const end = all.indexOf(GAME_END_KEY);
    expect(end - all.indexOf(GAME_START_KEY) + 1, lang).toBe(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const key of expected) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(end);
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /仙途手札|问道|靈獸|灵兽|道号未署|宗门|连胜|灵树|炼|达成|风物|星渊|复制/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Tome study covers every seal and daily note in all seven languages', () => {
  const prefix = 'wendao.tomeStudy.';
  const keys = [
    ...'title days reset empty preview received study done note mastery total gift claim claimed locked'.split(
      ' ',
    ),
    ...Array.from({ length: 7 }, (_, i) => 'note' + (i + 1)),
    'seal1',
    'seal2',
    'seal3',
  ]
    .map((key) => prefix + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      keys,
    );
    const notes = new Set();
    for (const key of keys) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (/\.note\d$/.test(key)) notes.add(value);
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /焚香温书|焚香溫書|灵石|靈石|灵草|靈草|灵气|靈氣|秘卷|藏经阁|藏經閣|领印|領印|累计|共鸣/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
    expect(notes.size, lang).toBe(7);
  }
});

test('星渊塔锦囊和每周冲层箱的七种语言键、插值一致且无中文残留', () => {
  const prefix = 'wendao.towerIntel.';
  const fields = {
    title: ['floor'],
    'tag.waves': [],
    'tag.boss': [],
    'tag.charge': [],
    'tag.shield': [],
    'tag.barrage': [],
    'tag.ranged': [],
    'tip.dodge': [],
    'tip.burst': [],
    'tip.breakShield': [],
    'tip.weave': [],
    'tip.focus': [],
    weekly: [],
    floor: ['floor'],
    progress: ['current', 'floor'],
    claim: [],
    claimed: [],
    reward: ['exp', 'herb', 'stone'],
    event: ['floor'],
    refresh: [],
  };
  const keys = Object.keys(fields).map((field) => prefix + field);
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const lang of LOCALES) {
    const all = Object.keys(locales[lang]);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    for (const [field, variables] of Object.entries(fields)) {
      const key = prefix + field;
      const value = locales[lang][key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(variables);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
        expect(value, context).not.toMatch(
          /锦囊|錦囊|守卫|首领|蓄力|阵眼|护盾|冲锋|弹幕|闪避|齐射|远程|集火|冲层|里程碑|灵气|领取|領取/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('beast care covers six palates and reactions in all seven locales', () => {
  const prefix = 'wendao.beastCare.';
  const keys = [
    'title',
    'remaining',
    'refresh',
    'daily',
    'rewards',
    'empty',
    'done',
    'away',
    'exhausted',
    'pet',
    'favorite',
    'guide',
    ...['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'].flatMap((kind) =>
      ['fruit', 'habit', 'reaction'].map((field) => kind + '.' + field),
    ),
  ]
    .map((key) => prefix + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      keys,
    );
    for (const field of ['fruit', 'habit', 'reaction']) {
      const values = keys
        .filter((key) => key.endsWith('.' + field))
        .map((key) => translation[key].trim());
      expect(new Set(values).size, lang + ' · ' + field).toBe(6);
    }
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /抚灵|撫靈|灵兽|靈獸|巡游|巡遊|亲密|靈草|灵草|闭关|閉關|食谱|食譜/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Curio Box odds, guarantees and rewards are localized in all seven languages', () => {
  const prefix = 'wendao.curioBox.';
  const expected = [
    'title',
    'remaining',
    'balance',
    'guarantee',
    'next',
    'odds',
    'open',
    'short',
    'exhausted',
    'last',
    'lot',
    'reward',
    'chance',
    'rules',
    'tier.herb',
    'tier.ore',
    'tier.dew',
    'tier.fortune',
    'herb',
    'ore',
    'exp',
    'full',
    'network',
  ].map((key) => prefix + key);
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(
      keys.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(expected);
    for (const key of expected) {
      const context = lang + ' · ' + key;
      const value = translation[key];
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (key === prefix + 'rules')
        expect(value, context).toContain('00:00 UTC');
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /奇匣|开匣|開匣|灵石|靈石|灵草|靈草|玄铁|玄鐵|上签|上籤|保底|吉签|吉籤|丰礼|豐禮/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('FreeCell has complete translations outside the protected game block in all seven languages', () => {
  const prefix = 'games.freecell.';
  const expected =
    'name description casual classic deal moves cells foundations column empty undo hint auto new replace retry won rules supermove safe controls keys target suggested blocked stuck limit'
      .split(' ')
      .map((field) => prefix + field)
      .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const key of expected) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /空当|接龙|接龍|收牌|暂存格|暫存格|撤回|休闲|经典|牌局|发牌|發牌|牌列/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Folklore Gazette covers all fourteen tales and five seals in seven languages without Chinese leftovers', () => {
  const prefix = 'wendao.gazette.';
  const articles = [
    'cloud_tea',
    'sunset_kiln',
    'ice_bells',
    'fox_market',
    'tide_letters',
    'crane_post',
    'singing_sand',
    'whale_lamps',
    'deer_path',
    'shell_clock',
    'rain_bridge',
    'ember_seeds',
    'snow_ink',
    'mushroom_stage',
  ];
  const fields = [
    'title',
    'date',
    'read',
    'readToday',
    'refresh',
    'milestones',
    'progress',
    'need',
    'claim',
    'claimed',
    'locked',
    'stone',
    'herb',
    'ore',
    'exp',
    ...['qingyun', 'chixia', 'beiming', 'wanyao', 'guixu'].map(
      (id) => `region.${id}`,
    ),
    ...articles.flatMap((id) => [`article.${id}.title`, `article.${id}.body`]),
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const variables = {
    date: ['day'],
    progress: ['n', 'total'],
    need: ['n'],
    stone: ['n'],
    herb: ['n'],
    ore: ['n'],
    exp: ['n'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const tw = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        variables[field] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(cn[key]);
        expect(value, context).not.toBe(tw[key]);
        if (field.endsWith('.body')) {
          expect(value, context).toMatch(/[ぁ-ゖァ-ヺ]/u);
        }
        expect(value, context).not.toMatch(
          /奇闻志|奇聞誌|风物笺|風物箋|盖章|蓋章|赏格|賞格|灵石|靈石|闭关|閉關/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Sect Merit Stele has matching titles, reward variables and translations in all seven locales', () => {
  const prefix = 'wendao.meritStele.';
  const fields = [
    'title',
    'score',
    ...Array.from({ length: 5 }, (_, i) => `tier${i}`),
    'progress',
    'next',
    'max',
    'buildings',
    'disciples',
    'grades',
    'harvests',
    'manuals',
    'stipend',
    'receipt',
    'stone',
    'herb',
    'reset',
    'claim',
    'claimed',
    'full',
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const variables = {
    next: ['n', 'title'],
    receipt: ['day'],
    stone: ['n'],
    herb: ['n'],
  };
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const field of fields) {
      const key = prefix + field;
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        variables[field] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
        expect(value, context).not.toMatch(
          /宗门|功德|灵石|靈石|灵草|靈草|封号|封號|领俸|領俸|已领|已領|入库|入庫/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('仙盟星盘的七语言尾部键一致且非中文译文不残留中文', () => {
  const keys = [
    'title',
    'subtitle',
    'week',
    'progress',
    'points',
    'infuse',
    'infused',
    'dailyReward',
    'tier',
    'reached',
    'claimed',
    'claim',
    'reward',
    'todayDone',
    'todayHint',
    'refresh',
  ].map((key) => `wendao.astrolabe.${key}`);
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const all = Object.keys(translation);
    const context = `${lang} · wendao.astrolabe`;
    expect(
      all.filter((key) => key.startsWith('wendao.astrolabe.')).sort(),
      context,
    ).toEqual([...keys].sort());
    expect(
      keys.every((key) => all.indexOf(key) > all.indexOf(GAME_END_KEY)),
      context,
    ).toBe(true);
    for (const key of keys) {
      const value = translation[key];
      expect(typeof value, `${lang} · ${key}`).toBe('string');
      expect(value.trim().length, `${lang} · ${key}`).toBeGreaterThan(0);
      expect(interpolationMultiset(value), `${lang} · ${key}`).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(
        value.replace(INTERPOLATION_RE, ''),
        `${lang} · ${key}`,
      ).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, `${lang} · ${key}`).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Fortune Tree keys follow the game block and match in all seven locales', () => {
  const prefix = 'wendao.fortuneTree.';
  const fields = [
    'title',
    'preview',
    'next',
    'golden',
    'remaining',
    'shake',
    'done',
    'receipt',
    'drop.stone',
    'drop.herb',
    'drop.ore',
    'drop.exp',
    'full',
    'bottleneck',
    'reset',
    'syncing',
    'refresh',
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  for (const lang of LOCALES) {
    const all = Object.keys(locales[lang]);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys.sort(), lang).toEqual(expected);
    for (const key of keys) {
      const value = locales[lang][key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      const field = key.slice(prefix.length);
      const variables =
        field === 'remaining'
          ? ['limit', 'n']
          : field === 'receipt' || field.startsWith('drop.')
            ? ['n']
            : [];
      expect(interpolationMultiset(value), context).toEqual(variables);
      if (lang === 'ja') {
        expect(value, context).not.toBe(locales['zh-CN'][key]);
        expect(value, context).not.toBe(locales['zh-TW'][key]);
        expect(value, context).not.toMatch(
          /灵|靈|聚宝|聚寶|摇|搖|双倍|雙倍|金叶|金葉|闭关|閉關|修为|库房|庫房|玄铁|剩余|剩餘/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('论道名局拆解七语题面与私有评注齐全，公开词表不含答案或评注', () => {
  const prefix = 'wendao.duelInsight.';
  const ui = [
    'title',
    'round',
    'wins',
    'best',
    'chosen',
    'won',
    'missed',
    'lesson',
  ];
  const questions = Array.from(
    { length: 12 },
    (_, i) => prefix + 'q' + String(i + 1).padStart(2, '0'),
  );
  const fields = ['question', 'choice0', 'choice1', 'choice2'];
  const expected = [
    ...ui.map((field) => prefix + field),
    ...questions.flatMap((q) => fields.map((field) => q + '.' + field)),
  ];
  const notes = JSON.parse(
    fs.readFileSync(
      path.join(CLASSIC_ROOT, '../../pkg/wendao/duel_insight_notes.json'),
      'utf8',
    ),
  );
  expect(Object.keys(notes).sort()).toEqual(questions.map((q) => q + '.note'));
  for (const note of Object.values(notes)) {
    expect(Object.keys(note).sort()).toEqual([...LOCALES].sort());
  }

  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      [...expected].sort(),
    );
    const tail = keys.slice(keys.indexOf(GAME_END_KEY) + 1);
    expect(
      tail.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(expected);
    const publicValues = new Set(Object.values(translation));
    for (const q of questions) {
      const choices = [0, 1, 2].map((i) => translation[q + '.choice' + i]);
      expect(new Set(choices).size, lang + ' · ' + q).toBe(3);
      const context = lang + ' · ' + q;
      // 所有题面和应手都不能附带任一语言的判分标记或答后标签。
      for (const part of [translation[q + '.question'], ...choices]) {
        expect(part, context).not.toMatch(
          /[✓✔✅☑★✗❌]|正确答案|正確答案|正解|correct answer|bonne réponse|верный ответ|đáp án đúng/i,
        );
        for (const label of ['best', 'chosen', 'won', 'missed']) {
          expect(part, context).not.toContain(translation[prefix + label]);
        }
      }
      const note = q + '.note';
      for (const privateText of Object.values(notes[note])) {
        expect(publicValues.has(privateText), context).toBe(false);
      }
    }
    expect(
      new Set(questions.map((q) => translation[q + '.question'])).size,
    ).toBe(12);
    for (const key of [...expected, ...Object.keys(notes)]) {
      const value = notes[key]?.[lang] ?? translation[key];
      const context = lang + ' · ' + key;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        [prefix + 'wins', prefix + 'round'].includes(key) ? ['n'] : [],
      );
      if (lang === 'ja') {
        expect(value, context).toMatch(/[ぁ-ゖァ-ヺ]/);
        expect(value, context).not.toMatch(
          /论|論道|灵|护|对|阵|应手|應手|拆招|蓄力|选|盾后|該怎樣/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Starfall Survivor has a complete seven-language translation set appended after the game block', () => {
  const keys = [
    'name',
    'description',
    'score',
    'board',
    'guide',
    'how',
    'weapons',
    'enemies',
    'scoring',
    'choose',
    'levelUp',
    'paused',
    'resume',
    'pause',
    'joystick',
    'nw',
    'n',
    'ne',
    'w',
    'stop',
    'e',
    'sw',
    's',
    'se',
    'final',
    'won',
    'ended',
    'again',
    'card.blades',
    'card.bolts',
    'card.boomerang',
    'card.nova',
    'card.haste',
    'card.magnet',
    'card.fury',
    'card.vital',
  ]
    .map((key) => 'games.survivor.' + key)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('games.survivor.')).sort(),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toMatch(
          /割草|竞技场|競技場中|经验满|經驗滿|升级|升級|击杀|擊殺|飞剑|弯月刃|彎月刃|虚空领主|虛空領主|再来一局/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Spider Solitaire has the same translated keys and placeholders in all seven locales', () => {
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const keys = Object.keys(source).filter((key) =>
    key.startsWith('games.spider.'),
  );
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/spider/Board.jsx',
    'pages/Games/spider/index.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.spider\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBeGreaterThan(0);
  expect([...used].sort()).toEqual([...keys].sort());
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith('games.spider.')),
      lang,
    ).toEqual(keys);
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /蜘蛛纸牌|蜘蛛接龍|花色|撤回|发牌|發牌|收拢|收攏|空列|移牌|通关|過關/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 17-AY incense has matching keys, placeholders and translations in seven locales', () => {
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const prefix = 'wendao.incense.';
  const expected = [
    'title',
    'rule',
    'kind.sandalwood',
    'kind.lotus',
    'kind.ambergris',
    'refresh',
    'free',
    'cost',
    'exp',
    'capped',
    'gain',
    'light',
    'short',
    'lit',
    'chest',
    'opened',
    'progress',
    'total',
  ]
    .map((field) => prefix + field)
    .sort();
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys.sort(), lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /静心香炉|靜心香爐|燃香|七日静心匣|七日靜心匣|修为|灵石|靈石|灵草|靈草|玄铁|玄鐵|断签|斷簽/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Gear Rating has matching seven-language keys and no Chinese leftovers', () => {
  const prefix = 'wendao.gearRating.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected.length).toBeGreaterThan(10);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(
          /\p{Script=Han}/u,
        );
      }
    }
  }
});

test('Disciple Study has matching seven-language keys and no Chinese leftovers', () => {
  const prefix = 'wendao.discipleStudy.';
  const fields = [
    'kicker',
    'title',
    'ready',
    'done',
    'reset',
    'needTwo',
    'disciple1',
    'disciple2',
    'choose',
    'fit',
    'fitEmpty',
    'routeLabel',
    'depart',
    'scroll',
    ...[0, 1, 2].flatMap((id) => [`route.${id}`, `routeHint.${id}`]),
    ...['stone', 'herb', 'ore', 'rep'].map((key) => `resource.${key}`),
    ...[0, 1, 2, 3, 4, 5].map((id) => `anecdote.${id}`),
  ];
  const expected = fields.map((field) => prefix + field).sort();
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      let variables = [];
      if (field === 'fit') variables = ['n'];
      if (field.startsWith('anecdote.')) {
        variables = ['first', 'second'];
        if (field === 'anecdote.0' || field === 'anecdote.2') {
          variables = ['first', 'route', 'second'];
        }
      }
      expect(interpolationMultiset(value), context).toEqual(variables);
      if (lang === 'ja') {
        expect(value, context).not.toBe(
          readLocale('zh-CN').data.translation[key],
        );
        expect(value, context).not.toBe(
          readLocale('zh-TW').data.translation[key],
        );
        expect(value, context).not.toMatch(
          /游学|遊學|结伴|結伴|契合度|声望|聲望|灵石|靈石|灵草|靈草|玄铁|玄鐵/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 21-BR disciple advisor has 63 complete seven-language keys', () => {
  const prefix = 'wendao.discipleAdvisor.';
  const fields = [
    'title',
    'subtitle',
    'empty',
    'unknown',
    'discipleMeta',
    'summary',
    'officerTitle',
    'officerNoCandidate',
    'current',
    'appointment',
    'officerPost.teaching',
    'officerPost.alchemy',
    'officerPost.garden',
    'officerPost.guardian',
    'roleTitle',
    'expedition',
    'main',
    'patrol',
    'counterBonus',
    'patrolFallback',
    'noPatrol',
    'outpost',
    'outpostNeed',
    'noOutpostNeed',
    'studyTitle',
    'studyPair',
    'studyGain',
    'studyDone',
    'studyNeedTwo',
    'charmTitle',
    'allAssigned',
    'charm.sword',
    'charm.armor',
    'charm.jade',
    'lineageTitle',
    'lineageRecommend',
    'lineageNoTeacher',
    'noLineageCandidate',
    'noAdvice',
    'kicker',
    'open',
    'close',
    'overview',
    'advice',
    'available',
    'assigned',
    'away',
    'injured',
    'mission',
    'realm',
    'talent',
    'power',
    'element',
    'trait',
    'unarmed',
    'highPotential',
    'homeOnly',
    'alreadyEquipped',
    'allSlotsFilled',
    'none',
    'today',
    'bestPair',
    'recommend',
  ];
  const placeholders = {
    discipleMeta: ['name', 'realm', 'talent'],
    summary: ['available', 'total'],
    outpostNeed: ['region'],
    studyPair: ['fit'],
    studyGain: ['route'],
    lineageRecommend: ['teacher'],
  };
  const simplified = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const expected = fields.map((field) => prefix + field).sort();
  expect(fields).toHaveLength(63);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        placeholders[field] ?? [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(simplified[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /筑基|自由弟子|潜質|潜质|资质|执事|结伴|結伴|遊學|亲传|親傳|顧問|推荐|推薦青鋒|师长|师徒|闲置/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[传养与顾问资质执长灵统领筑战伤历练门闲暂无满师亲剑铁护选荐为仅潜开关]|[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Spelling Bee has a complete seven-locale translation set with no Chinese residue', () => {
  const prefix = 'games.spellingbee.';
  const source = readLocale('zh-CN').data.translation;
  const expected = [
    'title',
    'description',
    'score',
    'center',
    'shuffle',
    'delete',
    'submit',
    'progress',
    ...Array.from({ length: 6 }, (_, i) => `rank.${i}`),
    'how',
    'scoring',
    'pangram',
    'controls',
    'genius',
    'start',
    'again',
    'points',
    'settled',
    'missedPangrams',
    'found',
    'pangramBadge',
    'finish',
    'hive',
    'tooShort',
    'missingCenter',
    'invalidLetter',
    'duplicate',
    'notInWordList',
    'gameOver',
  ]
    .map((key) => prefix + key)
    .sort();
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix)).sort();
    expect(
      all.findIndex((key) => key.startsWith(prefix)),
      lang,
    ).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(
          /\p{Script=Han}/u,
        );
      }
    }
  }
});

test('Color Lines translations stay aligned in all seven locales', () => {
  const prefix = 'games.colorlines.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected).toHaveLength(24);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(source[key]),
      );
      expect(Object.keys(translation).indexOf(key), context).toBeGreaterThan(
        Object.keys(translation).indexOf(GAME_END_KEY),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 18-AZ array tuning preserves seven complete translations after the protected game keys', () => {
  const prefix = 'wendao.arrayTuning.';
  const source = readLocale('zh-CN').data.translation;
  const expected = [
    'title',
    'reward',
    'rule',
    'element.metal',
    'element.wood',
    'element.water',
    'element.fire',
    'element.earth',
    'target',
    'node',
    'steps',
    'aligned',
    'reset',
    'submit',
    'limit',
    'full',
    'done',
    'total',
    'lit',
    'locked',
    'daily',
    'refresh',
  ].map((field) => prefix + field);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Bridges strings follow the protected range and match all seven locales', () => {
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const prefix = 'games.bridges.';
  const keys = [
    'name',
    'description',
    'easy',
    'medium',
    'hard',
    'start',
    'preview',
    'rules',
    'controls',
    'colors',
    'keys',
    'matched',
    'groups',
    'connected',
    'selected',
    'split',
    'excess',
    'crossing',
    'won',
    'lane',
    'island',
    'undo',
    'reset',
    'new',
    'replace',
    'zoom',
    'fit',
    'retry',
  ]
    .map((key) => prefix + key)
    .sort();
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      keys,
    );
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /数桥|數橋|岛屿|島嶼|单桥|雙橋|达标|連通|撤销|重置/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Hex 2048 has all controls and matching placeholders after the protected game keys in seven locales', () => {
  const prefix = 'games.hex2048.';
  const expected = [
    'name',
    'description',
    'board',
    'maxTile',
    'upLeft',
    'upRight',
    'left',
    'right',
    'downLeft',
    'downRight',
    'shortcut',
    'hint',
    'keys',
    'merge',
    'spawn',
    'blocked',
    'over',
  ]
    .map((field) => prefix + field)
    .sort();
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(keys.indexOf(key), context).toBeGreaterThan(
        keys.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        key === prefix + 'shortcut' ? ['direction', 'key'] : [],
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('KenKen uses the same translated clues and placeholders in seven locales', () => {
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kenken/Board.jsx',
    'pages/Games/kenken/Game.jsx',
    'pages/Games/kenken/index.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.kenken\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBeGreaterThan(0);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith('games.kenken.'));
    expect(keys.sort(), lang).toEqual([...used].sort());
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /算独|算獨|算笼|算籠|退格键|退格鍵|交卷|标红|標紅|目标数|目標數/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Pegball has every game and arcade label in all seven locales', () => {
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/pegball/index.jsx',
    'pages/Games/pegball/PegballStage.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.pegball\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBeGreaterThan(0);
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith('games.pegball.'));
    expect(keys.sort(), lang).toEqual([...used].sort());
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-'))
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('Round 18-BD alliance gift keys and placeholders match across seven locales', () => {
  const prefix = 'wendao.allianceGift.';
  const expected = [
    'title',
    'rule',
    'refresh',
    'remaining',
    'sent',
    'unsent',
    'claimed',
    'recent',
    'entry',
    'you',
    'ally',
    'empty',
    'send',
    'bonus',
    'claim',
    'full',
    'reward',
  ]
    .map((field) => prefix + field)
    .sort();
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix)).sort();
    expect(keys, lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 18-BE 嗅踪寻宝七语言键齐全、插值一致，非中文无中文残留', () => {
  const source = readLocale('zh-CN').data.translation;
  const prefix = 'wendao.beastHunt.';
  const component = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/BeastHuntCard.jsx'),
    'utf8',
  );
  const used = new Set(
    [...component.matchAll(/\bt\(\s*['"](wendao\.beastHunt\.[^'"]+)['"]/g)].map(
      (match) => match[1],
    ),
  );
  expect(used.size).toBeGreaterThan(0);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys.sort(), lang).toEqual([...used].sort());
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 18-BA Codex Hub has matching seven-language keys and no Chinese leftovers', () => {
  const prefix = 'wendao.codexHub.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected.length).toBeGreaterThan(20);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(source[key]),
      );
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(
          /\p{Script=Han}/u,
        );
      }
    }
  }
});

test('artifact comparison has the same keys and placeholders in seven languages', () => {
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(ARTIFACT_COMPARE_PREFIX),
    );
    expect(keys.sort(), lang).toEqual([...ARTIFACT_COMPARE_KEYS].sort());
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 19-BF 渡劫预演七语键完整、插值一致且位于受保护游戏词条之后', () => {
  const prefix = 'wendao.tribulationPrep.';
  const fields = {
    title: [],
    grade: ['grade'],
    readiness: [],
    resistance: ['n'],
    locked: [],
    complete: [],
    hp: [],
    defense: [],
    rule: [],
    'tip.steady': [],
    'tip.heal': ['bonus'],
    'tip.stone': ['bonus', 'n'],
    'tip.brew': [],
    'tip.gather': ['n'],
    'tip.spring': ['n'],
  };
  const expected = Object.keys(fields)
    .map((key) => prefix + key)
    .sort();
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const first = keys.findIndex((key) => key.startsWith(prefix));
    expect(first, lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(keys.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    for (const [field, variables] of Object.entries(fields)) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(variables);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).toMatch(/[ぁ-んァ-ヶ]/);
        expect(value, context).not.toMatch(
          /渡劫|硬抗|灵石|靈石|预演|預演|历练|歷練|备战|備戰/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Garden Ward has all seven translations, numeric placeholders and no Chinese residue', () => {
  const prefix = 'wendao.gardenWard.';
  const fields = [
    'title',
    'rule',
    'total',
    'beds',
    'bed',
    'wards',
    ...[0, 1, 2].flatMap((id) => [`pest.${id}`, `hint.${id}`, `ward.${id}`]),
    'choose',
    'match',
    'mild',
    'submit',
    'full',
    'done',
    'herb',
    'stone',
    ...[3, 10, 25].map((target) => `badge.${target}`),
    'earned',
    'locked',
  ];
  const expected = fields.map((field) => prefix + field).sort();
  const simplified = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      const numeric = ['total', 'bed', 'herb', 'stone'].includes(field);
      expect(interpolationMultiset(value), context).toEqual(
        numeric ? ['n'] : [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(simplified[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /灵|靈|护园|護園|驱虫|驅蟲|噬根|寒霜蛾/,
        );
      } else if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Shisen-Sho translations follow the protected game block in all seven locales', () => {
  const prefix = 'games.shisen.';
  const source = readLocale('zh-CN').data.translation;
  const expected = [
    'name',
    'description',
    'easy',
    'medium',
    'hard',
    'how',
    'border',
    'tools',
    'board',
    'remaining',
    'available',
    'hint',
    'undo',
    'quit',
    'confirm',
    'hinted',
    'blocked',
    'different',
    'deadlock',
    'submitting',
    'retry',
    'won',
    'characters',
    'bamboo',
    'dots',
    'east',
    'south',
    'west',
    'north',
    'red',
    'green',
    'white',
  ]
    .map((key) => prefix + key)
    .sort();
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const key of expected) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Slitherlink labels and clue coordinates match across all seven locales', () => {
  const prefix = 'games.slitherlink.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(34);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Spar bounty translations stay aligned and are appended in all seven locales', () => {
  const prefix = 'wendao.sparBounty.';
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected).toHaveLength(30);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys.sort(), lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /强攻|破招|守御|守禦|道友|灵石|靈石|修为|修為/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[悬赏读懂应选胜强压锋线剑体风参奖负为灵]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Beast synergy scenes, bond goals and score details are localized in seven languages', () => {
  const prefix = 'wendao.beastSynergy.';
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const expected = [
    'title',
    'scope',
    'scenarios',
    'scenario.tower',
    'scenario.burst',
    'scenario.sustain',
    'hint.waves',
    'hint.boss',
    'hint.locked',
    'hint.burst',
    'hint.sustain',
    'pressure',
    'empty',
    'egg',
    'allAway',
    'idle',
    'top',
    'current',
    'best',
    'compare',
    'points',
    'needSet',
    'anySet',
    'stats',
    'evolve',
    'refine',
    'combat',
    'cultivation',
    'complete',
    'next',
    'goal.collect',
    'goal.missing',
    'goal.sage_chorus',
    'goal.sacred_chorus',
    'goal.awakened_echo',
    'goal.heart_companions',
  ]
    .map((key) => prefix + key)
    .sort();

  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /灵兽|靈獸|羁绊|羈絆|战技|戰技|图鉴|圖鑑|出战|出戰|觉醒|覺醒|进化|進化升星/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[灵兽战协顾问场渊发续养级羁绊图鉴进阶预览击飞层护选换现觉鸣还时]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Leyline harvest covers five elements, three tiers, rewards and seals in seven locales', () => {
  const prefix = 'wendao.leylineGather.';
  const elements = ['metal', 'wood', 'water', 'fire', 'earth'];
  const expected = [
    'title',
    'daily',
    'done',
    'rule',
    'board',
    'node',
    'element.0',
    'element.1',
    'element.2',
    'element.3',
    'element.4',
    'tier.0',
    'tier.1',
    'tier.2',
    'abundance',
    'preview',
    'received',
    'reward',
    'capped',
    'full',
    'reset',
    'submit',
    'progress',
    'lit',
    'locked',
    'refresh',
  ].map((suffix) => prefix + suffix);
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    for (const [i, element] of elements.entries()) {
      expect(translation[prefix + 'element.' + i], lang).toBe(
        translation['wendao.arrayTuning.element.' + element],
      );
    }
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /灵脉|靈脈|灵石|靈石|采收|採收|节点|節點|徽印/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[沧澜灵脉采选节丰矿铁贯计总实仓库锁]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Sect Weekly Exam has all labels, seal targets and numeric placeholders in seven languages', () => {
  const prefix = 'wendao.sectWeeklyExam.';
  const fields = [
    'title',
    'reset',
    'score',
    'rule',
    'garden',
    'study',
    'patrol',
    'alchemy',
    'affairs',
    'points',
    'claim',
    'claimed',
    'short',
    'full',
    'perfectWeeks',
    'seal0',
    'seal1',
    'seal2',
    'earned',
    'locked',
  ];
  const numeric = new Set([
    'rule',
    'points',
    'short',
    'perfectWeeks',
    'seal0',
    'seal1',
    'seal2',
  ]);
  const zh = readLocale('zh-CN').data.translation;
  const tw = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(fields.map((field) => prefix + field));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(translation[prefix + 'reset'], lang).toContain('00:00 UTC');
    for (const field of fields) {
      const key = prefix + field;
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        numeric.has(field) ? ['n'] : [],
      );
      if (lang === 'ja') {
        expect(value, context).not.toBe(zh[key]);
        expect(value, context).not.toBe(tw[key]);
        expect(value, context).not.toMatch(
          /山门|考核|灵|靈|护园|護園|赏赐|賞賜|满考|滿考/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[门总计项务满记领奖灵护园结学远进炼调课赏赐仓锁]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Yacht Dice labels, scoring choices and placeholders match in all seven locales', () => {
  const prefix = 'games.yahtzee.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(47);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const text = translation[key];
      expect(text.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(text), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(text, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Peg Solitaire labels and accessible hole coordinates match in all seven locales', () => {
  const prefix = 'games.pegsolitaire.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(31);
  expect(source[prefix + 'centerFinish']).toBe('天心归位');
  expect(readLocale('en').data.translation[prefix + 'centerFinish']).toBe(
    'Center Finish',
  );
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Round 21-BP daily planner covers every activity and state in seven locales', () => {
  const prefix = 'wendao.dailyPlanner.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(45);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, context).not.toMatch(
          /仙途|日程罗盘|已完成|前往查看|灵|灵兽|宗门|药园|山门|秘境|摇钱|周课/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[罗盘门周课奖锁阵养灵书宝镜签脉风护园读]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Beast formation covers the three lanes, five elements, reports and seals in seven locales', () => {
  const prefix = 'wendao.beastFormation.';
  const component = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/BeastFormationCard.jsx',
    ),
    'utf8',
  );
  const elements = ['metal', 'wood', 'water', 'fire', 'earth'];
  const expected = new Set([
    ...Array.from(
      component.matchAll(/\bt\(\s*['"](wendao\.beastFormation\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
    ...elements.map((_, i) => prefix + 'element.' + i),
  ]);
  expect(expected.size).toBe(31);
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const [i, element] of elements.entries()) {
      expect(translation[prefix + 'element.' + i], lang).toBe(
        translation['wendao.arrayTuning.element.' + element],
      );
    }
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /灵兽|靈獸|演阵|演陣|徽印|灵石|靈石/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(/[灵兽阵敌选后预计铁仓满库锁奖]/);
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Alliance mentor lessons have matching elements, rewards and placeholders in all seven locales', () => {
  const prefix = 'wendao.allianceMentor.';
  const fields = {
    title: [],
    rule: [],
    refresh: [],
    locked: [],
    taught: ['today', 'total'],
    feedback: ['herb', 'stone'],
    choose: [],
    post: ['element'],
    posted: [],
    wall: [],
    mine: [],
    learners: ['n'],
    empty: [],
    full: [],
    noRoom: [],
    retry: [],
    bonus: ['pct'],
    reward: ['contribution', 'essence', 'herb', 'ore', 'stone'],
    learned: [],
    learn: ['element'],
    select: [],
  };
  for (let id = 0; id < 5; id++) fields[`element.${id}`] = [];
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const rule = translation[prefix + 'rule'];
    expect(rule, lang).toContain('UTC');
    expect(rule, lang).toMatch(/35\s*%/);
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys.sort(), lang).toEqual(
      Object.keys(fields)
        .map((field) => prefix + field)
        .sort(),
    );
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        fields[key.slice(prefix.length)],
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(/[门传发墙选灵铁仓奖参计]/);
      } else if (lang === 'ja') {
        // The five element names share their readings with leyline gathering.
        const text = value.replace(INTERPOLATION_RE, '');
        expect(text, context).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        if (!key.startsWith(prefix + 'element.'))
          expect(text, context).toMatch(/\p{Script=Han}/u);
        expect(text, context).not.toMatch(/[传顾问请灵师选额奖贡还发获领满优级预墙换库]/u);
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
    for (let id = 0; id < 5; id++) {
      expect(translation[prefix + 'element.' + id], lang).toBe(
        translation['wendao.leylineGather.element.' + id],
      );
    }
  }
});

test('TriPeaks game, controls and accessible card labels match in seven languages', () => {
  const prefix = 'games.tripeaks.';
  const keys = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/tripeaks/index.jsx',
    'pages/Games/tripeaks/TriPeaksGame.jsx',
    'pages/Games/tripeaks/cards.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.tripeaks\.[^'"]+)['"]/g,
    )) {
      keys.add(match[1]);
    }
  }
  expect(keys.size).toBe(41);
  const source = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const actual = all.filter((key) => key.startsWith(prefix));
    expect(actual.sort(), lang).toEqual([...keys].sort());
    for (const key of actual) {
      const context = `${lang} · ${key}`;
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      const value = translation[key];
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[纸龙连齐简标难选择挡张邻时无从库击归轮续顶奖励关计数销种复余红块记带线验录断试]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
        if (lang === 'ja')
          expect(value, context).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
      }
    }
  }
});

test('Golf game has exactly 63 localized strings in seven languages', () => {
  const prefix = 'games.golf.';
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const actual = all.filter((key) => key.startsWith(prefix));
    expect(actual, lang).toEqual(expected);
    expect(all.indexOf(actual[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of actual) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[纸尔连简标难选择张邻时无从库击归轮续顶奖励关计数销种复余红块记带线验录断试闲师长栏发废点获胜对应开弃请暂还键确认这游戏态过]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
        if (lang === 'ja') {
          expect(value, context).not.toBe(english[key]);
          expect(value, context).not.toBe(source[key]);
          expect(text, context).not.toMatch(/[a-z]{2,}/i);
          expect(text, context).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      }
    }
  }
});

test('Kakuro translations follow the protected block and preserve clue coordinates', () => {
  const prefix = 'games.kakuro.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  expect(interpolationMultiset(source[prefix + 'cell'])).toEqual([
    'col',
    'row',
  ]);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[数门进阶师开戏说连续内复总须线横纵冲铅笔记销设键盘谜试择请处题动选载输检标奖励离弃确认范点击获胜时间]/u,
        );
      }
    }
  }
});

test('Nurikabe labels match in all seven locales and stay free of source-language text', () => {
  const prefix = 'games.nurikabe.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    expect(keys[0], lang).toBe('games.nurikabe.name');
    expect(keys.at(-1), lang).toBe('games.nurikabe.noIsland');
    for (const key of keys) {
      const value = translation[key];
      expect(value.trim().length, `${lang} · ${key}`).toBeGreaterThan(0);
      expect(interpolationMultiset(value), `${lang} · ${key}`).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        // Japanese uses kanji, so reject a copied Chinese source value instead.
        expect(value, `${lang} · ${key}`).not.toBe(source[key]);
      } else if (!lang.startsWith('zh-')) {
        expect(value, `${lang} · ${key}`).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Stele cipher localizes all runes, feedback, rewards and seals after the protected game keys', () => {
  const prefix = 'wendao.steleCipher.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/world/SteleCipherCard.jsx'),
    'utf8',
  );
  const expected = new Set([
    ...Array.from(
      card.matchAll(/\bt\(\s*['"](wendao\.steleCipher\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
    ...[0, 1, 2, 3, 4].map((i) => prefix + 'element.' + i),
  ]);
  expect(expected.size).toBe(34);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const i of [0, 1, 2, 3, 4]) {
      expect(translation[prefix + 'element.' + i], lang).toBe(
        translation['wendao.leylineGather.element.' + i],
      );
    }
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationMultiset(value), context).toEqual(
        interpolationMultiset(source[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'ja' || lang === 'zh-TW') {
        const text = value
          .replace(INTERPOLATION_RE, '')
          .replace(/\bUTC\b/g, '');
        expect(value, context).not.toBe(english[key]);
        expect(text, context).not.toMatch(/[a-z]/i);
        if (lang === 'ja') expect(text, context).toMatch(/[ぁ-んァ-ン]/);
      }
      if (!lang.startsWith('zh-')) {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[沧澜铭译选顺试录误两调奖顿仓库满结败腾灵铁锁点据还内与说对础参尽晓请间计仅获]/,
        );
      }
    }
  }
});

test('Futoshiki covers all controls and accessible clues in seven locales', () => {
  const prefix = 'games.futoshiki.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/futoshiki/index.jsx',
    'pages/Games/futoshiki/FutoshikiGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.futoshiki\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBe(63);
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  const variables = {
    rules: ['size'],
    cell: ['col', 'row'],
    smaller: ['cell'],
    larger: ['cell'],
    recover: ['id'],
  };
  const english = readLocale('en').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, label).not.toMatch(/\p{Script=Han}/u);
        if (lang === 'ja') {
          expect(value, label).not.toBe(english[key]);
          expect(value, label).not.toBe(source[key]);
          expect(value, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      } else if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[数号独门进阶师开说须线横冲铅笔记销设键盘谜试择请题动选载输检标奖励离确点击时间较预个会余关则后吗启复对币总戏换无浏现红继续绿规览认误边过这递里闭难额]/u,
        );
      }
    }
  }
});

test('Skyscrapers covers all controls and skyline clues in seven locales', () => {
  const prefix = 'games.skyscrapers.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/skyscrapers/index.jsx',
    'pages/Games/skyscrapers/SkyscrapersGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.skyscrapers\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBe(63);
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  const variables = {
    rules: ['size'],
    tip: ['size'],
    cell: ['col', 'row'],
    smaller: ['cell'],
    larger: ['cell'],
    recover: ['id'],
  };
  const english = readLocale('en').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    expect(keys.length, lang).toBe(63);
    expect(Object.keys(translation).indexOf(keys[0]), lang).toBeGreaterThan(
      Object.keys(translation).indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const label = `${lang} · ${key}`;
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, label).not.toMatch(/\p{Script=Han}/u);
        if (lang === 'ja')
          expect(value, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
      } else if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[数号独门进阶师开说须线横冲铅笔记销设键盘谜试择请题动选载输检标奖励离确点击时间较预个会余关则后吗启复对币总戏换无浏现红继续绿规览认误边过这递里闭难额]/u,
        );
      }
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
      }
    }
  }
});

test('Round 22-BW tower climb advice and combat estimates are localized in all seven languages', () => {
  const prefix = 'wendao.towerAdvisor.';
  const fields = {
    title: [],
    unavailable: [],
    complete: [],
    record: ['best', 'floor', 'total'],
    last: ['dmg', 'floor', 'hp', 'names'],
    claim: ['floor'],
    near: ['floor', 'remaining'],
    damage: [],
    ward: [],
    hp: [],
    next: [],
    boss: [],
    chest: [],
    scale: ['dmg', 'hp'],
    pressure: ['hp', 'peak'],
    time: ['seconds'],
    survive: ['hits'],
    slow: [],
    fragile: [],
    priority: [],
    build: [],
    weapon: ['dps', 'hit', 'position', 'weapon'],
    skill: ['skill'],
    relics: ['max', 'names', 'used'],
    gear: ['score', 'used'],
    noSet: [],
    set: ['element', 'pieces'],
    beast: ['beast', 'level', 'state'],
    resonant: [],
    unmatched: [],
    noBeast: [],
    enemy: ['damage', 'hp', 'name', 'units', 'wave'],
    weakened: ['dmg'],
    shield: ['each', 'nodes', 'reduction'],
    beastCooldown: ['seconds'],
    basis: ['guard', 'hits', 'seconds'],
    'action.team': [],
    'action.deploy': ['beast'],
    'action.shield': ['skill'],
    'action.defend': [],
    'action.swap': ['weapon'],
    'action.attack': [],
    'action.equip': ['slot'],
    'action.relic': [],
    'action.resonate': ['element'],
    'action.pair': [],
    'action.set': ['element', 'missing'],
    'action.feed': [],
    'action.burst': [],
    'action.group': [],
  };
  const expected = Object.keys(fields)
    .map((field) => prefix + field)
    .sort();
  const english = readLocale('en').data.translation;
  const simplified = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(keys.sort(), lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      const context = `${lang} · ${key}`;
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        fields[key.slice(prefix.length)],
      );
      if (lang !== 'en') expect(value, context).not.toBe(english[key]);
      if (lang === 'ja') {
        expect(value, context).not.toBe(simplified[key]);
        expect(value, context).not.toBe(traditional[key]);
        expect(value, context).not.toMatch(
          /灵兽|靈獸|首领|首領|五行套|出战|出戰|傷害|冲层|爬塔|護心|神兵/,
        );
      } else if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(
          /[层顾对战总领击伤术宝灵兽鸣装启换发优开护抗还级强选锻炼满与体标阵过]|[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Lights Out translates every control, badge and lamp announcement in seven locales', () => {
  const prefix = 'games.lightsout.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/lightsout/index.jsx',
    'pages/Games/lightsout/LightsOutGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.lightsout\.[^'"]+)['"]/g,
    ))
      used.add(match[1]);
  }
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(used.size).toBe(47);
  expect(new Set(expected)).toEqual(used);
  expect(english[prefix + 'master']).toBe('Par Master');
  expect(source[prefix + 'master']).toBe('极简熄灯');
  const variables = {
    range: ['max', 'min'],
    cell: ['col', 'row', 'state'],
    limit: ['max'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const value = translation[key];
      const context = lang + ' · ' + key;
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, context).toBeGreaterThan(0);
      expect(text, context).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), context).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-'))
        expect(text, context).not.toMatch(/\p{Script=Han}/u);
      if (lang !== 'en') expect(value, context).not.toBe(english[key]);
      if (lang === 'ja') {
        expect(value, context).not.toBe(source[key]);
        expect(text, context).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, context).not.toMatch(/[a-z]/i);
      }
      if (lang === 'zh-TW')
        expect(text, context).not.toMatch(
          /[灯谜题轻点转试数灭门经师难标开戏继续进确吗载读请简盘择余关奖励键动击时个临币计复设还后误输换获将边极间过档着]/u,
        );
    }
  }
});

test('Hanoi controls, board descriptions and badge are translated in every locale', () => {
  const prefix = 'games.hanoi.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/hanoi/index.jsx',
    'pages/Games/hanoi/HanoiGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.hanoi\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBe(48);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  expect(english[prefix + 'optimalMaster']).toBe('Optimal Master');
  expect(source[prefix + 'optimalMaster']).toBe('最简步数大师');
  const variables = {
    peg: ['disks', 'peg'],
    drop: ['disk'],
    won: ['moves'],
    limit: ['limit'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    for (const oldKey of [
      '汉诺塔',
      '小盘在上，大盘在下，把圆盘有序搬到目标塔',
      '汉诺塔棋盘',
      '3 个圆盘',
      '4 个圆盘',
      '5 个圆盘',
    ]) {
      expect(translation[oldKey]?.trim(), lang + ' · ' + oldKey).toBeTruthy();
    }
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const value = translation[key];
      const label = lang + ' · ' + key;
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-'))
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(/[a-z]/i);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[汉诺层级难游戏币额数盘圆顶从试关说选击压键简奖标这继续载择开当还销确进过头号换获离时间达请优验规动误结复点认个叠后为发闭启储览浏]/u,
        );
      }
    }
  }
});

test('Realm compass covers every direction, clue, reward and seal in all seven locales', () => {
  const prefix = 'wendao.realmCompass.';
  const card = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/RealmCompassCard.jsx',
    ),
    'utf8',
  );
  const expected = new Set([
    ...Array.from(
      card.matchAll(/\bt\(\s*['"](wendao\.realmCompass\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
    ...['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'HIT'].map(
      (dir) => prefix + 'dir.' + dir,
    ),
  ]);
  expect(expected.size).toBe(35);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const ordered = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(ordered)).toEqual(expected);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(ordered);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').replace(/\bUTC\b/g, '');
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-'))
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(/[a-z]/i);
        expect(text, label).toMatch(/[ぁ-んァ-ン]/);
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵脉盘宝还寻获结点头数竖离时两奖础处储满腾间后试录东残气仅显实际库计]/,
        );
      }
    }
  }
});

test('Mosaic translates every screen, board control and clue in seven languages', () => {
  const prefix = 'games.mosaic.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/mosaic/index.jsx',
    'pages/Games/mosaic/MosaicGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.mosaic\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const variables = {
    recover: ['id'],
    levelHint: ['size', 'size'],
    cell: ['col', 'row'],
    clue: ['clue', 'ink'],
    columns: ['from', 'size', 'to'],
  };
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((k) => k.startsWith(prefix));
  expect(expected).toHaveLength(63);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        // Keyboard legends are the only Latin text in the Japanese UI.
        const text = value.replace(INTERPOLATION_RE, '');
        expect(text.replace(/\b(?:Ctrl|X|Z)\b/g, ''), label).not.toMatch(
          /[A-Za-z]/,
        );
        expect(value, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[数涂进门阶师戏币额开启关闭载储设备页丢这过时请对线总围边计标记键盘击绿红邻奖规则难择续确吗弃题颜满侧复销试来达发后输区应实]/u,
        );
      }
    }
  }
});

test('Hitori covers all controls and accessible cells in seven locales', () => {
  const prefix = 'games.hitori.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/hitori/index.jsx',
    'pages/Games/hitori/HitoriGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.hitori\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBe(63);
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  const variables = {
    cell: ['col', 'digit', 'row'],
    blackCount: ['total'],
    neighbors: ['total'],
    repeats: ['total'],
    split: ['total'],
    recover: ['id'],
  };
  const english = readLocale('en').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(keys[0], lang).toBe('games.hitori.name');
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-')) {
        expect(value, label).not.toMatch(/\p{Script=Han}/u);
        if (lang === 'ja') {
          expect(value, label).not.toBe(english[key]);
          expect(value, label).not.toBe(source[key]);
          const text = value.replace(INTERPOLATION_RE, '');
          const prose =
            key === 'games.hitori.shortcuts'
              ? text.replace(/\b(?:B|O|Delete|Ctrl|Z)\b/g, '')
              : text;
          expect(prose, label).not.toMatch(/[a-z]/i);
          expect(value, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      } else if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[数号独门进阶师开说须线横冲铅笔记销设键盘谜试择请题动选载输检标奖励离确点击时间较预个会余关则后吗启复对币总戏换无浏现红继续绿规览认误边过这递里闭难额涂画邻条连区与场储还发]/u,
        );
      }
    }
  }
});

test('Tents covers all camping controls in seven locales', () => {
  const prefix = 'games.tents.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  const english = readLocale('en').data.translation;
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      expect(value.trim().length, `${lang} · ${key}`).toBeGreaterThan(0);
      expect(interpolationMultiset(value), `${lang} · ${key}`).toEqual(
        interpolationMultiset(source[key]),
      );
      if (!lang.startsWith('zh-')) {
        expect(value, `${lang} · ${key}`).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(value, `${lang} · ${key}`).not.toBe(english[key]);
        const prose = value
          .replace(INTERPOLATION_RE, '')
          .replace(/\b(?:Ctrl|Cmd|X|Z)\b/g, '');
        expect(prose, `${lang} · ${key}`).not.toMatch(/[A-Za-z]/);
        expect(value, `${lang} · ${key}`).toMatch(/[ぁ-んァ-ン]/);
      }
      if (lang === 'zh-TW') {
        expect(value, `${lang} · ${key}`).not.toMatch(
          /[灵连邻奖满储轻标开关载这过时请对总围边计]/u,
        );
      }
    }
  }
});

test('Aces Up has all 63 labels and matching placeholders beyond the protected keys', () => {
  const prefix = 'games.acesup.';
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  expect(interpolationMultiset(source[prefix + 'card'])).toEqual([
    'n',
    'rank',
    'suit',
  ]);
  expect(interpolationMultiset(source[prefix + 'summary'])).toEqual([
    'moves',
    'n',
  ]);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const label = lang + ' · ' + key;
      expect(typeof value, label).toBe('string');
      expect(value.trim().length, label).toBeGreaterThan(0);
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[纸个标难选择张时无从库击归轮续顶奖励关计数销种复余红块记带线验录断试闲师长栏发废点获胜对应开弃请暂还键确认这游戏态过说门则叠较让为达离换储进后仅]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
        if (lang === 'ja') {
          expect(value, label).not.toBe(english[key]);
          expect(value, label).not.toBe(source[key]);
          expect(text, label).not.toMatch(/[a-z]{2,}/i);
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      }
    }
  }
});

test('Queens uses the same localized rules, cell labels and controls in all seven locales', () => {
  const prefix = 'games.queens.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/queens/index.jsx',
    'pages/Games/queens/QueensGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.queens\.[^'"]+)['"]/g,
    ))
      used.add(match[1]);
  }
  expect(used.size).toBe(52);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('彩区皇后');
  expect(english[prefix + 'name']).toBe('Colored Queens');
  const variables = {
    recover: ['id'],
    cell: ['col', 'mark', 'region', 'row'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const value = translation[key];
      const label = lang + ' · ' + key;
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-'))
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(/[a-z]/i);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[区门进阶师难游戏币额关启声载开继续盘这将数过请复储页丢还结奖规则题线邻触动键换点击标记个销级认试为发侧传较]/u,
        );
    }
  }
});

test('Aquarium covers all seven locales, including water tools and spoken clues', () => {
  const prefix = 'games.aquarium.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/aquarium/index.jsx',
    'pages/Games/aquarium/AquariumGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.aquarium\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBe(59);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  const variables = {
    cell: ['col', 'row', 'tank'],
    row: ['index', 'target', 'value'],
    column: ['index', 'target', 'value'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-'))
        expect(value, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(value, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[数题难门进阶师开说须线侧标满红绿齐谜试择请盘动选载输检记奖励离确点击时间个会关则后吗启复对币总戏换无浏现继续规览认误边过这递里闭额单调键拥应为层仅与显达]/u,
        );
      }
    }
  }
});

test('Garden Brew has 63 localized strings with no source-language leakage', () => {
  const prefix = 'wendao.gardenBrew.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      expect(value.trim().length, `${lang} · ${key}`).toBeGreaterThan(0);
      expect(interpolationMultiset(value), `${lang} · ${key}`).toEqual(
        interpolationMultiset(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').replace(/\bUTC\b/g, '');
      if (!lang.startsWith('zh-')) {
        expect(text, `${lang} · ${key}`).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(text, `${lang} · ${key}`).toMatch(/[ぁ-んァ-ン]/);
      }
    }
  }
});

test('Forge temper covers every technique, heat hint, grade, reward and seal in seven locales', () => {
  const prefix = 'wendao.forgeTemper.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/ForgeTemperCard.jsx'),
    'utf8',
  );
  const expected = new Set([
    ...Array.from(
      card.matchAll(/\bt\(\s*['"](wendao\.forgeTemper\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
    ...['gentle', 'fierce', 'quench', 'steady'].map(
      (id) => prefix + 'action.' + id,
    ),
    ...['cold', 'warm', 'sweet', 'hot', 'scorch'].map(
      (id) => prefix + 'hint.' + id,
    ),
    ...['iron', 'steel', 'spirit', 'masterwork'].map(
      (id) => prefix + 'grade.' + id,
    ),
  ]);
  expect(expected.size).toBe(29);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const ordered = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(ordered)).toEqual(expected);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(ordered);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-'))
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(/[a-z]/i);
        expect(text, label).toMatch(/[ぁ-んァ-ン]/);
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵锋试炼费炉调温纯纹杂质锻铁钢凉炽过满腾间记计点请实库数资达录确认为稳养]/,
        );
      }
    }
  }
});

test('天机观星台的七语星位、感应、结算和永久星印逐项对应', () => {
  const prefix = 'wendao.starObservatory.';
  const card = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/StarObservatoryCard.jsx',
    ),
    'utf8',
  );
  const used = new Set([
    ...Array.from(
      card.matchAll(/\bt\(\s*['"](wendao\.starObservatory\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
    ...[0, 1, 2, 3].map((n) => prefix + 'tier.' + n),
  ]);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(29);
  expect(new Set(expected)).toEqual(used);
  expect([0, 1, 2, 3].map((n) => source[prefix + 'tier.' + n])).toEqual([
    '观星初悟',
    '微光引路',
    '星轨初现',
    '天机大明',
  ]);
  const variables = {
    row: ['index', 'n'],
    column: ['index', 'n'],
    cell: ['col', 'row'],
    used: ['n'],
    hits: ['n'],
    clue: ['dist', 'line'],
    reward: ['exp', 'stone'],
    progress: ['n'],
    lit: ['n'],
    locked: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-'))
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(/[a-z]/i);
        expect(text, label).toMatch(/[ぁ-んァ-ン]/);
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[机观台轮费边缘数总点选内颗时发纵还几盘应记录离线银轨现灵为达仅显实际满腾间后锁]/,
        );
      }
    }
  }
});

test('Star Battle localizes all board, viewport and replay controls after the protected games block', () => {
  const prefix = 'games.starbattle.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/starbattle/index.jsx',
    'pages/Games/starbattle/StarBattleGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.starbattle\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(58);
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('星战谜题');
  expect(english[prefix + 'name']).toBe('Star Battle');
  const variables = {
    cell: ['col', 'mark', 'row'],
    row: ['index', 'target', 'value'],
    column: ['index', 'target', 'value'],
    region: ['index', 'target', 'value'],
    range: ['from', 'to'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(translation[prefix + 'lines'], lang).toContain('9×9');
    expect(translation[prefix + 'lines'], lang).toContain('18');
    expect(translation[prefix + 'tip'], lang).not.toContain('16');
    for (const key of keys) {
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      const label = lang + ' · ' + key;
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-'))
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(source[key]);
        expect(value, label).not.toBe(english[key]);
        expect(text, label).not.toMatch(/[a-z]/i);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[战谜题轻松标师区门进阶难游戏币额关启声载开继续盘这将数过请复储页丢还结奖规则线邻触动键换点击记个销级认试为发侧传较笔颗红绿显换择险与对涂]/u,
        );
      }
    }
  }
});

test('Akari has a complete localized control set in all seven locales', () => {
  const prefix = 'games.akari.';
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(20);
  const variables = { progress: ['lit', 'total'], cell: ['col', 'row'] };
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    for (const key of keys) {
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(typeof value, lang + ' · ' + key).toBe('string');
      expect(text.trim().length, lang + ' · ' + key).toBeGreaterThan(0);
      expect(interpolationMultiset(value), lang + ' · ' + key).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang !== 'zh-CN' && lang !== 'zh-TW' && lang !== 'ja')
        expect(text, lang + ' · ' + key).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, key).not.toBe(english[key]);
        expect(value, key).not.toBe(source[key]);
        expect(text, key).not.toMatch(/[a-z]{2,}/i);
        expect(text, key).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('Round 24-CE localizes every outpost advisor label beyond the protected game block', () => {
  const prefix = 'wendao.outpostAdvisor.';
  const code = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/OutpostAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [...code.matchAll(/\bt\(\s*['"](wendao\.outpostAdvisor\.\w+)['"]/g)].map(
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const tw = readLocale('zh-TW').data.translation;
  const en = readLocale('en').data.translation;
  // Reused place, trait and realm names may share their Japanese spelling
  // with either Chinese locale. Check the exact names instead of banning Han.
  const sharedJapanese = {
    赤霞原: '赤霞原',
    北冥寒渊: '北冥寒淵',
    万妖林: '万妖林',
    九幽: '九幽',
    机敏: '機敏',
    筑基: '築基',
    金丹: '金丹',
    元婴: '元嬰',
    化神: '化神',
    合体: '合体',
  };
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(25);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of [...keys, ...Object.keys(sharedJapanese)]) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, label).not.toBe(en[key]);
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[调顾问开门达级归过灵铁仓时满产计库驻换伤闲]/u,
        );
        if (sharedJapanese[key]) {
          expect(value, label).toBe(sharedJapanese[key]);
        } else {
          expect(value, label).not.toBe(cn[key]);
          expect(value, label).not.toBe(tw[key]);
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[调顾问开门达级归过滩须个灵铁仓时满产计库驻换伤闲预将对类领离线结议补总执职资损腾无现筑机额阵层数与来帮后仅够从渊婴体万动间备纲当阶为宝储种让连该]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Market appraisal covers every tool, clue, grade and permanent seal in seven languages', () => {
  const prefix = 'wendao.marketAppraise.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/MarketAppraiseCard.jsx'),
    'utf8',
  );
  const expected = new Set(
    Array.from(
      card.matchAll(/\bt\(\s*['"](wendao\.marketAppraise\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
  );
  const tools = ['weigh', 'sense', 'tap'];
  for (const [kind, names] of Object.entries({
    method: tools,
    hint: tools,
    clue: ['heavier', 'lighter', 'brighter', 'dimmer', 'clear', 'dull'],
    grade: ['supreme', 'fine', 'common'],
    seal: [1, 3, 7, 21],
  })) {
    for (const name of names) expected.add(prefix + kind + '.' + name);
  }
  expect(expected.size).toBe(46);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const ordered = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(ordered)).toEqual(expected);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(ordered);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const value = translation[key];
      const label = lang + ' · ' + key;
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').replace(/\bUTC\b/g, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]|wendao\./);
      if (!lang.startsWith('zh-'))
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(/[a-z]/i);
        expect(text, label).toMatch(/[ぁ-んァ-ン]/);
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵鉴宝费开余级择铁两号听纹声轻闷于这选请确后结满间库门还实数计获换记腾尽过颗领]/u,
        );
      }
    }
  }
});

test('Solitaire Battleships localizes all board, viewport and replay controls after the protected games block', () => {
  const prefix = 'games.battleship.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/battleship/index.jsx',
    'pages/Games/battleship/BattleshipGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.battleship\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(69);
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('海战舰队谜题');
  expect(english[prefix + 'name']).toBe('Solitaire Battleships');
  const variables = {
    cell: ['col', 'mark', 'row'],
    row: ['index', 'target', 'value'],
    column: ['index', 'target', 'value'],
    range: ['from', 'to'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(translation[prefix + 'tip'], lang).toContain('0');
    if (lang === 'ja') {
      expect(translation[prefix + 'name']).toBe('戦艦パズル');
      expect(translation[prefix + 'keyboard']).toMatch(/Enter.*X.*Z/);
    }
    const fleet = ['sub', 'destroyer', 'cruiser', 'battleship'];
    expect(
      new Set(fleet.map((key) => translation[prefix + key])).size,
      lang,
    ).toBe(4);
    for (const key of keys) {
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      const label = lang + ' · ' + key;
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(source[key]);
        expect(value, label).not.toBe(english[key]);
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[舰队潜驱编组头边长从雾图体显战谜题轻松标师区门进阶难游戏币额关启声载开继续盘这将数过请复储页丢还结奖规则线邻触动键换点击记个销级认试为发侧传较笔颗红绿显换择险与对涂]/u,
        );
      }
    }
  }
});

test('Dominosa translates every clue, gesture, checklist state and recovery action in all seven locales', () => {
  const prefix = 'games.dominosa.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/dominosa/index.jsx',
    'pages/Games/dominosa/DominosaGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.dominosa\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(60);
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('多米诺骨牌谜题');
  expect(english[prefix + 'name']).toBe('Dominosa');
  const variables = {
    cell: ['col', 'row', 'value'],
    joined: ['col', 'row'],
    tile: ['a', 'b', 'uses'],
    placed: ['placed', 'total'],
    range: ['from', 'to'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(translation[prefix + 'unique'], lang).toContain('0-2');
    expect(translation[prefix + 'unique'], lang).toContain('2-0');
    for (const key of keys) {
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      const label = lang + ' · ' + key;
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(source[key]);
        expect(value, label).not.toBe(english[key]);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
        );
        if (key !== prefix + 'keyboard')
          expect(text, label).not.toMatch(/[a-z]/i);
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[诺谜题轻松标盘这战连点侧选对个数张邻复现请游戏额动键择边线难储丢结奖规则图载开继续还启笔红绿销页记显认换为发币过组与]/u,
        );
    }
  }
});

test('Magnets covers all seven locales, including polarity counts and column navigation', () => {
  const prefix = 'games.magnets.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/magnets/index.jsx',
    'pages/Games/magnets/MagnetsGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.magnets\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  expect(used.size).toBe(62);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  const variables = {
    cell: ['col', 'row', 'slot'],
    row: ['index', 'pole', 'target', 'value'],
    column: ['index', 'pole', 'target', 'value'],
    recover: ['id'],
    range: ['first', 'last', 'total'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/);
      if (lang !== 'ja' && !lang.startsWith('zh-'))
        expect(value, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
        expect(value, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[数题难门进阶师开说须线侧标满红绿齐谜试择请盘动选载输检记奖励离确点击时间个会关则后吗启复对币总戏换无浏现继续规览认误边过这递里闭额单调键拥应为层仅与显达铁极负轻战邻隐冲]/u,
        );
      }
    }
  }
});

test('Masyu localizes all board controls and pearl rules in seven languages', () => {
  const prefix = 'games.masyu.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/masyu/index.jsx',
    'pages/Games/masyu/MasyuGame.jsx',
    'pages/Games/masyu/Board.jsx',
    'pages/Games/masyu/useMasyuSessions.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.masyu\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const en = readLocale('en').data.translation;
  expect(used.size).toBe(59);
  const variables = {
    recover: ['id'],
    board: ['size', 'size'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
  };
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(new Set(keys), lang).toEqual(used);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toMatch(/[{}]/);
      expect(text.length, label).toBeGreaterThan(0);
      if (lang === 'ja') {
        expect(value, label).not.toBe(en[key]);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[项链线两轻松标准选择难关游戏币余额开请继续将进确吗盘数该过标签页检连邻条闭环转弯规则侧边竖区预览读复设奖领级]/u,
        );
      }
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('演武破招阵七语覆盖全部控件和战报，不回退或混用简体字', () => {
  const prefix = 'games.wendao.arenaDrill.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/ArenaDrillCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      card.matchAll(/\bt\(\s*['"](games\.wendao\.arenaDrill\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
  );
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(39);
  expect(new Set(expected)).toEqual(used);
  expect(
    ['sword', 'step', 'shield', 'thrust'].map((move) => source[prefix + move]),
  ).toEqual(['破军剑', '灵犀步', '玄罡盾', '惊鸿刺']);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(
      keys.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    const moves = ['sword', 'step', 'shield', 'thrust'].map(
      (move) => translation[prefix + move],
    );
    expect(new Set(moves).size, lang).toBe(4);
    if (lang === 'ja') {
      expect(translation[prefix + 'rules']).toContain('協定世界時');
      expect(translation[prefix + 'probe']).toContain('練習');
      expect(translation[prefix + 'settle']).toContain('本番');
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      if (lang !== 'en') expect(value, label).not.toBe(english[key]);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      if (lang === 'ja') {
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(/[a-z阵剑试气灵惊连确军错击换战]/i);
        expect(text, label).toMatch(/[ぁ-んァ-ン一-龯]/);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[阵试费两战报对这请后种剑势时选军灵惊鸿击连点换与错发奖为级间准过认绝杀]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Relic Dig localizes all controls and clues outside the protected game block', () => {
  const prefix = 'games.wendao.relicDig.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/journey/RelicDigCard.jsx'),
    'utf8',
  );
  const used = new Set(
    [...source.matchAll(/\bt\(\s*['"](games\.wendao\.relicDig\.\w+)['"]/g)].map(
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(34);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(value, label).not.toBe(english[key]);
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[遗宫灵脉纹矿墙邻处启选识锁触获绝奖库满战报]|解封/u,
        );
        if (
          [
            'how',
            'legend',
            'tip',
            'tiers',
            'retry',
            'final',
            'found',
            'hit',
            'scanRoom',
            'openRoom',
            'result',
            'capped',
          ].includes(key.slice(prefix.length))
        ) {
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[遗宫灵脉宝余纹矿寻墙邻处启选动识锁触获绝奖库满战报费随时为横竖数较对两过还险归来伤请择后结显认试腾间实仅际铁发应号]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Galaxies localizes all tools, geometry, feedback and replay actions in seven languages', () => {
  const prefix = 'games.galaxies.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/galaxies/index.jsx',
    'pages/Games/galaxies/GalaxiesGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.galaxies\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(57);
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('对称星系');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Galaxies');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('天体ショー');
  const variables = {
    board: ['stars'],
    horizontal: ['col', 'mark', 'row'],
    vertical: ['col', 'mark', 'row'],
    lit: ['count', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(translation[prefix + 'rotation'], lang).toContain('180°');
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
        );
        expect(text, label).not.toMatch(
          /[盘对颗边连键须墙轻标转难载启储谜奖额币规则续题红线这选页认过请关战]/u,
        );
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[盘称对颗边画连键须墙轻标转难载启储谜奖额币规则续题红线这选页认过请关点战个为里游戏发开进区浏览离动验还换确级仅复记结够无后输说间总显触达]/u,
        );
    }
  }
});

test('灵符连印的七语试演、品阶、实收与永久符印保留参数及受保护游戏区块', () => {
  const prefix = 'games.wendao.talismanSeal.';
  const card = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/TalismanSealCard.jsx',
    ),
    'utf8',
  );
  const used = new Set([
    ...Array.from(
      card.matchAll(/\bt\(\s*['"](games\.wendao\.talismanSeal\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
    ...['supreme', 'fine', 'plain'].map((grade) => prefix + 'grade.' + grade),
  ]);
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  const variables = {
    cell: ['cell'],
    order: ['n'],
    lit: ['n'],
    steps: ['n'],
    par: ['n'],
    moves: ['moves'],
    reward: ['essence', 'herb', 'stone'],
    reference: ['moves'],
    next: ['cell'],
    progress: ['n'],
    unlocked: ['n'],
    locked: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang !== 'ja' && !lang.startsWith('zh-')) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(text, label).not.toMatch(
          /[灵连费邻转优确认门径仓实库复试结战报锁计获继续还这]/,
        );
        expect(value, label).not.toBe(source[key]);
        expect(text, label).toMatch(/[ぁ-んァ-ン\p{Script=Han}]/u);
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵连宫阵费邻转优确认门径仓实库复试结战报锁计获继续还这点数时后仅样开关轻]/,
        );
      }
    }
  }
});

test('R26-CR tournament advice covers seven languages outside the protected game block', () => {
  const prefix = 'games.wendao.tournamentAdvisor.';
  const source = ['TournamentAdvisorPanel.jsx', 'Tournament.jsx']
    .map((file) =>
      fs.readFileSync(
        path.join(CLASSIC_ROOT, 'src/pages/Games/sect', file),
        'utf8',
      ),
    )
    .join('\n');
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.tournamentAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(31);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(text, label).toMatch(/[ぁ-んァ-ヶ\p{Script=Han}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[门阵顾问荐种战暂库带选强补议变场顺灵归伤对颗击轮结败预计护实满换阶负药胜无]/,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[门阵顾问荐种战暂库带选属强补议会变场顺灵归伤对将颗击轮结后败预计护实满换阶负当仅余时发体为无药胜稳尽携级终点盖应过择优]/,
        );
      }
    }
    if (lang === 'ja') {
      const japanese = keys.map((key) => translation[key]).join('');
      expect(japanese).toMatch(/\p{Script=Han}/u);
      expect(japanese).toMatch(/[ぁ-んァ-ヶ]/u);
    }
  }
});

test('R25-CL covers every alliance advisor label in seven languages beyond the protected block', () => {
  const code = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/AllianceAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [...code.matchAll(/\bt\(\s*['"](wendao\.allianceAdvisor\.\w+)['"]/g)].map(
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) =>
    key.startsWith('wendao.allianceAdvisor.'),
  );
  expect(expected).toHaveLength(51);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith('wendao.allianceAdvisor.'));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(text, label).toMatch(/[ぁ-んァ-ヶ\p{Script=Han}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[阵战备顾问领门灵气伤队协资强击贡奖阶盘绘赠额达还级悬赏愿发传师护库换动预许帮两获组优费补锁实结当单仅准个疗开]/,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[阵战备顾问领门灵气伤队协资参强击贡奖阶盘绘赠礼额达还级悬赏愿发传师护数库换动预许帮余两获组尽优费补锁体实结当单仅准宝个疗开]/,
        );
      }
    }
  }
});

test('Fillomino translations follow the protected game block in all seven locales', () => {
  const prefix = 'games.fillomino.';
  const used = new Set();
  const folder = path.join(__dirname, '../pages/Games/fillomino');
  for (const file of [
    path.join(__dirname, '../constants/game.constants.js'),
    ...fs
      .readdirSync(folder)
      .filter((name) => /\.jsx?$/.test(name) && !name.includes('.test.'))
      .map((name) => path.join(folder, name)),
  ]) {
    const code = fs.readFileSync(file, 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.fillomino\.[^'"]+)['"]/g,
    ))
      used.add(match[1]);
  }
  const expected = [...used].sort();
  expect(expected).toHaveLength(46);
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const variables = {
    cell: ['col', 'row', 'value'],
    number: ['value'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      expected,
    );
    const end = all.indexOf(GAME_END_KEY);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      expect(all.indexOf(key), label).toBeGreaterThan(end);
      const value = translation[key];
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/);
      if (lang === 'zh-TW') {
        expect(value, label).not.toMatch(
          /[数题难门进标盘轻松载开关请时选奖规则额验应写动游戏区键试块战换无当点连横过编辑组满须误对层击内边个让览简浏后续继离复确认转币带画笔这页启闭剩侧会吗总签输声显为齐谜绿红递准于两]/u,
        );
      } else if (lang === 'ja') {
        expect(value, label).not.toBe(source[key]);
        expect(value, label).not.toBe(english[key]);
        expect(value, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(value, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Slant uses all 52 localized labels after the protected game block', () => {
  const prefix = 'games.slant.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/slant/index.jsx',
    'pages/Games/slant/SlantGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.slant\.[^'"]+)['"]/g,
    ))
      used.add(match[1]);
  }
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(52);
  expect(new Set(expected)).toEqual(used);
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['col', 'row', 'value'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    const end = all.indexOf(GAME_END_KEY);
    expect(end).toBeGreaterThan(0);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(all.indexOf(key), label).toBeGreaterThan(end);
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        for (const other of [source, traditional, english])
          expect(value, label).not.toBe(other[key]);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[线网个画条对满汇数闭环轻松标准战游戏币余额难盘签页请从继续顶确认开说绿红达调点击换键顺过这时经载动选择发现题会吗奖规则验证输浏览离储复关启谜侧显总栏无仅与误边级区护师删响后听风够为图简预档坏丢获么没让结连并车励异据销须]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Tapa uses all 63 localized labels at the end of the game locale block', () => {
  const prefix = 'games.tapa.';
  const source = readLocale('zh-CN').data.translation;
  const traditional = readLocale('zh-TW').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    const end = all.indexOf(GAME_END_KEY);
    expect(keys, lang).toEqual(expected);
    expect(end, lang).toBeGreaterThan(0);
    if (['fr', 'ru', 'vi'].includes(lang)) {
      for (const suffix of ['name', 'description', 'help', 'ruleClue', 'ruleConnected', 'ruleBlock']) {
        const key = prefix + suffix;
        expect(translation[key], lang + ' · ' + key).not.toBe(english[key]);
      }
    }
    let japaneseHan = false;
    let japaneseKana = false;
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(all.indexOf(key), label).toBeGreaterThan(end);
      expect(typeof value, label).toBe('string');
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        japaneseHan ||= /\p{Script=Han}/u.test(text);
        japaneseKana ||= /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text);
        expect(text, label).not.toMatch(/[a-z]{2,}/i);
        expect(text, label).not.toMatch(/游戏|规则|棋盘|线索|继续|确认|退出|状态/);
        expect(value, label).not.toBe(source[key]);
        expect(value, label).not.toBe(traditional[key]);
        expect(value, label).not.toBe(english[key]);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[个准击动励备奖尝师开当态戏择数无时显条标检横点环盘离竖线组终经绪胜获试说请败跃车轨载过进远连迹选销键间阶隐难]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
    if (lang === 'ja') {
      expect(japaneseHan, lang).toBe(true);
      expect(japaneseKana, lang).toBe(true);
    }
  }
});

test('R25-CN cave advisor uses complete, localized labels outside the protected block', () => {
  const code = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/CaveAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [...code.matchAll(/\bt\(\s*['"](wendao\.caveAdvisor\.\w+)['"]/g)].map(
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) =>
    key.startsWith('wendao.caveAdvisor.'),
  );
  expect(expected).toHaveLength(44);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith('wendao.caveAdvisor.'));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        // Japanese shares characters such as 炉, 宝, 静 and 数 with simplified Chinese.
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[灵脉扩顾问总级间锁满还储阶产炼锻兽达战后资优费给领个层栏仅时树摇额]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵脉扩顾问总级间锁满还储炉阶产炼锻兽达战后资优费给领个层栏仅时树摇余额与统筹数静画库开实无门为将当现齐试态经对浇宝机缘顺选择够种]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Pill refine has a complete seven-language contract after the protected game block', () => {
  const prefix = 'games.wendao.pillRefine.';
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const expected = Object.keys(locales.en).filter((key) =>
    key.startsWith(prefix),
  );
  expect(expected).toHaveLength(33);
  const simplifiedTraditionalResidues =
    /[试灵药择炼炉还报阶与开结获请选为这当时显条数经绪胜败动励奖备尝师态戏标检横点环盘离竖线组终说跃车轨载过远连迹销键隐难]/u;
  for (const lang of LOCALES) {
    const translation = locales[lang];
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    const all = Object.keys(translation);
    for (const key of keys) {
      const context = `${lang} · ${key}`;
      const value = translation[key];
      expect(all.indexOf(key), context).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(locales.en[key]),
      );
      expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[{}]/);
      if (lang === 'zh-TW') {
        expect(value, context).not.toMatch(simplifiedTraditionalResidues);
      } else if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(value, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
  const japaneseText = expected
    .map((key) => locales.ja[key].replace(INTERPOLATION_RE, ''))
    .join('');
  expect(japaneseText).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
  for (const key of expected) {
    const value = locales.ja[key];
    const context = `ja · ${key}`;
    expect(value, context).not.toBe(locales.en[key]);
    expect(value, context).not.toBe(locales['zh-CN'][key]);
    expect(value, context).not.toBe(locales['zh-TW'][key]);
    expect(value.replace(INTERPOLATION_RE, ''), context).not.toMatch(/[a-z]/i);
  }
});

test('Trials Advisor localizes all labels and tactics after the protected game block', () => {
  const prefix = 'games.wendao.trialsAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/TrialsAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.trialsAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(33);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[试炼备顾关战击过奖领灵药敌伤单护质队优级强开获续动层编败让类荐]/u,
        );
        if (cn[key].includes('。')) {
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[试炼备顾关战击过奖领灵药随敌伤单护体质队优级强开获续动数层编号败让会类荐余险阵组为时从补顺仅记录请结历后还内迟术围齐抢挡来对无暂确认议变]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('周天引气七语键、占位符和文字体系与卡片一致', () => {
  const prefix = 'games.wendao.veinBreath.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/world/VeinBreathCard.jsx'),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(/\bt\(\s*['"](games\.wendao\.veinBreath\.\w+)['"]/g),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(31);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (key === prefix + 'rules') {
        expect(text, label).toContain('3');
        expect(text, label).toContain('6');
      }
      if (lang === 'ja') {
        expect(text, label).not.toMatch(/[a-z]/iu);
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u,
        );
        expect(text, label).not.toMatch(
          /[气灵脉调窍压虚顺档过选诀销阶门圆达库仓实战报暂确试费极窥]/u,
        );
        if (
          [
            'title',
            'rules',
            'node',
            'start',
            'ready',
            'goal',
            'full',
            'retry',
            'reference',
            'loading',
          ].includes(key.slice(prefix.length))
        ) {
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[气灵脉调窍压虚顺时档过点选诀销阶门圆达库仓实战报暂确试费极窥为级请腾间计数预复尽认结径]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('CollectionAdvisor covers all seven locales outside the protected game block', () => {
  const prefix = 'games.wendao.collectionAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/CollectionAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.collectionAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(26);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        if (['title', 'partial', 'scope'].includes(key.slice(prefix.length)))
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        expect(text, label).not.toMatch(
          /[图鉴进录仅显实阶还项优齐览阅闻锻练词兽羁绊经脉门获级编领奖锁历伤叠灵]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[图鉴进录仅显实阶还项优齐览阅闻锻练词条兽羁绊经脉号门获级编领奖锁历伤叠灵总启种称档变斗计属]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('StepsAdvisor localizes the route, rewards and team in seven languages beyond the protected game block', () => {
  const prefix = 'games.wendao.stepsAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/StepsAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(/\bt\(\s*['"](games\.wendao\.stepsAdvisor\.\w+)['"]/g),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(17);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        if (!['exp', 'reward', 'progress'].includes(key.slice(prefix.length))) {
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
        expect(text, label).not.toMatch(
          /[问阶线级还顶奖励为历领进请仅颈荐层选强编队暂达结]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[问阶线级还顶奖励为历领进请数仅颈荐随层选强编队独暂达后结据统点从过并来关]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Shikaku covers all grid gestures, feedback and receipts in seven languages', () => {
  const prefix = 'games.shikaku.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/shikaku/index.jsx',
    'pages/Games/shikaku/ShikakuGame.jsx',
    'pages/Games/shikaku/Board.jsx',
    'pages/Games/shikaku/useShikakuSessions.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(
      /\bt\(\s*['"](games\.shikaku\.\w+)['"]/g,
    ))
      used.add(key);
  }
  expect(used.size).toBe(59);
  const variables = {
    conflicts: ['count'],
    progress: ['covered', 'total'],
    board: ['size', 'size'],
    cell: ['col', 'row'],
    clue: ['area'],
    recover: ['id'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const simplified =
    /[门进阶师难选择游戏币额开关启请继将确吗盘过标签页检线个复设奖领级红纹积试叠块满冲击无编辑变阅读对发销览]/u;
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(new Set(keys), lang).toEqual(used);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toMatch(/[{}]/);
      expect(text.length, label).toBeGreaterThan(0);
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(simplified);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(simplified);
        expect(text, label).not.toMatch(/[数画点动仅该简单录体]/u);
      } else if (!lang.startsWith('zh-')) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Shakashaka keeps all controls after the protected 63 keys in seven languages', () => {
  const prefix = 'games.shakashaka.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/shakashaka/index.jsx',
    'pages/Games/shakashaka/ShakashakaGame.jsx',
    'pages/Games/shakashaka/useShakashakaSessions.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(
      /\bt\(\s*['"](games\.shakashaka\.\w+)['"]/g,
    ))
      used.add(key);
  }
  expect(used.size).toBe(44);
  const variables = {
    cell: ['col', 'row', 'state'],
    columns: ['first', 'last', 'total'],
    recover: ['id'],
  };
  const english = readLocale('en').data.translation;
  const chinese = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(new Set(keys), lang).toEqual(used);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      expect(all.indexOf(key), label).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(chinese[key]);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[纸让个区为门进阶师选择难开谜题会结当对换确认继续游戏载这盘过离轻点环栏键复销设说带数邻总倾边须组储无发试还标记侧输读奖领级吗该显将应属转场样条达删随单击动辑错]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('房间分格的七语规则、触控提示、冲突和回执保留参数与受保护区块', () => {
  const prefix = 'games.heyawake.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/heyawake/index.jsx',
    'pages/Games/heyawake/HeyawakeGame.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.heyawake\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(60);
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('房间分格');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Heyawake');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('へやわけ');
  const variables = {
    board: ['size'],
    cell: ['col', 'mark', 'row'],
    count: ['black', 'clue'],
    matched: ['count', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    if (lang === 'ja') {
      expect(translation[prefix + 'rooms']).toContain('部屋');
      expect(translation[prefix + 'straight']).toMatch(/\p{Script=Hiragana}/u);
    }
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
        );
        expect(text, label).not.toMatch(
          /[盘对边连键须墙轻标转难载启储谜奖额币规则续题红线这选页认过请关战间涂邻竖侧拥显仅]/u,
        );
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[盘对边画连键须墙轻标转难载启储谜奖额币规则续题红线这选页认过请关点战个为里游戏发开进区浏览离动验还换确级仅复记结够无后输说间总显触达涂数横竖侧断邻门师]/u,
        );
    }
  }
});

test('R27-CZ 阵势与升阶顾问七语键、占位符和日文繁体用字', () => {
  const prefix = 'games.wendao.arrayAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectArrayAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(/\bt\(\s*['"](games\.wendao\.arrayAdvisor\.\w+)['"]/g),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(37);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}ぁ-んァ-ヶ]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[护阵势阶顾问门资议开换时级远战队历练结灵铁产药炼双几库齐备达费认仅还场优选满计动]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[护阵势阶顾问门资议开换时级远战队历练结灵铁产药炼双几库齐备达费认仅还场优选满计动后与为这对术业种获积补锁预览当数来变师剑体筑宫属额过传]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
    if (lang === 'ja') {
      for (const name of ['title', 'priority', 'snapshot']) {
        expect(translation[prefix + name]).toMatch(/\p{Script=Han}/u);
        expect(translation[prefix + name]).toMatch(/[ぁ-んァ-ヶ]/u);
      }
    }
  }
});

test('R26-CS mission advisor labels cover seven locales after the protected block', () => {
  const prefix = 'games.wendao.missionAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/MissionAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.missionAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(21);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[门悬赏编队顾问闲伤驻满归结评暂资总计时单独选复灵铁权药为胜经阁败仅态动获缘钟无组]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[门悬赏编队顾问闲伤驻满归结后余评暂资总计时单独选复灵铁声权药为胜经阁败仅态会动获缘与数个师报实开还级组钟机无场预减达陈齐应览几种额较势优叠]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
    if (lang === 'ja') {
      for (const name of ['title', 'scoring', 'snapshot']) {
        expect(translation[prefix + name]).toMatch(/[ぁ-んァ-ヶ]/u);
      }
    }
  }
});

test('Kurodoko covers the board, controls and recovery in all seven locales', () => {
  const prefix = 'games.kurodoko.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kurodoko/index.jsx',
    'pages/Games/kurodoko/KurodokoGame.jsx',
    'pages/Games/kurodoko/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(
      /\bt\(\s*['"](games\.kurodoko\.\w+)['"]/g,
    ))
      used.add(key);
  }
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(60);
  expect(new Set(expected)).toEqual(used);
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['count', 'value'],
    progress: ['met', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        // Short labels such as 初級 and 難易度 are naturally all kanji.
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        if (text.length > 4)
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        expect(text, label).not.toMatch(
          /[视线盘标邻连键认奖领简难页过读销请师级]/u,
        );
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[视点线个画条对满数闭环轻松标准战游戏币余额难盘签页请从继续顶确认开说绿红达调击换键顺过这时经载动选择发现题会吗奖规则验证输浏览离储复关启谜侧显总栏无仅与误边级区护师删响后听风够为图简预档坏丢获么没让结连并车励异据销须邻断门进]/u,
        );
      }
    }
  }
});

test('周天贯脉七语文案、品阶与战报参数位于受保护游戏区块之后', () => {
  const prefix = 'games.wendao.meridianFlow.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/MeridianFlowCard.jsx'),
    'utf8',
  );
  const used = new Set([
    ...Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.meridianFlow\.[^'"]+)['"]/g),
      (match) => match[1],
    ),
    ...['plain', 'fine', 'supreme'].map((grade) => prefix + 'grade.' + grade),
  ]);
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(/[ぁ-んァ-ン\p{Script=Han}]/u);
        expect(text, label).not.toMatch(
          /[脉经贯灵韵奖铁气优开图线连达试战报级极结实获锁请]/u,
        );
        if (cn[key].includes('。'))
          expect(text, label).toMatch(/[ぁ-んァ-ン]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[脉经贯画灵韵奖铁气优开图线连达试战报点级极结实获锁请数费从仅额这时后暂计复]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Yajilin translates the rulebook, controls, conflicts and receipts across all seven locales', () => {
  const prefix = 'games.yajilin.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/yajilin/index.jsx',
    'pages/Games/yajilin/YajilinGame.jsx',
    'pages/Games/yajilin/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(
      /\bt\(\s*['"](games\.yajilin\.\w+)['"]/g,
    ))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('箭林回路');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ヤジリン');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Yajilin');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row', 'state'],
    links: ['count'],
    progress: ['satisfied', 'total'],
    range: ['cols', 'rows'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[难盘线侧续选关连边页储涂邻奖额币规则这过认请题码键进简头复开闭环]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[难盘线侧续选关连边页储涂邻奖额币规则这过认请题数码键横进简头复开闭环区标签读预览设余级门条]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('灵树接枝七语键、插值、文字体系与受保护游戏区块', () => {
  const prefix = 'games.wendao.spiritGraft.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/SpiritGraftCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      card.matchAll(/\bt\(\s*['"](games\.wendao\.spiritGraft\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(29);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (key === prefix + 'grades') expect(text, label).toContain('2');
      if (key === prefix + 'rules') expect(text, label).toContain('90');
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[灵树脉导转顺费轻时润连弯极绽销达请库满腾间暂确战报实气计叶]/u,
        );
        if (!['daily', 'cap'].includes(key.slice(prefix.length))) {
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵树脉导转顺费轻点时让过润顶网弯极绽销达请库满腾间暂确战报实气计数叶内尽结寻]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('灵树顾问七语键、静态文字与中日文体系', () => {
  const prefix = 'games.wendao.spiritTreeAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/SpiritTreeAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.spiritTreeAdvisor\.[\w.]+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(34);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(Object.keys(translation).indexOf(keys[0]), lang).toBeGreaterThan(
      Object.keys(translation).indexOf(GAME_END_KEY),
    );
    if (lang === 'ja') {
      expect(translation[prefix + 'title']).toContain('霊樹');
      expect(translation[prefix + 'dewRules']).toMatch(/\p{Script=Hiragana}/u);
    }
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      if (lang === 'ja') {
        if (key !== prefix + 'odds')
          expect(text, label).toMatch(
            /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        expect(text, label).not.toMatch(/[灵树摇级进阶产档润顾问签种获满]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵树摇级进阶产档润顾问签种获满总还连库奖领轮励复为态]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Map Advisor uses the same localized labels and variables after the protected block in all seven languages', () => {
  const prefix = 'games.wendao.mapAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/MapAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = [
    ...source.matchAll(/\bt\(\s*['"](games\.wendao\.mapAdvisor\.\w+)['"]/g),
  ].map((match) => match[1]);
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(35);
  expect(new Set(used)).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toMatch(/\p{L}/u);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[历练顾层为还圆满缘战获择仅开过关个阵级结灵药进节领击试奖盘复动线库选优暂经处资验门间炼无强敌转]/u,
        );
        if (cn[key].includes('。'))
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[历练顾层为还圆满机缘战获择仅开过关个阵级结灵药进节领体击试余数奖盘复动线库选优随来时暂达经处资头验应门间炼无从现标后与条够础强敌会转换]/u,
        );
      } else if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

function checkSectAdvisorLocales(namespace, component, count, shared = []) {
  const prefix = 'games.wendao.' + namespace + '.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect', component + '.jsx'),
    'utf8',
  );
  const used = new Set(
    [...source.matchAll(/\bt\(\s*['"](games\.wendao\.\w+\.\w+)['"]/g)].map(
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(count);
  expect(new Set([...expected, ...shared])).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    for (const key of shared) expect(translation[key], lang + key).toBeTruthy();
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(text, label).toMatch(/[ぁ-んァ-ヶ\p{Script=Han}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[长顾问锁级时开门纳议换补荐暂资评质炼灵节缩铁历练论剑战录伤职仅总优齐调动筑领护传执额药颗阵离归减别计单库备顶紧张续获档还够气规划构础]/,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[长顾问锁级时开门纳议换补荐暂资评质炼灵节缩铁历练论剑战录伤职仅总优齐调动筑领护传执额净设后无满选过与会达药颗阵离归减别计单库备独顶紧张续获档还够气规划构础炉点产团机数边为态这类]/,
        );
      }
    }
    if (lang === 'ja') {
      const text = keys.map((key) => translation[key]).join('');
      expect(text).toMatch(/\p{Script=Han}/u);
      expect(text).toMatch(/[ぁ-んァ-ヶ]/u);
    }
  }
}

test('R27-CW 执事顾问七语键、插值和日文与繁体字形完整，位于受保护区块之后', () => {
  checkSectAdvisorLocales('officersAdvisor', 'OfficersAdvisorPanel', 25);
});

test('R28-DA 丹房顾问七语键、插值和日文与繁体字形完整，位于受保护区块之后', () => {
  checkSectAdvisorLocales('sectAlchemyAdvisor', 'SectAlchemyAdvisorPanel', 26);
});

test('R30-EK 黄历顾问七语键、插值、药圃共用词条及日文与繁体字形完整', () => {
  checkSectAdvisorLocales('almanacAdvisor', 'AlmanacAdvisorPanel', 28, [
    'games.wendao.sectGardenAdvisor.unknown',
    'games.wendao.sectGardenAdvisor.ready',
    'games.wendao.sectGardenAdvisor.bumper',
    'games.wendao.sectGardenAdvisor.taken',
  ]);
  const tw = readLocale('zh-TW').data.translation;
  for (const key of Object.keys(tw).filter((key) =>
    key.startsWith('games.wendao.almanacAdvisor.'),
  )) {
    expect(tw[key], key).not.toMatch(/[园种黄历块请预览钟间对这换还采时无灵丰仅药铁浇]/u);
  }
});

test('温度计七语覆盖所有线索、手势和回执，保留插值与受保护区块', () => {
  const prefix = 'games.thermometers.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/thermometers/index.jsx',
    'pages/Games/thermometers/ThermometersGame.jsx',
    'pages/Games/thermometers/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.thermometers\.\w+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(56);
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('温度计');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Thermometers');
  const variables = {
    board: ['size'],
    cell: ['col', 'index', 'length', 'mark', 'row'],
    row: ['count', 'line', 'target'],
    column: ['count', 'line', 'target'],
    matched: ['count', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      expect(translation[prefix + 'name']).toBe('温度計');
      expect(translation[prefix + 'bulb']).toContain('水銀');
      expect(translation[prefix + 'gestures']).toMatch(/\p{Script=Hiragana}/u);
    }
    if (lang === 'zh-TW') expect(translation[prefix + 'name']).toBe('溫度計');
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u);
        expect(text, label).not.toMatch(
          /[计银圆盘对边连键须轻标转难载启储谜奖额币规则续题红线这选页认过请关战间邻竖侧显仅绿达换确满断]/u,
        );
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[温计银圆盘对边画连键须墙轻标转难载启储谜奖额币规则续题红线这选页认过请关点战个为里游戏发开进区浏览离动验还换确级仅复记结够无后输说间总显触达涂数竖侧断邻门师绿满调]/u,
        );
    }
  }
});

test('连线成对的七语规则、触控提示、进度和回执保留参数与受保护区块', () => {
  const prefix = 'games.numberlink.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/numberlink/index.jsx',
    'pages/Games/numberlink/NumberlinkGame.jsx',
    'pages/Games/numberlink/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(
      /\bt\(\s*['"](games\.numberlink\.[^'"]+)['"]/g,
    )) {
      used.add(match[1]);
    }
  }
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(57);
  expect(new Set(expected)).toEqual(used);
  expect(source[prefix + 'name']).toBe('连线成对');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Numberlink');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ナンバーリンク');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'mark', 'row'],
    covered: ['count', 'total'],
    matched: ['count', 'total'],
    endpoint: ['id'],
    line: ['id'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    if (lang === 'ja') {
      expect(translation[prefix + 'pairs']).toContain('数字');
      expect(translation[prefix + 'orthogonal']).toMatch(/\p{Script=Hiragana}/u);
    }
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text.trim().length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
        );
        expect(text, label).not.toMatch(
          /[盘对边连键须墙轻标转难载启储谜奖额币规则续题红线这选页认过请关战间涂邻竖侧拥显仅]/u,
        );
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[盘对边画连键须墙轻标转难载启储谜奖额币规则续题红线这选页认过请关点战个为里游戏发开进区浏览离动验还换确级仅复记结够无后输说间总显触达涂数横竖侧断邻门师径双击号满]/u,
        );
    }
  }
});

test('R27-CY arms advice uses all seven locales outside the protected block', () => {
  const prefix = 'games.wendao.armsAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/ArmsAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(/\bt\(\s*['"](games\.wendao\.armsAdvisor\.\w+)['"]/g),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(46);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(/[\p{Script=Han}ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(
          /[顾问优级锁伤稳续战灵门击归阵护场换远弹减暂选荐阶满诀发线组钟页术应对达]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[与顾问优级锁伤稳续战灵门击归阵护场换远弹减余暂选荐阶满诀发线组钟页术体应对达条种计时预仅进个过宝态显开经费还贡间连断为实结胜敌备挡从额补关宫]/u,
        );
      }
    }
    if (lang === 'ja') {
      for (const name of [
        'title',
        'sustainHint',
        'burstHint',
        'controlHint',
        'value',
      ]) {
        expect(translation[prefix + name]).toMatch(/\p{Script=Han}/u);
        expect(translation[prefix + name]).toMatch(/[ぁ-んァ-ヶ]/u);
      }
    }
  }
});

test('Hidato appends the same 63 localized controls and placeholders in all seven locales', () => {
  const prefix = 'games.hidato.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/hidato/index.jsx',
    'pages/Games/hidato/HidatoGame.jsx',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(
      /\bt\(\s*['"](games\.hidato\.\w+)['"]/g,
    )) {
      used.add(key);
    }
  }
  expect(used.size).toBe(63);
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(new Set(keys)).toEqual(used);
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row', 'value'],
    clue: ['value'],
    next: ['value'],
    recover: ['id'],
  };
  // Short Japanese UI labels can be entirely kanji, including 数 and 盤.
  const kanjiLabels = {
    easy: '初級',
    medium: '中級',
    hard: '上級',
    score: '難易度',
    controls: '操作方法',
    submitting: '送信中…',
  };
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const all = Object.keys(translation);
    const first = all.indexOf(keys[0]);
    expect(first, lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(keys);
    expect(all.slice(first, first + keys.length), lang).toEqual(keys);
    for (const key of keys) {
      const suffix = key.slice(prefix.length);
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(variables[suffix] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        if (kanjiLabels[suffix]) {
          expect(text, label).toBe(kanjiLabels[suffix]);
        } else {
          expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        }
        expect(text, label).not.toMatch(/[连级难选戏币额开关盘键领奖进师确续录单请读复变页断试锁]/u);
        if (['description', 'rule', 'chain', 'keyboard'].includes(suffix))
          expect(text, label).toMatch(/\p{Script=Han}/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[数连邻横门进阶师难选择游戏币余额开关启请继续将确吗盘过标签页检线个复设奖领级红纹积试叠块满冲击无编辑变阅读对发销览点动仅该简单录体键总须两组锁闭从后并断与还档结机载认计时显换]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('Norinori covers the board, input and recovery in seven languages', () => {
  const prefix = 'games.norinori.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/norinori/index.jsx',
    'pages/Games/norinori/NorinoriGame.jsx',
    'pages/Games/norinori/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.norinori\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(59);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('双格骨牌');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('のりのり');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Norinori');
  const variables = {
    cell: ['col', 'count', 'region', 'row', 'value'],
    progress: ['met', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[双难盘线侧续选关连边页储涂邻奖额币规则这过认请题码键进简头复开闭环标块红绿够]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[双难盘线侧续选关连边页储涂邻奖额币规则这过认请题数码键横进简头复开闭环区标签读预览设余级门条两绿红块点对属张纹里]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('LITS covers the four rules, board, controls and recovery in seven locales', () => {
  const prefix = 'games.lits.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/lits/index.jsx',
    'pages/Games/lits/LitsGame.jsx',
    'pages/Games/lits/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.lits\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('四连方阵');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('LITS');
  expect(readLocale('ja').data.translation[prefix + 'name']).toContain('リッツ');
  const variables = {
    cell: ['col', 'region', 'row', 'value'],
    count: ['filled', 'region'],
    progress: ['met', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[难盘线侧续选关连边页储涂邻奖额币规则这过认请题码键进简头复开闭块确标签读预览]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[难盘线侧续选关连边页储涂邻奖额币规则这过认请题数码键横进简头复开闭块区标签读预览设余级门条阵检个]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Stitches translates the rulebook, controls, conflicts and receipts across all seven locales', () => {
  const prefix = 'games.stitches.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/stitches/index.jsx',
    'pages/Games/stitches/StitchesGame.jsx',
    'pages/Games/stitches/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.stitches\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(60);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('缝线配对');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ステッチ');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Stitches');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'patch', 'row', 'state'],
    row: ['count', 'index', 'target'],
    column: ['count', 'index', 'target'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[缝针对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[缝针对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区标签读预览设余级门条]/u,
        );
      } else if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R28-DB 宗门药圃顾问七语键与插值一致，日文和繁体单独检查字形', () => {
  const prefix = 'games.wendao.sectGardenAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectGardenAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.sectGardenAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(41);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toMatch(/\p{L}/u);
      expect(text, label).not.toMatch(/[{}]/u);
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        expect(text, label).toMatch(/[ぁ-んァ-ヶ\p{Script=Han}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[门药种规块长时仅开灵级顾问获丰锁暂无优换资阵纪缩传铁仓阶净够线轮产计备总额齐浇础个顺]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[门药种规块长时仅开灵级顾问获丰锁暂无优换资阵纪缩传铁仓阶净够线轮产计备总额齐浇础个点顺余与后这达过节实满现还数费认库应议]/u,
        );
      }
    }
    if (lang === 'ja') {
      const text = keys.map((key) => translation[key]).join('');
      expect(text).toMatch(/\p{Script=Han}/u);
      expect(text).toMatch(/[ぁ-んァ-ヶ]/u);
    }
  }
});

test('R28-DC 论剑顾问七语键和插值齐全，日文与繁体字形无简体残留', () => {
  const prefix = 'games.wendao.sectArenaAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectArenaAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.sectArenaAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(36);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja' || lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[门论剑战顾问还场灵奖励计晋阵对顺胜选击败优势总负额胶议伤归仅暂资轮药阶领规满]/,
        );
      }
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ\p{Script=Han}]/u);
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[为无声与后发数当体预从组这显]/);
      }
    }
    if (lang === 'ja') {
      const labels = keys.map((key) => translation[key]).join('');
      expect(labels).toMatch(/\p{Script=Han}/u);
      expect(labels).toMatch(/[ぁ-んァ-ヶ]/u);
    }
  }
});

test('心灯破障七语键与插值一致，日文保留汉字假名，繁中无简体残留', () => {
  const prefix = 'games.wendao.heartLamp.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/world/HeartLampCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      card.matchAll(/\bt\(\s*['"](games\.wendao\.heartLamp\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(32);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[灵阵宫净邻键标记优销镜结战报驱实间满奖续暂请确关显过]/u,
        );
        if (['title', 'rules', 'grades', 'probe', 'settle'].includes(key.slice(prefix.length))) {
          expect(text, label).toMatch(/\p{Script=Hiragana}/u);
        }
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[灯阵宫净盏点邻换关键标记优数销镜结战报见台涤驱灵为计实间满奖续暂请确显过达发储开]/u,
        );
    }
  }
});

test('加权和谜七语键与插值齐全，保留受保护区块且日文繁体字形正确', () => {
  const prefix = 'games.kakurasu.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kakurasu/index.jsx',
    'pages/Games/kakurasu/KakurasuGame.jsx',
    'pages/Games/kakurasu/Board.jsx',
  ]) {
    const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const [, key] of source.matchAll(
      /\bt\(\s*['"](games\.kakurasu\.\w+)['"]/g,
    )) {
      used.add(key);
    }
  }
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(56);
  expect(new Set(keys)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('加权和谜');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Kakurasu');
  const variables = {
    board: ['size'],
    cell: ['col', 'mark', 'row'],
    row: ['count', 'line', 'target'],
    column: ['count', 'line', 'target'],
    matched: ['count', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    if (lang === 'ja') {
      expect(translation[prefix + 'name']).toBe('カクラス');
      expect(translation[prefix + 'weights']).toContain('列番号');
      expect(translation[prefix + 'gestures']).toMatch(/\p{Script=Hiragana}/u);
    }
    if (lang === 'zh-TW') expect(translation[prefix + 'name']).toBe('加權和謎');
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, label).toMatch(/\p{L}/u);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!lang.startsWith('zh-') && lang !== 'ja')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/[ぁ-んァ-ヶ\p{Script=Han}]/u);
        expect(text, label).not.toMatch(
          /[权谜涂标总盘侧过红绿达认键换额难级续奖币题选记储载启栏阶师门规这请确动结对页间线显]/u,
        );
      }
      if (lang === 'zh-TW')
        expect(text, label).not.toMatch(
          /[权谜涂标总盘侧过红绿达认键换额难级续奖币题选记储载启栏阶师门规这请确动结对页间线显为点游戏数开复览发触与个号将从该来仅后时验变]/u,
        );
    }
  }
});

test('Kropki appends the same 64 localized controls and placeholders in all seven locales', () => {
  const prefix = 'games.kropki.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kropki/index.jsx',
    'pages/Games/kropki/KropkiGame.jsx',
    'pages/Games/kropki/Board.jsx',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(
      /\bt\(\s*['"](games\.kropki\.\w+)['"]/g,
    )) {
      used.add(key);
    }
  }
  expect(used.size).toBe(64);
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(new Set(keys)).toEqual(used);
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row', 'value'],
    notes: ['digits'],
    conflicts: ['count'],
    above: ['label'],
    below: ['label'],
    left: ['label'],
    right: ['label'],
    recover: ['id'],
  };
  const kanjiLabels = {
    easy: '初級',
    medium: '中級',
    hard: '上級',
    score: '難易度',
    controls: '操作方法',
    submitting: '送信中…',
  };
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const all = Object.keys(translation);
    const first = all.indexOf(keys[0]);
    expect(first, lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(keys);
    expect(all.slice(first, first + keys.length), lang).toEqual(keys);
    for (const key of keys) {
      const suffix = key.slice(prefix.length);
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(variables[suffix] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        if (kanjiLabels[suffix]) {
          expect(text, label).toBe(kanjiLabels[suffix]);
        } else {
          expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        }
        expect(text, label).not.toMatch(/[连级难选戏币额开关盘键领奖进师确续录单请读复变页断试锁侧则无]/u);
        if (['description', 'rule', 'white', 'black', 'none', 'keyboard'].includes(suffix))
          expect(text, label).toMatch(/\p{Script=Han}/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[数连邻横门进阶师难选择游戏币余额开关启请继续将确吗盘过标签页检线个复设奖领级红纹积试叠块满冲击无编辑变阅读对发销览点动仅该简单录体键总须两组锁闭从后并断与还档结机载认计时显换独侧则笔现边没条长]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('R28-DF gear advice has matching copy and placeholders outside the protected block', () => {
  const prefix = 'games.wendao.gearAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/GearAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(/\bt\(\s*['"](games\.wendao\.gearAdvisor\.\w+)['"]/g),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(27);
  expect(new Set(keys)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        // 装 in 装備 is standard Japanese orthography.
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(/[\p{Script=Han}ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(
          /[备顾问优级阶灵护锁炼练词显换总评进费损强齐项验仅获击战发变档库计]/u,
        );
        if (
          ['title', 'method', 'roll', 'lockHint', 'attempt'].includes(
            key.slice(prefix.length),
          )
        ) {
          expect(text, label).toMatch(/\p{Script=Han}/u);
          expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[装备顾问优级阶灵护锁炼练词条显换总评进费损强齐项验仅获击战发变档库计属后与数减个领宝开铁确机应选单种试尝败过为对称]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Creek covers every label in seven languages after the protected game block', () => {
  const prefix = 'games.creek.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/creek/index.jsx',
    'pages/Games/creek/CreekGame.jsx',
    'pages/Games/creek/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    for (const match of code.matchAll(/\bt\(\s*['"](games\.creek\.\w+)['"]/g))
      used.add(match[1]);
  }
  const source = readLocale('zh-CN').data.translation;
  const keys = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(50);
  expect(new Set(keys)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(value, label).not.toBe(source[key]);
        expect(text, label).not.toMatch(
          /[个奖戏师开盘线连过题动关进键标确绿红涂请简储载选阶]|游戏|规则|线索|继续|确认|状态/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[个奖戏师开盘线连过题动关进键标确绿红涂请简储载选阶击难数页间说断启时异态为变换达试励当发终点认块紧邻]|规则|继续|结果/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
    if (lang === 'ja') {
      for (const suffix of ['description', 'ruleClue', 'ruleConnected', 'help']) {
        const value = translation[prefix + suffix];
        expect(value).toMatch(/\p{Script=Han}/u);
        expect(value).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('Ripple covers the board, input and recovery in seven languages', () => {
  const prefix = 'games.ripple.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/ripple/index.jsx',
    'pages/Games/ripple/RippleGame.jsx',
    'pages/Games/ripple/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.ripple\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(58);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('涟漪效应');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('波及効果');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Ripple Effect');
  const variables = {
    cell: ['col', 'region', 'row', 'size', 'value'],
    progress: ['filled', 'total'],
    range: ['size'],
    given: ['value'],
    candidates: ['digits'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[双难盘线侧续选关连边页储涂邻奖额币规则这过认请题码键进简头复开闭环标块红绿够涟应间笔记]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[双难盘线侧续选关连边页储涂邻奖额币规则这过认请题数码键横进简头复开闭环区标签读预览设余级门条两绿红块点对属张纹里涟应间笔记]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('Sect manual advisor has a complete native seven-language translation set', () => {
  const prefix = 'games.wendao.sectManualAdvisor.';
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const expected = Object.keys(locales.en).filter((key) =>
    key.startsWith(prefix),
  );
  expect(expected).toHaveLength(39);
  for (const lang of LOCALES) {
    const keys = Object.keys(locales[lang]).filter((key) =>
      key.startsWith(prefix),
    );
    const context = `${lang} · sect manual advisor`;
    expect(keys, context).toEqual(expected);
    for (const key of expected) {
      const value = locales[lang][key];
      const label = `${lang} · ${key}`;
      expect(typeof value, label).toBe('string');
      expect(value.trim().length, label).toBeGreaterThan(0);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(locales['zh-CN'][key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        if (key !== prefix + 'level') {
          expect(value, label).not.toBe(locales.en[key]);
          expect(value, label).not.toBe(locales['zh-CN'][key]);
          expect(value, label).not.toBe(locales['zh-TW'][key]);
        }
        if (
          ['title', 'ready', 'readOnly', 'remaining', 'allMaxed'].includes(
            key.slice(prefix.length),
          )
        ) {
          expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        }
        expect(text, label).not.toMatch(/[灵练炼级简剑阵编习]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵练炼级简复现优为满进习剑阵编书门动术产伤双药阶]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('御兽引契七语键、插值与文字体系，保留原游戏区块', () => {
  const prefix = 'games.wendao.beastLure.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/BeastLureCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      card.matchAll(/\bt\(\s*['"](games\.wendao\.beastLure\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(34);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(interpolationMultiset(cn[key]));
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja' || lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(/[兽灵饵试结缘选从顺点击两为余记录这谱库预间腾请应暂时确态报渐实计识]/u);
        if (lang === 'ja') {
          expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        }
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R28-DE 宗門坊市顧問七語鍵、占位符與日文繁體用字', () => {
  const prefix = 'games.wendao.sectMarketAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectMarketAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.sectMarketAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(27);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(typeof value, label).toBe('string');
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      if (lang === 'ja') {
        if (key !== prefix + 'quantity')
          expect(text, label).toMatch(
            /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        if (key !== prefix + 'quantity')
          expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /宗门|坊市|奇货|行情|买卖|收益|顾问|快照|同步|开立|开放|当前|等级|交易|减免|挂单|名额|每日|规则|设置|额度|尚无|公开|库存|变现|灵石|加载/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[门货价税买卖顾问暂开级现减挂额规设库灵载这后]/u,
        );
      } else if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Yinyang covers the board, controls and recovery in all seven locales', () => {
  const prefix = 'games.yinyang.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/yinyang/index.jsx',
    'pages/Games/yinyang/YinyangGame.jsx',
    'pages/Games/yinyang/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(
      /\bt\(\s*['"](games\.yinyang\.\w+)['"]/g,
    ))
      used.add(key);
  }
  const source = readLocale('zh-CN').data.translation;
  const english = readLocale('en').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(65);
  expect(new Set(expected)).toEqual(used);
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['value'],
    progress: ['filled', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'ja') {
        // Short labels such as 初級 and 難易度 are naturally all kanji.
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        if (text.length > 4)
          expect(text, label).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        expect(text, label).not.toMatch(
          /[阳阴视线盘标邻连键认奖领简难页过读销请师级锁笔块颜]/u,
        );
        if (['description', 'pearls', 'connection', 'squares', 'tip'].includes(key.slice(prefix.length))) {
          expect(text, label).toMatch(/\p{Script=Han}/u);
          expect(text, label).toMatch(/\p{Script=Hiragana}/u);
        }
        expect(value, label).not.toBe(english[key]);
        expect(value, label).not.toBe(source[key]);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[阳阴锁笔块颜颗视点线个画条对满数闭环轻松标准战游戏币余额难盘签页请从继续顶确认开说绿红达调击换键顺过这时经载动选择发现题会吗奖规则验证输浏览离储复关启谜侧显总栏无仅与误边级区护师删响后听风够为图简预档坏丢获么没让结连并车励异据销须邻断门进]/u,
        );
      }
    }
  }
});

test('Shingoki translates the rulebook, controls, conflicts and receipts across all seven locales', () => {
  const prefix = 'games.shingoki.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/shingoki/index.jsx',
    'pages/Games/shingoki/ShingokiGame.jsx',
    'pages/Games/shingoki/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.shingoki\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(67);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('信号环路');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('信號迴路');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('信号機');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Shingoki');
  const variables = {
    board: ['size', 'size'],
    whiteAt: ['col', 'row', 'value'],
    blackAt: ['col', 'row', 'value'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Nurimisaki localizes all circles, brushes, rule hints and receipts in seven languages', () => {
  const prefix = 'games.nurimisaki.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/nurimisaki/index.jsx',
    'pages/Games/nurimisaki/NurimisakiGame.jsx',
    'pages/Games/nurimisaki/Board.jsx',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(
      /\bt\(\s*['"](games\.nurimisaki\.\w+)['"]/g,
    )) {
      used.add(key);
    }
  }
  expect(used.size).toBe(67);
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(new Set(keys)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('涂岬');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Nurimisaki');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ぬりみさき');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('塗岬');
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['value'],
    progress: ['filled', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  const kanjiLabels = {
    easy: '初級',
    medium: '中級',
    hard: '上級',
    score: '難易度',
  };
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    const all = Object.keys(translation);
    const first = all.indexOf(keys[0]);
    expect(first, lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(keys);
    expect(all.slice(first, first + keys.length), lang).toEqual(keys);
    for (const key of keys) {
      const suffix = key.slice(prefix.length);
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(variables[suffix] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
      if (lang === 'ja') {
        if (kanjiLabels[suffix]) expect(text, label).toBe(kanjiLabels[suffix]);
        else expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[涂连邻级难选戏币额开关盘键领奖进师确续录单请读复变页断试锁侧则无圆标视线长]/u);
        if (['description', 'capes', 'sight', 'connection', 'blocks', 'keyboard'].includes(suffix))
          expect(text, label).toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[涂数连邻横门进阶师难选择游戏币余额开关启请继续将确吗盘过标签页检线个复设奖领级红纹积试叠块满冲击无编辑变阅读对发销览点动仅该简单录体键总须两组锁闭从后并断与还档结机载认计时显换独侧则笔现边没条长圆视验]/u,
        );
      }
    }
  }
});

test('CountryRoad translates the rulebook, controls, conflicts and receipts across all seven locales', () => {
  const prefix = 'games.countryroad.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/countryroad/index.jsx',
    'pages/Games/countryroad/CountryRoadGame.jsx',
    'pages/Games/countryroad/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.countryroad\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('乡间小路');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('カントリーロード');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Country Road');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'count', 'room', 'row', 'target'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[乡间对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[乡间画对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条图编辑铺仅]/u,
        );
      } else if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Corral localizes the fence, sightlines and replay controls in all seven locales', () => {
  const prefix = 'games.corral.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/corral/index.jsx',
    'pages/Games/corral/CorralGame.jsx',
    'pages/Games/corral/Board.jsx',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(/\bt\(\s*['"](games\.corral\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(65);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('围栏视线');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Corral');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('バッグ');
  const variables = {
    board: ['size', 'size'],
    clueAt: ['col', 'row', 'value'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    progress: ['satisfied', 'total'],
    range: ['cols', 'rows'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
      } else if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读个横点数邻见总两级门侧续开关连简师动应认时间]/u);
      }
    }
    if (lang === 'ja') {
      for (const suffix of ['description', 'loop', 'sight', 'example', 'tip']) {
        const text = translation[prefix + suffix];
        expect(text).toMatch(/\p{Script=Han}/u);
        expect(text).toMatch(/\p{Script=Hiragana}/u);
      }
    }
  }
});

test('R28-DK travel advisor labels and placeholders match across seven locales', () => {
  const prefix = 'games.wendao.travelAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/TravelAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.travelAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(21);
  expect(new Set(keys)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(
          /[历顾问图鉴风录归时灵获发锁开为炼练进预计达节齐选还资页]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[游历顾问图鉴风录归来时体灵获发锁开为炼练进预计达节齐选还数资页仅损随积满当处过从坛观单]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R28-DL 珍宝阁顾问七语键和插值一致，日文保留汉字假名，繁中无简体残留', () => {
  const prefix = 'games.wendao.sectShopAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectShopAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.sectShopAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(25);
  expect(new Set(keys)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      const label = lang + ' · ' + key;
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (!lang.startsWith('zh-') && lang !== 'ja') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
      if (lang === 'zh-TW' || lang === 'ja') {
        expect(text, label).not.toMatch(
          /[阁门顾问优级换购币灵额还够达锁开闭战药术资单价计满仅种选库暂场拥]/u,
        );
      }
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[宝兑预余从总后发数当无会为这与经复现费过关]/u,
        );
      }
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
      }
    }
  }
});

test('Easy As ABC covers the board, all four clues and recovery in seven languages', () => {
  const prefix = 'games.easyasabc.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/easyasabc/index.jsx',
    'pages/Games/easyasabc/EasyAsABCGame.jsx',
    'pages/Games/easyasabc/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.easyasabc\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(66);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('字母视线');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ABCプレース');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Easy As ABC');
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['index', 'letter', 'side', 'state'],
    progress: ['filled', 'total'],
    given: ['letter'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[视线难盘侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环标块红绿够间笔记档载损换]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[视线难盘侧续选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区标签读预览设余级门条两绿红块点对属张纹里间笔记档载损换游戏确个从内]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
    if (lang === 'ja') {
      expect(translation[prefix + 'rule']).toMatch(/\p{Script=Han}/u);
      expect(translation[prefix + 'rule']).toMatch(/\p{Script=Hiragana}/u);
    }
  }
});

test('Castle Wall localizes its rules, clues, controls and recovery in seven languages', () => {
  const prefix = 'games.castlewall.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/castlewall/index.jsx',
    'pages/Games/castlewall/CastleWallGame.jsx',
    'pages/Games/castlewall/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.castlewall\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(66);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('城堡围墙');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('城堡圍牆');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('キャッスルウォール');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Castle Wall');
  const variables = {
    arrow: ['count', 'direction', 'target'],
    board: ['size', 'size'],
    cell: ['col', 'row'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const rules = translation[prefix + 'walls'] + translation[prefix + 'counts'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/\p{Script=Hiragana}/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[围墙对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[围墙画对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条图编辑铺仅与单内须够让还阶见]/u,
        );
      } else if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('四象护阵七语键与占位符一致，日语使用汉字和假名，繁中与日语不混入简体', () => {
  const prefix = 'games.wendao.tribulationWard.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/journey/TribulationWardCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      card.matchAll(/\bt\(\s*['"](games\.wendao\.tribulationWard\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(36);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(interpolationMultiset(cn[key]));
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja' || lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        // 数、点、来是日语常用汉字，繁中则应写作數、點、來。
        expect(text, label).not.toMatch(/[护阵动镇让门归连东龙顺对应销盘领稳灵仅确认档级无继续战报实铁为计请腾间暂况]/u);
        if (lang === 'zh-TW') expect(text, label).not.toMatch(/[后数余准当来点]/u);
        if (lang === 'ja') {
          expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        } else {
          expect(text, label).not.toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        }
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('远征顾问的七语文案和插值完整，位于受保护的游戏区块之后', () => {
  const prefix = 'games.wendao.expeditionAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/ExpeditionAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.expeditionAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(27);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[远队顾门战稳强级伤发还进选术获间动计满额灵阶]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[远队顾门战稳强级伤发还进选术获间动计满额灵阶闲编达标锁择时离带资荐开结领暂关缘]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('宗门功课顾问七语键与面板一致，保留游戏区块、插值和各语言文字体系', () => {
  const prefix = 'games.wendao.sectDailyAdvisor.';
  const panel = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectDailyAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      panel.matchAll(/\bt\(\s*['"](games\.wendao\.sectDailyAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(27);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[门战炼试约灵领奖贡帮过仅级阶暂开胜顾问读请时结悬赏课资顺]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[门战炼试约灵领奖贡过仅级阶暂开胜顾问读请时结悬赏献体余课资这张为历归计无进间对优阵额顺换库头连还赠缴补获独现态积单]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('宗门道途顾问七语键与面板一致，保留原游戏区块和各语言文字体系', () => {
  const prefix = 'games.wendao.sectPathAdvisor.';
  const panel = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectPathAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      panel.matchAll(/\bt\(\s*['"](games\.wendao\.sectPathAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(35);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[门战炼试约灵领奖贡帮过仅级阶暂开胜顾问读请时结悬赏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[门战炼试约灵领奖贡帮过仅级阶暂开胜顾问读请时结悬赏献体余课资这张为历归计无进间对优阵]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Aquapelago localizes its rules, board and recovery in seven languages', () => {
  const prefix = 'games.aquapelago.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/aquapelago/index.jsx',
    'pages/Games/aquapelago/AquapelagoGame.jsx',
    'pages/Games/aquapelago/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.aquapelago\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(66);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('群岛连珠');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('アクアペラゴ');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Aquapelago');
  const variables = {
    cell: ['col', 'row', 'value'],
    progress: ['filled', 'total'],
    range: ['first', 'last', 'total'],
    clue: ['value'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[难盘线侧续选关连边页储涂邻奖额币规则这过认请题码键进简头复开闭环标块红绿够间笔记对属岛围]/u,
        );
        if (['description', 'islandRule', 'chainRule', 'tip'].includes(key.slice(prefix.length))) {
          expect(text, label).toMatch(/\p{Script=Han}/u);
          expect(text, label).toMatch(/\p{Script=Hiragana}/u);
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[双难盘线侧续选关连边页储涂邻奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条两绿红块点对属张纹间笔记岛围]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('Yajikazu localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.yajikazu.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/yajikazu/index.jsx',
    'pages/Games/yajikazu/YajikazuGame.jsx',
    'pages/Games/yajikazu/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.yajikazu\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'count', 'dir', 'row', 'state'],
    sight: ['count', 'dir', 'seen'],
    range: ['first', 'last', 'total'],
    progress: ['met', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(71);
  const names = { 'zh-CN': '箭数消格', 'zh-TW': '箭數消格', ja: 'やじかず', en: 'Yajikazu' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'counters'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R29-EB 活跃宝箱顾问七语覆盖面板文案，保留插值、原生字形和受保护区块', () => {
  const prefix = 'games.wendao.activityAdvisor.';
  const panel = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/ActivityAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...panel.matchAll(
        /\bt\(\s*['"](games\.wendao\.activityAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  expect(used.size).toBe(20);
  const variables = {
    score: ['max', 'points'],
    readyCount: ['n', 'pending'],
    capped: ['max', 'n'],
    gap: ['n'],
    next: ['gap', 'threshold'],
    full: ['gap'],
    gain: ['actions', 'n'],
    credit: ['n'],
    sources: ['max'],
    short: ['n'],
    left: ['each', 'left', 'remaining'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(/[跃顾问领档还奖满计仅获预]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[跃宝顾问资仅进奖领个达标还点计线从当阶满总获余预数]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
    if (lang === 'ja') {
      for (const key of [
        'title',
        'method',
        'next',
        'full',
        'left',
        'rewards',
      ]) {
        expect(translation[prefix + key], key).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('R29-DQ 丹炉顾问七语键集、占位符和日文繁体用字', () => {
  const prefix = 'games.wendao.furnaceAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/FurnaceAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.furnaceAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(36);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(/[顾问炼药开级灵库战后]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[炉顾问炼药开级灵库战后体满调间门阶双现为备暂请余规称领达制还过从单颗计资预挡]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
    if (lang === 'ja') {
      expect(translation[prefix + 'cooling']).toContain(translation['聚气丹']);
      for (const suffix of ['title', 'pick', 'forecast', 'method', 'upgrade']) {
        expect(translation[prefix + suffix]).toMatch(/\p{Script=Han}/u);
        expect(translation[prefix + suffix]).toMatch(/\p{Script=Hiragana}/u);
      }
    }
  }
});

test('Tetrominous translates the rulebook, controls, conflicts and receipts across all seven locales', () => {
  const prefix = 'games.tetrominous.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/tetrominous/index.jsx',
    'pages/Games/tetrominous/request.js',
    'pages/Games/tetrominous/TetrominousGame.jsx',
    'pages/Games/tetrominous/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.tetrominous\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(61);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('四联骨牌分区');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('四聯骨牌分區');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('テトロミノ分割');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Tetrominous');
  const variables = {
    cell: ['col', 'row', 'value'],
    given: ['letter'],
    pieces: ['count'],
    range: ['first', 'last'],
    progress: ['complete', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联锁涂块变]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条锁涂块变]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R29-DT meridian route advice preserves the seven locale contracts and protected game block', () => {
  const prefix = 'games.wendao.meridianAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/MeridianAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.meridianAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(15);
  expect(new Set(keys)).toEqual(used);
  const variables = {
    certainty: ['pct'],
    prefix: ['count', 'total'],
    shortfall: ['essence', 'stone'],
    resonates: ['names'],
    cultivation: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const suffix = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(
        variables[suffix] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(
          /[经脉冲鸣关灵锁达够级额败优问选标费顺齐顾发战还]/u,
        );
        expect(text, label).toMatch(/\p{Script=Han}/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[经脉冲鸣关灵锁达数够级额败优问选标费顺齐顾发战还线议规库当开触连余净总为仓础个点单较计从后与时试]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('数块邻避七语文案与插值完整，日文和繁体字形正确，且位于受保护的 63 键之后', () => {
  const prefix = 'games.suguru.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/suguru/index.jsx',
    'pages/Games/suguru/SuguruGame.jsx',
    'pages/Games/suguru/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.suguru\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(63);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('数块邻避');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('數塊鄰避');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Suguru');
  const variables = {
    progress: ['filled', 'total'],
    cell: ['col', 'region', 'row', 'size', 'value'],
    given: ['value'],
    candidates: ['digits'],
    range: ['size'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const id = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}ぁ-んァ-ヶ]/u);
        if (['name', 'description', 'regions', 'distance', 'tip', 'instructions'].includes(id)) {
          expect(text, label).toMatch(/\p{Script=Han}/u);
          expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[数块邻个区从盘围现选笔记铅键动输换对与销戏币余难签页这题请检进续开满复内过级师规奖额认储载败离关声启闭择设冲为还时误边简体发获后标连线点阅总删]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Kurotto localizes island totals, drawing tools and receipts in all seven locales', () => {
  const prefix = 'games.kurotto.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kurotto/index.jsx',
    'pages/Games/kurotto/KurottoGame.jsx',
    'pages/Games/kurotto/Board.jsx',
    'pages/Games/kurotto/request.js',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(/\bt\(\s*['"](games\.kurotto\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(68);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('黑连数');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Kurotto');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('クロット');
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['sum', 'target'],
    progress: ['filled', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
      } else if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读个横点数邻见总两级门侧续开关连简师动应认时间]/u);
      }
    }
    if (lang === 'ja') {
      for (const suffix of ['description', 'circles', 'islands', 'sumRule', 'example', 'tip']) {
        const text = translation[prefix + suffix];
        expect(text).toMatch(/\p{Script=Han}/u);
        expect(text).toMatch(/\p{Script=Hiragana}/u);
      }
    }
  }
});

test('R29-DS forge planning covers all seven languages beyond the protected block', () => {
  const prefix = 'games.wendao.forgeAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/ForgeAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(/\bt\(\s*['"](games\.wendao\.forgeAdvisor\.\w+)['"]/g),
    ].map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(29);
  expect(new Set(keys)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(/[锻炼顾问灵铁级进满预连单选计]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[锻炼炉顾问备开辟战斗结后还腾补齐灵铁药够续级库预议连组轮决资暂计宝进设独装护仅价选择机较达当满]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}ぁ-んァ-ヶ]/u);
      }
    }
  }
});

test('R29-DU 营造顾问七语文案、占位符及受保护键区间一致', () => {
  const prefix = 'games.wendao.sectBuildAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectBuildAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.sectBuildAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(36);
  expect(new Set(keys)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(
      all.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const value = translation[key];
      const label = lang + ' · ' + key;
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[营筑级门计划后选综优产颈项单独时开胜视图灵药价声铁当暂记录还达满队历练战础宝阁闭关种将阵为]/u,
        );
      } else if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(
          /[级门计划选综优产颈项时开视图灵药价铁暂录还达满队历练战础阁闭关种阵为]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R29-DR 珍寶閣奇珍顧問七語鍵、占位符與日文繁體用字', () => {
  const prefix = 'games.wendao.treasureAdvisor.';
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(43);
  const variables = {
    collection: ['current', 'total'],
    passiveTotal: ['n'],
    milestone: ['current', 'missing', 'target'],
    gain: ['n'],
    source: ['source'],
    prerequisiteGap: ['n'],
    realmGap: ['n'],
    setGap: ['current', 'missing', 'target'],
    short: ['n'],
    score: ['n'],
    refine: ['block', 'hp', 'strength'],
    setTotal: ['mods'],
    pieces: ['n'],
    plan: ['cost', 'saving'],
    remaining: ['n'],
    save: ['n'],
    refresh: ['n'],
    worn: ['name'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const label = `${lang} · treasure advisor`;
    expect(
      Object.keys(translation)
        .filter((key) => key.startsWith(prefix))
        .sort(),
      label,
    ).toEqual([...keys].sort());
    for (const key of keys) {
      const value = translation[key];
      const suffix = key.slice(prefix.length);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(typeof value, `${label} · ${key}`).toBe('string');
      expect(text.length, `${label} · ${key}`).toBeGreaterThan(0);
      expect(text, `${label} · ${key}`).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), `${label} · ${key}`).toEqual(
        variables[suffix] || [],
      );
      if (lang === 'ja') {
        expect(text, `${label} · ${key}`).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        if (
          [
            'title',
            'collection',
            'recommendation',
            'priority',
            'sourceFilter',
            'exchange',
          ].includes(suffix)
        ) {
          expect(text, `${label} · ${key}`).toMatch(/\p{Script=Han}/u);
          expect(text, `${label} · ${key}`).toMatch(
            /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
          );
        }
        expect(value, `${label} · ${key}`).not.toBe(cn[key]);
        expect(text, `${label} · ${key}`).not.toMatch(
          /[顾问藏进荐筛边处灵级炼还换]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, `${label} · ${key}`).not.toMatch(
          /[顾问进荐筛边处宝阁个阶装鸣历练关灵还级炼标换费价余组选节滞战后资仅锁]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, `${label} · ${key}`).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('Compass localizes regions, directional counts and replay controls in all seven locales', () => {
  const prefix = 'games.compass.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/compass/index.jsx',
    'pages/Games/compass/request.js',
    'pages/Games/compass/CompassGame.jsx',
    'pages/Games/compass/Board.jsx',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(/\bt\(\s*['"](games\.compass\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(60);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('罗盘分区');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Compass');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('コンパス');
  const variables = {
    board: ['col', 'label', 'row', 'size', 'size'],
    brush: ['id'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
      } else if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读个横点数邻见总两级门侧续开关连简师动应认时间]/u);
      }
    }
    if (lang === 'ja') {
      for (const suffix of ['description', 'partition', 'counts', 'example', 'tip']) {
        const text = translation[prefix + suffix];
        expect(text).toMatch(/\p{Script=Han}/u);
        expect(text).toMatch(/\p{Script=Hiragana}/u);
      }
    }
  }
});

test('Train Tracks localizes its rules, clues, controls and recovery in seven languages', () => {
  const prefix = 'games.tracks.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/tracks/index.jsx',
    'pages/Games/tracks/TracksGame.jsx',
    'pages/Games/tracks/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.tracks\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(62);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('轨道拼图');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('軌道拼圖');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('線路パズル');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Train Tracks');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const rules = translation[prefix + 'route'] + translation[prefix + 'counts'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/\p{Script=Hiragana}/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[围墙对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[围墙画对邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条图编辑铺仅与单内须够让还阶见]/u,
        );
      } else if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R29-DW stat advisor keeps seven complete translations outside the protected game block', () => {
  const prefix = 'games.wendao.statAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/StatAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = [
    ...source.matchAll(/\bt\(\s*['"](games\.wendao\.statAdvisor\.\w+)['"]/g),
  ]
    .map((match) => match[1])
    .sort();
  const variables = {
    beast: ['n'],
    capTip: ['stats'],
    focus: ['name', 'stat'],
    gap: ['element', 'n'],
    gearTip: ['n'],
    layerTip: ['n'],
    meridianTip: ['essence', 'gain', 'level', 'name', 'stone'],
    overflow: ['n'],
    room: ['n'],
    sealTip: ['gain'],
    set: ['element'],
    temperTip: ['n'],
    weak: ['names'],
  };
  expect(used).toHaveLength(34);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      used,
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of used) {
      const name = key.slice(prefix.length);
      const label = lang + ' · ' + name;
      expect(all.indexOf(key), label).toBeGreaterThan(
        all.indexOf(GAME_END_KEY),
      );
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[name] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        if (name === 'meridianTip') {
          const node = translation['wendao.meridianResonance.node.ren'];
          expect(value.replace('{{name}}', node)).not.toContain('脈脈');
        }
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[战顾问灵兽阶级练击护还显项获齐门优]/u,
        );
        if (
          [
            'title',
            'method',
            'meridianTip',
            'focus',
            'capTip',
            'weak',
          ].includes(name)
        )
          expect(text, label).toMatch(/\p{Script=Hiragana}/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[战顾问断属灵兽阶级练击护还余显项获齐门尽优顶额炼脉层满装备试剑台开关锁体药谐较临时认计数转]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('仙盟镇魔顾问七语键、插值和字形完整，保留游戏区块', () => {
  const prefix = 'games.wendao.allianceBossAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/sect/AllianceBossAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.allianceBossAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(35);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[顾问阵击战灵气满编伤还达档领奖进选余额发换请获间]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[镇顾问阵击战灵气满编伤还达档领奖进选余额发换请获间数单时杀齐队补头该计级对机实础尽处这开后]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Undead localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.undead.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/undead/index.jsx',
    'pages/Games/undead/account.js',
    'pages/Games/undead/UndeadGame.jsx',
    'pages/Games/undead/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.undead\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row', 'value'],
    clue: ['index', 'seen', 'side', 'target'],
    progress: ['met', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(67);
  const names = { 'zh-CN': '镜影迷宫', 'zh-TW': '鏡影迷宮', ja: '鏡の迷宮', en: 'Undead' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      for (const field of ['description', 'visibility', 'rooms', 'reflection', 'tip']) {
        expect(translation[prefix + field]).toMatch(/\p{Script=Han}/u);
        expect(translation[prefix + field]).toMatch(/\p{Script=Hiragana}/u);
      }
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏镜灵僵尸视]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏镜灵僵尸视]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Statue Park localizes its rules, board and recovery in seven languages', () => {
  const prefix = 'games.statuepark.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/statuepark/index.jsx',
    'pages/Games/statuepark/StatueParkGame.jsx',
    'pages/Games/statuepark/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.statuepark\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(67);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('雕像公园');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('彫像公園');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Statue Park');
  const variables = {
    cell: ['col', 'row', 'value'],
    progress: ['filled', 'total'],
    range: ['first', 'last', 'total'],
    placed: ['id'],
    repeated: ['id'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[难盘线侧续选关连边页储涂邻奖额币规则这过认请题码键进简头复开闭环标块红绿够间笔记对属岛围]/u,
        );
        if (['description', 'dotRule', 'pieceRule', 'touchRule', 'connection', 'tip'].includes(key.slice(prefix.length))) {
          expect(text, label).toMatch(/\p{Script=Han}/u);
          expect(text, label).toMatch(/\p{Script=Hiragana}/u);
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[双难盘线侧续选关连边页储涂邻奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条两绿红块点对属张纹间笔记岛围]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('Chocona localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.chocona.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/chocona/index.jsx',
    'pages/Games/chocona/ChoconaGame.jsx',
    'pages/Games/chocona/Board.jsx',
    'pages/Games/chocona/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.chocona\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['count', 'target'],
    range: ['first', 'last', 'total'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(69);
  const names = { 'zh-CN': '巧克方阵', 'zh-TW': '巧克方陣', ja: 'チョコナ', en: 'Chocona' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'rectangleRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Aqre localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.aqre.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/aqre/index.jsx',
    'pages/Games/aqre/AqreGame.jsx',
    'pages/Games/aqre/Board.jsx',
    'pages/Games/aqre/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.aqre\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['count', 'target'],
    range: ['first', 'last', 'total'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(69);
  const names = { 'zh-CN': '连通三限', 'zh-TW': '連通三限', ja: '連通三限（Aqre）', en: 'Aqre' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'runRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('九宫封印七语键与占位符一致，日语使用汉字和假名，繁中与日语不混入简体', () => {
  const prefix = 'games.wendao.towerSeal.';
  const card = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/journey/TowerSealCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      card.matchAll(/\bt\(\s*['"](games\.wendao\.towerSeal\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(31);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(interpolationMultiset(cn[key]));
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja' || lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        // 数、点、来是日语常用汉字，繁中则应写作數、點、來。
        expect(text, label).not.toMatch(/[护阵动镇让门归连东龙顺对应销盘领稳灵仅确认档级无继续战报实铁为计请腾间暂况两换]/u);
        if (lang === 'zh-TW') expect(text, label).not.toMatch(/[后数余准当来点]/u);
        if (lang === 'ja') {
          expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        } else {
          expect(text, label).not.toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        }
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('游商议价参谋七语覆盖全部界面、报价区间与策略，占位符逐项一致', () => {
  const prefix = 'games.wendao.haggleAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/HaggleAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    [
      ...source.matchAll(
        /\bt\(\s*['"](games\.wendao\.haggleAdvisor\.\w+)['"]/g,
      ),
    ].map((match) => match[1]),
  );
  expect(used.size).toBe(27);
  const variables = {
    daily: ['paid', 'remaining', 'saved', 'total'],
    reference: ['base', 'max'],
    quote: ['gap', 'price'],
    floor: ['range'],
    receipt: ['price', 'saved'],
    short: ['need'],
    ifAccepted: ['price'],
    risk: ['accept', 'refuse', 'walk'],
    deal: ['chance', 'saved'],
    mean: ['cost', 'extra'],
    draw: ['chance'],
    tierOdds: ['accept', 'deal', 'refuse'],
    gamble: ['need'],
    accept: ['range'],
    skip: ['range'],
    refuse: ['range'],
    fundLast: ['need'],
    safeFirm: ['extra'],
    safeGentle: ['extra'],
    budget: ['need', 'option'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const id = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /灵石|靈石|议价|議價|报价|報價|摊|攤|还价/u,
        );
        if (
          [
            'method',
            'buyLast',
            'fundLast',
            'safeFirm',
            'safeGentle',
            'budget',
            'gamble',
            'tomorrow',
          ].includes(id)
        )
          expect(text, label).toMatch(/\p{Script=Hiragana}/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[游议价参谋买摊灵标现单轮开区间盖种报机择样计实还绝围档过补后会说试让备来时请门准较额]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u,
        );
      }
    }
  }
});

test('Balance Loop localizes arm lengths, controls and receipts in all seven languages', () => {
  const prefix = 'games.balanceloop.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/balanceloop/index.jsx',
    'pages/Games/balanceloop/BalanceLoopGame.jsx',
    'pages/Games/balanceloop/Board.jsx',
    'pages/Games/balanceloop/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.balanceloop\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(68);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('平衡环路');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('平衡迴路');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('バランスループ');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Balance Loop');
  const variables = {
    board: ['size', 'size'],
    whiteAt: ['col', 'row', 'value'],
    blackAt: ['col', 'row', 'value'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('每日授业顾问七语文案覆盖面板、保留游戏区块和全部插值', () => {
  const prefix = 'games.wendao.mentorAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/MentorAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.mentorAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(36);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[师传门顾问级伤选课讲满灵获间贡绊奖]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[师传门顾问业级伤选课讲经满灵获间贡献绊奖炼艺为体额余气数亲现净减缩长声还费应达计仅后术时该资暂]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R29-EC build advice uses matching seven-language keys outside the protected 63', () => {
  const prefix = 'games.wendao.buildAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/BuildAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    [...source.matchAll(/\bt\(\s*['"](games\.wendao\.buildAdvisor\.\w+)['"]/g)]
      .map((match) => match[1]),
  );
  const cn = readLocale('zh-CN').data.translation;
  const keys = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(keys).toHaveLength(31);
  expect(new Set(keys)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(keys);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(/[顾问备灵兽发换试齐评还伤术项总仅击档护战]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[顾问装备灵兽发换试齐评数还伤术项总属仅击档护战触门级启领带学这张请预览当时态宝对与从后剑台体过验暂实择选围远调变为锁获资离无]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('仙盟星盘顾问七语覆盖所有文案，插值次数与字形正确，保留游戏区块', () => {
  const prefix = 'games.wendao.astrolabeAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/AstrolabeAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.astrolabeAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(25);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[盘顾问辉档领达满灵奖贡该还请获级资预识进组计]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[盘顾问辉点档领达满灵奖贡声后还请余单独获级资预计属库额这从齐过时进与确为参费]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('Shimaguni localizes borders, islands, drawing tools and receipts in all seven locales', () => {
  const prefix = 'games.shimaguni.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/shimaguni/index.jsx',
    'pages/Games/shimaguni/ShimaguniGame.jsx',
    'pages/Games/shimaguni/Board.jsx',
    'pages/Games/shimaguni/request.js',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(/\bt\(\s*['"](games\.shimaguni\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(69);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('岛国双拼');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Shimaguni');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('島国');
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['sum', 'target'],
    progress: ['filled', 'total'],
    range: ['first', 'last', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang)) {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
      } else if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[围栏视盘线边闭环难标键奖额币游戏规则过请题选红进这页储读个横点数邻见总两级门侧续开关连简师动应认时间]/u);
      }
    }
    if (lang === 'ja') {
      for (const suffix of ['description', 'countries', 'islands', 'boundary', 'example', 'tip']) {
        const text = translation[prefix + suffix];
        expect(text).toMatch(/\p{Script=Han}/u);
        expect(text).toMatch(/\p{Script=Hiragana}/u);
      }
    }
  }
});

test('Tatamibari covers all clues, controls and receipts after the protected block in seven locales', () => {
  const prefix = 'games.tatamibari.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/tatamibari/index.jsx',
    'pages/Games/tatamibari/TatamibariGame.jsx',
    'pages/Games/tatamibari/Board.jsx',
    'pages/Games/tatamibari/useTatamibariSessions.js',
  ]) {
    const source = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of source.matchAll(/\bt\(\s*['"](games\.tatamibari\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(62);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('榻榻米分格');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Tatamibari');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row'],
    clue: ['shape'],
    conflicts: ['count'],
    crosses: ['count'],
    progress: ['covered', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(/[盘线难选边键奖额币游戏规则题请过进开储读变块]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(/[与两个从会余内击则删动励区变叠吗启块声奖对将币师开弃当戏择数无标档检横没滚满点状画盖盘确竖签红线结绘继续编缝规览认试误请谜车载辑边过进选销错键长门阶难静页须题额储读关总]/u);
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u);
      }
    }
    if (lang === 'ja') {
      for (const suffix of ['description', 'cover', 'areaRule', 'conflictRule', 'draw', 'change', 'keyboard']) {
        const text = translation[prefix + suffix];
        expect(text, suffix).toMatch(/\p{Script=Han}/u);
        expect(text, suffix).toMatch(/\p{Script=Hiragana}/u);
      }
    }
  }
});

test('Mochikoro localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.mochikoro.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/mochikoro/index.jsx',
    'pages/Games/mochikoro/MochikoroGame.jsx',
    'pages/Games/mochikoro/Board.jsx',
    'pages/Games/mochikoro/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.mochikoro\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['count', 'target'],
    range: ['first', 'last', 'total'],
    progress: ['filled', 'total'],
    recover: ['id'],
    number: ['target'],
    unclued: ['count'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(70);
  const names = { 'zh-CN': '麻糬连方', 'zh-TW': '麻糬連方', ja: 'モチコロ', en: 'Mochikoro' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'rectangleRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Mid-loop localizes both kinds of dots, controls and receipts in all seven languages', () => {
  const prefix = 'games.midloop.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/midloop/index.jsx',
    'pages/Games/midloop/MidLoopGame.jsx',
    'pages/Games/midloop/Board.jsx',
    'pages/Games/midloop/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.midloop\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(68);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('中点环路');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('中點迴路');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ミッドループ');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Mid-loop');
  const variables = {
    board: ['size', 'size'],
    centerAt: ['col', 'row'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Nuribou localizes island clues, bar lengths and conflict messages in all seven languages', () => {
  const prefix = 'games.nuribou.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/nuribou/index.jsx',
    'pages/Games/nuribou/NuribouGame.jsx',
    'pages/Games/nuribou/Board.jsx',
    'pages/Games/nuribou/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.nuribou\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['target'],
    length: ['length'],
    range: ['first', 'last', 'total'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(66);
  const names = { 'zh-CN': '黑条岛', 'zh-TW': '黑條島', ja: 'ぬりぼう', en: 'Nuribou' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'diagonal'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('仙盟悬赏顾问七语覆盖榜单、缺口、成本和排序，占位符逐项一致', () => {
  const prefix = 'games.wendao.bountyAdvisor.';
  const keys = [
    'title',
    'donate',
    'assist',
    'attack',
    'stone',
    'herb',
    'ore',
    'summary',
    'completed',
    'reward',
    'executable',
    'resourceCost',
    'assistReward',
    'attackReward',
    'gap',
    'minimum',
    'short',
    'plan',
    'planItem',
    'claim',
    'participate',
    'wait',
    'complete',
    'join',
    'unavailable',
    'stale',
  ].map((key) => prefix + key);
  const variables = {
    summary: ['progress', 'target'],
    completed: ['completed', 'total'],
    reward: ['contribution', 'herb', 'rep', 'stone'],
    executable: ['n'],
    resourceCost: ['contribution', 'n', 'resource'],
    assistReward: ['contribution', 'rep', 'stone'],
    gap: ['kind', 'n'],
    minimum: ['n'],
    short: ['n'],
    planItem: ['kind', 'n'],
    claim: ['contribution', 'n'],
  };
  for (const lang of LOCALES) {
    const {
      data: { translation },
      duplicates,
    } = readLocale(lang);
    expect(
      duplicates.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual([]);
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)).sort(), lang).toEqual(
      [...keys].sort(),
    );
    const end = all.indexOf(GAME_END_KEY);
    expect(end, lang).toBeGreaterThanOrEqual(0);
    if (lang === 'ja') {
      const copy = keys.map((key) => translation[key]).join('');
      expect(copy).toMatch(/\p{Script=Han}/u);
      expect(copy).toMatch(/\p{Script=Hiragana}/u);
      expect(copy).toContain('霊石');
    }
    for (const key of keys) {
      const label = lang + ' · ' + key;
      expect(all.indexOf(key), label).toBeGreaterThan(end);
      const value = translation[key];
      expect(typeof value, label).toBe('string');
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(/[灵靈悬贡奖侧进领]|积分|積分/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[悬进档个灵声还优顺贡献奖领铁讨顾问额库项议补达]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R30-EH 仙盟祈願顧問七語完整、占位符一致且日文繁中用字正確', () => {
  const prefix = 'games.wendao.wishAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/WishAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.wishAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    progress: ['total', 'used'],
    optionLine: ['per', 'reward', 'stock'],
    boostCost: ['limit', 'remaining', 'used'],
    boostReturn: ['contribution', 'rep', 'stone'],
    advicePublish: ['kind'],
    adviceContributionLimit: ['available'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(36);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation).filter((key) =>
      key.startsWith(prefix),
    );
    expect(keys, lang).toEqual(expected);
    expect(Object.keys(translation).indexOf(keys[0]), lang).toBeGreaterThan(
      Object.keys(translation).indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const id = key.slice(prefix.length);
      const label = lang + ' · ' + id;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}]/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[优级满奖领还达请换对从个这后愿馆帮开过贡]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/[\p{Script=Han}]/u);
        expect(text, label).not.toMatch(
          /[优级满奖领还达请换对从个这后愿馆帮开过贡数发仅体获库灵进声资献余暂条记录额点单为们]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('R30-EE 八卦轮转七语覆盖全部阵眼控件，占位符一致且文字不串语', () => {
  const prefix = 'games.wendao.arrayAlign.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/ArrayAlignCard.jsx'),
    'utf8',
  );
  expect(source).toContain(prefix);
  const { translation: cn } = readLocale('zh-CN').data;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected.length).toBeGreaterThan(30);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value, label).toBeTruthy();
      expect(interpolationMultiset(value), label).toEqual(interpolationMultiset(cn[key]));
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[护阵动镇让门归连东龙顺对应销盘领稳灵仅确认档级无继续战报实铁为计请腾间暂况两换]/u);
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R30-EJ 仙盟传道顾问七语逐键对应，保留插值、日文字形与繁体，位于受保护区块之后', () => {
  const prefix = 'games.wendao.allianceMentorAdvisor.';
  const panel = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/sect/AllianceMentorAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      panel.matchAll(
        /\bt\(\s*['"](games\.wendao\.allianceMentorAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const fields = {
    learnLeft: ['remaining'],
    postLeft: ['remaining'],
    switch: ['element'],
    limit: ['gap'],
    bonusLimit: ['gap'],
    empty: ['gap'],
    publish: ['from', 'next'],
    published: ['from', 'next'],
    gifts: ['bonusHerb', 'bonusStone', 'herb', 'stone'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(25);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const id = key.slice(prefix.length);
      const label = lang + ' · ' + id;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(fields[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(
          /[传顾问请灵师选额奖贡还发获领满优级预墙换库]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[传顾问请灵师选额奖贡还发获领满优级预墙换库义体暂仅参时应礼实为数门余对点变创报仓间腾响区]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('R31-ES 卦象顾问七语键、插值及字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.divinationAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/DivinationAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.divinationAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const expected = Object.keys(readLocale('zh-CN').data.translation).filter(
    (key) => key.startsWith(prefix),
  );
  expect(expected).toHaveLength(24);
  expect(used).toEqual(new Set(expected));
  const variables = {
    reset: ['day', 'time'],
    points: ['cost', 'n'],
    percent: ['cost', 'n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(
      keys.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    expect(translation[prefix + 'reset']).toContain('{{time}} UTC');
    expect(translation[prefix + 'points']).not.toMatch(/[%％]/);
    expect(translation[prefix + 'percent']).toContain('%');
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(/[顾问签运级灵药炼获费质闭进领]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[顾问签运级灵药数炼获费质闭进领额请换确认优种预后当计无变为还过应实礼游历会铁锻证启发时机从仅结闲备满]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R30-EL 典籍顾问七语键与插值对应，日语含汉字假名，繁体无简体残留', () => {
  const prefix = 'games.wendao.tomeAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/TomeAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.tomeAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    progress: ['level', 'max'],
    after: ['exp', 'stone'],
    increment: ['exp', 'stone'],
    claimable: ['seal'],
    nextSeal: ['n', 'seal'],
    payback: ['n'],
  };
  const expected = Object.keys(readLocale('zh-CN').data.translation).filter(
    (key) => key.startsWith(prefix),
  );
  expect(expected).toHaveLength(18);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    // The building that improves combat is separate from the Manual Hall.
    expect(translation[prefix + 'title'], lang).not.toContain(
      translation['藏经阁'],
    );
    expect(
      keys.filter((key) => key.startsWith(prefix)),
      lang,
    ).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(/[书读卷顾补灵优满习级领额阶]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[经书读顾问补页残灵领实获优级满仅总库对进从为还预计编够资额费请应选种数换确录显无顺项]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R30-EI 灵礼顾问七语覆盖全部文案、占位符一致且日文和繁中用字正确', () => {
  const prefix = 'games.wendao.giftAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/GiftAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.giftAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    sendLeft: ['n'],
    sendReward: ['contribution'],
    claimLeft: ['limit', 'n'],
    reward: ['herb', 'stone'],
    claim: ['herb', 'stone'],
    assist: ['contribution', 'rep', 'stone', 'times'],
    donate: ['funds'],
    pool: ['n'],
    potential: ['herb', 'stone'],
    assistLeft: ['left'],
    maximum: ['maximum'],
  };
  expect(used.size).toBe(30);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const id = key.slice(prefix.length);
      const label = lang + ' · ' + id;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
        expect(text, label).not.toMatch(/[灵靈额奖贡领仓库赠满帮还请换]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[灵礼赠顾问额奖贡献领仓库满帮还请换数发仅体获进声资余暂条记录点单为们门费后计铁变写调过够与]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('Choco Banana localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.chocobanana.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/chocobanana/index.jsx',
    'pages/Games/chocobanana/ChocobananaGame.jsx',
    'pages/Games/chocobanana/Board.jsx',
    'pages/Games/chocobanana/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.chocobanana\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    cell: ['col', 'row', 'value'],
    clue: ['count', 'target'],
    range: ['first', 'last', 'total'],
    progress: ['filled', 'total'],
    recover: ['id'],
    number: ['target'],
    unclued: ['count'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(68);
  const names = { 'zh-CN': '巧克香蕉', 'zh-TW': '巧克香蕉', ja: 'チョコバナナ', en: 'Choco Banana' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'rectangleRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Nurimaze localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.nurimaze.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/nurimaze/index.jsx',
    'pages/Games/nurimaze/NurimazeGame.jsx',
    'pages/Games/nurimaze/Board.jsx',
    'pages/Games/nurimaze/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.nurimaze\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    cell: ['col', 'row', 'value'],
    range: ['first', 'last', 'total'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(67);
  const names = { 'zh-CN': '涂黑迷宫', 'zh-TW': '塗黑迷宮', ja: 'ぬりめいず', en: 'Nurimaze' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'pathRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('异区同数七语文案覆盖棋盘、规则和回执，插值一致且保留受保护的 63 键', () => {
  const prefix = 'games.nanro.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/nanro/index.jsx',
    'pages/Games/nanro/NanroGame.jsx',
    'pages/Games/nanro/Board.jsx',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.nanro\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    progress: ['complete', 'total'],
    cell: ['col', 'region', 'row', 'size', 'value'],
    given: ['value'],
    room: ['region', 'size'],
    split: ['count'],
    recover: ['id'],
  };
  const names = { 'zh-CN': '异区同数', 'zh-TW': '異區同數', en: 'Nanro' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual([...used].sort());
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    for (const key of keys) {
      const id = key.slice(prefix.length);
      const label = lang + ' · ' + id;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}ぁ-んァ-ヶ]/u);
        if (['name', 'description', 'regions', 'distance', 'network', 'square', 'tip', 'instructions'].includes(id)) {
          expect(text, label).toMatch(/\p{Script=Han}/u);
          expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[异数块邻个区从盘围现选笔记铅键动输换对与销戏币余难签页这题请检进续开满复内过级师规奖额认储载败离关声启闭择设冲为还时误边简体发获后标连线点阅总删网种]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Double Back localizes region crossings, controls and receipts in all seven languages', () => {
  const prefix = 'games.doubleback.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/doubleback/index.jsx',
    'pages/Games/doubleback/DoubleBackGame.jsx',
    'pages/Games/doubleback/Board.jsx',
    'pages/Games/doubleback/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.doubleback\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(66);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('双进双出');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('雙進雙出');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ダブルバック');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Double Back');
  const variables = {
    board: ['size', 'size'],
    regionAt: ['count', 'id'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条双离触划]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R31-EO 幻形顾问七语位于受保护的 63 键之后，插值与字形正确', () => {
  const prefix = 'games.wendao.transmogAdvisor.';
  const panel = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/TransmogAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      panel.matchAll(/\bt\(\s*['"](games\.wendao\.transmogAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    claim: ['n', 'name'],
    near: ['name'],
    missing: ['name'],
    save: ['n', 'remaining'],
    cost: ['n', 'name'],
    afford: ['n', 'name'],
  };
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(14);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[顾问锁靈灵图鉴炼达观录费锻价档]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[与顾问锁灵图鉴练炼达标观录费锻价个还优选战换响仅数统计领议进减]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('R31-EM 宗门晨钟七语覆盖音阶、交互与战报，保留原游戏区块和占位符', () => {
  const prefix = 'games.wendao.bellChime.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/BellChimeCard.jsx'),
    'utf8',
  );
  const expected = [
    ...new Set([...source.matchAll(/'games\.wendao\.bellChime\.[\w.]+'/g)]
      .map(([literal]) => literal.slice(1, -1))),
    ...['supreme', 'refined', 'steady'].map((tier) => prefix + 'tier.' + tier),
  ];
  expect(expected).toHaveLength(28);
  const { translation: cn } = readLocale('zh-CN').data;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys.toSorted(), lang).toEqual(expected.toSorted());
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(interpolationMultiset(cn[key]));
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toBeTruthy();
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[门钟调谐领赏点设邻宫铜从顺时针为达销请齐鸣绕余长实灵声听间计确认]/u);
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R31-EN 演武试炼顾问七语键、插值与安全提示一致', () => {
  const prefix = 'games.wendao.masteryAdvisor.';
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source)
    .filter((key) => key.startsWith(prefix))
    .sort();
  expect(expected).toHaveLength(19);
  const used = new Set(
    Array.from(
      fs
        .readFileSync(
          path.join(
            CLASSIC_ROOT,
            'src/pages/Games/wendao/doufa/MasteryAdvisorPanel.jsx',
          ),
          'utf8',
        )
        .matchAll(/\bt\(\s*['"](games\.wendao\.masteryAdvisor\.[\w]+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation)
      .filter((key) => key.startsWith(prefix))
      .sort();
    expect(keys, lang).toEqual(expected);
    expect(Object.keys(translation).indexOf(expected[0]), lang).toBeGreaterThan(
      Object.keys(translation).indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const label = `${lang} · ${key}`;
      const value = translation[key];
      expect(value.trim(), label).not.toBe('');
      expect(value.replace(INTERPOLATION_RE, ''), label).not.toMatch(/[{}]/u);
      expect(interpolationVariables(value), label).toEqual(
        interpolationVariables(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[剑炼进顾问优过领结业点奖数额计请]/u);
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R31-EP 图鉴顾问七语键与插值一致，保留受保护的游戏键及日文繁中字形', () => {
  const prefix = 'games.wendao.atlasAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/TravelAtlasAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.atlasAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    return: ['region'],
    priority: ['n'],
    unlock: ['region'],
    clues: ['sources'],
    story: ['done', 'title', 'total'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(17);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const id = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(
          /[历顾问图鉴风录归时灵获发锁开为炼练进预计达节齐选还资页领奖]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[游历顾问图鉴风录归来时体灵获发锁开为炼练进预计达节齐选还数资页仅当处过从领奖实响额线库状态应对确认议记标]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('Moon or Sun localizes room rules, controls and receipts in all seven languages', () => {
  const prefix = 'games.moonsun.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/moonsun/index.jsx',
    'pages/Games/moonsun/MoonsunGame.jsx',
    'pages/Games/moonsun/Board.jsx',
    'pages/Games/moonsun/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.moonsun\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(72);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('日月同辉');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('日月同輝');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('月か太陽');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Moon or Sun');
  const variables = {
    board: ['size', 'size'],
    room: ['id'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Fivecells localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.fivecells.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/fivecells/index.jsx',
    'pages/Games/fivecells/FivecellsGame.jsx',
    'pages/Games/fivecells/Board.jsx',
    'pages/Games/fivecells/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.fivecells\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    area: ['size'],
    cell: ['col', 'row'],
    clue: ['count', 'target'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(54);
  const names = { 'zh-CN': '五格分域', 'zh-TW': '五格分域', ja: '五マス分け（Five Cells）', en: 'Five Cells' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'zh-CN') expect(translation[prefix + 'countRule']).toContain('计入棋盘外框边界');
    if (lang === 'ja') {
      const rules = translation[prefix + 'countRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Sashigane localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.sashigane.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/sashigane/index.jsx',
    'pages/Games/sashigane/SashiganeGame.jsx',
    'pages/Games/sashigane/Board.jsx',
    'pages/Games/sashigane/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.sashigane\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    cell: ['col', 'count', 'row'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(58);
  const names = { 'zh-CN': '曲尺折域', 'zh-TW': '曲尺折域', ja: 'さしがね（曲尺）', en: 'Sashigane', ru: 'Сасиганэ' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'shapeRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R31-EQ 宗门纪年顾问七语键与插值对应，日文含汉字假名，繁体无简体残留', () => {
  const prefix = 'games.wendao.chronicleAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/ChronicleAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.chronicleAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    total: ['n'],
    recent: ['days', 'n'],
    compare: ['date', 'delta', 'today', 'yesterday'],
    latest: ['date', 'group'],
    undated: ['n'],
    progress: ['n'],
  };
  const expected = Object.keys(readLocale('zh-CN').data.translation).filter(
    (key) => key.startsWith(prefix),
  );
  expect(expected).toHaveLength(28);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[门纪顾问录剑历练灵级达胜师阵开仅计]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[门纪顾与问记无条跃当变录时仅类总数营阵传历练游论剑万阁开夺获统计划对请览顶让进胜将灵级并筑]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Geradeweg localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.geradeweg.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/geradeweg/index.jsx',
    'pages/Games/geradeweg/GeradewegGame.jsx',
    'pages/Games/geradeweg/Board.jsx',
    'pages/Games/geradeweg/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.geradeweg\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clueAt: ['col', 'row', 'value'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(67);
  const names = { 'zh-CN': '直弯等距', 'zh-TW': '直彎等距', ja: '直線と曲がり角', en: 'Geradeweg' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    if (lang === 'ja') {
      const rules = translation[prefix + 'cornerRule'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Dosun-Fuwari localizes gravity, walls, controls and receipts in all seven languages', () => {
  const prefix = 'games.dosunfuwari.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/dosunfuwari/index.jsx',
    'pages/Games/dosunfuwari/DosunfuwariGame.jsx',
    'pages/Games/dosunfuwari/Board.jsx',
    'pages/Games/dosunfuwari/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.dosunfuwari\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(58);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('沉浮气球');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('沉浮氣球');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ドッスンフワリ');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Dosun-Fuwari');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'id', 'row', 'state'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条双离触划气铁墙宫]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Hotaru Beam localizes lamp directions and turns, controls and receipts in all seven languages', () => {
  const prefix = 'games.hotaru.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/hotaru/index.jsx',
    'pages/Games/hotaru/HotaruGame.jsx',
    'pages/Games/hotaru/Board.jsx',
    'pages/Games/hotaru/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.hotaru\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(79);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('萤火连束');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('螢火連束');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ホタルビーム');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Hotaru Beam');
  const variables = {
    board: ['size', 'size'],
    lampAt: ['col', 'dir', 'row', 'state', 'turns'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从萤灯发张图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条双离触划萤灯发张误网虚叠无须仅终]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Tilepaint localizes tiles, row and column counts, controls and receipts in all seven languages', () => {
  const prefix = 'games.tilepaint.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/tilepaint/index.jsx',
    'pages/Games/tilepaint/TilepaintGame.jsx',
    'pages/Games/tilepaint/Board.jsx',
    'pages/Games/tilepaint/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.tilepaint\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(58);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('块漆涂格');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('塊漆塗格');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('タイルペイント');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Tilepaint');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'colClue', 'id', 'row', 'rowClue', 'state'],
    count: ['black', 'clue'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条双离触划气铁墙宫块涂围笔]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Tasquare localizes area sums, square and connectivity violations, controls and receipts in all seven languages', () => {
  const prefix = 'games.tasquare.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/tasquare/index.jsx',
    'pages/Games/tasquare/TasquareGame.jsx',
    'pages/Games/tasquare/Board.jsx',
    'pages/Games/tasquare/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.tasquare\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(59);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('田格方黑');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('田格方黑');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('タスクエア');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Tasquare');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row', 'state'],
    clue: ['clue', 'sum'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条双离触划气铁墙宫涂块积单独让与]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R32-ET 剑意辨势七语覆盖五行、逐轮反馈和结算，保留原游戏区块', () => {
  const prefix = 'games.wendao.swordStance.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/doufa/SwordStanceCard.jsx'),
    'utf8',
  );
  const expected = [
    ...new Set(
      [...source.matchAll(/'games\.wendao\.swordStance\.[\w.]+'/g)].map(
        ([literal]) => literal.slice(1, -1),
      ),
    ),
  ];
  expect(expected).toHaveLength(25);
  const cn = readLocale('zh-CN').data.translation;
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(keys.toSorted(), lang).toEqual(expected.toSorted());
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toBeTruthy();
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[剑势轮点为选动进谱敌侧还试请后计对认余过]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R32-EU 灵符收集与研习顾问七语键、字形与插值保持一致且不动受保护的 63 键', () => {
  const prefix = 'games.wendao.talismanCodexAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/world/TalismanCodexAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.talismanCodexAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    chapter: ['chapter', 'n'],
    next: ['n', 'total'],
    priority: ['node', 'relic'],
    study: ['next', 'rank', 'relic'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(12);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const id = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(/[灵顾问鉴图录获练炼齐级阶习优议]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[灵与习顾问暂宝记录齐标还优关时获炼阶议从条级确来图鉴数仅为过]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('Look-Air localizes square and sight rules, neighborhood counts, controls and receipts in all seven languages', () => {
  const prefix = 'games.lookair.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/lookair/index.jsx',
    'pages/Games/lookair/LookairGame.jsx',
    'pages/Games/lookair/Board.jsx',
    'pages/Games/lookair/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.lookair\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(61);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('望空方阵');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('望空方陣');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('ルックエア');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Look-Air');
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'count', 'row', 'state'],
    count: ['black', 'clue'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条双离触划气铁墙宫块涂围笔]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R32-EV 经脉共鸣与冲关顾问七语键、插值与字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.meridianResonanceAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/MeridianResonanceAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.meridianResonanceAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(10);
  const variables = {
    summary: ['active', 'grand', 'total'],
    gap: ['gap', 'goal', 'level'],
    contribution: ['active', 'needed'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[经脉鸣与冲关顾问启组优内数补齐标贡献撑满细请顺仅检验会动]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R32-EW 灵兽巡游顾问七语键、插值与字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.beastPatrolAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/BeastPatrolAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.beastPatrolAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const variables = {
    slots: ['max', 'used'],
    daily: ['n'],
    claimableCount: ['n'],
    remaining: ['time'],
    bonus: ['n'],
    reward: ['essence', 'herb', 'ore', 'stone'],
    dispatch: ['beast', 'site'],
    duration: ['time'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(30);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const id = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[灵与为这还进过暂宝记顾问游简体时数个发从开现]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('Kuroshiro localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.kuroshiro.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kuroshiro/index.jsx',
    'pages/Games/kuroshiro/KuroshiroGame.jsx',
    'pages/Games/kuroshiro/Board.jsx',
    'pages/Games/kuroshiro/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.kuroshiro\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clueAt: ['col', 'row', 'value'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(70);
  const names = { 'zh-CN': '黑白拐角', 'zh-TW': '黑白拐角', ja: '黒白の曲がり角', en: 'Kuroshiro' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    expect(translation[prefix + 'same']).toContain('0');
    expect(translation[prefix + 'different']).toContain('1');
    if (lang === 'ja') {
      const rules = translation[prefix + 'endpoints'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R32-EX 渡劫顾问七语键、插值和字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.tribulationAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/TribulationAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.tribulationAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(15);
  const variables = {
    sealed: ['name', 'next'],
    included: ['n'],
    pills: ['n'],
    stones: ['cost', 'n'],
    short: ['n'],
    margins: ['defense', 'hp'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[筹备与风险顾问数请后点补败体疗伤从开复阵个无灵还够历练气护优顺仅参会应]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Reflect Link localizes mirror directions, arm lengths and crossing rules, controls and receipts in all seven languages', () => {
  const prefix = 'games.reflectlink.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/reflectlink/index.jsx',
    'pages/Games/reflectlink/ReflectlinkGame.jsx',
    'pages/Games/reflectlink/Board.jsx',
    'pages/Games/reflectlink/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.reflectlink\.\w+)['"]/g))
      used.add(key);
  }
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(77);
  expect(new Set(expected)).toEqual(used);
  expect(cn[prefix + 'name']).toBe('折镜闭环');
  expect(readLocale('zh-TW').data.translation[prefix + 'name']).toBe('折鏡閉環');
  expect(readLocale('ja').data.translation[prefix + 'name']).toBe('リフレクトリンク');
  expect(readLocale('en').data.translation[prefix + 'name']).toBe('Reflect Link');
  const variables = {
    board: ['size', 'size'],
    mirrorAt: ['clue', 'col', 'dir', 'row', 'state'],
    horizontal: ['col', 'row', 'state'],
    vertical: ['col', 'row', 'state'],
    range: ['cols', 'rows'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    expect(translation[prefix + 'clues'], lang).toContain('1 + 2 + 1 = 4');
    expect(all.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(all.indexOf(expected[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (lang === 'ja') {
      const corpus = expected.map((key) => translation[key]).join('');
      expect(corpus).toMatch(/\p{Script=Han}/u);
      expect(corpus).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(value, label).not.toBe(cn[key]);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环颗弯转处长两总从图实显记联]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[号画点个颗弯转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条双离触划气铁墙宫块涂围笔]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Kuroshuto localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.kuroshuto.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kuroshuto/index.jsx',
    'pages/Games/kuroshuto/KuroshutoGame.jsx',
    'pages/Games/kuroshuto/Board.jsx',
    'pages/Games/kuroshuto/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.kuroshuto\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clue: ['clue', 'hits'],
    cell: ['col', 'row', 'state'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(60);
  const names = { 'zh-CN': '黑跳定格', 'zh-TW': '黑跳定格', ja: '黒シュート', en: 'Kuroshuto' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    const jumps = translation[prefix + 'jumps'];
    for (const marker of ['d', '1', '0', '2']) expect(jumps, lang).toContain(marker);
    if (lang === 'ja') {
      const rules = translation[prefix + 'jumpThrough'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-EZ 套装收集与激活顾问七语键、插值和字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.gearSetCodexAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/GearSetCodexAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.gearSetCodexAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(12);
  const variables = {
    priority: ['name', 'pieces'],
    equip: ['n', 'slots'],
    collect: ['n', 'slots'],
    complete: ['name'],
    summary: ['n'],
    progress: ['collected', 'total', 'worn'],
    active: ['pieces'],
    gap: ['n', 'pieces'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    for (const key of labels) {
      const label = lang + ' · ' + key;
      expect(keys.indexOf(key), label).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[装与顾问录两优齐还个从换选总计叠动仅暂资补会参阶]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R34-GG 道牒顾问七语覆盖全部展示与建议，保留受保护的游戏键', () => {
  const prefix = 'games.wendao.daoCardAdvisor.';
  const panel = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/DaoCardAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(panel.match(/games\.wendao\.daoCardAdvisor\.\w+/g));
  const source = readLocale('zh-CN').data.translation;
  const expected = Object.keys(source).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(21);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const value = translation[key];
      const label = lang + ' · ' + key;
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(source[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toMatch(/^$|[{}]/u);
      expect(text, label).not.toMatch(
        /仙盟|贡献|貢獻|貢献|alliance|contribution|союз|вклад|liên minh|đóng góp/iu,
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).toMatch(/\p{Script=Han}/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[顾问项开计层数与装战灵兽图鉴称号议补齐还从锁选个让显试两标记点体条暂时评]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}ぁ-んァ-ヶ]/u);
      }
    }
  }
});

test('R33-FC 道号解锁与佩戴顾问七语键、插值和字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.daoTitleAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/DaoTitleAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.daoTitleAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = { codex: ['name'], suggest: ['name'], remaining: ['n'] };
  const expected = Object.keys(readLocale('zh-CN').data.translation).filter(
    (key) => key.startsWith(prefix),
  );
  expect(expected).toHaveLength(12);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const id = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(/[锁与顾问图鉴顺还录仅统计议额]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[号锁与顾问当图鉴称记录仅统计实条项议顺额从还暂无确验]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('R33-FD 宗门收支顾问七语、插值及字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.sectEconomyAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectEconomyAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.sectEconomyAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const expected = Object.keys(readLocale('zh-CN').data.translation).filter(
    (key) => key.startsWith(prefix),
  );
  expect(expected).toHaveLength(28);
  expect(used).toEqual(new Set(expected));
  const variables = { scope: ['hours'], defer: ['item'], reserve: ['used'] };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[门顾问灵阵计级额预时净卖]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[门与余顾问数请后时灵产当锁级项计现减预结额净总阵护筑暂无费储备卖买实见仅记录从这据动还库对检伤闲帮为并将开]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Herugolf localizes every stroke, control and receipt in all seven languages', () => {
  const prefix = 'games.herugolf.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/herugolf/index.jsx',
    'pages/Games/herugolf/HerugolfGame.jsx',
    'pages/Games/herugolf/Board.jsx',
    'pages/Games/herugolf/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.herugolf\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    ball: ['value'],
    landing: ['step'],
    next: ['distance'],
    cell: ['col', 'row', 'state'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(62);
  const names = { 'zh-CN': '折洞推杆', 'zh-TW': '折洞推桿', ja: 'ヘルゴルフ', en: 'Herugolf' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    const jumps = translation[prefix + 'jumps'];
    for (const marker of ['k', 'k−1', 'k−2', '1']) expect(jumps, lang).toContain(marker);
    const rules = translation[prefix + 'jumpThrough'];
    const terrain = {
      'zh-CN': ['空地', '水池', '球洞', '起点'],
      'zh-TW': ['空地', '水池', '球洞', '起點'],
      ja: ['空きマス', '池', '穴', '出発点'],
      en: ['empty ground', 'water', 'hole', 'starting cell'],
      fr: ['cases vides', 'étangs', 'trou', 'départ'],
      ru: ['пустыми', 'водой', 'лунки', 'стартовые'],
      vi: ['ô trống', 'nước', 'lỗ', 'xuất phát'],
    };
    for (const word of terrain[lang]) expect(rules, lang).toContain(word);
    if (lang === 'ja') {
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Double Choco localizes its board, rules and controls in all seven locales', () => {
  const prefix = 'games.dbchoco.';
  const files = [
    'constants/game.constants.js',
    'pages/Games/dbchoco/index.jsx',
    'pages/Games/dbchoco/DbchocoGame.jsx',
    'pages/Games/dbchoco/Board.jsx',
    'pages/Games/dbchoco/request.js',
  ];
  const used = new Set();
  for (const file of files) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.dbchoco\.\w+)['"]/g)) used.add(key);
  }
  const expected = [...used].sort();
  expect(expected.length).toBeGreaterThan(10);
  for (const lang of LOCALES) {
    const translation = readLocale(lang).data.translation;
    expect(Object.keys(translation).filter((key) => key.startsWith(prefix)).sort()).toEqual(expected);
    const keys = Object.keys(translation);
    expect(keys.indexOf(expected[0])).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation)).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const value = translation[key];
      expect(value.trim().length, lang + ' · ' + key).toBeGreaterThan(0);
      const slots = key === prefix + 'cell' ? ['{{col}}', '{{row}}'] : key === prefix + 'recover' ? ['{{id}}'] : [];
      expect((value.match(/{{\w+}}/g) || []).sort()).toEqual(slots);
      if (lang === 'zh-TW') expect(value).not.toMatch(/[简体游戏则画墙区连转数键盘边颜储页]/);
    }
    if (lang === 'ja') {
      expect(translation[prefix + 'name']).toMatch(/\p{Script=Han}/u);
      expect(translation[prefix + 'name']).toMatch(/[ぁ-んァ-ヶ]/u);
    }
  }
});

test('R33-FI 层情顾问七语键在受保护的 63 键后，插值次数和字形符合目标语言', () => {
  const prefix = 'games.wendao.towerIntelAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/TowerIntelAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.towerIntelAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(18);
  const variables = {
    first: ['floor'],
    gap: ['dmg', 'floor', 'hp'],
    scale: ['dmg', 'hp'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[层与关准备顾问报暂时断词缀敌伤较变涨险个标灵续应对顺领术阵转后进战冲侧击开阔给闪换远环张过绕齐额护双发缩边墙间压]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('R33-FJ 秘境历史复盘顾问七语键、插值和字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.riftHistoryAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/doufa/RiftHistoryAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.riftHistoryAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(13);
  const variables = {
    outcomes: ['retreats', 'stopped', 'total', 'won'],
    stop: ['floor', 'n'],
    trend: ['previous', 'recent'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[历顾问复盘战报间数单达关暂对与职业羁绊时还总计后两组这记于]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FL 榜单冲刺顾问七语键、插值与字形一致，追加在受保护的 63 键之后', () => {
  const prefix = 'games.wendao.rankingsAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/RankingsAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.rankingsAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(42);
  const numeric = new Set([
    'rank', 'allianceRank', 'previous', 'places', 'realm', 'layer', 'steps',
    'score', 'bestFloor', 'weekFloor', 'floors', 'tribulation', 'earned',
    'rating', 'tier', 'level', 'members',
  ]);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        numeric.has(key.slice(prefix.length)) ? ['n'] : [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[单冲与顾问数据请较暂无记录还标后确级层阶评历这过现个结时进优稳绩韵论剑员阵选实对战连败体内准仅档类达]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FA 丹方收集与炼制顾问七语键、插值与字形一致且位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.alchemyCodexAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/cave/AlchemyCodexAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.alchemyCodexAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(15);
  expect(used).toEqual(new Set(expected));
  const variables = {
    next: ['gap', 'level', 'n'],
    craftableCount: ['n'],
    shortageItem: ['material', 'n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(/[炼顾暂态张级锁现仅据动档]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(/[炼顾暂态张级锁现仅据动档]/u);
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('Kuroshuto localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.kuroshuto.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kuroshuto/index.jsx',
    'pages/Games/kuroshuto/KuroshutoGame.jsx',
    'pages/Games/kuroshuto/Board.jsx',
    'pages/Games/kuroshuto/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.kuroshuto\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clue: ['clue', 'hits'],
    cell: ['col', 'row', 'state'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(60);
  const names = { 'zh-CN': '黑跳定格', 'zh-TW': '黑跳定格', ja: '黒シュート', en: 'Kuroshuto' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    const jumps = translation[prefix + 'jumps'];
    for (const marker of ['d', '1', '0', '2']) expect(jumps, lang).toContain(marker);
    if (lang === 'ja') {
      const rules = translation[prefix + 'jumpThrough'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Kuroshuto localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.kuroshuto.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kuroshuto/index.jsx',
    'pages/Games/kuroshuto/KuroshutoGame.jsx',
    'pages/Games/kuroshuto/Board.jsx',
    'pages/Games/kuroshuto/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.kuroshuto\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clue: ['clue', 'hits'],
    cell: ['col', 'row', 'state'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(60);
  const names = { 'zh-CN': '黑跳定格', 'zh-TW': '黑跳定格', ja: '黒シュート', en: 'Kuroshuto' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    const jumps = translation[prefix + 'jumps'];
    for (const marker of ['d', '1', '0', '2']) expect(jumps, lang).toContain(marker);
    if (lang === 'ja') {
      const rules = translation[prefix + 'jumpThrough'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Kuroshuto localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.kuroshuto.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/kuroshuto/index.jsx',
    'pages/Games/kuroshuto/KuroshutoGame.jsx',
    'pages/Games/kuroshuto/Board.jsx',
    'pages/Games/kuroshuto/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.kuroshuto\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clue: ['clue', 'hits'],
    cell: ['col', 'row', 'state'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(60);
  const names = { 'zh-CN': '黑跳定格', 'zh-TW': '黑跳定格', ja: '黒シュート', en: 'Kuroshuto' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    const jumps = translation[prefix + 'jumps'];
    for (const marker of ['d', '1', '0', '2']) expect(jumps, lang).toContain(marker);
    if (lang === 'ja') {
      const rules = translation[prefix + 'jumpThrough'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FH 法宝对比顾问七语键与组件一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.artifactCompareAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/journey/ArtifactCompareAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(source.match(/games\.wendao\.artifactCompareAdvisor\.\w+/g));
  expect(used.size).toBe(14);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key].trim();
      expect(value.length, label).toBeGreaterThan(0);
      expect(value, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(value, label).toMatch(/\p{Script=Han}/u);
        expect(value, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(value, label).not.toMatch(/[顾问换变议损净灵纹暂备]/u);
      } else if (lang === 'zh-TW') {
        expect(value, label).toMatch(/\p{Script=Han}/u);
        expect(value, label).not.toMatch(/[宝对与换装顾问属变词条净无鸣议损优仅强后数计灵纹备据暂]/u);
      } else if (lang !== 'zh-CN') {
        expect(value, label).not.toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
    }
  }
});

test('RoadAdvisor has complete seven-language translations after the protected game keys', () => {
  const locales = Object.fromEntries(
    LOCALES.map((lang) => [lang, readLocale(lang).data.translation]),
  );
  const expected = Object.keys(locales['zh-CN']).filter((key) =>
    key.startsWith(ROAD_ADVISOR_PREFIX),
  );
  expect(expected).toHaveLength(12);
  for (const lang of LOCALES) {
    const all = Object.keys(locales[lang]);
    const keys = all.filter((key) => key.startsWith(ROAD_ADVISOR_PREFIX));
    expect(keys, lang).toEqual(expected);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of expected) {
      const context = `${lang} · ${key}`;
      const value = locales[lang][key];
      expect(typeof value, context).toBe('string');
      expect(value.trim().length, context).toBeGreaterThan(0);
      expect(interpolationVariables(value), context).toEqual(
        interpolationVariables(locales['zh-CN'][key]),
      );
      const text = value.replace(INTERPOLATION_RE, '');
      expect(text, context).not.toMatch(/[{}]/);
      if (lang === 'ja') {
        expect(text, context).toMatch(
          /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, context).not.toMatch(
          /[个为产关单层应时数无来满灵约纳线经结维观议试辉达还钟长门闭问顾锁级节领档进点开顺荐资请与]/,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, context).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
  expect(locales.ja[`${ROAD_ADVISOR_PREFIX}title`]).toMatch(/\p{Script=Han}/u);
  expect(locales.ja[`${ROAD_ADVISOR_PREFIX}title`]).toMatch(
    /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  );
});

test('R33-FR 伤害构成诊断七语键、字形与插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.damageBreakdownAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/doufa/DamageBreakdownAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.damageBreakdownAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(14);
  const variables = {
    leader: ['pct', 'source'],
    tie: ['amount', 'sources'],
    weak: ['pct', 'source'],
    overkill: ['amount'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[伤构与诊断记录冲暂场让宝击标为占总并点种疗计达显灵术却时围内续顾满实费对残轻个败够]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FT 新手顾问七语键、插值与字形一致，追加在受保护的 63 键之后', () => {
  const prefix = 'games.wendao.newbieTrackAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/NewbieTrackAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.newbieTrackAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(11);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        key === prefix + 'next' ? ['name'] : [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[与点关门领个标当过骤时开辟况暂确认数仅参计课奖励禄进资讯荐顾问]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FY 日程效率与收益归因顾问七语键、插值和字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.agendaReportAdvisor.';
  const panel = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/AgendaReportAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      panel.matchAll(/\bt\(\s*['"](games\.wendao\.agendaReportAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(14);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const timed = ['trip', 'capped', 'room', 'together'].includes(key.slice(prefix.length));
      expect(interpolationVariables(value), label).toEqual(timed ? ['time'] : []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[与归顾问计时项门产历统种标暂较达议结领战报还积满尽内间这为没长闭关调数仅显确会]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FU 周报顾问七语键位于受保护的 63 键之后，插值与字形一致', () => {
  const prefix = 'games.wendao.weeklyDigestAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/WeeklyDigestAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.weeklyDigestAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(26);
  const variables = {
    tower: ['best', 'floor'],
    roadTier: ['n', 'tier'],
    alliance: ['attacks', 'damage'],
    behind: ['n'],
    complete: ['done', 'label', 'total'],
    remaining: ['done', 'label', 'n', 'total'],
    climb: ['best'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[周报复盘与规顾问层历录个伤讨还术过动达数满项计图鉴进档优开参战条锁后标仅会写执资读]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FV 修行纪要顾问七语在受保护的 63 键之后，键、插值和字形一致', () => {
  const prefix = 'games.wendao.journeyMemoirAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/JourneyMemoirAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.journeyMemoirAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(19);
  const variables = {
    progress: ['done', 'percent', 'total'],
    single: ['name'],
    span: ['first', 'last', 'n'],
    density: ['done', 'percent', 'span'],
    gaps: ['n'],
    ahead: ['n'],
    next: ['name'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[纪与盘点顾问达写这从内后续个标齐复制传仅顺时记载暂资无将宝炼蜕让获练图鉴录种灵兽游历风门级赢场论开启连胜渊]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FX 深渊顾问七语键、插值与字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.abyssAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/doufa/AbyssAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.abyssAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    accumulated: ['cleared', 'floors'],
    bossReward: ['text'],
    camp: ['bonus', 'dmg', 'hp', 'level'],
    counterBoss: ['n'],
    counterDefense: ['n'],
    counterSpacing: ['n'],
    enemyCount: ['n'],
    floor: ['n'],
    reward: ['crystals', 'herb', 'ore', 'stone'],
    scale: ['dmg', 'hp'],
    step: ['current', 'total'],
  };
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(48);
  expect(used).toEqual(new Set(expected));
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]|games\.wendao\./u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[渊词缀与坚筹备顾问伤战术灵宝却挡护飞弹击冲远领败后计敌种类数场动开间择选过关层实发额时进复险围余暂读为门铁阵绕优补胁况归踪确认从]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('R33-FQ 灵兽羁绊顾问七语键和插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.beastSynergyAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/doufa/BeastSynergyAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.beastSynergyAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  const variables = {
    combo: ['kinds', 'n'],
    overLimit: ['kinds', 'max', 'n'],
    hatching: ['kinds'],
    slots: ['n'],
    total: ['effects'],
    gain: ['effects'],
    power: ['n'],
  };
  expect(used.size).toBe(13);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灵兽羁绊与顾问斗图鉴阶计仅预览补齐项后还个战种无资暂额现应级]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FS 战败顾问七语的归因、清单和插值齐全，追加在受保护的 63 键之后', () => {
  const prefix = 'games.wendao.defeatReviewAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/journey/DefeatReviewAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.defeatReviewAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(26);
  const counts = new Set([
    'cultivate', 'team', 'spring', 'cuiti', 'jingang', 'longhu',
    'jiuzhuan', 'vital', 'guard', 'edge', 'wear', 'upgrade',
  ]);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const name = key.slice(prefix.length);
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        counts.has(name) ? ['n'] : name === 'break' ? ['realm'] : [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[败战归与单险敌总场补开护体撑输长时现强实装备余优顺仅参复盘术层闭关随选扩灵级炼药颗还个发带获张]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FN 宗门风物顾问七语键、插值和字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.sectThemeAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectThemeAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.sectThemeAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    progress: ['owned', 'pending'],
    current: ['name'],
    pair: ['name'],
    hall: ['n'],
    stone: ['n'],
    rep: ['n'],
  };
  expect(used.size).toBe(13);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[门风题锁顾问级灵够获资录统]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[门风题锁与顾问处当换个调费议顺条还级灵声优较库别计齐随时图录仅统确认资暂无断]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FO 仙盟宝库顾问七语文案、插值与字形完整，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.allianceVaultAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/AllianceVaultAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.allianceVaultAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(18);
  const variables = {
    budget: ['balance', 'contribution', 'spend'],
    plan: ['lots'],
    quota: ['cost', 'left', 'limit'],
    ready: ['amount', 'cost', 'lots'],
    locked: ['level'],
    short: ['gap'],
    reset: ['date'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[宝库与兑换顾问周后资数过请议认复个贡献计费余优级仅动还预够间创领锁达时单为务设]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FP 师徒传承谱系七语键与面板一致，位于受保护区块之后且插值完整', () => {
  const prefix = 'games.wendao.lineageAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/LineageAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.lineageAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const cn = readLocale('zh-CN').data.translation;
  const expected = Object.keys(cn).filter((key) => key.startsWith(prefix));
  expect(expected).toHaveLength(25);
  expect(new Set(expected)).toEqual(used);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(keys, lang).toEqual(expected);
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(cn[key]),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[师传谱业顾问册离亲门满伤录]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[师传谱与业顾问数册离长亲议从选续养开脉满门额级暂时无伤战结后确认来荐记录档为过试还颈请]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FW 日常漏项顾问的七语键、插值与字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.sectDailyGapAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/SectDailyGapAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.sectDailyGapAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(19);
  const variables = {
    left: ['time'],
    risk: ['n'],
    short: ['n'],
    window: ['left', 'wait'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[务与风险顾问录记过后间换开项请断连签还领奖励仅续单从余动个数认暂计进确发这齐轮结]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FZ 契约顾问七语键、插值和字形一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.contractsAdvisor.';
  const source = fs.readFileSync(
    path.join(
      CLASSIC_ROOT,
      'src/pages/Games/wendao/duel/ContractsAdvisorPanel.jsx',
    ),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(
        /\bt\(\s*['"](games\.wendao\.contractsAdvisor\.\w+)['"]/g,
      ),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(25);
  const variables = {
    day: ['day'],
    rank: ['n'],
    scale: ['damage', 'hp'],
    tries: ['max', 'n'],
    meritRate: ['rate'],
    stoneRate: ['rate'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(new Set(labels), lang).toEqual(used);
    expect(keys.indexOf(labels[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    for (const key of labels) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationVariables(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).not.toBe('');
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[约难与顾问换单过请时废战弃还会权优级顺选类机试从两敌后领气伤灵贡献余仅败进结游历无处开数资荐关动胜为计]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FK 总图鉴顾问七语文案、字形和插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.codexOverviewAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/CodexOverviewAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.codexOverviewAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    rate: ['percent'],
    missing: ['n'],
    priority: ['category', 'name'],
    progress: ['gap', 'progress', 'target'],
    closest: ['gap', 'name'],
  };
  expect(used.size).toBe(11);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const id = key.slice(prefix.length);
      expect(interpolationMultiset(value), label).toEqual(variables[id] ?? []);
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(/[总图鉴统筹顾问录进还优补标项数]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[总图鉴统筹顾问录项优补进还荐标时较达暂数仅计实条无]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('Fillmat localizes rectangle rules, controls and receipts in all seven languages', () => {
  const prefix = 'games.fillmat.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/fillmat/index.jsx',
    'pages/Games/fillmat/FillmatGame.jsx',
    'pages/Games/fillmat/Board.jsx',
    'pages/Games/fillmat/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.fillmat\.\w+)['"]/g))
      used.add(key);
  }
  const expected = [...used].sort();
  expect(expected).toHaveLength(57);
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row', 'state'],
    clue: ['clue'],
    digit: ['digit'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const names = {
    'zh-CN': '矩形填数',
    'zh-TW': '矩形填數',
    ja: 'フィルマット',
    en: 'Fillmat',
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    for (const shape of ['1×4', '4×1', '2×2'])
      expect(translation[prefix + 'shapes'], lang).toContain(shape);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[预实邻红标难盘续选连边储奖额币规则这过认请题键进简头复开闭]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(/[数积实满块个转处长两总从图显记续联换对邻红标难盘线侧选关连边页储奖额币规则这过认请题码键横进简头复开闭区读预设余级门条弃确载继试发游戏账让与仅间]/u);
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R33-FF 阴阳斜翻七语覆盖规则、格位、昨日战报及实收，保留游戏区块', () => {
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/YinYangFlipCard.jsx'),
    'utf8',
  );
  const keys = new Set(
    [...source.matchAll(/\bt\(\s*'([^']+)'/g)].map((match) => match[1]),
  );
  expect(keys).toContain('阴阳斜翻');
  expect(keys).toContain('第 {{row}} 行第 {{col}} 列，{{state}}');
  expect(keys).toContain('全盘归阳！{{steps}} 步完成，修为 +{{exp}}');
  const shared = new Set([
    '撤销',
    '重置棋盘',
    '刷新',
    '登录已过期，请重新登录',
    '第 {{row}} 行第 {{col}} 列，{{state}}',
  ]);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const end = all.indexOf(GAME_END_KEY);
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(value, label).toBeTruthy();
      expect(interpolationMultiset(value), label).toEqual(
        interpolationMultiset(key),
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toBeTruthy();
      expect(text, label).not.toMatch(/[{}]/u);
      if (shared.has(key)) continue;
      expect(all.indexOf(key), label).toBeGreaterThan(end);
      if (lang === 'zh-CN') expect(value, label).toBe(key);
      else if (lang === 'zh-TW')
        expect(text, label).not.toMatch(/[阴阳选领奖盘计归点为请]/u);
      else if (lang === 'ja') expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
      else expect(text, label).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('Pentominous covers every control, rule and board announcement in seven languages', () => {
  const prefix = 'games.pentominous.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/pentominous/index.jsx',
    'pages/Games/pentominous/PentominousGame.jsx',
    'pages/Games/pentominous/Board.jsx',
    'pages/Games/pentominous/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.pentominous\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    area: ['size'],
    cell: ['col', 'row'],
    clue: ['letter'],
    progress: ['complete', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(60);
  const names = { 'zh-CN': '五格骨牌', 'zh-TW': '五格骨牌', ja: 'ペントミノス', en: 'Pentominous' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    expect(translation[prefix + 'regions'], lang).toContain('5');
    expect(translation[prefix + 'letters'], lang).toContain('12');
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间墙]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Regional Yajilin localizes the board, notes and recovery in seven languages', () => {
  const prefix = 'games.regionalyajilin.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/regionalyajilin/index.jsx',
    'pages/Games/regionalyajilin/RegionalyajilinGame.jsx',
    'pages/Games/regionalyajilin/Board.jsx',
    'pages/Games/regionalyajilin/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(
      /\bt\(\s*['"](games\.regionalyajilin\.\w+)['"]/g,
    ))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clueAt: ['col', 'region', 'row', 'value'],
    count: ['count'],
    horizontal: ['label'],
    progress: ['satisfied', 'total'],
    range: ['cols', 'rows'],
    recover: ['id'],
    vertical: ['label'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(76);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(
      keys.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja')
        expect(text, label).toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      else if (lang === 'zh-TW')
        expect(text, label).not.toMatch(/[画点转长图实显记续换对邻标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设级门条涂应坏谜弃确载继满网张试发游戏账圆异让与仅间]/u);
      else if (lang !== 'zh-CN')
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('R33-FG 玉简归序七语键和插值齐全，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.jadeSort.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/JadeSortCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.jadeSort\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(19);
  const variables = {
    steps: ['par', 'used'],
    remaining: ['n'],
    swap: ['left', 'right'],
    won: ['day', 'exp', 'steps'],
    total: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toBeTruthy();
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[简归为轻点头换邻数从还当顺对够请销来确获计余间过结认经复实发达总]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R34-GB 玉盘归位七语键和插值齐全，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.qiSlide.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/world/QiSlideCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.qiSlide\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(20);
  const variables = {
    steps: ['par', 'used'],
    shortest: ['n'],
    tile: ['index', 'n'],
    won: ['day', 'exp', 'steps'],
    total: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toBeTruthy();
      expect(text, label).not.toMatch(/[{}]|games\.wendao\./u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[盘归为邻数将块键动参复设请销来确获计余间过结认经实发达总]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Killer Sudoku localizes the grid, cage constraints and receipts in all seven languages', () => {
  const prefix = 'games.killer.';
  const used = new Set();
  const files = [
    'constants/game.constants.js',
    'pages/Games/killer/index.jsx',
    'pages/Games/killer/KillerGame.jsx',
    'pages/Games/killer/Board.jsx',
    'pages/Games/killer/request.js',
  ];
  for (const file of files) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.killer\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    cell: ['cage', 'col', 'length', 'row', 'state', 'sum', 'target'],
    given: ['digit'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
    sum: ['sum', 'target'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(57);
  const names = {
    'zh-CN': '杀手数独',
    'zh-TW': '殺手數獨',
    ja: 'キラー数独',
    en: 'Killer Sudoku',
    fr: 'Sudoku Killer',
    ru: 'Судоку-киллер',
    vi: 'Sudoku sát thủ',
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(translation[prefix + 'name']).toBe(names[lang]);
    for (const marker of ['1', '2', '3'])
      expect(translation[prefix + 'example'], lang).toContain(marker);
    for (const marker of ['4×4', '10', '6×6', '21'])
      expect(translation[prefix + 'tip'], lang).toContain(marker);
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        if (['name', 'sudoku', 'cages', 'description', 'tip'].includes(key.slice(prefix.length))) {
          expect(text, label).toMatch(/\p{Script=Han}/u);
          expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        }
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[杀独笼虚线内数总标选难盘键题进复开闭区规则这过认请码储奖额币游戏载继网试发账与仅间头输个单余长组侧对块读显页关弃确]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Sandwich Sudoku localizes every clue, input and receipt after the protected block', () => {
  const prefix = 'games.sandwich.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/sandwich/index.jsx',
    'pages/Games/sandwich/SandwichGame.jsx',
    'pages/Games/sandwich/Board.jsx',
    'pages/Games/sandwich/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.sandwich\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    cell: ['col', 'row', 'state'],
    column: ['index', 'sum'],
    given: ['digit'],
    notes: ['digits'],
    progress: ['filled', 'total'],
    recover: ['id'],
    row: ['index', 'sum'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(61);
  const names = {
    'zh-CN': '三明治数独',
    'zh-TW': '三明治數獨',
    en: 'Sandwich Sudoku',
    ja: 'サンドイッチ数独',
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    for (const marker of ['0', '1', 'N', '–'])
      expect(translation[prefix + 'edges'], lang).toContain(marker);
    expect(translation[prefix + 'example'], lang).toContain('3 + 2 = 5');
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间独笔键输栏]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Anti-Knight Sudoku localizes every board size, control, error and receipt', () => {
  const prefix = 'games.antiknight.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/antiknight/index.jsx',
    'pages/Games/antiknight/AntiknightGame.jsx',
    'pages/Games/antiknight/Board.jsx',
    'pages/Games/antiknight/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.antiknight\.\w+)['"]/g))
      used.add(key);
  }
  const expected = [...used].sort();
  expect(expected).toHaveLength(62);
  const variables = {
    board: ['size', 'size'],
    candidates: ['values'],
    cell: ['col', 'row', 'state'],
    clue: ['value'],
    digit: ['value'],
    progress: ['filled', 'total'],
    recover: ['id'],
    selectBox: ['number'],
  };
  const names = {
    'zh-CN': '骑士禁数独',
    'zh-TW': '騎士禁數獨',
    en: 'Anti-Knight Sudoku',
    ja: 'アンチナイト数独',
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    for (const size of ['5×5', '6×6', '2×3', '9×9', '3×3'])
      expect(translation[prefix + 'boxes'], lang).toContain(size);
    for (const step of ['1', '2'])
      expect(translation[prefix + 'knight'], lang).toContain(step);
    if (lang === 'ja') {
      for (const suffix of ['name', 'rules', 'boxes', 'knight']) {
        expect(translation[prefix + suffix]).toMatch(/\p{Script=Han}/u);
        expect(translation[prefix + suffix]).toMatch(/[ぁ-んァ-ヶ]/u);
      }
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(/[骑红绿标达难盘线侧续选关联页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记涂黑应损坏]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[骑独宫复转点个处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间笔挡动删]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Fourwinds localizes ray geometry, controls and receipts in all seven languages', () => {
  const prefix = 'games.fourwinds.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/fourwinds/index.jsx',
    'pages/Games/fourwinds/FourwindsGame.jsx',
    'pages/Games/fourwinds/Board.jsx',
    'pages/Games/fourwinds/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.fourwinds\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clue: ['clue', 'hits'],
    cell: ['col', 'row', 'state'],
    linked: ['col', 'row'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(54);
  const names = { 'zh-CN': '四风引路', 'zh-TW': '四風引路', ja: '四方の風', en: 'Four Winds' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    expect(translation[prefix + 'rays'], lang).toContain('0');
    const example = translation[prefix + 'example'];
    for (const marker of ['1', '2', '3']) expect(example, lang).toContain(marker);
    if (lang === 'ja') {
      const rules = translation[prefix + 'cover'];
      expect(rules).toMatch(/\p{Script=Han}/u);
      expect(rules).toMatch(/[ぁ-んァ-ヶ]/u);
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间风叠当东见缩]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Renban Sudoku localizes every group, box and control in all seven languages', () => {
  const prefix = 'games.renban.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/renban/index.jsx',
    'pages/Games/renban/RenbanGame.jsx',
    'pages/Games/renban/Board.jsx',
    'pages/Games/renban/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.renban\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    given: ['digit'],
    entered: ['digit'],
    group: ['count', 'id'],
    cell: ['box', 'col', 'row', 'state'],
    progress: ['filled', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(57);
  const names = { 'zh-CN': '连号组数独', 'zh-TW': '連號組數獨', ja: '連番ナンプレ', en: 'Renban Sudoku' };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    if (names[lang]) expect(translation[prefix + 'name']).toBe(names[lang]);
    expect(translation[prefix + 'units'], lang).toContain('N×N');
    expect(translation[prefix + 'example'], lang).toMatch(/3.*1.*2.*1.*2.*3/);
    if (lang === 'ja') {
      for (const field of ['name', 'groups', 'units', 'tip']) {
        expect(translation[prefix + field]).toMatch(/\p{Script=Han}/u);
        expect(translation[prefix + field]).toMatch(/[ぁ-んァ-ヶ]/u);
      }
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[组独虚围体内顺后须输宫变弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('Lighthouses localizes every clue, control and receipt in all seven languages', () => {
  const prefix = 'games.lighthouses.';
  const used = new Set();
  for (const file of [
    'constants/game.constants.js',
    'pages/Games/lighthouses/index.jsx',
    'pages/Games/lighthouses/LighthousesGame.jsx',
    'pages/Games/lighthouses/Board.jsx',
    'pages/Games/lighthouses/request.js',
  ]) {
    const code = fs.readFileSync(path.join(CLASSIC_ROOT, 'src', file), 'utf8');
    for (const [, key] of code.matchAll(/\bt\(\s*['"](games\.lighthouses\.\w+)['"]/g))
      used.add(key);
  }
  const variables = {
    board: ['size', 'size'],
    clue: ['clue', 'hits'],
    cell: ['col', 'row', 'state'],
    progress: ['satisfied', 'total'],
    recover: ['id'],
  };
  const expected = [...used].sort();
  expect(expected).toHaveLength(60);
  const names = {
    'zh-CN': '灯塔照船',
    'zh-TW': '燈塔照船',
    ja: '灯台と船',
    en: 'Lighthouses',
    fr: 'Phares',
    ru: 'Маяки',
    vi: 'Hải đăng',
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const keys = Object.keys(translation);
    expect(keys.filter((key) => key.startsWith(prefix)), lang).toEqual(expected);
    expect(keys.indexOf(expected[0]), lang).toBeGreaterThan(keys.indexOf(GAME_END_KEY));
    expect(gameKeysFrom(translation), lang).toHaveLength(EXPECTED_GAME_KEY_COUNT);
    expect(translation[prefix + 'name']).toBe(names[lang]);
    expect(translation[prefix + 'zero'], lang).toContain('0');
    expect(translation[prefix + 'through'], lang).toContain('2');
    if (lang === 'ja') {
      for (const rule of ['sight', 'through', 'isolation', 'zero', 'tip']) {
        const value = translation[prefix + rule];
        expect(value).toMatch(/\p{Script=Han}/u);
        expect(value).toMatch(/[ぁ-んァ-ヶ]/u);
      }
    }
    for (const key of expected) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/);
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
        expect(text, label).not.toMatch(
          /[邻红绿标达难盘线侧续选关连边页储奖额币规则这过认请题码键进简头复开闭环处长两总从图实显记联涂黑应损坏]/u,
        );
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[灯围当视挡际动弯号画点个转处长两总从断图实显记续联换对邻红绿标达难盘线侧选关连边页储奖额币规则这过认请题数码键横进简头复开闭环区签读预览设余级门条涂应损坏谜弃确载继满网张试发游戏账圆异让与仅间]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R34-GE 图鉴补全顾问七语键与插值齐全，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.codexHubAdvisor.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/CodexHubAdvisorPanel.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.codexHubAdvisor\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    progress: ['collected', 'percent', 'total'],
    next: ['n', 'name'],
    ready: ['n', 'name'],
    nearest: ['gap', 'name', 'progress', 'target'],
    gap: ['n', 'name'],
  };
  expect(used.size).toBe(12);
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    expect(gameKeysFrom(translation), lang).toHaveLength(
      EXPECTED_GAME_KEY_COUNT,
    );
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text.length, label).toBeGreaterThan(0);
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).toMatch(/[ぁ-んァ-ヶ]/u);
        expect(text, label).not.toMatch(/[图鉴补顾问馆领奖进还项]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).toMatch(/\p{Script=Han}/u);
        expect(text, label).not.toMatch(
          /[图鉴补顾问馆数据暂时无评进项级实记录领为奖励乐标还优仅参]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
        );
      }
    }
  }
});

test('R34-GC 丹秤鉴真七语覆盖卡片用词、插值和保护区边界', () => {
  const prefix = 'games.wendao.pillBalance.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/PillBalanceCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.pillBalance\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  const variables = {
    pill: ['n', 'where'],
    place: ['side'],
    probe: ['n'],
    settle: ['n'],
    history: ['n'],
    record: ['left', 'result', 'right'],
    candidates: ['list'],
    reveal: ['day', 'pick', 'target'],
    reward: ['exp', 'herb'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((key) => key.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const label = lang + ' · ' + key;
      const value = translation[key];
      expect(interpolationMultiset(value), label).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, label).toBeTruthy();
      expect(text, label).not.toMatch(/[{}]/u);
      if (lang === 'ja') {
        expect(text, label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      } else if (lang === 'zh-TW') {
        expect(text, label).not.toMatch(
          /[鉴伪盘灵称两选击余为请开药数对换间过证认经录组获实号结]/u,
        );
      } else if (lang !== 'zh-CN') {
        expect(text, label).not.toMatch(/\p{Script=Han}/u);
      }
    }
  }
});

test('R34-GD 灵符数织七语键与插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.runeNonogram.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/RuneNonogramCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.runeNonogram\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(18);
  const variables = {
    cell: ['col', 'colClue', 'row', 'rowClue'],
    matched: ['clue'],
    progress: ['n'],
    won: ['day', 'exp'],
    total: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(all.indexOf(GAME_END_KEY));
    for (const key of keys) {
      const value = translation[key];
      expect(interpolationMultiset(value), key).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, key).toBeTruthy();
      expect(text, key).not.toMatch(/[{}]|games\.wendao\./u);
      if (lang === 'ja') expect(text, key).toMatch(/[ぁ-ゖァ-ヺ]/u);
      else if (lang === 'zh-TW')
        expect(text, key).not.toMatch(/[灵数织为点阵让连续线索两间过关键动换销复设请获计余结认总]/u);
      else if (lang !== 'zh-CN') expect(text, key).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('R35-GS 灵灯照殿七语键与插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.lanternHall.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/world/LanternHallCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.lanternHall\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(24);
  const variables = {
    cell: ['col', 'row', 'state'],
    wall: ['col', 'row'],
    clue: ['col', 'n', 'need', 'row'],
    progress: ['clues', 'lit', 'matched', 'total'],
    won: ['day', 'exp'],
    total: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      expect(interpolationMultiset(value), key).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, key).toBeTruthy();
      expect(text, key).not.toMatch(/[{}]|games\.wendao\./u);
      if (lang === 'ja') expect(text, key).toMatch(/[ぁ-ゖァ-ヺ]/u);
      else if (lang === 'zh-TW')
        expect(text, key).not.toMatch(
          /[灵灯数为点阵墙紧邻应这两盏处满辉键动体无发过关换销复设请获计余结认总对试]/u,
        );
      else if (lang !== 'zh-CN')
        expect(text, key).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('R36-GU 灵畦阴阳七语键与插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.lotusBalance.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/sect/LotusBalanceCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.lotusBalance\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(23);
  const variables = {
    cell: ['col', 'row', 'state'],
    fixed: ['col', 'row', 'state'],
    progress: ['n'],
    won: ['day', 'exp'],
    total: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      expect(interpolationMultiset(value), key).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, key).toBeTruthy();
      expect(text, key).not.toMatch(/[{}]|games\.wendao\./u);
      if (lang === 'ja') expect(text, key).toMatch(/[ぁ-ゖァ-ヺ]/u);
      else if (lang === 'zh-TW')
        expect(text, key).not.toMatch(
          /[灵阴阳药为点阵锁这两处满键动体无发过关换销复设请获计余结认总对试连与种号现续]/u,
        );
      else if (lang !== 'zh-CN')
        expect(text, key).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('R36-GV 玉算归元七语键与插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.runeSum.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/cave/RuneSumCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.runeSum\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(22);
  const variables = {
    cell: ['clue', 'col', 'row', 'value'],
    progress: ['filled', 'matched', 'total'],
    won: ['day', 'exp'],
    total: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      expect(interpolationMultiset(value), key).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, key).toBeTruthy();
      expect(text, key).not.toMatch(/[{}]|games\.wendao\./u);
      if (lang === 'ja') expect(text, key).toMatch(/[ぁ-ゖァ-ヺ]/u);
      else if (lang === 'zh-TW')
        expect(text, key).not.toMatch(
          /[归阵笼线围给标数为点这两绝选达复与键动后满发过关换销设请获计余结认总对试]/u,
        );
      else if (lang !== 'zh-CN')
        expect(text, key).not.toMatch(/\p{Script=Han}/u);
    }
  }
});

test('R36-GT 群峰观澜七语键与插值一致，位于受保护的 63 键之后', () => {
  const prefix = 'games.wendao.peakSight.';
  const source = fs.readFileSync(
    path.join(CLASSIC_ROOT, 'src/pages/Games/wendao/journey/PeakSightCard.jsx'),
    'utf8',
  );
  const used = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*['"](games\.wendao\.peakSight\.\w+)['"]/g),
      (match) => match[1],
    ),
  );
  expect(used.size).toBe(25);
  const variables = {
    cell: ['col', 'row', 'value'],
    top: ['i', 'n'],
    bottom: ['i', 'n'],
    left: ['i', 'n'],
    right: ['i', 'n'],
    progress: ['filled', 'matched'],
    won: ['day', 'exp'],
    total: ['n'],
  };
  for (const lang of LOCALES) {
    const { translation } = readLocale(lang).data;
    const all = Object.keys(translation);
    const keys = all.filter((k) => k.startsWith(prefix));
    expect(new Set(keys), lang).toEqual(used);
    expect(all.indexOf(keys[0]), lang).toBeGreaterThan(
      all.indexOf(GAME_END_KEY),
    );
    for (const key of keys) {
      const value = translation[key];
      expect(interpolationMultiset(value), key).toEqual(
        variables[key.slice(prefix.length)] ?? [],
      );
      const text = value.replace(INTERPOLATION_RE, '').trim();
      expect(text, key).toBeTruthy();
      expect(text, key).not.toMatch(/[{}]|games\.wendao\./u);
      if (lang === 'ja') expect(text, key).toMatch(/[ぁ-ゖァ-ヺ]/u);
      else if (lang === 'zh-TW')
        expect(text, key).not.toMatch(
          /[观澜为边侧点数挡后会键动选复带叹号线与条图对结认请试余计从见该几没设]/u,
        );
      else if (lang !== 'zh-CN')
        expect(text, key).not.toMatch(/\p{Script=Han}/u);
    }
  }
});
