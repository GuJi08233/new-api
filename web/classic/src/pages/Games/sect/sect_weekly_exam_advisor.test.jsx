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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../i18n/locales/zh-CN.json';
import SectWeeklyExamCard from './SectWeeklyExamCard';
import SectWeeklyExamAdvisorPanel from './SectWeeklyExamAdvisorPanel';
import * as advisor from './sect_weekly_exam_advisor';

const derive = advisor.deriveSectWeeklyExamAdvisor;
const weekEnd = Date.parse('2027-01-04T00:00:00Z') / 1000;
const weekSeconds = 7 * 86400;

function exam(points = [20, 10, 0, 0, 5]) {
  const score = points.reduce((sum, n) => sum + n, 0);
  return {
    week: '2026-W53',
    reset_at: weekEnd,
    score,
    sources: ['garden', 'study', 'patrol', 'alchemy', 'affairs'].map(
      (key, i) => ({ key, points: points[i], each: 5, max_points: 20 }),
    ),
    tiers: [30, 60, 100].map((threshold, tier) => ({
      tier,
      threshold,
      claimed: false,
      claimable: score >= threshold,
      reward: { stone: 120 },
    })),
    milestones: [3, 8, 16],
    perfect_weeks: 3,
  };
}

test('优先补大缺口，同分按碑面顺序，只安排到下一档，冻结快照与报告互不影响', () => {
  const input = exam();
  for (const rows of [input.sources, input.tiers]) {
    rows.forEach(Object.freeze);
    Object.freeze(rows);
  }
  const report = derive(Object.freeze(input));
  expect(report).toMatchObject({ week: '2026-W53', score: 35, actions: 5 });
  expect(report.next).toMatchObject({ threshold: 60, gap: 25 });
  expect(report.route).toEqual([
    { key: 'patrol', gap: 20, remaining: 4, suggested: 4 },
    { key: 'alchemy', gap: 20, remaining: 4, suggested: 1 },
    { key: 'affairs', gap: 15, remaining: 3, suggested: 0 },
    { key: 'study', gap: 10, remaining: 2, suggested: 0 },
  ]);
  for (const row of [report, ...report.tiers, ...report.route]) {
    expect(Object.getPrototypeOf(row)).toBeNull();
    expect(Object.isFrozen(row)).toBe(true);
  }
  expect(Object.isFrozen(report.tiers)).toBe(true);
  expect(Object.isFrozen(report.route)).toBe(true);
  expect(input).toEqual(exam());
});

test.each([
  [[0, 0, 0, 0, 0], 30, 6, [4, 2], []],
  [[20, 5, 0, 0, 0], 30, 1, [1], []],
  [[20, 10, 0, 0, 0], 60, 6, [4, 2], [30]],
  [[20, 20, 15, 0, 0], 60, 1, [1], [30]],
  [[20, 15, 10, 10, 5], 100, 8, [3, 2, 2, 1], [30, 60]],
  [[20, 20, 20, 20, 15], 100, 1, [1], [30, 60]],
  [[20, 20, 20, 20, 20], null, 0, [], [30, 60, 100]],
])(
  '按五项得分 %j 核对档位、计分次数和可领状态',
  (points, target, times, plan, ready) => {
    const report = derive(exam(points));
    expect(report.next?.threshold ?? null).toBe(target);
    expect(report.actions).toBe(times);
    expect(report.route.map((row) => row.suggested).filter(Boolean)).toEqual(
      plan,
    );
    expect(
      report.tiers.filter((tier) => tier.ready).map((tier) => tier.threshold),
    ).toEqual(ready);
  },
);

test('已领、仓满及尚未达到门槛的档位均不可领，满仓不阻止计分', () => {
  const input = exam([20, 20, 20, 0, 0]);
  Object.assign(input.tiers[0], { claimed: true, claimable: false });
  Object.assign(input.tiers[1], { full: true, claimable: false });
  input.tiers[2].full = true;
  const report = derive(input);
  expect(
    report.tiers.map((row) => [row.gap, row.ready, row.full, row.claimed]),
  ).toEqual([
    [0, false, false, true],
    [0, false, true, false],
    [40, false, true, false],
  ]);
  expect(report.actions).toBe(8);
});

