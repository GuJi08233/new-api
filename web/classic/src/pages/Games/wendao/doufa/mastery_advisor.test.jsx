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
import { beforeAll, expect, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import MasteryAdvisorPanel from './MasteryAdvisorPanel';
import { WendaoClockContext, useWendaoNow } from '../context';
import * as advisor from './mastery_advisor';

const i18n = i18next.createInstance();
const rewards = [
  { key: 'footwork', stone: 150, essence: 8 },
  { key: 'combo', stone: 200, essence: 12 },
  { key: 'burst', stone: 250, essence: 15 },
  { key: 'cleave', stone: 300, essence: 20 },
  { key: 'graduation', stone: 500, essence: 30, herb: 120 },
];
const view = () => ({
  mask: 0,
  graduated: false,
  graduation_claimed: false,
  rewards: rewards.map((reward) => ({ ...reward })),
});

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    keySeparator: false,
    resources: { 'zh-CN': zhCN },
  });
});

test('严格按四项 Go 位序、门槛和奖励提示首个可领取项目', () => {
  const report = advisor.deriveMasteryAdvisor({
    view: view(),
    qualifiedMask: (1 << 0) | (1 << 2),
  });
  expect(report).toMatchObject({
    state: 'ready',
    completed: 0,
    total: 4,
    progress: { done: 0, total: 4, percent: 0 },
    recommendation: { kind: 'claim_trial', index: 0, key: 'footwork' },
  });
  expect(report.claimable.map((item) => item.key)).toEqual([
    'footwork',
    'burst',
  ]);
  expect(report.trials.map((item) => item.target)).toEqual([
    'armored',
    'dummy',
    'dummy',
    'swarm',
  ]);
  expect(report.trials[0].goal).toEqual({ seconds: 20, hits: 2 });
  expect(report.trials[0].reward).toEqual({ stone: 150, essence: 8 });
  expect(report.rewardTotal).toEqual({ stone: 1400, essence: 85, herb: 120 });
});

test('四项已领后才开放结业礼，礼物领取后不重复提示', () => {
  const complete = advisor.deriveMasteryAdvisor({
    view: { ...view(), mask: 15, graduated: true },
  });
  expect(complete).toMatchObject({
    state: 'complete',
    graduated: true,
    graduation: { unlocked: true, claimable: true },
    recommendation: { kind: 'claim_graduation', index: 4 },
  });
  const claimed = advisor.deriveMasteryAdvisor({
    view: { ...view(), mask: 15, graduated: true, graduation_claimed: true },
  });
  expect(claimed.graduation).toMatchObject({
    unlocked: true,
    claimed: true,
    claimable: false,
  });
  expect(claimed.recommendation).toBeNull();
});

test('负数、非有限、错误位序和精简快照不产生伪造收益或领取建议', () => {
  for (const input of [
    null,
    {},
    { view: { mask: -1, rewards } },
    { view: { mask: Number.POSITIVE_INFINITY, rewards } },
    { view: { mask: 0, rewards: [{ ...rewards[0], stone: -1 }] } },
    { view: { mask: 0, rewards: rewards.slice(0, 4) } },
  ]) {
    const report = advisor.deriveMasteryAdvisor(input);
    expect(report.recommendation?.kind, JSON.stringify(input)).not.toBe(
      'claim_trial',
    );
    expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity|undefined/);
  }
  const compact = advisor.deriveMasteryAdvisor({ view: { mask: 2 } });
  expect(compact.state).toBe('partial');
  expect(compact.progress.done).toBe(1);
  expect(compact.rewardTotal).toBeNull();
  const wrongOrder = rewards.map((reward) => ({ ...reward }));
  wrongOrder[0].key = 'cleave';
  const report = advisor.deriveMasteryAdvisor({
    view: { ...view(), rewards: wrongOrder },
    qualifiedMask: 1,
  });
  expect(report.partial).toBe(true);
  expect(report.claimable).toEqual([]);
  expect(report.trials[0].reward).toBeNull();
});

test('异常 getter 只读一次，跨日仍保留永久进度，显式过期快照安全封锁', () => {
  let maskReads = 0;
  let rewardReads = 0;
  const saved = view();
  const source = {};
  Object.defineProperty(source, 'mask', {
    get() {
      maskReads += 1;
      if (maskReads > 1) throw new Error('mask read twice');
      return 1;
    },
  });
  Object.defineProperty(source, 'graduated', { get: () => false });
  Object.defineProperty(source, 'graduation_claimed', { get: () => false });
  Object.defineProperty(source, 'rewards', {
    get() {
      rewardReads += 1;
      if (rewardReads > 1) throw new Error('rewards read twice');
      return saved.rewards;
    },
  });
  const report = advisor.deriveMasteryAdvisor({
    view: source,
    qualifiedMask: 1,
  });
  expect(report.mask).toBe(1);
  expect(maskReads).toBe(1);
  expect(rewardReads).toBe(1);
  expect(
    advisor.deriveMasteryAdvisor({
      ...view(),
      day: '2026-12-25',
      utcDay: '2026-12-26',
    }).state,
  ).toBe('ready');
  expect(
    advisor.deriveMasteryAdvisor({ view: view(), expired: true }).state,
  ).toBe('expired');
});

test('面板默认折叠，展开才派生且父级心跳不重绘', () => {
  const derive = spyOn(advisor, 'deriveMasteryAdvisor');
  const render = spyOn(MasteryAdvisorPanel, 'type');
  let now = 100;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tick() {
      now += 1;
      act(() => listeners.forEach((listener) => listener()));
    },
  };
  const snapshot = view();
  function Parent() {
    const current = useWendaoNow();
    return (
      <>
        <time>{current}</time>
        <MasteryAdvisorPanel view={snapshot} qualifiedMask={0} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'mastery-advisor-toggle',
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'mastery-advisor-report',
    });
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(before);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(listeners.size).toBe(0);
});

