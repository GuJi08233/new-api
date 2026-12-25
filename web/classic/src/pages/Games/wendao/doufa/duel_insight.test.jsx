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
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext, WendaoContext } from '../context';
import DuelInsightCard from './DuelInsightCard';

const i18n = createInstance();
const today = { day: '2024-01-01', key: 'q03', answered: false, wins: 4 };
const solved = {
  ...today,
  answered: true,
  chosen: 0,
  correct: 0,
  wins: 5,
  commentary_key: 'wendao.duelInsight.q03.note',
  commentary: { 'zh-CN': '本局评注', en: 'A lesson from the master' },
};
let tree;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    keySeparator: false,
    resources: { 'zh-CN': zhCN, en },
  });
});

afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('zh-CN');
});

function render(element, now = 1704153599) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ now }}>{element}</WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const moves = () => tree.root.findAllByType('button');
const text = () => JSON.stringify(tree.toJSON());

test('未答只展示题面、应手与累计胜场，忙碌和同帧连点均不重交', async () => {
  let release;
  const send = mock(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const view = { ...solved, answered: false, wins: 4 };
  render(<DuelInsightCard view={view} act={send} busy />);
  expect(moves()).toHaveLength(3);
  expect(tree.root.findByProps({ role: 'group' }).props['aria-busy']).toBe(
    true,
  );
  expect(moves().every((button) => button.props.disabled)).toBe(true);
  await moves()[0].props.onClick();
  expect(send).not.toHaveBeenCalled();
  render(<DuelInsightCard view={view} act={send} />);
  expect(text()).toContain(i18n.t('wendao.duelInsight.q03.question'));
  expect(text()).toContain('累计拆招 4 胜');
  expect(text()).not.toContain('最优应手');
  expect(text()).not.toContain('你的应手');
  expect(text()).not.toContain('本局评注');
  for (const i of [0, 1, 2]) {
    expect(text()).toContain(i18n.t(`wendao.duelInsight.q03.choice${i}`));
    expect(moves()[i].props.className).toBe('');
  }
  const pending = moves()[0].props.onClick();
  await moves()[2].props.onClick();
  expect(send.mock.calls).toEqual([
    ['duel_insight_answer', { choice: 0, expected_day: today.day }],
  ]);
  release(null);
  await pending;
  expect(text()).not.toContain('本局评注');
});

test('揭晓正确的第零招，答对和答错均锁定并跟随语言切换评注', async () => {
  const send = mock();
  render(<DuelInsightCard view={solved} act={send} />);
  expect(text()).toContain('一招破局');
  expect(text()).toContain('累计拆招 5 胜');
  expect(text()).toContain('本局评注');
  expect(moves().every((button) => button.props.disabled)).toBe(true);
  expect(
    moves()[0]
      .findAllByType('small')
      .map((s) => s.children[0]),
  ).toEqual(['最优应手', '你的应手']);
  await moves()[1].props.onClick();
  expect(send).not.toHaveBeenCalled();
  render(
    <DuelInsightCard view={{ ...solved, chosen: 2, wins: 4 }} act={send} />,
  );
  expect(text()).toContain('惜差一招');
  expect(moves()[0].findByType('small').children).toEqual(['最优应手']);
  expect(moves()[2].findByType('small').children).toEqual(['你的应手']);
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  expect(text()).toContain(solved.commentary.en);
  expect(text()).not.toContain('本局评注');
});

test('不完整或错题的回执不会误报胜场或显示另一题的评注', () => {
  const send = mock();
  for (const view of [
    { ...today, answered: true },
    { ...solved, chosen: null },
    { ...solved, correct: 3 },
    { ...solved, answered: 'false' },
    { ...solved, day: 'invalid' },
    { ...solved, key: 'q13' },
  ]) {
    render(<DuelInsightCard view={view} act={send} />);
    expect(tree.toJSON()).toBeNull();
  }
  render(
    <DuelInsightCard
      view={{ ...solved, commentary_key: 'wendao.duelInsight.q04.note' }}
      act={send}
    />,
  );
  expect(text()).not.toContain('本局评注');
  expect(moves().every((button) => button.props.disabled)).toBe(true);
});

test('共用时钟跨 UTC 零点立即清理旧题与回执，写入结束再刷新，回拨时隐藏未来答卷', async () => {
  const refresh = mock();
  const send = mock();
  let now = 1704153599;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const card = (view, busy = false) => (
    <WendaoClockContext.Provider value={clock}>
      <DuelInsightCard view={view} act={send} busy={busy} onRefresh={refresh} />
    </WendaoClockContext.Provider>
  );
  render(card(solved, true));
  expect(text()).toContain('本局评注');
  act(() => {
    now = 1704153600;
    listeners.forEach((listener) => listener());
  });
  expect(tree.toJSON()).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
  render(card(solved));
  expect(tree.toJSON()).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(1);
  const next = { ...today, key: 'q04', day: '2024-01-02' };
  render(card(next));
  expect(text()).not.toContain('本局评注');
  await moves()[2].props.onClick();
  expect(send.mock.calls).toEqual([
    ['duel_insight_answer', { choice: 2, expected_day: next.day }],
  ]);
  act(() => {
    now = 1704153599;
    listeners.forEach((listener) => listener());
  });
  render(card({ ...solved, day: next.day }));
  expect(tree.toJSON()).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(2);
});

test('昨日的迟到请求不能阻塞今日提交，也不能解除今日的连点保护', async () => {
  const replies = [];
  const send = mock(() => new Promise((resolve) => replies.push(resolve)));
  render(<DuelInsightCard view={today} act={send} />);
  const first = moves()[1].props.onClick();
  const next = { ...today, key: 'q04', day: '2024-01-02' };
  render(<DuelInsightCard view={next} act={send} />, 1704153600);
  const second = moves()[0].props.onClick();
  expect(send).toHaveBeenCalledTimes(2);
  replies[0](solved);
  await first;
  expect(text()).not.toContain('本局评注');
  moves()[2].props.onClick();
  expect(send).toHaveBeenCalledTimes(2);
  replies[1](null);
  await second;
});

test('斗法选招页挂载拆招卡，旧视图和创角试剑不显示', async () => {
  // 先拦截依赖，再加载斗法页，避免无 DOM 环境静态执行页面依赖。
  mock.module('@douyinfe/semi-ui', () => ({}));
  const { default: Practice } = await import('./index');
  const send = mock();
  const hero = { class: 'warrior', duel_insight: today };
  render(<Practice hero={{ class: 'warrior' }} act={send} />);
  expect(text()).not.toContain('论道名局拆解');
  render(<Practice hero={hero} act={send} />);
  const card = tree.root.findByProps({ 'aria-label': '论道名局拆解' });
  await card.findAllByType('button')[1].props.onClick();
  expect(send.mock.calls).toEqual([
    ['duel_insight_answer', { choice: 1, expected_day: today.day }],
  ]);
  render(<Practice key='trial' hero={hero} act={send} trialMode />);
  expect(text()).not.toContain('论道名局拆解');
});