test('低档已满仓时更大的未领奖励不能标为可领，已领档不参与仓位判断', () => {
  const input = exam([20, 20, 20, 20, 20]);
  Object.assign(input.tiers[0], { full: true, claimable: false });
  Object.assign(input.tiers[1], { claimed: true, claimable: false });
  expect(derive(input)).toBeNull();
  Object.assign(input.tiers[2], { full: true, claimable: false });
  expect(derive(input).tiers.map((tier) => tier.full)).toEqual([
    true,
    false,
    true,
  ]);
});

test('档位错位、门槛被改、标志冲突或缺失时整份建议失效', () => {
  for (const [index, patch] of [
    [0, { tier: 1 }],
    [0, { threshold: 29 }],
    [1, { threshold: 55 }],
    [2, { threshold: 99 }],
    [0, { claimed: true }],
    [0, { claimed: 0 }],
    [0, { claimed: null }],
    [0, { claimed: 'false' }],
    [0, { claimable: false }],
    [0, { claimable: 1 }],
    [0, { full: true }],
    [0, { full: 0 }],
    [0, { claimed: true, claimable: false, full: true }],
    [1, { claimed: true }],
    [2, { claimable: true }],
  ]) {
    const input = exam();
    Object.assign(input.tiers[index], patch);
    expect(derive(input)).toBeNull();
  }
  for (const key of ['tier', 'threshold', 'claimed', 'claimable']) {
    const input = exam();
    delete input.tiers[0][key];
    expect(derive(input)).toBeNull();
  }
});

test('拒绝越界和非整次得分、伪造上限、错误总分以及重复、错位或稀疏的分项和档位', () => {
  const input = exam();
  for (const value of [null, undefined, '35', 30, 40, NaN, Infinity, 2 ** 53]) {
    expect(derive({ ...input, score: value })).toBeNull();
  }
  for (const patch of [
    { points: 1 },
    { points: -5 },
    { points: 25 },
    { points: 0.5 },
    { points: '5' },
    { points: NaN },
    { points: Infinity },
    { key: 'garden' },
    { key: '__proto__' },
    { key: 'constructor' },
    { each: 10 },
    { each: '5' },
    { max_points: 15 },
    { max_points: 25 },
  ]) {
    const invalid = exam();
    Object.assign(invalid.sources[2], patch);
    if (typeof patch.points === 'number') {
      invalid.score += patch.points;
      for (const tier of invalid.tiers)
        tier.claimable = invalid.score >= tier.threshold;
    }
    expect(derive(invalid)).toBeNull();
  }
  for (const name of ['sources', 'tiers']) {
    const rows = input[name];
    for (const invalid of [
      null,
      rows.slice(1),
      [...rows, rows[0]],
      [rows[1], rows[0], ...rows.slice(2)],
      [rows[0], ...rows.slice(0, -1)],
      new Array(rows.length),
    ]) {
      expect(derive({ ...input, [name]: invalid })).toBeNull();
    }
  }
});

test('UTC 周一零点必须紧接对应的 ISO 周，跨年周及回拨标志也须一致', () => {
  const input = exam();
  expect(derive(input, '2026-W53').week).toBe('2026-W53');
  expect(derive(input, '2027-W01')).toBeNull();
  for (const patch of [
    { week: '2025-W53', reset_at: Date.parse('2026-01-05') / 1000 },
    { week: '2026-W52' },
    { week: '2027-W01' },
    { week: '2026-W54' },
    { week: undefined },
    { reset_at: null },
    { reset_at: 0 },
    { reset_at: weekEnd - 1 },
    { reset_at: weekEnd - 86400 },
    { reset_at: weekEnd + weekSeconds },
    { reset_at: 2 ** 53 },
    { clock_stale: true },
    { clock_stale: 'false' },
  ]) {
    expect(derive({ ...input, ...patch })).toBeNull();
  }
});

