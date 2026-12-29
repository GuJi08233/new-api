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
import { afterEach, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import fr from '../../../i18n/locales/fr.json';
import ja from '../../../i18n/locales/ja.json';
import ru from '../../../i18n/locales/ru.json';
import vi from '../../../i18n/locales/vi.json';
import zh from '../../../i18n/locales/zh-CN.json';
import tw from '../../../i18n/locales/zh-TW.json';
import WeeklyDigestAdvisorPanel from './WeeklyDigestAdvisorPanel';
import WeeklyDigestModal, { buildWeeklyDigestText } from './WeeklyDigestModal';
import { deriveWeeklyDigestAdvisor as advise } from './weekly_digest_advisor';

const digest = Object.freeze({
  week: '2026-W52',
  realm: 5,
  layer: 7,
  title: 'star_walker',
  seals: 4,
  tower_week: 12,
  tower_best: 20,
  codex_done: 43,
  codex_total: 50,
  road_points: 650,
  road_max_points: 1000,
  road_tier: 6,
  activity: 80,
  activity_max: 100,
  spirit_tree_level: 4,
  sect_name: 'Cloud Peak',
  sect_hall: 4,
  sect_disciples: 8,
  expedition_clears: 3,
  manuals: 2,
  alliance_name: 'Star River',
  alliance_level: 3,
  alliance_contribution: 99,
  alliance_week_damage: 1200,
  alliance_week_attacks: 4,
  verdict: 'tower',
});

test('两项周记录与今日、本月和累计进度分开，优先追回历史层数，再按完成比例取前三项', () => {
  expect(advise(digest)).toEqual({
    highlights: [
      { kind: 'tower', floor: 12, best: 20 },
      { kind: 'alliance', attacks: 4, damage: 1200 },
    ],
    gaps: [
      { kind: 'behind', n: 8 },
      { kind: 'roadTier', tier: 7, n: 50 },
      { kind: 'activity', done: 80, total: 100 },
      { kind: 'codex', done: 43, total: 50 },
    ],
    priorities: [
      { kind: 'climb', best: 20 },
      { kind: 'road' },
      { kind: 'activity' },
    ],
  });
});

test('路引仅在档位和总分与当前规则一致时计算下一档，跨档时不会提示零缺口', () => {
  const road = { road_points: 700, road_max_points: 1000, road_tier: 7 };
  expect(advise(road).gaps).toEqual([{ kind: 'roadTier', tier: 8, n: 100 }]);
  expect(advise({ ...road, road_points: 799 }).gaps).toEqual([
    { kind: 'roadTier', tier: 8, n: 1 },
  ]);
  expect(advise({ ...road, road_tier: 8 }).gaps).toEqual([
    { kind: 'road', done: 700, total: 1000 },
  ]);
  expect(advise({ ...road, road_max_points: 900 }).gaps).toEqual([
    { kind: 'road', done: 700, total: 900 },
  ]);
});

test('优先提示本周尚未参与的项目，历史贡献不能当作本周伤害', () => {
  const missed = advise({
    ...digest,
    tower_week: 0,
    alliance_week_attacks: 0,
    alliance_week_damage: 0,
    activity: 0,
    road_points: 0,
    codex_done: 0,
  });
  expect(missed.highlights).toEqual([]);
  expect(missed.gaps.slice(0, 2)).toEqual([
    { kind: 'noFloor' },
    { kind: 'noAttack' },
  ]);
  expect(missed.priorities).toEqual([
    { kind: 'climb', best: 20 },
    { kind: 'attack' },
    { kind: 'activity' },
  ]);
});

test('未知解锁状态只建议查看门槛，零讨伐需有入盟证据', () => {
  const fresh = {
    tower_week: 0,
    tower_best: 0,
    alliance_level: 0,
    alliance_name: '   ',
    alliance_week_attacks: 0,
    alliance_week_damage: 0,
  };
  expect(advise(fresh)).toEqual({
    highlights: [],
    gaps: [{ kind: 'noFloor' }],
    priorities: [{ kind: 'unlock' }],
  });
  for (const member of [{ alliance_name: 'Star' }, { alliance_level: 1 }]) {
    expect(advise({ ...fresh, ...member }).priorities).toEqual([
      { kind: 'attack' },
      { kind: 'unlock' },
    ]);
  }
});

test('平纪录与完成项目不产生负差额或虚构的新目标', () => {
  const full = advise({
    ...digest,
    tower_week: 20,
    alliance_week_damage: 0,
    activity: 100,
    road_points: 1000,
    road_tier: 10,
    codex_done: 50,
  });
  expect(full.gaps).toEqual([]);
  expect(full.highlights.map(({ kind }) => kind)).toEqual([
    'tower',
    'alliance',
    'activity',
    'road',
    'codex',
  ]);
  expect(full.priorities).toEqual([{ kind: 'maintain' }]);
});

test('只按快照分母比较，比例相同时优先短周期，不把零分当缺失', () => {
  expect(
    advise({
      activity: 3,
      activity_max: 4,
      road_points: 6,
      road_max_points: 8,
      codex_done: 0,
      codex_total: 4,
    }).priorities,
  ).toEqual([{ kind: 'codex' }, { kind: 'activity' }, { kind: 'road' }]);
});

test('安全整数边界的不同完成比例不能因舍入并列而挤掉更薄弱的项目', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const report = advise({
    tower_week: 0,
    tower_best: 2,
    activity: max - 1,
    activity_max: max,
    road_points: max - 2,
    road_max_points: max - 1,
    codex_done: max - 3,
    codex_total: max - 2,
  });
  expect(report.priorities).toEqual([
    { kind: 'climb', best: 2 },
    { kind: 'codex' },
    { kind: 'road' },
  ]);
});

