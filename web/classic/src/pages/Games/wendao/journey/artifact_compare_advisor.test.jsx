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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import vectors from '../../../../../../../pkg/wendao/testdata/artifact_compare.json';
import { gearModDiff, gearModsMap } from '../cave/text';
import { compareArtifact, modsScore } from './artifact_compare';
import ArtifactComparePanel from './ArtifactComparePanel';
import {
  artifactCompareView,
  deriveArtifactCompareAdvisor as derive,
} from './artifact_compare_advisor';

const robe = {
  id: 1,
  slot: 'robe',
  quality: 2,
  element: 0,
  realm: 1,
  base: { stat: 'vigor', val: 20 },
  affixes: [],
};
const upgrade = { ...robe, id: 2, enhance: 5 };
const input = (candidate = upgrade, current = robe) => ({
  hero: { gear_bag: [current, candidate], equip: { robe: 1 } },
  candidateId: 2,
});

test('R33-FH 分开计算强化后的词条与套装、灵纹生效后的收益，评分再高也要提示破套', () => {
  const { hero } = vectors[0];
  const before = structuredClone(hero);
  const view = artifactCompareView({ hero, candidateId: 5 });
  expect(derive(view)).toEqual({
    state: 'ready',
    advice: 'risk',
    candidateId: 5,
    slot: 'robe',
    primary: { vigor: 42 },
    secondary: { ward: -1, damage: 15 },
    gains: { damage: 7, vigor: 60 },
    losses: { pierce: -1, ward: -1 },
    scoreDelta: 163,
    ratingScoreDelta: 14,
    setChanges: [{ element: 0, pieces: 2, current: true, preview: false }],
  });
  expect(hero).toEqual(before);
});

for (const vector of vectors) {
  test('Go 套装、净属性及评分快照 · ' + vector.name, () => {
    const { hero, candidate_id, current, preview, set_changes } = vector;
    const snapshot = { hero, candidateId: candidate_id };
    // The cap vector deliberately uses quality 6, enhance 8 and a negative
    // affix. Replace those with their valid equivalents for the cap check.
    if (vector.name === 'lose four with capped modifiers') {
      expect(derive(snapshot)).toEqual({ state: 'incomplete' });
      snapshot.hero = structuredClone(hero);
      const item = snapshot.hero.gear_bag.find((g) => g.id === candidate_id);
      item.quality = 4;
      item.enhance = 5;
      item.affixes = [item.affixes[0]];
    }
    const report = derive(snapshot);
    expect(report.setChanges).toEqual(set_changes);
    const gains = {};
    const losses = {};
    const stats = new Set([
      ...Object.keys(current.total_mods),
      ...Object.keys(preview.total_mods),
    ]);
    for (const stat of stats) {
      const delta =
        (preview.total_mods[stat] ?? 0) - (current.total_mods[stat] ?? 0);
      if (delta > 0) gains[stat] = delta;
      if (delta < 0) losses[stat] = delta;
    }
    expect(report.gains).toEqual(gains);
    expect(report.losses).toEqual(losses);
    if (snapshot.hero === hero) {
      expect(report.scoreDelta).toBe(preview.score - current.score);
      expect(report.ratingScoreDelta).toBe(
        preview.rating.score - current.rating.score,
      );
    }
    if (set_changes.some((change) => change.current))
      expect(report.advice).toBe('risk');
  });
}

test('空槽、主属性改变、同名副词条逐条取整，灵纹不强化，服务端评分不重复加分', () => {
  const candidate = {
    ...upgrade,
    base: { stat: 'damage', val: 10 },
    affixes: [
      { stat: 'haste', val: 1 },
      { stat: 'haste', val: 1 },
    ],
    enchant: 'edge',
    score: 177,
  };
  const info = {
    journey: {
      equip: {
        enchants: [{ key: 'edge', mods: { damage: 9 } }],
        enchant_score: 19,
      },
    },
  };
  expect(derive({ ...input(candidate), info })).toMatchObject({
    primary: { damage: 16, vigor: -20 },
    secondary: { haste: 4 },
    gains: { damage: 25, haste: 4 },
    losses: { vigor: -20 },
    advice: 'trade',
  });
  expect(
    derive({
      hero: { gear_bag: [candidate], equip: {} },
      candidateId: 2,
      info,
    }),
  ).toMatchObject({
    advice: 'upgrade',
    primary: { damage: 16 },
    scoreDelta: 177,
    gains: { damage: 25, haste: 4 },
    losses: {},
  });
});