test('仅取自有字段，支持无原型记录，不读原型槽位或调用快照方法', () => {
  const input = exam();
  const expected = derive(input);
  const unexpected = mock(() => {
    throw Error('unexpected access');
  });
  for (const row of [input, ...input.sources, ...input.tiers])
    Object.setPrototypeOf(row, null);
  for (const rows of [input.sources, input.tiers]) {
    rows.map = rows.every = rows.sort = rows[Symbol.iterator] = unexpected;
  }
  Object.defineProperty(input.tiers[0], 'reward', { get: unexpected });
  expect(derive(input)).toEqual(expected);
  expect(derive(Object.create(input))).toBeNull();
  for (const [select, key] of [
    [(x) => x, 'score'],
    [(x) => x, 'clock_stale'],
    [(x) => x.sources, 0],
    [(x) => x.sources[0], 'points'],
    [(x) => x.tiers, 0],
    [(x) => x.tiers[0], 'claimed'],
    [(x) => x.tiers[0], 'full'],
  ]) {
    const snapshot = exam();
    const row = select(snapshot);
    delete row[key];
    Object.setPrototypeOf(
      row,
      Object.defineProperty({}, key, { get: unexpected }),
    );
    expect(derive(snapshot)).toBeNull();
  }
  expect(unexpected).not.toHaveBeenCalled();
});

test('只读一次关键字段，异常 getter 和失效代理不泄露部分可领信息', () => {
  const input = exam();
  const read = mock(() => false);
  Object.defineProperty(input.tiers[0], 'claimed', { get: read });
  expect(derive(input).tiers[0].ready).toBe(true);
  expect(read).toHaveBeenCalledTimes(1);
  const broken = Proxy.revocable([], {});
  broken.revoke();
  expect(derive({ ...input, sources: broken.proxy })).toBeNull();
  const fail = mock(() => {
    throw Error('unreadable');
  });
  Object.defineProperty(input.tiers, 2, { get: fail });
  expect(derive(input)).toBeNull();
  expect(fail).toHaveBeenCalledTimes(1);
});

const i18n = i18next.createInstance();
let tree;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function render(element, locale = i18n) {
  const page = <I18nextProvider i18n={locale}>{element}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
  return tree.root.findByProps({
    'data-testid': 'sect-weekly-exam-advisor-panel',
  });
}
const toggle = (panel, open) =>
  act(() => panel.props.onToggle({ currentTarget: { open } }));
const textOf = (node) =>
  typeof node === 'string' ? node : node.children.map(textOf).join('');

test('折叠不读快照也不派生，重复展开复用结果，换周先关闭且保留摘要节点', () => {
  const run = spyOn(advisor, 'deriveSectWeeklyExamAdvisor');
  const input = exam();
  const read = mock((target, key) => target[key]);
  const snapshot = new Proxy(input, { get: read });
  const callback = mock();
  const page = (data, weekKey) => (
    <SectWeeklyExamAdvisorPanel
      exam={data}
      weekKey={weekKey}
      act={callback}
      onClaim={callback}
      onChange={callback}
      onToggle={callback}
    />
  );
  try {
    const panel = render(page(snapshot, '2026-W53'));
    const summary = panel.findByType('summary');
    const region = panel.findByProps({ id: summary.props['aria-controls'] });
    expect(region.props.hidden).toBe(true);
    expect(read).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    toggle(panel, true);
    expect(summary.props['aria-expanded']).toBe(true);
    expect(region.props.hidden).toBe(false);
    expect(textOf(panel)).toContain('冲到 60 分还差 25 分');
    expect(panel.findAllByType('li')).toHaveLength(4);
    expect(panel.findAllByType('button')).toHaveLength(0);
    expect(read).toHaveBeenCalled();
    const reads = read.mock.calls.length;
    toggle(panel, false);
    toggle(panel, true);
    expect(read).toHaveBeenCalledTimes(reads);
    expect(run).toHaveBeenCalledTimes(1);
    const fresh = {
      ...exam(),
      week: '2027-W01',
      reset_at: weekEnd + weekSeconds,
    };
    const readNext = mock(() => fresh.sources);
    const next = Object.defineProperty({ ...fresh }, 'sources', {
      get: readNext,
    });
    render(page(next, fresh.week));
    expect(panel.findByType('summary')).toBe(summary);
    expect(summary.props['aria-expanded']).toBe(false);
    expect(panel.props.open).toBe(false);
    expect(region.props.hidden).toBe(true);
    expect(readNext).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    render(page(snapshot, '2026-W53'));
    expect(panel.props.open).toBe(false);
    render(page(next, fresh.week));
    toggle(panel, true);
    expect(readNext).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(2);
    expect(callback).not.toHaveBeenCalled();
  } finally {
    run.mockRestore();
  }
});