test('所有已领位与单局达标位组合均按首通顺序推荐，达标不计入已领进度', () => {
  const indices = [0, 1, 2, 3];
  for (let mask = 0; mask <= 15; mask++) {
    const unclaimed = indices.filter((i) => !(mask & (1 << i)));
    for (let qualifiedMask = 0; qualifiedMask <= 15; qualifiedMask++) {
      const report = advisor.deriveMasteryAdvisor({
        mastery_trials: { ...view(), mask, graduated: mask === 15 },
        qualifiedMask,
      });
      const ready = unclaimed.filter((i) => qualifiedMask & (1 << i));
      expect(report.progress).toEqual({
        done: 4 - unclaimed.length,
        total: 4,
        percent: 100 - unclaimed.length * 25,
        mask,
      });
      expect(report.claimable.map((item) => item.index)).toEqual(ready);
      expect(report.recommendation).toMatchObject({
        kind:
          mask === 15
            ? 'claim_graduation'
            : ready.length
              ? 'claim_trial'
              : 'challenge_trial',
        index: ready[0] ?? unclaimed[0] ?? 4,
      });
    }
  }
});

test('无效进度、标志、库存或奖励即使本地已达标也不能建议领取', () => {
  const complete = { ...view(), mask: 15, graduated: true };
  const badValues = [-1, 0.5, 16, NaN, Infinity, '1', null, true];
  const cases = [
    ...badValues.map((mask) => ({ view: { ...view(), mask } })),
    ...badValues.map((qualifiedMask) => ({ view: view(), qualifiedMask })),
    { view: { rewards } },
    { view: { ...view(), graduated: true } },
    { view: { ...view(), graduation_claimed: true } },
    { view: { ...complete, graduation_claimed: undefined } },
    { view: { ...complete, graduated: false } },
    { view: { ...complete, graduation_claimed: 'false' } },
    { view: { ...complete, expired: 'true' } },
    { view: complete, res: { herb: Number(2n ** 63n - 119n) } },
    { view: view(), essence: Infinity },
    { view: view(), res: { stone: NaN } },
    { view: { ...view(), rewards: rewards.slice(0, 4) } },
    { view: { ...view(), rewards: [...rewards, rewards[0]] } },
    { view: { ...view(), rewards: [rewards[0], null, ...rewards.slice(2)] } },
  ];
  for (const invalid of [
    { stone: 149 },
    { essence: NaN },
    { herb: 3 },
    { ore: 1 },
    { rep: 4 },
  ]) {
    const saved = view();
    Object.assign(saved.rewards[0], invalid);
    cases.push({ view: saved });
  }
  for (const input of cases) {
    const report = advisor.deriveMasteryAdvisor({
      qualifiedMask: 15,
      ...input,
    });
    expect(report.valid).toBe(false);
    expect(report.claimable).toEqual([]);
    expect(report.graduation.claimable).toBe(false);
    expect(report.recommendation).toBeNull();
    expect(report.rewardTotal).toBeNull();
  }
});

test('快照字段与每档奖励只读一次，读取失败或明确过期时封锁领奖', () => {
  const reads = new Set();
  function once(obj, path) {
    return new Proxy(obj, {
      get(target, key) {
        const field = path + '.' + String(key);
        if (reads.has(field)) throw Error(field);
        reads.add(field);
        return target[key];
      },
    });
  }
  const rows = rewards.map((r) => once(r, r.key));
  const source = once({ ...view(), rewards: once(rows, 'rows') }, 'view');
  const report = advisor.deriveMasteryAdvisor(
    once({ view: source, qualifiedMask: 6 }, 'root'),
  );
  expect(report.recommendation).toMatchObject({
    kind: 'claim_trial',
    key: 'combo',
  });
  expect(report.rewardTotal).toEqual({ stone: 1400, essence: 85, herb: 120 });
  const broken = { ...view(), mask: 15, graduated: true };
  Object.defineProperty(broken, 'graduation_claimed', {
    get() {
      throw Error('unavailable');
    },
  });
  expect(
    advisor.deriveMasteryAdvisor({ view: broken }).graduation.claimable,
  ).toBe(false);
  expect(
    advisor.deriveMasteryAdvisor({
      view: { ...view(), expired: true },
      qualifiedMask: 1,
    }).state,
  ).toBe('expired');
  expect(
    advisor.deriveMasteryAdvisor({ view: broken, expired: true }).state,
  ).toBe('expired');
});

test('本地达标拒绝异常数字及读取失败，不以无效伤害字段触发爆发奖励', () => {
  for (const invalid of [
    -1,
    NaN,
    Infinity,
    9.5,
    '10',
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    expect(
      advisor.passesMasteryTrial('footwork', 'armored', {
        hp: 1,
        tick: 1200,
        hitsTaken: invalid,
      }),
    ).toBe(false);
    expect(
      advisor.passesMasteryTrial('combo', 'dummy', { peakCombo: invalid }),
    ).toBe(false);
    expect(
      advisor.passesMasteryTrial('burst', 'dummy', {
        dealt: invalid,
        maxHit: 40,
      }),
    ).toBe(false);
    expect(
      advisor.passesMasteryTrial('burst', 'dummy', {
        dealt: 350,
        maxHit: invalid,
      }),
    ).toBe(false);
    expect(
      advisor.passesMasteryTrial('cleave', 'swarm', { kills: invalid }),
    ).toBe(false);
  }
  expect(
    advisor.passesMasteryTrial('combo', 'dummy', {
      get peakCombo() {
        throw Error('unavailable');
      },
    }),
  ).toBe(false);
});
