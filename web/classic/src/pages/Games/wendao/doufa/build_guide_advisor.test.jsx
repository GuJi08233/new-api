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

import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import BuildGuidePanel from './BuildGuidePanel';
import BuildGuideAdvisorPanel from './BuildGuideAdvisorPanel';
import { evaluateBuildArchetypes } from './build_guide';
import { deriveBuildGuideAdvisor } from './build_guide_advisor';

let i18n;
let tree;

const gear = (slot, element, quality = 4) => ({
  id: `${slot}-${element}`,
  slot,
  element,
  quality,
  base: {},
  affixes: [],
});

const hero = (overrides = {}) => ({
  equip_summary: {
    equipped: {
      weapon_charm: gear('weapon_charm', 3),
      robe: gear('robe', 3),
      pendant: gear('pendant', 3),
      boots: gear('boots', 3),
    },
    total_mods: { haste: 8, speed: 8 },
    sets: [{ element: 3, count: 4, pieces: 4 }],
  },
  arms: { loadout: { weapons: ['sword'], skill: 'shadow_step' } },
  meridians: { chong: 2, dai: 2 },
  cards: [],
  beasts: [],
  beast_out: 0,
  ...overrides,
});

beforeAll(async () => {
  i18n = i18next.createInstance();
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    keySeparator: false,
    resources: { 'zh-CN': zhCN },
  });
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
});

function render(element, locale = i18n) {
  const page = <I18nextProvider i18n={locale}>{element}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
  return tree.root;
}

const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');
const byId = (root, id) => root.findByProps({ 'data-testid': id });
const click = (node) => act(() => node.props.onClick());

function expectFrozen(value) {
  if (!value || typeof value !== 'object') return;
  expect(Object.isFrozen(value)).toBe(true);
  for (const child of Object.values(value)) expectFrozen(child);
}