const empty = { highlights: [], gaps: [], priorities: [] };

test('拒绝非记录、已撤销代理、矛盾值及不完整的字段对，不用展示默认值补齐', () => {
  const revoked = Proxy.revocable(digest, {});
  revoked.revoke();
  for (const input of [
    null,
    undefined,
    true,
    1,
    'digest',
    () => digest,
    Object.assign([], digest),
    revoked.proxy,
    {
      tower_week: 7,
      tower_best: 6,
      alliance_week_attacks: 0,
      alliance_week_damage: 5,
      alliance_level: 1,
    },
    {
      tower_best: 2,
      activity: 0,
      codex_total: 50,
      road_points: 0,
      alliance_name: 'River',
    },
    {
      road_points: 10,
      road_max_points: 9,
      activity: 2,
      activity_max: 1,
      codex_done: 51,
      codex_total: 50,
    },
    { week: '2026-W52', verdict: 'tower', seals: 6, expedition_clears: 20 },
  ])
    expect(advise(input)).toEqual(empty);
});

test('畸形分子和分母不参与计算，也不隐式转换对象', () => {
  const coerce = mock(() => 1);
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    true,
    '1',
    null,
    1n,
    Symbol(),
    [1],
    { valueOf: coerce, toString: coerce },
  ]) {
    expect(
      advise({
        tower_week: value,
        tower_best: 20,
        activity: value,
        activity_max: 100,
        codex_done: 0,
        codex_total: value,
        road_points: 0,
        road_max_points: value,
        alliance_name: 'Star',
        alliance_week_attacks: value,
        alliance_week_damage: 0,
      }),
    ).toEqual(empty);
  }
  expect(coerce).not.toHaveBeenCalled();
  expect(
    advise({
      activity: 0,
      activity_max: 0,
      codex_done: 0,
      codex_total: 0,
      road_points: 0,
      road_max_points: 0,
      tower_week: 1,
      tower_best: 1,
    }).highlights,
  ).toEqual([{ kind: 'tower', floor: 1, best: 1 }]);
});

test('忽略原型字段、危险键与无关键，不枚举快照，兼容空原型', () => {
  const unexpected = mock(() => {
    throw new Error('unexpected read');
  });
  const inherited = Object.create(digest);
  Object.defineProperties(inherited, {
    ['__proto__']: { get: unexpected, enumerable: true },
    constructor: { get: unexpected, enumerable: true },
    secret: { get: unexpected, enumerable: true },
    tower_week: { value: 10 },
    alliance_week_attacks: { value: 0 },
    alliance_week_damage: { value: 0 },
  });
  expect(advise(new Proxy(inherited, { ownKeys: unexpected }))).toEqual(empty);
  expect(unexpected).not.toHaveBeenCalled();
  expect(advise(Object.assign(Object.create(null), digest))).toEqual(
    advise(digest),
  );
});