test('顾问接入不接收领奖回调，同周更新进度和仓位，换到第 53 周保留焦点目标', () => {
  const submit = mock();
  const card = (data) => <SectWeeklyExamCard exam={data} act={submit} />;
  const input = {
    ...exam(),
    week: '2026-W52',
    reset_at: weekEnd - weekSeconds,
  };
  const panel = render(card(input));
  const summary = panel.findByType('summary');
  expect(tree.root.findByType(SectWeeklyExamAdvisorPanel.type).props).toEqual({
    exam: {
      ...input,
      tiers: input.tiers.map((row) => ({ ...row, full: false })),
    },
    weekKey: input.week,
  });
  toggle(panel, true);
  expect(textOf(panel)).toContain('可领取');
  const updated = {
    ...exam([20, 20, 20, 20, 20]),
    week: input.week,
    reset_at: input.reset_at,
  };
  Object.assign(updated.tiers[0], { claimed: true, claimable: false });
  Object.assign(updated.tiers[2], { full: true, claimable: false });
  render(card(updated));
  expect(textOf(panel)).toContain('本周已满分');
  expect(panel.findAllByType('li')).toHaveLength(0);
  expect(panel.findAllByType('dd').map(textOf)).toEqual([
    '已领取',
    '可领取',
    '仓位不足',
  ]);
  render(card(exam()));
  expect(panel.findByType('summary')).toBe(summary);
  expect(panel.props.open).toBe(false);
  expect(submit).not.toHaveBeenCalled();
});

test('碑面和顾问共用单次读取的领取状态，展开不能把已领取改成可领取', () => {
  const input = exam();
  const claimed = mock(() => false).mockReturnValueOnce(true);
  Object.defineProperty(input.tiers[0], 'claimed', { get: claimed });
  const submit = mock();
  const panel = render(<SectWeeklyExamCard exam={input} act={submit} />);
  toggle(panel, true);
  expect(textOf(panel)).not.toContain('可领取');
  const button = tree.root.findAllByType('button')[0];
  expect(button.props.disabled).toBe(true);
  act(() => button.props.onClick());
  expect(submit).not.toHaveBeenCalled();
  expect(claimed).toHaveBeenCalledTimes(1);

  const full = exam([20, 20, 20, 20, 20]);
  Object.assign(full.tiers[0], { full: true, claimable: false });
  render(<SectWeeklyExamCard exam={full} act={submit} />);
  expect(textOf(panel)).not.toContain('可领取');
  for (const control of tree.root.findAllByType('button')) {
    expect(control.props.disabled).toBe(true);
    act(() => control.props.onClick());
  }
  expect(submit).not.toHaveBeenCalled();
});

test('周考卡不读取原型、稀疏槽或外来数组方法，异常字段不导致整页抛错', () => {
  const fail = mock(() => {
    throw Error('unreadable');
  });
  const input = exam();
  const inherited = exam();
  delete inherited.tiers[0].claimed;
  Object.setPrototypeOf(
    inherited.tiers[0],
    Object.defineProperty({}, 'claimed', { get: fail }),
  );
  const sparse = exam();
  delete sparse.sources[0];
  const broken = exam();
  Object.defineProperty(broken.tiers[0], 'claimed', { get: fail });
  for (const data of [inherited, sparse, broken]) {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <SectWeeklyExamCard exam={data} />
        </I18nextProvider>,
      );
    });
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
    tree = null;
  }
  input.tiers.map = input.sources.every = fail;
  const panel = render(<SectWeeklyExamCard exam={input} />);
  toggle(panel, true);
  expect(textOf(panel)).toContain('可领取');
  expect(fail).toHaveBeenCalledTimes(1);
});

