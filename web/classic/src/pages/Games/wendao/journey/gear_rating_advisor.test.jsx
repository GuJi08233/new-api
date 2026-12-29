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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import GearRatingAdvisorPanel from './GearRatingAdvisorPanel';
import GearRatingCard from './GearRatingCard';
import * as advisor from './gear_rating_advisor';

const advise = advisor.deriveGearRatingAdvisor;
const prefix = 'games.wendao.gearRatingAdvisor.';
const rating = Object.freeze({
  score: 86,
  equipped_slots: 4,
  best_set_pieces: 4,
  affix_coverage: 92,
});

test('未穿戴只提示补槽，单件法器仍按四槽折算品质与注灵', () => {
  expect(
    advise({
      score: 0,
      equipped_slots: 0,
      best_set_pieces: 0,
      affix_coverage: 0,
    }),
  ).toMatchObject({
    empty: 4,
    priorities: ['slots'],
    gains: null,
    missing: null,
  });
  // One quality-2 artifact, +1 infusion and two valid secondary affixes.
  expect(
    advise({
      score: 26,
      equipped_slots: 1,
      best_set_pieces: 1,
      affix_coverage: 100,
    }),
  ).toMatchObject({
    empty: 3,
    gap: 24,
    nextGrade: 'B',
    nextSet: 2,
    needed: 1,
    setGain: 5,
    gains: { quality: { min: 6, max: 11 }, enhance: { min: 0, max: 5 } },
    priorities: ['slots', 'set', 'quality'],
  });
});

test('同系两件到三件只加 2 分，补到四件共加 5 分，优先补空槽和更小的缺口', () => {
  const report = advise({
    score: 60,
    equipped_slots: 3,
    best_set_pieces: 2,
    affix_coverage: 67,
  });
  expect(report).toMatchObject({
    nextSet: 3,
    needed: 1,
    setGain: 2,
    gains: { set: { min: 5, max: 5 } },
    missing: { min: 3, max: 3 },
    priorities: ['slots', 'set', 'affix'],
  });
  const tie = advise({ ...rating, score: 89, best_set_pieces: 3 });
  expect(tie.setGain).toBe(3);
  expect(tie.priorities).toEqual(['affix', 'set', 'enhance']);
});

test('11/12 条覆盖率取整到 92%，先加权再截断，保留所有可能的单项提分区间', () => {
  const report = advise(rating);
  expect(report.missing).toEqual({ min: 1, max: 1 });
  expect(report.gains).toEqual({
    quality: { min: 3, max: 8 },
    enhance: { min: 3, max: 9 },
    affix: { min: 1, max: 2 },
    set: { min: 0, max: 0 },
  });
  expect(report.priorities).toEqual(['affix', 'enhance', 'quality']);
  for (const part of [
    report,
    report.priorities,
    report.missing,
    report.gains,
    ...Object.values(report.gains),
  ]) {
    expect(Object.isFrozen(part)).toBe(true);
  }
  const partial = advise({
    ...rating,
    score: 50,
    best_set_pieces: 2,
    affix_coverage: 50,
  });
  expect(partial.missing).toEqual({ min: 3, max: 6 });
  expect(partial.priorities).toEqual(['set', 'affix', 'quality']);
  expect(advise({ ...rating, score: 98 }).priorities).toEqual(['affix']);
});

test.each([
  [49, 'B', 1],
  [50, 'A', 25],
  [74, 'A', 1],
  [75, 'S', 15],
  [89, 'S', 1],
  [90, null, 10],
  [100, null, 0],
])('评分 %i 分以更高评级或满分为目标', (score, nextGrade, gap) => {
  expect(advise({ ...rating, score, affix_coverage: 100 })).toMatchObject({
    nextGrade,
    gap,
  });
});

