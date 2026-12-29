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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import { FPS, createFight, step } from './engine';
import {
  buildPracticeSetup,
  countPracticeHitsTaken,
  getPracticeTargets,
} from './practice_targets';

const i18n = createInstance();
const rewards = [
  { key: 'footwork', stone: 150, essence: 8 },
  { key: 'combo', stone: 200, essence: 12 },
  { key: 'burst', stone: 250, essence: 15 },
  { key: 'cleave', stone: 300, essence: 20 },
  { key: 'graduation', stone: 500, essence: 30, herb: 120 },
];
let DoufaPractice;
let Fight;
let masteryTrialPassed;
let view;

beforeAll(async () => {
  // 无 DOM 的隔离测试必须在加载组件树前拦截 Semi UI。
  mock.module('@douyinfe/semi-ui', () => ({}));
  ({ default: DoufaPractice } = await import('./index'));
  ({ default: Fight } = await import('./Fight'));
  ({ masteryTrialPassed } = await import('./MasteryTrialsPanel'));
  await i18n.init({
    lng: 'zh-CN',
    keySeparator: false,
    resources: { 'zh-CN': zhCN },
  });
});
afterEach(() => {
  act(() => view?.unmount());
  view = null;
});

function renderPractice(action, { mask = 0, gift = false, ...props } = {}) {
  const hero = {
    class: 'warrior',
    mastery_trials: {
      mask,
      graduated: mask === 15,
      graduation_claimed: gift,
      rewards,
    },
  };
  const element = (
    <I18nextProvider i18n={i18n}>
      <DoufaPractice hero={hero} act={action} {...props} />
    </I18nextProvider>
  );
  act(() => {
    if (view) view.update(element);
    else view = create(element);
  });
}

const find = (id) => view.root.findAllByProps({ 'data-testid': id })[0];
const click = (id) => act(() => find(id).props.onClick());
const clickText = (text) =>
  act(() => view.root.findByProps({ children: i18n.t(text) }).props.onClick());

test('footwork counts damaging contacts separately from damage, attacks and blocked shots', () => {
  const encounter = getPracticeTargets(i18n.t).find(
    (item) => item.target === 'armored',
  );
  const fight = createFight(
    7,
    buildPracticeSetup({
      encounter,
      cls: 'warrior',
      heroProfile: { mods: { ward: 1 } },
    }),
  );
  const shot = {
    x: fight.p.x,
    y: fight.p.y,
    vx: 0,
    vy: 0,
    hostile: true,
    dmg: 17,
    r: 1000,
    life: 2,
  };
  fight.shots.push({ ...shot });
  step(fight, 0);
  expect(fight.p.ward).toBe(0);
  expect(countPracticeHitsTaken(fight.events)).toBe(0);
  fight.p.hurt = 0;
  fight.shots.push({ ...shot }, { ...shot });
  step(fight, 0);
  expect(fight).toMatchObject({ taken: 17, hits: 0 });
  expect(countPracticeHitsTaken(fight.events)).toBe(1);
});

test('each goal uses the selected target and a single run, including both burst thresholds', () => {
  const run = { hp: 1, tick: 20 * FPS, hitsTaken: 2, taken: 34, hits: 10 };
  expect(masteryTrialPassed('footwork', 'armored', run)).toBe(true);
  for (const fields of [
    { hp: 0 },
    { tick: run.tick - 1 },
    { hitsTaken: 3 },
    { hitsTaken: undefined },
  ]) {
    expect(
      masteryTrialPassed('footwork', 'armored', { ...run, ...fields }),
    ).toBe(false);
  }
  expect(masteryTrialPassed('footwork', 'dummy', run)).toBe(false);
  expect(masteryTrialPassed('combo', 'dummy', { hits: 40, peakCombo: 7 })).toBe(
    false,
  );
  expect(masteryTrialPassed('combo', 'dummy', { combo: 0, peakCombo: 8 })).toBe(
    true,
  );
  expect(masteryTrialPassed('burst', 'dummy', { dealt: 349, maxHit: 39 })).toBe(
    false,
  );
  expect(masteryTrialPassed('burst', 'dummy', { dealt: 350, maxHit: 15 })).toBe(
    true,
  );
  expect(masteryTrialPassed('burst', 'dummy', { dealt: 40, maxHit: 40 })).toBe(
    true,
  );
  expect(masteryTrialPassed('cleave', 'dummy', { kills: 4 })).toBe(false);
  expect(masteryTrialPassed('cleave', 'swarm', { kills: 3 })).toBe(false);
  expect(masteryTrialPassed('cleave', 'swarm', { kills: 4 })).toBe(true);
});