test('净变化优先于单件评分和封顶前的数值，按快照中的两件套规则计算', () => {
  expect(derive(input())).toMatchObject({
    advice: 'upgrade',
    gains: { vigor: 12 },
  });
  expect(
    derive(
      input({ ...upgrade, enhance: 0, score: 600 }, { ...robe, enhance: 1 }),
    ),
  ).toMatchObject({ advice: 'keep', losses: { vigor: -2 } });
  const snapshot = input();
  snapshot.hero.gear_bag.push({
    ...robe,
    id: 3,
    slot: 'pendant',
    element: 1,
    base: { stat: 'vigor', val: 480 },
  });
  snapshot.hero.equip.pendant = 3;
  expect(derive(snapshot)).toMatchObject({
    advice: 'flat',
    primary: { vigor: 12 },
    gains: {},
    losses: {},
  });
  snapshot.hero.gear_bag[1] = { ...upgrade, element: 1 };
  snapshot.info = { equip: { sets: [{ element: 1, two: { reach: 11 } }] } };
  expect(derive(snapshot)).toMatchObject({
    advice: 'upgrade',
    gains: { reach: 11 },
    losses: {},
    setChanges: [{ element: 1, pieces: 2, current: false, preview: true }],
  });
});

test('无候选、未选、已穿、过期选择与不完整的穿戴记录都不产生建议', () => {
  expect(derive({ hero: { gear_bag: [], equip: {} } })).toEqual({
    state: 'empty',
  });
  for (const candidateId of [0, 1, 42, '2', NaN, Infinity, -1, 2.1, 2 ** 53]) {
    expect(derive({ ...input(), candidateId })).toEqual({ state: 'choose' });
  }
  for (const equip of [
    { robe: -1 },
    { robe: 77 },
    { boots: 1 },
    { robe: Infinity },
    [],
    'bad',
  ]) {
    const snapshot = input();
    snapshot.hero.equip = equip;
    expect(derive(snapshot)).toEqual({ state: 'incomplete' });
  }
});

test('拒绝危险数值、超大列表、空洞、无效属性和重复编号，不能把损坏记录算成收益', () => {
  for (const n of [
    NaN,
    Infinity,
    -1,
    1.5,
    '12',
    2 ** 53,
    Number.MAX_SAFE_INTEGER,
  ]) {
    for (const field of ['score', 'enhance', 'quality', 'element', 'realm']) {
      expect(derive(input({ ...upgrade, [field]: n })).advice).toBeUndefined();
    }
    expect(
      derive(input({ ...upgrade, base: { stat: 'damage', val: n } })).advice,
    ).toBeUndefined();
  }
  for (const gear_bag of [
    null,
    {},
    Array(41),
    [robe, upgrade, { id: 2 }],
    [robe, upgrade, robe],
    [robe, { ...upgrade, id: 2 ** 53 }],
    [robe, { ...upgrade, affixes: Array(2) }],
    [robe, { ...upgrade, affixes: Array(4).fill(robe.base) }],
    [robe, { ...upgrade, slot: '__proto__' }],
    [robe, { ...upgrade, enchant: 'constructor' }],
    [robe, { ...upgrade, base: { stat: 'toString', val: 9 } }],
  ]) {
    expect(
      derive({ hero: { gear_bag, equip: { robe: 1 } }, candidateId: 2 }).advice,
    ).toBeUndefined();
  }
  for (const equip of [
    { sets: Array(6) },
    { enchants: Array(7) },
    { enchant_score: NaN },
    { sets: [{ element: 0 }, { element: 0 }] },
    { sets: [{ element: 1, two: { damage: -1 } }] },
    { enchants: [{ key: 'edge', mods: { damage: Infinity } }] },
  ]) {
    expect(derive({ ...input(), info: { equip } })).toEqual({
      state: 'incomplete',
    });
  }
});

test('忽略继承字段、伪造的选择和数组原型上的物品，不访问无关字段', () => {
  const candidate = Object.assign(
    Object.create({ enhance: 5, score: 900 }),
    robe,
    { id: 2 },
  );
  Object.defineProperty(candidate, 'unrelated', {
    get() {
      throw Error('unrelated');
    },
  });
  const snapshot = input(candidate);
  const fake = { state: 'ready', preview: {} };
  expect(derive({ ...snapshot, selection: fake })).toMatchObject({
    advice: 'flat',
    scoreDelta: 0,
  });
  expect(derive(Object.create(snapshot)).advice).toBeUndefined();
  const bag = [robe, ,];
  Object.setPrototypeOf(bag, { 1: upgrade });
  expect(
    derive({ hero: { gear_bag: bag, equip: { robe: 1 } }, candidateId: 2 })
      .advice,
  ).toBeUndefined();
  const inherited = Object.create(upgrade);
  inherited.id = 2;
  expect(derive(input(inherited)).advice).toBeUndefined();
});

