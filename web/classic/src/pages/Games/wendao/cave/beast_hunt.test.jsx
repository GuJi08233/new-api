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
import { readFileSync } from 'node:fs';
import { parse } from 'postcss';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import {
  WendaoClockContext,
  WendaoContext,
  WendaoPanelContext,
} from '../context';
import BeastHuntCard from './BeastHuntCard';

const i18n = i18next.createInstance();
const today = {
  day: '2026-12-24',
  limit: 5,
  remaining: 5,
  found: 0,
  total: 3,
  cells: [],
};
let rendered;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    interpolation: { escapeValue: false },
  });
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function show(
  hunt,
  submit,
  { busy = false, state = null, clock = null, isActive = true } = {},
) {
  const card = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={state}>
        <WendaoClockContext.Provider value={clock}>
          <WendaoPanelContext.Provider value={{ isActive }}>
            <BeastHuntCard hunt={hunt} act={submit} busy={busy} />
          </WendaoPanelContext.Provider>
        </WendaoClockContext.Provider>
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(card);
    else rendered = create(card);
  });
}

const buttons = () => rendered.root.findAllByType('button');
const progress = () => rendered.root.findByProps({ role: 'progressbar' }).props;
const status = () =>
  rendered.root
    .findByProps({ role: 'status' })
    .children.map((node) => node.children.join(''));

test('空盘只显示地形，首尾格按 0..15 原样提交，忙碌和连点不会多发或先行揭格', async () => {
  const submit = mock(async () => null);
  show(today, submit, { busy: true });
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  await act(async () => buttons()[0].props.onClick());
  expect(submit).not.toHaveBeenCalled();
  show(today, submit);
  expect(buttons()).toHaveLength(16);
  expect(progress()['aria-valuenow']).toBe(0);
  expect(progress()['aria-valuemax']).toBe(3);
  for (const button of buttons()) {
    expect(button.props['aria-label']).toEndWith('嗅探');
    expect(button.props.disabled).toBe(false);
    expect(button.findByType('svg').props['aria-hidden']).toBe('true');
  }
  expect(buttons()[0].props['aria-label']).toBe('第 1 行第 1 列 · 嗅探');
  expect(buttons()[15].props['aria-label']).toBe('第 4 行第 4 列 · 嗅探');
  await act(async () => {
    await Promise.all([
      buttons()[0].props.onClick(),
      buttons()[15].props.onClick(),
    ]);
  });
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith('beast_sniff', {
    cell: 0,
    expected_day: today.day,
  });
  expect(buttons()[0].props.disabled).toBe(false);
  expect(rendered.root.findByType('strong').children).toEqual([
    '剩余嗅探 5 / 5',
  ]);
  await act(async () => buttons()[15].props.onClick());
  expect(submit).toHaveBeenLastCalledWith('beast_sniff', {
    cell: 15,
    expected_day: today.day,
  });
});

test('按服务端记录恢复非连续格，四种提示各有独立图标和文字，已探格不可重复提交', async () => {
  const submit = mock();
  const cells = [
    { cell: 14, hint: 'hot' },
    { cell: 0, hint: 'warm' },
    { cell: 8, hint: 'cool' },
    { cell: 3, hint: 'found', herb: 2, capped: true },
  ];
  show({ ...today, remaining: 1, found: 1, cells }, submit);
  const symbols = new Set();
  for (const [i, label] of ['炙热', '温热', '微凉', '灵宝'].entries()) {
    const tile = buttons()[cells[i].cell];
    expect(tile.props.disabled).toBe(true);
    expect(tile.props['aria-label']).toEndWith(label);
    expect(tile.findByType('span').children).toContain(label);
    symbols.add(tile.findByType('svg').props.className);
    await act(async () => tile.props.onClick());
  }
  expect(symbols.size).toBe(4);
  expect(submit).not.toHaveBeenCalled();
  expect(buttons().filter((tile) => !tile.props.disabled)).toHaveLength(12);
  expect(progress()['aria-valuenow']).toBe(1);
  expect(status()).toEqual([
    '第 1 行第 4 列 · 灵宝',
    '灵草 +2',
    '库房已满，超出部分未入库',
  ]);

  show(
    {
      ...today,
      remaining: 0,
      found: 1,
      cells: [...cells, { cell: 5, hint: 'hot' }],
    },
    submit,
  );
  expect(status()).toEqual(['第 2 行第 2 列 · 炙热', '今日嗅探次数已用完']);
  expect(buttons().every((tile) => tile.props.disabled)).toBe(true);
  await act(async () => buttons()[15].props.onClick());
  expect(submit).not.toHaveBeenCalled();
});