test('one click starts each timed trial, only explicit claims advance the seal and the last gift stays claimed', () => {
  const action = mock();
  renderPractice(action);
  expect(find('mastery-toggle').props['aria-expanded']).toBe(false);
  expect(find('mastery-toggle').findByType('strong').children).toEqual([
    '剑心试炼（0/4）',
  ]);
  click('mastery-toggle');
  expect(
    find('mastery-trials').findByProps({
      children: '灵石 +500 · 器魂 +30 · 灵草 +120',
    }),
  ).toBeTruthy();
  const cases = [
    [
      'footwork',
      'armored',
      { tick: 1200, stoppedEarly: true, hitsTaken: 2, taken: 22 },
    ],
    ['combo', 'dummy', { peakCombo: 8, dealt: 400 }],
    ['burst', 'dummy', { maxHit: 40, dealt: 120 }],
    ['cleave', 'swarm', { kills: 4 }],
  ];
  for (const [index, [key, target, stats]] of cases.entries()) {
    click('mastery-start-' + key);
    const fight = view.root.findByType(Fight).props;
    expect(fight.durationTicks).toBe(30 * FPS);
    expect(fight.setup.practiceTarget).toBe(target);
    expect(fight.showHitsTaken).toBe(index === 0);
    act(() => fight.onFinish({ hp: 50, tick: 1800, ...stats }));
    expect(find('mastery-claim-graduation')).toBeUndefined();
    expect(action).toHaveBeenCalledTimes(index);
    const button = 'mastery-claim-' + key;
    expect(find(button).children).toEqual(['领取首通赏赐']);
    click(button);
    expect(action).toHaveBeenLastCalledWith('claim_mastery_trial', { index });
    renderPractice(action, { mask: (1 << index) - 1, busy: true });
    expect(find(button).props.disabled).toBe(true);
    renderPractice(action, { mask: (1 << (index + 1)) - 1 });
    expect(find(button)).toBeUndefined();
    if (index < 3) clickText('wendao.masteryTrials.back');
  }
  click('mastery-claim-graduation');
  expect(action).toHaveBeenLastCalledWith('claim_mastery_trial', { index: 4 });
  renderPractice(action, { mask: 15, gift: true });
  clickText('wendao.masteryTrials.back');
  expect(find('mastery-toggle').findByType('strong').children).toEqual([
    '剑心试炼（4/4）',
  ]);
  expect(
    find('mastery-toggle').findByProps({ children: '剑心初成' }),
  ).toBeTruthy();
  expect(find('mastery-claim-graduation')).toBeUndefined();
  click('mastery-start-combo');
  act(() =>
    view.root
      .findByType(Fight)
      .props.onFinish({ hp: 1, tick: 1800, peakCombo: 30 }),
  );
  expect(find('mastery-claim-combo')).toBeUndefined();
  expect(action).toHaveBeenCalledTimes(5);
});

test('a failed run can be retried and the earned claim survives a return to the picker', () => {
  const action = mock();
  renderPractice(action);
  click('mastery-toggle');
  click('mastery-start-combo');
  const finish = (peakCombo) =>
    act(() =>
      view.root.findByType(Fight).props.onFinish({
        hp: 1,
        tick: 1800,
        dealt: 800,
        peakCombo,
      }),
    );
  finish(7);
  expect(find('mastery-claim-combo')).toBeUndefined();
  expect(find('mastery-claim-burst')).toBeUndefined();
  clickText('再来一次');
  finish(8);
  clickText('wendao.masteryTrials.back');
  expect(find('mastery-claim-combo')).toBeTruthy();
  expect(find('mastery-claim-burst')).toBeUndefined();
  click('mastery-claim-combo');
  expect(action).toHaveBeenCalledWith('claim_mastery_trial', { index: 1 });
});

