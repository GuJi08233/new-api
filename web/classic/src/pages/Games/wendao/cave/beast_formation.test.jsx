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

import React, { Profiler } from 'react';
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
import BeastFormationCard from './BeastFormationCard';

const i18n = i18next.createInstance();
const today = {
  day: '2026-12-24',
  enemies: [3, 1, 4],
  claimed: false,
  count: 9,
  perfect: 2,
  milestones: [
    { at: 3, lit: true },
    { at: 10, lit: false },
    { at: 25, lit: false },
  ],
};
const done = {
  ...today,
  claimed: true,
  count: 10,
  perfect: 3,
  milestones: [
    { at: 3, lit: true },
    { at: 10, lit: true },
    { at: 25, lit: false },
  ],
  result: {
    day: today.day,
    enemies: today.enemies,
    picks: [2, 0, 1],
    broken: [true, true, true],
    wins: 3,
    perfect: true,
    bonus_pct: 80,
    gain: { stone: 72, herb: 36, ore: 22 },
    essence: 9,
  },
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
  view,
  submit,
  {
    busy = false,
    state = null,
    clock = null,
    isActive = true,
    onRender = () => {},
  } = {},
) {
  const tree = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={state}>
        <WendaoClockContext.Provider value={clock}>
          <WendaoPanelContext.Provider value={{ isActive }}>
            <Profiler id='formation' onRender={onRender}>
              <BeastFormationCard view={view} busy={busy} act={submit} />
            </Profiler>
          </WendaoPanelContext.Provider>
        </WendaoClockContext.Provider>
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(tree);
    else rendered = create(tree);
  });
}

function label(node) {
  if (typeof node === 'string') return node;
  return node.children.map(label).join('');
}
const lanes = () => rendered.root.findAllByProps({ role: 'group' });
const pick = (lane, element) => lanes()[lane].findAllByType('button')[element];
const choose = (lane, element) =>
  act(() => pick(lane, element).props.onClick());
const buttons = () => rendered.root.findAllByType('button');
const deploy = () => buttons().at(-1);
const status = () => label(rendered.root.findByProps({ role: 'status' }));

test('五行阵眼按前中后提交，逐路预览克制和四档加成，重复选择与连点只发一次', async () => {
  const submit = mock(async () => null);
  show(today, submit);
  expect(lanes().map((lane) => lane.props['aria-label'])).toEqual([
    '前路',
    '中路',
    '后路',
  ]);
  expect(label(rendered.root)).toContain('金 → 木 → 土 → 水 → 火 → 金');
  for (const [i, enemy] of ['火', '木', '土'].entries()) {
    expect(label(lanes()[i])).toContain('敌阵 · ' + enemy);
    expect(lanes()[i].findAllByType('button')).toHaveLength(5);
  }
  expect(status()).toContain('0 / 3 路+0%');
  expect(deploy().props.disabled).toBe(true);
  choose(2, 1);
  expect(status()).toContain('1 / 3 路+20%');
  expect(label(lanes()[2])).toContain('木克土');
  expect(pick(1, 1).props.disabled).toBe(true);
  choose(1, 1);
  expect(pick(1, 1).props['aria-pressed']).toBe(false);
  choose(1, 0);
  expect(label(lanes()[1])).toContain('金克木');
  expect(status()).toContain('2 / 3 路+45%');
  await act(async () => deploy().props.onClick());
  expect(submit).not.toHaveBeenCalled();
  choose(0, 3);
  expect(label(lanes()[0])).toContain('火未克火');
  expect(deploy().props.disabled).toBe(false);
  choose(0, 2);
  expect(label(lanes()[0])).toContain('水克火');
  expect(status()).toContain('3 / 3 路+80%');
  expect(pick(0, 2).props['aria-pressed']).toBe(true);
  await act(async () => {
    await Promise.all([deploy().props.onClick(), deploy().props.onClick()]);
  });
  expect(submit).toHaveBeenCalledTimes(1);
  const [action, fields] = submit.mock.calls[0];
  expect(action).toBe('beast_formation');
  expect(fields).toEqual({
    expected_day: today.day,
    picks: [2, 0, 1],
    request_id: expect.any(String),
  });
  expect(fields.request_id.length).toBeGreaterThan(0);
  expect(fields.request_id.length).toBeLessThanOrEqual(64);
  await act(async () => deploy().props.onClick());
  expect(submit).toHaveBeenLastCalledWith(action, fields);
  choose(0, 2);
  expect(deploy().props.disabled).toBe(true);
  expect(pick(1, 2).props.disabled).toBe(false);
  choose(0, 4);
  await act(async () => deploy().props.onClick());
  expect(submit.mock.calls[2][1].request_id).not.toBe(fields.request_id);
  act(() => buttons().at(-2).props.onClick());
  expect(buttons().some((b) => b.props['aria-pressed'])).toBe(false);
  expect(deploy().props.disabled).toBe(true);
});

test('火克金、土克水，零克制也可演阵，忙碌或满仓时不能提交', async () => {
  const submit = mock();
  const view = { ...today, enemies: [0, 2, 3] };
  show(view, submit);
  choose(0, 3);
  choose(1, 4);
  expect(label(lanes()[0])).toContain('火克金');
  expect(label(lanes()[1])).toContain('土克水');
  choose(0, 0);
  choose(1, 2);
  choose(2, 3);
  expect(status()).toContain('0 / 3 路+0%');
  expect(deploy().props.disabled).toBe(false);
  show(view, submit, { busy: true });
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  await act(async () => deploy().props.onClick());
  show({ ...view, full: true }, submit);
  expect(status()).toContain('库房已满');
  expect(buttons().every((button) => button.props.disabled)).toBe(true);
  await act(async () => deploy().props.onClick());
  expect(submit).not.toHaveBeenCalled();
  show(view, submit);
  await act(async () => deploy().props.onClick());
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit.mock.calls[0][1].picks).toEqual([0, 2, 3]);
});