test('每个字段仅读一次，取值或属性检查抛错只影响对应记录', () => {
  const seen = new Map();
  const proxy = new Proxy(
    { ...digest },
    {
      getOwnPropertyDescriptor(target, key) {
        if (key === 'tower_week') throw new Error('descriptor failed');
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
      get(target, key) {
        seen.set(key, (seen.get(key) || 0) + 1);
        if (key === 'activity' || seen.get(key) > 1)
          throw new Error('read failed');
        return target[key];
      },
    },
  );
  const report = advise(proxy);
  expect(report.highlights).toEqual([
    { kind: 'alliance', attacks: 4, damage: 1200 },
  ]);
  expect(report.priorities).toEqual([{ kind: 'road' }, { kind: 'codex' }]);
  expect(seen.get('activity')).toBe(1);
  expect(Math.max(...seen.values())).toBe(1);
});

const languages = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
const prefix = 'games.wendao.weeklyDigestAdvisor.';
let tree;
let i18n;

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(child, lng = 'en') {
  if (!tree) {
    i18n = i18next.createInstance();
    i18n.init({
      lng,
      resources: languages,
      fallbackLng: false,
      interpolation: { escapeValue: false },
    });
  }
  const node = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(node);
    else tree = create(node);
  });
}

const find = (part) =>
  tree.root.findByProps({ 'data-testid': 'weekly-digest-advisor-' + part });
const toggle = () => act(() => find('toggle').props.onClick());
function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

test('顾问折叠零读取，重开和切换语言复用报告，替换快照使旧建议失效', async () => {
  const read = mock(() => 12);
  const first = {
    get tower_week() {
      return read();
    },
    tower_best: 20,
  };
  const next = mock(() => 20);
  render(<WeeklyDigestAdvisorPanel digest={first} />);
  expect(read).not.toHaveBeenCalled();
  expect(find('toggle').props['aria-expanded']).toBe(false);
  expect(tree.root.findAllByType('ol')).toHaveLength(0);
  toggle();
  expect(find('toggle').props['aria-expanded']).toBe(true);
  expect(
    tree.root.findByProps({ id: find('toggle').props['aria-controls'] }).props
      .hidden,
  ).toBe(false);
  expect(content(find('report'))).toContain('Floor 12');
  toggle();
  toggle();
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
  expect(content(find('report'))).toContain('本周爬到第 12 层');
  expect(read).toHaveBeenCalledTimes(1);
  toggle();
  render(
    <WeeklyDigestAdvisorPanel
      digest={{
        get tower_week() {
          return next();
        },
        tower_best: 20,
      }}
    />,
  );
  expect(next).not.toHaveBeenCalled();
  toggle();
  expect(next).toHaveBeenCalledTimes(1);
  expect(content(find('report'))).toContain('本周爬到第 20 层');
  render(<WeeklyDigestAdvisorPanel digest={{}} />);
  expect(content(find('report'))).toContain(i18n.t(prefix + 'incomplete'));
  expect(tree.root.findAllByType('ol')).toHaveLength(0);
});

test('弹窗、建议和分享共用首次读取，不访问未知 getter，复制文本不夹带建议', () => {
  const read = mock(() => 12);
  const fail = mock(() => {
    throw new Error('broken');
  });
  const secret = mock(() => {
    throw new Error('unexpected');
  });
  const source = {
    ...digest,
    get tower_week() {
      return read();
    },
    get activity() {
      return fail();
    },
    get secret() {
      return secret();
    },
    title: '__proto__',
    verdict: 'constructor',
    sect_name: {},
    manuals: Symbol(),
  };
  const modal = <WeeklyDigestModal open digest={source} />;
  render(modal);
  const share = () => tree.root.findByType('textarea').props.value;
  const original = share();
  expect(original).not.toContain('__proto__');
  expect(original).toContain('12 this week');
  toggle();
  expect(content(find('report'))).toContain('Floor 12');
  expect(content(find('report'))).not.toContain('Today’s activity');
  expect(share()).toBe(original);
  expect(share()).not.toContain(i18n.t(prefix + 'title'));
  expect(secret).not.toHaveBeenCalled();
  expect(fail).toHaveBeenCalledTimes(1);
  expect(read).toHaveBeenCalledTimes(1);
  render(<WeeklyDigestModal open digest={digest} />);
  expect(share()).toBe(buildWeeklyDigestText(digest, i18n.t));
  expect(content(find('report'))).toContain('Today’s activity');
  render(<WeeklyDigestModal open digest={null} />);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  render(<WeeklyDigestModal open={false} digest={digest} />);
  expect(tree.toJSON()).toBeNull();
});

