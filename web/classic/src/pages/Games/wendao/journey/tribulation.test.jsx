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
import { beforeAll, afterEach, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import TribulationPanel from './TribulationPanel';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

let rendered;
afterEach(() => {
  act(() => rendered.unmount());
  rendered = null;
});

function renderTrial(trial, send, options = {}) {
  const trials = Array.from({ length: 6 }, () => ({
    step: 0,
    strike: 0,
    temper: 0,
    body_chance: 90,
  }));
  Object.assign(trials[0], trial);
  const panel = (
    <I18nextProvider i18n={i18n}>
      <TribulationPanel
        realm={1}
        view={{
          trials,
          ward_stone: 40,
          ward_bonus: 8,
          seal_hp: 15,
          seal_damage: 2,
        }}
        now={100}
        pills={{ heal: 1 }}
        stone={40}
        act={send}
        {...options}
      />
    </I18nextProvider>
  );
  act(() => {
    if (rendered) rendered.update(panel);
    else rendered = create(panel);
  });
}

function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

function button(label) {
  return rendered.root
    .findAllByType('button')
    .find(
      (node) =>
        content(node).includes(label) || node.props['aria-label'] === label,
    );
}

test('六境道印随境界解锁，补渡旧境按当前境界与所选道印报价', () => {
  const send = mock();
  renderTrial({}, send, { realm: 0 });
  expect(content(rendered.root)).toContain('筑基后可渡劫');
  expect(button('九重天雷渡劫').props.disabled).toBe(true);
  renderTrial({}, send, { realm: 2 });
  expect(content(rendered.root)).toContain('天劫道印 0/6');
  expect(content(rendered.root)).toContain('金丹紫电劫');
  expect(button('合体混沌劫').props.disabled).toBe(true);
  act(() => button('筑基青霄劫').props.onClick());
  act(() => button('灵石 ×40').props.onClick());
  act(() => button('布阵开启渡劫').props.onClick());
  expect(send.mock.calls).toEqual([
    [
      'tribulation_start',
      { expected_realm: 2, expected_step: 0, index: 1, item: 'stone' },
    ],
  ]);
});

test('布阵、应雷发出所见的操作序号，显示实际成功率、淬体和进度', () => {
  const send = mock();
  renderTrial({}, send);
  act(() => button('九重天雷渡劫').props.onClick());
  act(() => button('回春丹').props.onClick());
  act(() => button('布阵开启渡劫').props.onClick());
  renderTrial({ step: 1, strike: 1, warded: true, body_chance: 98 }, send);
  expect(content(rendered.root)).toContain('避雷阵已生效');
  const body = button('肉身硬抗·淬体');
  expect(content(body)).toContain('成功率 98% · 淬体 +2');
  act(() => body.props.onClick());
  renderTrial(
    { step: 2, strike: 2, temper: 2, warded: true, body_chance: 93 },
    send,
  );
  expect(content(rendered.root)).toContain('淬体 2/6');
  expect(
    rendered.root.findByProps({ role: 'progressbar' }).props['aria-valuenow'],
  ).toBe(1);
  const steady = button('引阵卸力·稳渡');
  expect(content(steady)).toContain('成功率 100% · 淬体 +1');
  act(() => steady.props.onClick());
  expect(send.mock.calls).toEqual([
    [
      'tribulation_start',
      { index: 1, expected_realm: 1, expected_step: 0, item: 'heal' },
    ],
    [
      'tribulation_strike',
      { index: 1, expected_realm: 1, expected_step: 1, option: 'body' },
    ],
    [
      'tribulation_strike',
      { index: 1, expected_realm: 1, expected_step: 2, option: 'steady' },
    ],
  ]);
});

test('受挫后倒计时，疗伤完毕可免费重渡，旧步骤号不复用', () => {
  const send = mock();
  const failed = { step: 4, ready_at: 112 };
  renderTrial(failed, send);
  act(() => button('九重天雷渡劫').props.onClick());
  expect(content(rendered.root)).toContain('12 秒后可重渡');
  expect(button('开启渡劫')).toBeUndefined();
  renderTrial(failed, send, { now: 112, stone: 39, pills: {} });
  expect(button('灵石 ×40').props.disabled).toBe(true);
  expect(button('回春丹').props.disabled).toBe(true);
  act(() => button('开启渡劫').props.onClick());
  expect(send.mock.calls).toEqual([
    [
      'tribulation_start',
      { index: 1, expected_realm: 1, expected_step: 4, item: '' },
    ],
  ]);
});

test('第三雷过后点亮道印，用服务端实收贺礼展示完美渡劫', () => {
  const send = mock();
  renderTrial({ step: 3, strike: 3, temper: 4, body_chance: 80 }, send);
  act(() => button('九重天雷渡劫').props.onClick());
  expect(content(rendered.root)).toContain('第三雷 · 斩心魔');
  act(() => button('肉身硬抗·淬体').props.onClick());
  renderTrial(
    {
      step: 4,
      temper: 6,
      seal: { perfect: true, stone: 320, essence: 14, lingzhi: 2 },
    },
    send,
  );
  expect(button('筑基青霄劫 · 道印已点亮')).toBeDefined();
  expect(content(rendered.root)).toContain('天劫道印 1/6');
  expect(content(rendered.root)).toContain('完美渡劫 · 道印点亮');
  expect(content(rendered.root)).toContain(
    '实收灵石 +320 · 器魂 +14 · 九叶灵芝 +2',
  );
  expect(content(rendered.root)).toContain('历练生命 +15 · 伤害 +2%');
  expect(button('开启渡劫')).toBeUndefined();
  expect(button('肉身硬抗·淬体')).toBeUndefined();
});

test('精简主角快照缺少渡劫数据时安全降级，恢复部分试炼数据后仍按需读盘', () => {
  const wardApi = { get: mock(), post: mock() };
  for (const view of [undefined, {}, { trials: [null] }]) {
    renderTrial({}, mock(), { view, wardApi });
    expect(rendered.toJSON()).toBeNull();
  }
  renderTrial({}, mock(), {
    view: { trials: [{ strike: 0, temper: 0 }] },
    wardApi,
  });
  const toggle = rendered.root.findByProps({ className: 'wd-ward-toggle' });
  expect(toggle.props['aria-expanded']).toBe(false);
  expect(wardApi.get).not.toHaveBeenCalled();
  expect(wardApi.post).not.toHaveBeenCalled();
});