test('regular practice, exits and the pre-creation trial do not grant mastery', () => {
  const action = mock();
  renderPractice(action);
  click('mastery-toggle');
  click('mastery-start-burst');
  act(() => view.root.findByType(Fight).props.onExit());
  act(() =>
    view.root.findByProps({ theme: 'solid', block: true }).props.onClick(),
  );
  act(() =>
    view.root
      .findByType(Fight)
      .props.onFinish({ hp: 10, tick: 1800, dealt: 500 }),
  );
  expect(find('mastery-trials')).toBeUndefined();
  clickText('换个搭配');
  if (!find('mastery-toggle').props['aria-expanded']) click('mastery-toggle');
  expect(find('mastery-claim-burst')).toBeUndefined();
  renderPractice(action, { trialMode: true, initialClass: 'warrior' });
  expect(find('mastery-trials')).toBeUndefined();
  expect(action).not.toHaveBeenCalled();
});

test('an unclaimed graduation gift is available when returning with four saved clears', () => {
  const action = mock();
  renderPractice(action, { mask: 15 });
  expect(find('mastery-toggle').props['aria-expanded']).toBe(true);
  click('mastery-claim-graduation');
  expect(action).toHaveBeenCalledWith('claim_mastery_trial', { index: 4 });
  renderPractice(action, { mask: 15, gift: true });
  expect(find('mastery-claim-graduation')).toBeUndefined();
});

test('打开顾问、开始试炼、查看战果和返回选项共用同一份快照', () => {
  const action = mock();
  let reads = 0;
  const saved = {
    mask: 0,
    graduated: false,
    graduation_claimed: false,
    get rewards() {
      if (++reads > 1) throw new Error('rewards read twice');
      return rewards;
    },
  };
  renderPractice(action, { hero: { class: 'warrior', mastery_trials: saved } });
  click('mastery-advisor-toggle');
  expect(find('mastery-advisor-recommendation').children).toContain(
    '下一项挑战：身法闪避试炼',
  );
  click('mastery-toggle');
  click('mastery-start-combo');
  act(() =>
    view.root
      .findByType(Fight)
      .props.onFinish({ hp: 50, tick: 1800, peakCombo: 8 }),
  );
  click('mastery-advisor-toggle');
  expect(find('mastery-advisor-recommendation').children).toContain(
    '灵石 +200 · 器魂 +12',
  );
  clickText('wendao.masteryTrials.back');
  expect(find('mastery-claim-combo')).toBeTruthy();
  expect(reads).toBe(1);
  expect(action).not.toHaveBeenCalled();
});

test('不完整或已失效的主角快照只能查看提示，不能操作或显示领取完成', () => {
  const action = mock();
  for (const mastery_trials of [
    { mask: 15 },
    { mask: 15, graduated: true, rewards },
    {
      mask: 15,
      graduated: true,
      graduation_claimed: false,
      rewards,
      expired: true,
    },
    {
      mask: 0,
      graduated: false,
      graduation_claimed: false,
      rewards: [null, ...rewards.slice(1)],
    },
  ]) {
    renderPractice(action, { hero: { class: 'warrior', mastery_trials } });
    if (!find('mastery-advisor-toggle').props['aria-expanded'])
      click('mastery-advisor-toggle');
    expect(find('mastery-advisor-report')).toBeTruthy();
    expect(find('mastery-advisor-recommendation')).toBeUndefined();
    expect(find('mastery-toggle')).toBeUndefined();
    expect(find('mastery-claim-graduation')).toBeUndefined();
    expect(
      view.root.findAllByProps({
        children: i18n.t('games.wendao.masteryAdvisor.complete'),
      }),
    ).toHaveLength(0);
  }
  expect(action).not.toHaveBeenCalled();
});