test('缺失、继承、越界或无法同时满足评分和覆盖率的数据均不推断瓶颈', () => {
  const read = mock(() => 86);
  const inherited = Object.create(
    Object.defineProperty({}, 'score', { get: read }),
  );
  const revoked = Proxy.revocable(rating, {});
  revoked.revoke();
  for (const input of [
    null,
    revoked.proxy,
    Object.assign([], rating),
    Object.assign(inherited, {
      equipped_slots: 4,
      best_set_pieces: 4,
      affix_coverage: 92,
    }),
    { score: 86 },
    { ...rating, score: { valueOf: read } },
    { ...rating, score: '86' },
    { ...rating, score: NaN },
    { ...rating, score: Number.MAX_SAFE_INTEGER + 1 },
    { ...rating, score: 101 },
    { ...rating, grade: 'S' },
    { ...rating, recommendation: 'all_optimal' },
    { ...rating, equipped_slots: 5 },
    { ...rating, equipped_slots: 3 },
    { ...rating, best_set_pieces: -1 },
    { ...rating, best_set_pieces: 2.5 },
    { ...rating, affix_coverage: Infinity },
    { ...rating, affix_coverage: 91, score: 100 },
    { ...rating, affix_coverage: 99 },
    { score: 0, equipped_slots: 0, best_set_pieces: 0, affix_coverage: 100 },
  ]) {
    expect(advise(input)).toBeNull();
  }
  expect(read).not.toHaveBeenCalled();
});

test('冻结的无原型评分与普通评分一致，全局原型不能补全缺失字段', () => {
  const snapshot = Object.freeze(Object.assign(Object.create(null), rating));
  const trap = mock(() => {
    throw Error('inherited coverage');
  });
  const original = Object.getOwnPropertyDescriptor(
    Object.prototype,
    'affix_coverage',
  );
  let report;
  let incomplete;
  try {
    Object.defineProperty(Object.prototype, 'affix_coverage', {
      configurable: true,
      get: trap,
    });
    report = advise(snapshot);
    incomplete = advise({ score: 86, equipped_slots: 4, best_set_pieces: 4 });
  } finally {
    if (original)
      Object.defineProperty(Object.prototype, 'affix_coverage', original);
    else delete Object.prototype.affix_coverage;
  }
  expect(trap).not.toHaveBeenCalled();
  expect(incomplete).toBeNull();
  expect(report).toEqual(advise(rating));
});