test('冲突快照和读取失败只显示不可用，同一快照重开不重试', () => {
  const input = exam();
  const panel = render(
    <SectWeeklyExamAdvisorPanel exam={input} weekKey={input.week} />,
  );
  toggle(panel, true);
  const fail = mock(() => {
    throw Error('unreadable');
  });
  const broken = Object.defineProperty({}, 'week', { get: fail });
  for (const invalid of [{ ...input, score: 30 }, broken]) {
    render(<SectWeeklyExamAdvisorPanel exam={invalid} weekKey={input.week} />);
    expect(textOf(panel)).toContain('暂时无法给出建议');
    expect(textOf(panel)).not.toContain('可领取');
    expect(panel.findAllByType('dl')).toHaveLength(0);
    toggle(panel, false);
    toggle(panel, true);
  }
  expect(fail).toHaveBeenCalledTimes(1);
});

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  '%s 周考顾问键位于保护区后，插值一致，展开时使用本地文字和事务名',
  async (lang) => {
    const { default: resource } = await import(
      `../../../i18n/locales/${lang}.json`
    );
    const locale = i18next.createInstance();
    await locale.init({
      lng: lang,
      fallbackLng: false,
      resources: { [lang]: resource },
      interpolation: { escapeValue: false },
    });
    const prefix = 'games.wendao.sectWeeklyExamAdvisor.';
    const keys = Object.keys(resource.translation);
    const labels = keys.filter((key) => key.startsWith(prefix));
    expect(labels).toHaveLength(9);
    expect(labels).toEqual(
      Object.keys(zh.translation).filter((key) => key.startsWith(prefix)),
    );
    expect(keys.indexOf(labels[0])).toBeGreaterThan(keys.indexOf('黄忠'));
    const variables = (value) => (value.match(/{{\w+}}/g) || []).sort();
    for (const key of labels) {
      const value = resource.translation[key];
      expect(variables(value)).toEqual(variables(zh.translation[key]));
      const label = value.replace(/{{\w+}}/g, '').trim();
      expect(label.length).toBeGreaterThan(0);
      if (lang === 'ja')
        expect(label).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(label).not.toMatch(
          /[周冲与项还计满达优处余数较减换议领仅确认会办奖录暂顾问]/,
        );
      if (!['ja', 'zh-TW', 'zh-CN'].includes(lang))
        expect(label).not.toMatch(/\p{Script=Han}/u);
    }
    const input = exam([10, 10, 10, 0, 0]);
    const panel = render(
      <SectWeeklyExamAdvisorPanel exam={input} weekKey={input.week} />,
      locale,
    );
    toggle(panel, true);
    const text = textOf(panel);
    for (const key of ['title', 'ready', 'readOnly'])
      expect(text).toContain(resource.translation[prefix + key]);
    for (const { key } of input.sources)
      expect(text).toContain(locale.t(`wendao.sectWeeklyExam.${key}`));
    expect(text).not.toMatch(/wendao\.|[{}]|NaN|Infinity|undefined/);
  },
);

test('周考顶层读取失败不崩溃，重复展开不重试', () => {
  const readWeek = mock(() => '2026-W53');
  const read = mock(() => {
    throw Error('bad exam');
  });
  const input = {
    get weekKey() {
      return readWeek();
    },
    get exam() {
      return read();
    },
  };
  function Panel() {
    return SectWeeklyExamAdvisorPanel.type(input);
  }
  const panel = render(<Panel />);
  expect(read).not.toHaveBeenCalled();
  expect(readWeek).not.toHaveBeenCalled();
  toggle(panel, true);
  expect(textOf(panel)).toContain(
    i18n.t('games.wendao.sectWeeklyExamAdvisor.unavailable'),
  );
  toggle(panel, false);
  toggle(panel, true);
  expect(read).toHaveBeenCalledTimes(1);
  expect(readWeek).toHaveBeenCalledTimes(1);
});