test('战报以服务端三路胜负和实收为准，刷新不再开放布阵，徽印随累计次数点亮', () => {
  const submit = mock();
  show(today, submit);
  choose(0, 4);
  show(done, submit);
  expect(buttons()).toHaveLength(0);
  expect(status()).toContain('破阵战报 · 攻破 3 / 3 路+80%三阵皆破');
  expect(status()).toContain('灵石 +72 · 灵草 +36 · 玄铁 +22 · 器魂 +9');
  expect(label(lanes()[0])).toContain('我方阵眼 · 水');
  expect(label(rendered.root)).toContain('累计演阵 10 次 · 三阵皆破 3 次');
  expect(
    rendered.root
      .findAllByProps({ role: 'img' })
      .map((b) => b.props['aria-label']),
  ).toEqual([
    '演阵 3 次徽印已点亮',
    '演阵 10 次徽印已点亮',
    '演阵 25 次可点亮徽印',
  ]);
  show(
    {
      ...done,
      result: {
        ...done.result,
        picks: [2, 0, 3],
        broken: [true, true, false],
        wins: 2,
        perfect: false,
        bonus_pct: 45,
        gain: { ore: 1 },
        essence: 0,
        capped: true,
      },
    },
    submit,
  );
  expect(label(lanes()[2])).toContain('火未克土');
  expect(status()).toContain('攻破 2 / 3 路+45%');
  expect(status()).not.toContain('三阵皆破');
  expect(status()).toContain('灵石 +0 · 灵草 +0 · 玄铁 +1 · 器魂 +0');
  expect(status()).toContain('库房空间不足');
  expect(submit).not.toHaveBeenCalled();
});

test('心跳不重绘，UTC 零点卸下旧阵，只请求一次摘要，刷新新盘后不保留选态', () => {
  let time = Date.parse('2026-12-24T23:59:58Z') / 1000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => time,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  const tick = () =>
    act(() => {
      time++;
      listeners.forEach((fn) => fn());
    });
  const onRender = mock();
  const state = { syncTravelHero: mock() };
  const submit = mock();
  show(today, submit, { state, clock, onRender });
  choose(0, 2);
  const renders = onRender.mock.calls.length;
  expect(renders).toBeGreaterThan(0);
  tick();
  expect(onRender).toHaveBeenCalledTimes(renders);
  expect(state.syncTravelHero).not.toHaveBeenCalled();
  tick();
  expect(lanes()).toHaveLength(0);
  expect(buttons()).toHaveLength(1);
  expect(label(buttons()[0])).toBe('刷新今日敌阵');
  expect(state.syncTravelHero).toHaveBeenCalledWith({ summary: true });
  tick();
  expect(state.syncTravelHero).toHaveBeenCalledTimes(1);
  act(() => buttons()[0].props.onClick());
  expect(state.syncTravelHero).toHaveBeenCalledTimes(2);
  show({ ...today, day: '2026-12-25' }, submit, { state, clock });
  expect(lanes()).toHaveLength(3);
  expect(pick(0, 2).props['aria-pressed']).toBe(false);
  expect(deploy().props.disabled).toBe(true);
  expect(submit).not.toHaveBeenCalled();
});

test('后台换日隐藏旧战报，恢复前台并空闲时再同步，缺失或错日数据不能提交', () => {
  const submit = mock();
  const state = {
    now: Date.parse('2026-12-25') / 1000,
    syncTravelHero: mock(),
  };
  show(done, submit, { state, isActive: false });
  expect(lanes()).toHaveLength(0);
  expect(label(rendered.root)).not.toContain('战报');
  show(done, submit, { state, busy: true });
  expect(state.syncTravelHero).not.toHaveBeenCalled();
  show(done, submit, { state });
  expect(state.syncTravelHero).toHaveBeenCalledTimes(1);
  for (const view of [
    undefined,
    { ...today, day: '2026-02-30' },
    { ...today, enemies: [0, 0, 1] },
    { ...today, enemies: [0, 3, 5] },
    { ...today, enemies: [null, 1, 2] },
    { ...today, milestones: null },
    { ...done, result: null },
    { ...done, result: { ...done.result, day: '2026-12-23' } },
    { ...done, result: { ...done.result, picks: [2, 0, 0] } },
  ]) {
    show(view, submit);
    expect(rendered.toJSON()).toBeNull();
  }
  expect(submit).not.toHaveBeenCalled();
});

test('演阵按钮触控区至少 44px，布局和样式隔离', () => {
  const css = parse(
    readFileSync(new URL('./beast_formation.css', import.meta.url), 'utf8'),
  );
  const touch = new Set();
  let containment;
  css.walkDecls((decl) => {
    if (decl.parent.selector === '.cv-formation' && decl.prop === 'contain')
      containment = decl.value;
    if (
      decl.parent.selector === '.cv-formation button' &&
      /^min-(height|width)$/.test(decl.prop)
    ) {
      expect(decl.value).toMatch(/^\d+px$/);
      expect(parseFloat(decl.value)).toBeGreaterThanOrEqual(44);
      touch.add(decl.prop);
    }
  });
  expect(touch.size).toBe(2);
  expect(containment).toBe('layout style');
});