test('全局原型上的属性和槽位不能伪造法宝收益或当前穿戴', () => {
  const snapshot = {
    hero: { gear_bag: [robe, { ...upgrade, slot: 'boots' }], equip: {} },
    candidateId: 1,
  };
  let result;
  const original = Object.getOwnPropertyDescriptors(Object.prototype);
  try {
    Object.defineProperties(Object.prototype, {
      damage: { configurable: true, value: 12, writable: true },
      vigor: {
        configurable: true,
        get() {
          throw Error('inherited stat');
        },
      },
      boots: { configurable: true, value: 2, writable: true },
    });
    result = derive(snapshot);
  } finally {
    for (const key of ['damage', 'vigor', 'boots']) {
      if (Object.hasOwn(original, key))
        Object.defineProperty(Object.prototype, key, original[key]);
      else delete Object.prototype[key];
    }
  }
  expect(result.gains).toEqual({ vigor: 20 });
  expect(result.losses).toEqual({});
  expect(result.setChanges).toEqual([]);
});

test('有害键、继承词条和无关 getter 不参与评分、套装或词条差值', () => {
  const trap = mock(() => {
    throw Error('unexpected field');
  });
  const bonus = Object.create({ damage: 100 });
  for (const key of ['__proto__', 'constructor', 'toString']) {
    Object.defineProperty(bonus, key, { get: trap, enumerable: true });
    for (const bad of [
      { slot: key },
      { enchant: key },
      { base: { stat: key, val: 50 } },
      { affixes: [{ stat: key, val: 50 }] },
    ]) {
      expect(derive(input({ ...upgrade, ...bad })).advice).toBeUndefined();
    }
  }
  const inherited = Object.create({ stat: 'damage', val: 90 });
  const gear = { ...upgrade, enchant: 'edge', affixes: [inherited] };
  const rules = { enchants: [{ key: 'edge', mods: bonus }] };
  expect(gearModsMap(gear, rules)).toEqual({ vigor: 32 });
  expect(modsScore(bonus)).toBe(0);
  const equip = Object.create({ robe: 1 });
  Object.defineProperty(equip, 'unrelated', { get: trap, enumerable: true });
  const raw = compareArtifact({ gear_bag: [robe, gear], equip }, 2, {
    equip: rules,
  });
  expect(raw.current).toBeNull();
  expect(raw.modDelta.damage).toBe(0);
  expect(raw.modDelta.vigor).toBe(32);
  expect(trap).not.toHaveBeenCalled();
});

test('损坏规则不能触发原型 getter，空槽比较也只使用自有属性', () => {
  const trap = mock(() => {
    throw Error('prototype read');
  });
  const snapshot = input({ ...upgrade, enchant: 'edge' });
  snapshot.info = { equip: { sets: null } };
  const fields = ['vigor', 'enchant_score', 'enchants', 'sets'];
  const original = Object.getOwnPropertyDescriptors(Object.prototype);
  let report;
  let diff;
  try {
    for (const field of fields)
      Object.defineProperty(Object.prototype, field, {
        configurable: true,
        get: trap,
      });
    report = derive(snapshot);
    diff = gearModDiff((key) => key, robe);
  } finally {
    for (const field of fields) {
      if (Object.hasOwn(original, field))
        Object.defineProperty(Object.prototype, field, original[field]);
      else delete Object.prototype[field];
    }
  }
  expect(report).toEqual({ state: 'incomplete' });
  expect(diff).toMatchObject([{ stat: 'vigor', delta: 20 }]);
  expect(trap).not.toHaveBeenCalled();
});

test('冻结快照和复用装备读数保持一致，异常编号和缺失穿戴表不推断为空槽', () => {
  const getValue = mock(() => 10);
  const affix = Object.freeze(
    Object.defineProperty({ stat: 'speed' }, 'val', { get: getValue }),
  );
  const gear = Object.freeze({
    ...upgrade,
    affixes: Object.freeze([affix, affix]),
  });
  const bag = Object.freeze([
    Object.freeze({ ...robe, affixes: [affix] }),
    gear,
  ]);
  const hero = Object.freeze({
    gear_bag: bag,
    equip: Object.freeze({ robe: 1 }),
  });
  expect(derive(Object.freeze({ hero, candidateId: 2 }))).toMatchObject({
    secondary: { speed: 22 },
    gains: { speed: 22, vigor: 12 },
  });
  expect(getValue).toHaveBeenCalledTimes(1);
  getValue.mockClear();
  expect(compareArtifact(hero, 2).modDelta.speed).toBe(22);
  expect(getValue).toHaveBeenCalledTimes(1);
  const broken = mock(() => {
    throw Error('bad id');
  });
  const bad = Object.defineProperty({}, 'id', { get: broken });
  expect(
    derive({ hero: { ...hero, gear_bag: [...bag, bad, bad] }, candidateId: 2 }),
  ).toEqual({ state: 'incomplete' });
  expect(broken).toHaveBeenCalledTimes(1);
  expect(derive({ hero: { gear_bag: bag }, candidateId: 2 })).toEqual({
    state: 'incomplete',
  });
});