const i18n = createInstance();
const languages = ['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'];
beforeAll(async () => {
  const resources = {};
  for (const lang of languages) {
    resources[lang] = (
      await import(`../../../../i18n/locales/${lang}.json`)
    ).default;
  }
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    resources,
    interpolation: { escapeValue: false },
  });
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(child, lang = 'zh-CN') {
  const page = (
    <I18nextProvider i18n={i18n} defaultNS='translation'>
      {child}
    </I18nextProvider>
  );
  act(() => {
    i18n.changeLanguage(lang);
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const find = (id) =>
  tree.root.findByProps({ 'data-testid': 'gear-rating-' + id });
const click = (button) => act(() => button.props.onClick());
const text = (node) =>
  typeof node === 'string' ? node : node.children.map(text).join('');

test('折叠时零读取、零推算，展开只读取四项，切换语言与重开复用同一结果', async () => {
  const reads = [];
  const source = new Proxy(rating, {
    get(target, key) {
      reads.push(key);
      return target[key];
    },
  });
  const action = mock();
  const derive = spyOn(advisor, 'deriveGearRatingAdvisor');
  try {
    render(
      <GearRatingAdvisorPanel rating={source} act={action} onEquip={action} />,
    );
    const toggle = tree.root.findByType('button');
    const body = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    expect(toggle.props.type).toBe('button');
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(body.props.hidden).toBe(true);
    expect(body.children).toHaveLength(0);
    expect(reads).toEqual([]);
    expect(derive).not.toHaveBeenCalled();
    click(toggle);
    expect(toggle.props['aria-expanded']).toBe(true);
    expect(body.props.hidden).toBe(false);
    expect(text(body)).toContain('距 S 级还差 4 分');
    expect(text(body)).toContain('还缺约 1 条有效副词条');
    expect(body.findAllByType('dd').map(text)).toEqual([
      '+3–8',
      '+3–9',
      '+1–2',
      '+0',
    ]);
    expect(
      body.findAll((node) =>
        ['a', 'button', 'select', 'input', 'form'].includes(node.type),
      ),
    ).toHaveLength(0);
    click(toggle);
    expect(body.children).toHaveLength(0);
    click(toggle);
    await act(async () => {
      await i18n.changeLanguage('en');
    });
    expect(text(body)).toContain('Points to grade S · 4');
    expect(reads.sort()).toEqual(Object.keys(rating).sort());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(action).not.toHaveBeenCalled();
  } finally {
    derive.mockRestore();
  }
});

test('异常读取只尝试一次，换快照时清除旧报告并等到展开再读', () => {
  const broken = mock(() => {
    throw Error('missing coverage');
  });
  const read = mock(() => 100);
  const first = Object.defineProperty({ ...rating }, 'affix_coverage', {
    get: broken,
  });
  const second = Object.defineProperty(
    { ...rating, score: 100 },
    'affix_coverage',
    { get: read },
  );
  render(<GearRatingAdvisorPanel rating={first} />);
  const toggle = find('advisor-toggle');
  expect(broken).not.toHaveBeenCalled();
  click(toggle);
  click(toggle);
  click(toggle);
  expect(broken).toHaveBeenCalledTimes(1);
  expect(text(find('advisor-report'))).toContain(
    i18n.t(prefix + 'unavailable'),
  );
  expect(tree.root.findAllByType('ol')).toHaveLength(0);
  render(<GearRatingAdvisorPanel rating={second} />);
  expect(find('advisor-toggle')).toBe(toggle);
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(read).not.toHaveBeenCalled();
  click(toggle);
  expect(read).toHaveBeenCalledTimes(1);
  expect(text(find('advisor-report'))).toContain(i18n.t(prefix + 'complete'));
  expect(tree.root.findAllByType('ol')).toHaveLength(0);
});

test('评分卡与顾问共享原始读数，流派对照独立展开，显示兜底值不参与推算', () => {
  const score = mock(() => 86);
  const builds = mock(() => [{ key: 'flow', fit_pct: 61 }]);
  const source = Object.freeze(
    Object.defineProperties(
      { ...rating, grade: 'A' },
      {
        score: { get: score },
        builds: { get: builds },
      },
    ),
  );
  render(<GearRatingCard rating={source} />);
  click(find('advisor-toggle'));
  expect(text(find('advisor-report'))).toContain('距 S 级还差 4 分');
  expect(builds).not.toHaveBeenCalled();
  click(find('toggle'));
  expect(find('builds').findAllByType('strong').map(text)).toEqual([
    '0%',
    '0%',
    '61%',
  ]);
  expect(find('advisor-toggle').props['aria-expanded']).toBe(true);
  expect(score).toHaveBeenCalledTimes(1);
  expect(builds).toHaveBeenCalledTimes(1);
  render(<GearRatingCard rating={{ score: 240 }} />);
  expect(text(find('score'))).toBe('100');
  click(find('advisor-toggle'));
  expect(text(find('advisor-report'))).toContain(
    i18n.t(prefix + 'unavailable'),
  );
  expect(tree.root.findAllByType('dl')).toHaveLength(0);
});

test('精简评分不假报 C 级或空槽，评级和建议冲突时不生成报告', () => {
  render(<GearRatingCard rating={rating} />);
  expect(find('grade').props.className).toContain('is-a');
  expect(text(find('card'))).not.toContain(
    i18n.t('wendao.gearRating.recommendation.equip_empty_slot'),
  );
  const toggle = find('advisor-toggle');
  click(toggle);
  expect(text(find('advisor-report'))).toContain('距 S 级还差 4 分');
  const broken = mock(() => {
    throw Error('missing grade');
  });
  for (const source of [
    { ...rating, grade: 'S' },
    { ...rating, recommendation: 'all_optimal' },
    Object.defineProperty({ ...rating }, 'grade', { get: broken }),
  ]) {
    render(<GearRatingCard rating={source} />);
    expect(find('advisor-toggle')).toBe(toggle);
    expect(toggle.props['aria-expanded']).toBe(false);
    click(toggle);
    expect(text(find('advisor-report'))).toContain(
      i18n.t(prefix + 'unavailable'),
    );
    expect(tree.root.findAllByType('dl')).toHaveLength(0);
  }
  expect(broken).toHaveBeenCalledTimes(1);
});

test('重开流派对照不重试坏读数，稀疏数组不使用原型行', () => {
  const inherited = mock(() => ({ key: 'ward', fit_pct: 99 }));
  const broken = mock(() => {
    throw Error('missing fit');
  });
  const row = Object.freeze(
    Object.defineProperty({ key: 'burst' }, 'fit_pct', { get: broken }),
  );
  const rows = [row, , row];
  Object.setPrototypeOf(rows, Object.defineProperty([], 1, { get: inherited }));
  Object.freeze(rows);
  const builds = mock(() => rows);
  const source = Object.freeze(
    Object.defineProperty({ ...rating }, 'builds', { get: builds }),
  );
  render(<GearRatingCard rating={source} />);
  const toggle = find('toggle');
  click(toggle);
  click(toggle);
  click(toggle);
  expect(find('builds').findAllByType('strong').map(text)).toEqual([
    '0%',
    '0%',
    '0%',
  ]);
  expect(inherited).not.toHaveBeenCalled();
  expect(builds).toHaveBeenCalledTimes(1);
  expect(broken).toHaveBeenCalledTimes(1);
});

test('非法评分与流派数值不会在评分卡上显示为满分', () => {
  render(
    <GearRatingCard
      rating={{
        ...rating,
        score: Infinity,
        builds: [
          { key: 'burst', fit_pct: Number.MAX_SAFE_INTEGER + 1 },
          { key: 'ward', fit_pct: NaN },
          { key: 'flow', fit_pct: -1 },
        ],
      }}
    />,
  );
  expect(text(find('score'))).toBe('0');
  click(find('toggle'));
  expect(find('builds').findAllByType('strong').map(text)).toEqual([
    '0%',
    '0%',
    '0%',
  ]);
});

test.each(languages)(
  '%s 译文位于保护区后，保留插值并完整渲染评分口径和九幽隔离说明',
  (lang) => {
    const translation = i18n.getResourceBundle(lang, 'translation');
    const keys = Object.keys(translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(labels).toEqual(
      Object.keys(zhCN.translation).filter((key) => key.startsWith(prefix)),
    );
    expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    const parameters = /{{[^}]+}}/g;
    for (const key of labels) {
      const value = translation[key];
      expect(value.match(parameters)?.sort()).toEqual(
        zhCN.translation[key].match(parameters)?.sort(),
      );
      const label = value.replace(parameters, '').trim();
      expect(label).not.toBe('');
      if (lang === 'ja')
        expect(label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(label).not.toMatch(
          /[与词条优顺级评资暂无还达满项检较几装质灵补齐个计数从开盖强仅档发戏币响读变为后斗启统]/u,
        );
    }
    const input = {
      score: 60,
      equipped_slots: 3,
      best_set_pieces: 2,
      affix_coverage: 67,
    };
    render(<GearRatingAdvisorPanel rating={input} />, lang);
    expect(text(find('advisor-toggle'))).toBe(translation[prefix + 'title']);
    click(find('advisor-toggle'));
    const report = text(find('advisor-report'));
    expect(report).not.toMatch(/games\.wendao|{{|NaN|undefined/);
    expect(report).toContain(
      i18n.t(prefix + 'tip.set', { pieces: 3, need: 1, gain: 2 }),
    );
    expect(report).toContain(translation[prefix + 'rules']);
    expect(report).toContain(translation[prefix + 'affixes']);
    expect(report).toContain(translation[prefix + 'readOnly']);
    expect(report).toContain(translation['九幽秘境']);
  },
);