describe('R34-GJ build guide advisor', () => {
  test('returns five immutable paths with weighted shortfalls and met checks', () => {
    const input = hero();
    const report = deriveBuildGuideAdvisor(input);
    expect(report).not.toBeNull();
    expect(report.recommended).toBe('qinglian');
    expect(report.archetypes).toHaveLength(5);
    expect(report.archetypes[0].percent).toBe(100);
    expect(report.archetypes[0].gaps).toEqual([]);
    expect(report.archetypes[0].completed.length).toBeGreaterThan(0);
    const defense = report.archetypes.find((item) => item.id === 'xuanwu');
    expect(
      defense.gaps.map((gap) => [gap.id, gap.priority, gap.missing]),
    ).toEqual([
      ['vigor', 1, 40],
      ['turtle', 2, 1],
      ['water-gear', 3, 2],
    ]);
    expect(defense.shortfalls.map((gap) => gap.id)).toEqual([
      'vigor',
      'turtle',
      'water-gear',
      'ward',
      'ward-skill',
    ]);
    expectFrozen(report);
    expect(input).toEqual(hero());
    expect(Object.isFrozen(input.equip_summary.equipped.robe)).toBe(false);
  });

  test('matches the guide for bag bonuses, explicit totals and summary meridians', () => {
    const robe = Object.freeze({
      id: 9,
      element: 3,
      quality: 3,
      base: Object.freeze({ haste: 8 }),
      affixes: Object.freeze([Object.freeze({ stat: 'speed', val: 8 })]),
    });
    const snapshot = Object.freeze({
      gear_bag: Object.freeze([robe]),
      equip: Object.freeze({ robe: 9 }),
      meridian_summary: Object.freeze({ levels: Object.freeze({ chong: 2 }) }),
      meridians: Object.freeze({ chong: 0 }),
    });
    for (const input of [
      snapshot,
      { ...snapshot, equip_summary: { equipped: { robe } } },
      { ...snapshot, equip_summary: { total_mods: {} } },
      { ...snapshot, equip_summary: { total_mods: { damage: 18, focus: 7 } } },
    ]) {
      const report = deriveBuildGuideAdvisor({ hero: input });
      const expected = evaluateBuildArchetypes(input);
      expect(report.recommended).toBe(
        expected.find((row) => row.recommended).id,
      );
      for (const [index, row] of expected.entries()) {
        const path = report.archetypes[index];
        expect(path.percent).toBe(row.percent);
        expect(path.completed.map((check) => check.id)).toEqual(
          row.completed.map((check) => check.id),
        );
      }
    }
  });

  test('reads shared fields once and skips unused inventory and meridian fallbacks', () => {
    const read = mock(() => 4);
    const unused = mock(() => {
      throw new Error('unused');
    });
    const shared = Object.defineProperty(Object.create(null), 'speed', {
      get: read,
    });
    const input = hero({ meridian_summary: { levels: { dai: 2 } } });
    input.equip_summary.equipped.robe.base = shared;
    input.equip_summary.total_mods = shared;
    for (const key of ['gear_bag', 'equip', 'meridians', 'resources'])
      Object.defineProperty(input, key, { get: unused });
    const report = deriveBuildGuideAdvisor({ hero: input });
    expect(
      report.archetypes[0].gaps.find((gap) => gap.id === 'speed'),
    ).toMatchObject({
      current: 4,
      target: 8,
      missing: 4,
    });
    expect(read).toHaveBeenCalledTimes(1);
    expect(unused).not.toHaveBeenCalled();
  });

  test('only counts the active hatched beast and upgraded cards', () => {
    const input = hero({
      arms: { loadout: { skill: 'lotus_ward' } },
      meridians: { yinwei: 2 },
      cards: [{ up: true }, { up: true }, { up: true }, { up: false }],
      beasts: [
        { id: 1, kind: 'gui', hatch: 99 },
        { id: 2, kind: 'hu', stage: 2, awaken: 1, bond: 60 },
      ],
      beast_out: 2,
    });
    const path = deriveBuildGuideAdvisor(input).archetypes.find(
      (item) => item.id === 'taichu',
    );
    expect(path.recommended).toBe(true);
    expect(path.gaps).toHaveLength(1);
    expect(path.gaps[0]).toMatchObject({
      id: 'beast-cultivation',
      current: 3,
      target: 4,
      missing: 1,
    });
    const egg = deriveBuildGuideAdvisor({ ...input, beast_out: 1 });
    expect(egg.archetypes[2].gaps.map((item) => item.id)).toContain('turtle');
    expect(egg.archetypes[4].gaps.map((item) => item.id)).toEqual([
      'sacred-beast',
      'beast-awaken',
      'beast-bond',
    ]);
  });

  test('rejects malformed snapshots without reading inherited or unrelated values', () => {
    const inherited = mock(() => hero());
    const prototype = Object.defineProperty({}, 'hero', { get: inherited });
    const broken = Proxy.revocable([], {});
    broken.revoke();
    const read = mock(() => {
      throw new Error('unreadable');
    });
    for (const input of [
      null,
      {},
      { hero: null },
      Object.create(prototype),
      Object.defineProperty({}, 'hero', { get: read }),
      { cards: broken.proxy },
      { cards: [, { up: true }] },
      { cards: [Object.create({ up: true })] },
      { cards: [{ up: 'yes' }] },
      { arms: { loadout: { weapons: Array(129).fill('sword') } } },
      { meridians: { chong: NaN } },
      { meridians: { constructor: 1 } },
      { beasts: [{ id: 0, stage: 2 }] },
      { beasts: [{ id: 1, stage: 3 }] },
      { beasts: [{ id: 1, bond: 101 }] },
      { equip_summary: { sets: [{ element: 3, count: 5 }] } },
      { equip_summary: { equipped: { robe: gear('robe', 3, 5) } } },
      { equip_summary: { total_mods: { haste: 2 ** 53 } } },
      {
        gear_bag: [
          {
            id: 1,
            base: { speed: Number.MAX_SAFE_INTEGER },
            affixes: [{ stat: 'speed', val: 1 }],
          },
        ],
        equip: { robe: 1 },
      },
    ])
      expect(deriveBuildGuideAdvisor(input)).toBeNull();
    expect(inherited).not.toHaveBeenCalled();
    expect(read).toHaveBeenCalledTimes(1);
  });

  test('a broken field is read only on expansion and a new snapshot restores the report', () => {
    const read = mock(() => {
      throw new Error('unreadable');
    });
    const broken = Object.defineProperty(hero(), 'equip_summary', {
      get: read,
    });
    const root = render(<BuildGuideAdvisorPanel hero={broken} />);
    const toggle = root.findByType('button');
    const body = root.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
    expect(read).not.toHaveBeenCalled();
    click(toggle);
    expect(textOf(body)).toBe(
      i18n.t('games.wendao.buildGuideAdvisor.unavailable'),
    );
    click(toggle);
    click(toggle);
    expect(read).toHaveBeenCalledTimes(1);
    render(<BuildGuideAdvisorPanel hero={hero()} />);
    expect(body.findAllByType('article')).toHaveLength(5);
    expect(textOf(body)).toContain('再凑 2 件金系法器');
  });

  test('the sole disclosure leaves the selected guide card and navigation untouched', () => {
    const action = mock(() => {});
    const root = render(
      <BuildGuidePanel hero={hero()} onGoCave={action} onGoPractice={action} />,
    );
    const card = byId(root, 'build-guide-card-xuanwu');
    click(card);
    const before = textOf(byId(root, 'build-guide-detail-xuanwu'));
    const panel = byId(root, 'build-guide-advisor-panel');
    const toggle = panel.findByType('button');
    click(toggle);
    expect(toggle.props['aria-expanded']).toBe(true);
    const report = byId(panel, 'build-guide-advisor-report');
    expect(
      report.findAll((node) =>
        ['button', 'a', 'input', 'textarea', 'select', 'form'].includes(
          node.type,
        ),
      ),
    ).toHaveLength(0);
    expect(textOf(report)).toContain('青莲疾剑流');
    expect(textOf(report)).toContain('100%');
    click(toggle);
    expect(panel.findAllByType('article')).toHaveLength(0);
    expect(card.props['aria-pressed']).toBe(true);
    expect(textOf(byId(root, 'build-guide-detail-xuanwu'))).toBe(before);
    expect(action).not.toHaveBeenCalled();
  });

  test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
    '%s has local labels after the protected block and renders a translated report',
    async (lang) => {
      const { default: resource } = await import(
        `../../../../i18n/locales/${lang}.json`
      );
      const locale = i18next.createInstance();
      await locale.init({
        lng: lang,
        fallbackLng: false,
        keySeparator: false,
        resources: { [lang]: resource },
      });
      const prefix = 'games.wendao.buildGuideAdvisor.';
      const keys = Object.keys(resource.translation);
      const labels = keys.filter((key) => key.startsWith(prefix));
      expect(labels).toHaveLength(8);
      expect(labels).toEqual(
        Object.keys(zhCN.translation).filter((key) => key.startsWith(prefix)),
      );
      expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
      for (const key of labels) {
        const value = resource.translation[key];
        expect(value.match(/{{\w+}}/g)).toEqual(
          zhCN.translation[key].match(/{{\w+}}/g),
        );
        const label = value.replace(/{{\w+}}/g, '').trim();
        expect(label.length).toBeGreaterThan(0);
        if (lang === 'ja')
          expect(label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      }
      const root = render(<BuildGuideAdvisorPanel hero={hero()} />, locale);
      click(root.findByType('button'));
      const text = textOf(root);
      expect(text).toContain(locale.t('wendao.buildGuide.recommended'));
      expect(text).toContain(locale.t(prefix + 'allComplete'));
      expect(text).toContain(locale.t(prefix + 'priority', { n: 3 }));
      expect(text).toContain(
        locale.t('wendao.buildGuide.gap.vigor', { missing: 40 }),
      );
      expect(text).not.toMatch(/wendao\.|[{}]|NaN|Infinity|undefined|R34-GJ/);
      if (lang === 'ja') expect(text).not.toMatch(/[a-z]/i);
      if (lang === 'zh-TW')
        expect(text).not.toMatch(
          /[优顾问仅当录补齐达标项荐莲剑压发击伤镇护离鸣围灵兽亲觉装宝术经脉点词条纹龟战]/,
        );
      if (!['ja', 'zh-CN', 'zh-TW'].includes(lang))
        expect(text).not.toMatch(/\p{Script=Han}/u);
    },
  );
});

test('省略的词条数值、经脉和规则门槛不受全局原型影响', () => {
  const input = {
    meridians: {},
    gear_bag: [{ id: 1, affixes: [{ stat: 'haste' }] }],
    equip: { robe: 1 },
  };
  const expected = deriveBuildGuideAdvisor(input);
  expect(expected).not.toBeNull();
  for (const key of ['val', 'chong', 'target']) {
    const trap = mock(() => 99);
    const old = Object.getOwnPropertyDescriptor(Object.prototype, key);
    let result;
    try {
      Object.defineProperty(Object.prototype, key, {
        configurable: true,
        get: trap,
      });
      result = deriveBuildGuideAdvisor(input);
    } finally {
      if (old) Object.defineProperty(Object.prototype, key, old);
      else delete Object.prototype[key];
    }
    expect(trap, key).not.toHaveBeenCalled();
    expect(result).toEqual(expected);
  }
});