test('读取失败不按零值补全，复用的词条、装备和规则字段只读取一次', () => {
  const broken = mock(() => {
    throw Error('unreadable');
  });
  const affix = Object.defineProperty({ stat: 'speed' }, 'val', {
    get: broken,
  });
  const snapshot = input({ ...upgrade, affixes: [affix, affix] });
  expect(derive(snapshot)).toEqual({ state: 'incomplete' });
  expect(broken).toHaveBeenCalledTimes(1);
  const read = mock(() => 9);
  const mods = Object.defineProperty({}, 'focus', { get: read });
  const rules = { sets: [{ element: 0, two: mods, four: mods }] };
  expect(derive({ ...input(), info: { equip: rules } }).advice).toBe('upgrade');
  expect(read).toHaveBeenCalledTimes(1);
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  expect(derive({ hero: { gear_bag: revoked.proxy } })).toEqual({
    state: 'incomplete',
  });
  expect(
    derive({
      hero: {
        get gear_bag() {
          throw Error('bad bag');
        },
      },
    }),
  ).toEqual({ state: 'incomplete' });
});

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});
let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined;
});
const find = (id) =>
  tree.root.findByProps({ 'data-testid': 'artifact-compare-' + id });

test('主面板不会把破套、回退、无收益或残缺快照当作推荐升级', () => {
  const page = (hero) => (
    <I18nextProvider i18n={i18n}>
      <ArtifactComparePanel hero={hero} />
    </I18nextProvider>
  );
  const count = (id) =>
    tree.root.findAllByProps({ 'data-testid': 'artifact-compare-' + id })
      .length;
  act(() => {
    tree = create(page(vectors[0].hero));
  });
  act(() => find('select').props.onChange({ target: { value: '5' } }));
  expect(find('score-delta').findByType('strong').children).toEqual(['+163']);
  expect(count('recommend')).toBe(0);
  act(() => find('advisor-toggle').props.onClick());
  expect(find('advisor-report').findByType('strong').children).toEqual([
    i18n.t('games.wendao.artifactCompareAdvisor.risk'),
  ]);
  for (const [candidate, recommended] of [
    [{ ...robe, id: 2, score: 900 }, 0],
    [{ ...robe, id: 2, base: { stat: 'vigor', val: 1 }, score: 900 }, 0],
    [{ ...robe, id: 2, base: { stat: 'speed', val: 4 }, score: 900 }, 0],
    [upgrade, 1],
  ]) {
    act(() => tree.update(page(input(candidate).hero)));
    act(() => find('select').props.onChange({ target: { value: '2' } }));
    expect(count('recommend')).toBe(recommended);
  }
  act(() => tree.update(page({ ...input().hero, equip: { robe: 77 } })));
  expect(count('stats')).toBe(0);
  expect(count('recommend')).toBe(0);
  expect(count('equip')).toBe(0);
  expect(find('empty').children).toEqual([
    i18n.t('games.wendao.artifactCompareAdvisor.incomplete'),
  ]);
});

test('顾问只含一个原生折叠按钮，跟随试穿和清空，不触发穿戴或重复读取快照', () => {
  const equip = mock();
  const read = mock(() => 5);
  const candidate = Object.defineProperty({ ...upgrade }, 'enhance', {
    get: read,
  });
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <ArtifactComparePanel hero={input(candidate).hero} equip={equip} />
      </I18nextProvider>,
    );
  });
  const panel = find('advisor-panel');
  const toggle = find('advisor-toggle');
  expect(panel.findAllByType('button')).toHaveLength(1);
  expect(toggle.props.type).toBe('button');
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(
    panel.findByProps({ id: toggle.props['aria-controls'] }).props.hidden,
  ).toBe(true);
  expect(
    panel.findByProps({ id: panel.props['aria-labelledby'] }).children,
  ).toEqual(['法宝对比与换装收益顾问']);
  act(() => toggle.props.onClick());
  expect(toggle.props['aria-expanded']).toBe(true);
  expect(find('advisor-report').findByType('p').children).toEqual([
    i18n.t('wendao.artifactCompare.emptyHint'),
  ]);
  act(() => find('select').props.onChange({ target: { value: '2' } }));
  expect(find('advisor-report').findByType('strong').children).toEqual([
    i18n.t('games.wendao.artifactCompareAdvisor.upgrade'),
  ]);
  expect(
    find('advisor-report')
      .findAllByType('b')
      .map((node) => node.children.join('')),
  ).toEqual(['+12', '+12']);
  act(() => toggle.props.onClick());
  act(() => toggle.props.onClick());
  act(() => find('clear').props.onClick());
  expect(find('advisor-report').findAllByType('dl')).toHaveLength(0);
  expect(read).toHaveBeenCalledTimes(1);
  expect(equip).not.toHaveBeenCalled();
});