test('挖齐三宝立即收盘，满仓仍显示全收礼且只展示实收资源', () => {
  const cells = [0, 9, 6].map((cell) => ({ cell, hint: 'found', herb: 10 }));
  cells[2] = { ...cells[2], bonus: true, stone: 20 };
  show({ ...today, remaining: 0, found: 3, cells }, mock());
  expect(progress()['aria-valuenow']).toBe(3);
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  expect(status()).toEqual([
    '第 2 行第 3 列 · 灵宝',
    '三宝齐聚 · 全收礼',
    '灵草 +10',
    '灵石 +20',
  ]);
  const full = [
    ...cells.slice(0, 2),
    { cell: 6, hint: 'found', bonus: true, capped: true },
  ];
  show({ ...today, remaining: 0, found: 3, cells: full }, mock());
  expect(status()).toEqual([
    '第 2 行第 3 列 · 灵宝',
    '三宝齐聚 · 全收礼',
    '库房已满，超出部分未入库',
  ]);
});

test('UTC 零点自动清空旧盘与收据，同步失败可重试，服务器换日后才开放新盘', async () => {
  let time = Date.parse('2026-12-24T23:59:59Z') / 1000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => time,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const submit = mock();
  const syncTravelHero = mock(async () => {});
  const state = { syncTravelHero };
  const old = {
    ...today,
    remaining: 4,
    found: 1,
    cells: [{ cell: 0, hint: 'found', herb: 10 }],
  };
  show(old, submit, { state, clock });
  expect(status()).toContain('灵草 +10');
  expect(syncTravelHero).not.toHaveBeenCalled();
  act(() => {
    time += 1;
    listeners.forEach((notify) => notify());
  });
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(rendered.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  expect(rendered.root.findAllByProps({ role: 'progressbar' })).toHaveLength(0);
  expect(buttons()).toHaveLength(1);
  expect(buttons()[0].children).toEqual(['刷新今日秘境']);
  await act(async () => buttons()[0].props.onClick());
  expect(syncTravelHero).toHaveBeenCalledTimes(2);
  expect(submit).not.toHaveBeenCalled();
  show({ ...today, day: '2026-12-25' }, submit, { state, clock });
  expect(buttons()).toHaveLength(16);
  expect(progress()['aria-valuenow']).toBe(0);
  await act(async () => buttons()[0].props.onClick());
  expect(submit).toHaveBeenCalledWith('beast_sniff', {
    cell: 0,
    expected_day: '2026-12-25',
  });
});

test('后台或忙碌时换日即隐藏旧盘，恢复后只同步一次，不代玩家提交', () => {
  const submit = mock();
  const syncTravelHero = mock();
  const state = {
    now: Date.parse('2026-12-25T00:00:00Z') / 1000,
    syncTravelHero,
  };
  const board = { ...today, remaining: 4, cells: [{ cell: 12, hint: 'cool' }] };
  show(board, submit, { state, isActive: false });
  expect(buttons()).toHaveLength(1);
  expect(rendered.root.findAllByProps({ role: 'group' })).toHaveLength(0);
  show(board, submit, { state, busy: true });
  expect(buttons()[0].props.disabled).toBe(true);
  expect(syncTravelHero).not.toHaveBeenCalled();
  show(board, submit, { state });
  expect(syncTravelHero).toHaveBeenCalledWith({ summary: true });
  // 迟到的旧日回包不能恢复盘面，也不能触发循环请求。
  show({ ...board }, submit, { state: { ...state, now: state.now + 1 } });
  expect(buttons()).toHaveLength(1);
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalled();
});

test('没有寻宝视图或快照不完整时不开放新盘', () => {
  for (const hunt of [
    undefined,
    { ...today, day: 'invalid' },
    { ...today, cells: null },
  ]) {
    show(hunt, mock());
    expect(rendered.toJSON()).toBeNull();
  }
});

test('四列方格与刷新按钮触控区至少 44px，轻量与减弱动效均关闭揭格动画', () => {
  const css = parse(
    readFileSync(new URL('./beast_hunt.css', import.meta.url), 'utf8'),
  );
  let columns;
  const touch = new Set();
  const animated = new Set();
  const reduced = new Set();
  const lite = new Set();
  css.walkDecls((decl) => {
    const rule = decl.parent;
    for (const selector of rule.selectors) {
      if (
        selector === '.wd-hunt-map' &&
        decl.prop === 'grid-template-columns'
      ) {
        columns = decl.value;
      }
      if (
        ['.wd-hunt-cell', '.wd-hunt-refresh'].includes(selector) &&
        /^min-(height|width)$/.test(decl.prop)
      ) {
        expect(decl.value).toMatch(/^\d+px$/);
        expect(parseFloat(decl.value)).toBeGreaterThanOrEqual(44);
        touch.add(selector + decl.prop);
      }
      if (!decl.prop.startsWith('animation')) continue;
      expect(decl.value).not.toContain('infinite');
      if (decl.value !== 'none') animated.add(selector);
      else if (rule.parent.params === '(prefers-reduced-motion: reduce)')
        reduced.add(selector);
      else if (selector.startsWith("[data-motion='lite'] "))
        lite.add(selector.slice("[data-motion='lite'] ".length));
    }
  });
  expect(columns).toMatch(/^repeat\(4,/);
  expect(touch.size).toBe(4);
  expect(animated.size).toBeGreaterThan(0);
  expect(reduced).toEqual(animated);
  expect(lite).toEqual(animated);
});
