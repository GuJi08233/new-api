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

import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import { WendaoContext } from '../context';
import ForgePityBar from './ForgePityBar';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

const view = {
  day: '2026-12-25',
  points: 4,
  max: 5,
  tempered: false,
  reward: { stone: 30, ore: 15 },
};

let rendered;
afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function show(data, send, busy = false, state = null) {
  const bar = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={state}>
        <ForgePityBar view={data} act={send} busy={busy} />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(bar);
    else rendered = create(bar);
  });
  return rendered.root;
}

function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

test('五格炉火按服务端进度点亮，温炉只提交所见 UTC 日期', () => {
  const send = mock();
  const root = show(view, send);
  const meter = root.findByProps({ role: 'progressbar' });
  expect(meter.props['aria-label']).toBe('器魂共鸣');
  expect(meter.props['aria-valuenow']).toBe(4);
  expect(meter.props['aria-valuemax']).toBe(5);
  expect(meter.children).toHaveLength(5);
  expect(meter.findAllByProps({ className: 'is-lit' })).toHaveLength(4);
  expect(content(root)).not.toContain('下次必触天火共鸣');
  expect(content(root)).toContain('灵石 +30 · 玄铁 +15');
  const button = root.findByType('button');
  expect(button.props.disabled).toBe(false);
  expect(content(button)).toBe('每日引火温炉');
  act(() => button.props.onClick());
  expect(send.mock.calls).toEqual([
    ['forge_temper', { expected_day: '2026-12-25' }],
  ]);
  show({ ...view, points: 5, tempered: true }, send);
  expect(meter.findAllByProps({ className: 'is-lit' })).toHaveLength(5);
  expect(content(root)).toContain('下次必触天火共鸣');
  expect(content(root)).toContain('必得灵宝或仙器');
  expect(button.props.disabled).toBe(true);
  expect(content(button)).toBe('今日已温炉');
  expect(content(root)).toContain('00:00 UTC');
});

test('满槽仍可领材料，消耗共鸣不重置温炉次数，跨日后恢复', () => {
  const send = mock();
  const root = show({ ...view, points: 5 }, send);
  const button = root.findByType('button');
  expect(content(root)).toContain('共鸣已满 · 免费领材料');
  expect(content(root)).not.toContain('共鸣 +1');
  expect(button.props.disabled).toBe(false);
  show({ ...view, points: 0, tempered: true }, send);
  expect(button.props.disabled).toBe(true);
  expect(content(root)).not.toContain('下次必触天火共鸣');
  expect(root.findAllByProps({ className: 'is-lit' })).toHaveLength(0);
  const next = { ...view, day: '2026-12-26', points: 0 };
  show(next, send, true);
  expect(button.props.disabled).toBe(true);
  show(next, send);
  expect(button.props.disabled).toBe(false);
  act(() => button.props.onClick());
  expect(send.mock.calls).toEqual([
    ['forge_temper', { expected_day: '2026-12-26' }],
  ]);
});

test('页面停留到 UTC 零点只刷新一次，服务端确认之前不开放新一天的温炉', () => {
  const send = mock();
  const syncTravelHero = mock();
  const midnight = Date.parse('2026-12-26T00:00:00Z') / 1000;
  const claimed = { ...view, tempered: true };
  const root = show(claimed, send, false, {
    now: midnight - 1,
    syncTravelHero,
  });
  expect(syncTravelHero).not.toHaveBeenCalled();
  show(claimed, send, false, {
    now: midnight,
    syncTravelHero,
    heroState: { loading: true },
  });
  expect(root.findByType('button').props.disabled).toBe(true);
  // 网络失败时允许手动重新读取，不能用昨日的日期提交温炉。
  show(claimed, send, false, {
    now: midnight + 1,
    syncTravelHero,
    heroState: { loading: false },
  });
  expect(syncTravelHero).toHaveBeenCalledTimes(1);
  const retry = root.findByType('button');
  expect(retry.props.disabled).toBe(false);
  act(() => retry.props.onClick());
  expect(syncTravelHero).toHaveBeenCalledTimes(2);
  expect(send).not.toHaveBeenCalled();
  show({ ...view, day: '2026-12-26' }, send, false, {
    now: midnight + 1,
    syncTravelHero,
  });
  expect(root.findByType('button').props.disabled).toBe(false);
});

test('旧视图或缺少日期、奖励时隐藏操作', () => {
  show(undefined, mock());
  expect(rendered.toJSON()).toBeNull();
  show({ ...view, day: '' }, mock());
  expect(rendered.toJSON()).toBeNull();
  show({ ...view, reward: undefined }, mock());
  expect(rendered.toJSON()).toBeNull();
});