test('仅有累计或月度完成记录时不推断本周达成，缺失记录不等于未参加', () => {
  render(
    <WeeklyDigestAdvisorPanel
      digest={{
        codex_done: 50,
        codex_total: 50,
        road_points: 1000,
        road_max_points: 1000,
      }}
    />,
    'zh-CN',
  );
  toggle();
  const report = find('report');
  expect(content(report)).toContain('累计图鉴');
  expect(content(report)).toContain('本月路引');
  expect(content(report)).not.toContain('本周');
  render(
    <WeeklyDigestAdvisorPanel digest={{ activity: 1, activity_max: 2 }} />,
  );
  expect(content(find('report'))).not.toMatch(/爬塔|仙盟/);
});

test('后端省略超长盟名时弹窗和分享仍显示等级对应的仙盟，缺席只提示一次', () => {
  const member = Object.freeze({
    alliance_level: 3,
    alliance_week_attacks: 0,
    alliance_week_damage: 0,
  });
  render(<WeeklyDigestModal open digest={member} />, 'zh-CN');
  const name = i18n.t('wendao.digest.unnamedAlliance');
  expect(
    content(tree.root.findByProps({ className: 'wd-weekly-digest-sect' })),
  ).toContain(name);
  expect(tree.root.findByType('textarea').props.value).toContain(name);
  toggle();
  expect(
    find('report').findByType('ol').findAllByType('li').map(content),
  ).toEqual([i18n.t(prefix + 'attack')]);
});

test('新周报或重开弹窗不沿用旧复制状态，迟到的复制结果也不能覆盖当前周报', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let finish;
  const pending = new Promise((resolve) => {
    finish = resolve;
  });
  const writeText = mock(async () => {}).mockReturnValueOnce(pending);
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText } },
  });
  const copy = () =>
    tree.root
      .findByProps({ 'data-testid': 'weekly-digest-copy' })
      .props.onClick();
  const statuses = () => tree.root.findAllByProps({ role: 'status' });
  try {
    render(<WeeklyDigestModal open digest={digest} />);
    toggle();
    const first = copy();
    const next = { ...digest, week: '2026-W53' };
    render(<WeeklyDigestModal open digest={next} />);
    expect(find('toggle').props['aria-expanded']).toBe(false);
    await act(async () => {
      finish();
      await first;
    });
    expect(statuses()).toHaveLength(0);
    await act(copy);
    expect(statuses()).toHaveLength(1);
    render(<WeeklyDigestModal open digest={digest} />);
    expect(statuses()).toHaveLength(0);
    await act(copy);
    expect(statuses()).toHaveLength(1);
    render(<WeeklyDigestModal open={false} digest={digest} />);
    render(<WeeklyDigestModal open digest={digest} />);
    expect(statuses()).toHaveLength(0);
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else delete globalThis.navigator;
  }
});

for (const lang of Object.keys(languages)) {
  test(lang + ' 展开后三组文案、插值及只读边界', () => {
    render(<WeeklyDigestModal open digest={digest} />, lang);
    expect(find('panel').findAllByType('button')).toHaveLength(1);
    expect(content(find('toggle'))).toBe(i18n.t(prefix + 'title'));
    toggle();
    const report = find('report');
    expect(report.findAllByType('h3').map(content)).toEqual(
      ['highlights', 'gaps', 'priorities'].map((key) => i18n.t(prefix + key)),
    );
    expect(report.findByType('ol').findAllByType('li').map(content)).toEqual([
      i18n.t(prefix + 'climb', { best: 20 }),
      i18n.t(prefix + 'road'),
      i18n.t(prefix + 'activity'),
    ]);
    expect(content(report)).toContain(
      i18n.t(prefix + 'alliance', { attacks: 4, damage: 1200 }),
    );
    expect(content(report)).toContain(i18n.t(prefix + 'readOnly'));
    expect(content(report)).not.toMatch(
      /games\.wendao|NaN|Infinity|undefined|\{\{|\}\}/,
    );
    expect(
      report.findAll((node) => ['a', 'input', 'button'].includes(node.type)),
    ).toHaveLength(0);
  });
}
