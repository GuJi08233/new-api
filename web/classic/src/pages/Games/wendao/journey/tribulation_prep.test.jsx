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
import TribulationPanel from './TribulationPanel';
import TribulationPrepCard from './TribulationPrepCard';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

const preview = {
  realm: 1,
  strike: 1,
  readiness: 90,
  grade: 'A',
  resistance: 0,
  hp_margin: 166,
  hp_cap: 600,
  defense_margin: 2,
  defense_cap: 5,
  tips: [
    { key: 'steady', target: 'tribulation' },
    { key: 'heal', target: 'tribulation' },
    { key: 'spring', target: 'rooms', n: 3 },
  ],
};

const view = {
  trials: Array.from({ length: 6 }, () => ({
    step: 0,
    strike: 0,
    temper: 0,
    body_chance: 90,
  })),
  ward_stone: 40,
  ward_bonus: 8,
  seal_hp: 15,
  seal_damage: 2,
};

let rendered;
afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
});

function render(component) {
  const tree = <I18nextProvider i18n={i18n}>{component}</I18nextProvider>;
  act(() => {
    if (rendered) rendered.update(tree);
    else rendered = create(tree);
  });
  return rendered.root;
}

function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

test('预演显示本雷的真实硬抗率与避雷阵收益，护心和气血分开计量', () => {
  const prep = {
    ...preview,
    realm: 3,
    strike: 2,
    grade: 'A',
    readiness: 93,
    resistance: 8,
    tips: [preview.tips[0]],
  };
  const root = render(<TribulationPrepCard prep={prep} />);
  const text = content(root);
  expect(text).toContain('备战评级 A');
  expect(text).toContain('元婴赤阳劫');
  expect(text).toContain('第二雷 · 凝神');
  expect(text).toContain('避雷阵 +8 个百分点');
  expect(text).toContain('93%');
  expect(text).toContain('天雷不消耗气血或护心次数');
  const dial = root.findByProps({ role: 'meter' });
  expect(dial.props['aria-valuenow']).toBe(93);
  expect(dial.findAllByType('circle')[1].props.strokeDashoffset).toBe(7);
  expect(
    root.findAllByType('meter').map(({ props }) => [props.value, props.max]),
  ).toEqual([
    [166, 600],
    [2, 5],
  ]);
});

test('角色抽屉中的旧境建议只展开正确天劫，仍需确认才消耗材料', () => {
  const send = mock();
  const go = mock();
  const root = render(
    <TribulationPanel
      realm={3}
      view={view}
      prep={preview}
      now={0}
      pills={{ heal: 1 }}
      stone={40}
      act={send}
      onGo={go}
    />,
  );
  const tips = root.findAllByProps({ className: 'jn-prep-tip' });
  expect(tips).toHaveLength(3);
  expect(content(tips[1])).toContain('硬抗成功率提高 8 个百分点');
  act(() => tips[1].props.onClick());
  expect(
    root.findByProps({ 'aria-label': '筑基青霄劫' }).props['aria-pressed'],
  ).toBe(true);
  const heal = root.findByProps({ 'data-prep': 'heal' });
  expect(heal.props['aria-pressed']).toBe(false);
  expect(send).not.toHaveBeenCalled();
  expect(go).not.toHaveBeenCalled();
  act(() => heal.props.onClick());
  act(() =>
    root.findByProps({ className: 'jn-thunder-start' }).props.onClick(),
  );
  expect(send.mock.calls).toEqual([
    [
      'tribulation_start',
      { expected_realm: 3, index: 1, expected_step: 0, item: 'heal' },
    ],
  ]);
  act(() => tips[2].props.onClick());
  expect(go.mock.calls).toEqual([[{ part: 'cave', view: 'rooms' }]]);
});

test('建议遵守服务端顺序和三条上限，丹房、历练地图与布阵入口都可到达', () => {
  const onGo = mock();
  const onPrepare = mock();
  const prep = {
    ...preview,
    tips: [
      { key: 'stone', target: 'tribulation', n: 40 },
      { key: 'brew', target: 'alchemy' },
      { key: 'gather', target: 'map', n: 12 },
      preview.tips[2],
    ],
  };
  const card = (busy) => (
    <TribulationPrepCard
      prep={prep}
      wardBonus={8}
      onGo={onGo}
      onPrepare={onPrepare}
      busy={busy}
    />
  );
  const root = render(card(false));
  const buttons = root.findAllByType('button');
  expect(buttons).toHaveLength(3);
  expect(content(buttons[0])).toContain('用 40 灵石布阵');
  expect(content(buttons[2])).toContain('还差 12 灵石');
  for (const button of buttons) act(() => button.props.onClick());
  expect(onPrepare.mock.calls).toEqual([['stone']]);
  expect(onGo.mock.calls).toEqual([
    [{ part: 'sect', tab: 'alchemy' }],
    [{ part: 'journey', tab: 'map' }],
  ]);
  render(card(true));
  expect(
    root.findAllByType('button').every((button) => button.props.disabled),
  ).toBe(true);
});

test('冷却倒计时不重绘表盘，到期恢复操作，实际应雷时更新风险', () => {
  const failed = {
    ...view,
    trials: [{ ...view.trials[0], ready_at: 60 }, ...view.trials.slice(1)],
  };
  const panel = (now, prep = preview) => (
    <TribulationPanel realm={1} view={failed} prep={prep} now={now} />
  );
  const root = render(panel(20));
  act(() =>
    root.findByProps({ className: 'jn-thunder-heading' }).props.onClick(),
  );
  const dial = () => root.findByProps({ role: 'meter' }).props;
  const before = dial();
  expect(content(root)).toContain('40 秒后可重渡');
  expect(
    root.findAllByProps({ className: 'jn-prep-tip' })[0].props.disabled,
  ).toBe(true);
  render(panel(21));
  expect(content(root)).toContain('39 秒后可重渡');
  expect(dial()).toBe(before);
  render(panel(60));
  expect(
    root.findAllByProps({ className: 'jn-prep-tip' })[0].props.disabled,
  ).toBe(false);
  render(
    panel(61, {
      ...preview,
      strike: 3,
      readiness: 80,
      grade: 'C',
      tips: [preview.tips[0]],
    }),
  );
  expect(dial()['aria-valuenow']).toBe(80);
  expect(content(root)).toContain('备战评级 C');
});

test('旧响应无卡片，未解锁不提供操作，六印圆满不虚构下一道雷', () => {
  const root = render(<TribulationPanel realm={1} view={view} />);
  expect(content(root)).not.toContain('渡劫预演');
  render(<TribulationPrepCard prep={{ ...preview, locked: true }} />);
  expect(content(rendered.root)).toContain('突破到此境后解锁');
  expect(rendered.root.findAllByType('button')).toHaveLength(0);
  render(
    <TribulationPrepCard
      prep={{ complete: true, readiness: 100, grade: 'S' }}
    />,
  );
  expect(content(rendered.root)).toContain('六境道印已齐，渡劫圆满');
  expect(content(rendered.root)).toContain('备战评级 S');
  expect(content(rendered.root)).not.toContain('wendao.');
  expect(rendered.root.findAllByType('button')).toHaveLength(0);
  expect(rendered.root.findAllByProps({ role: 'meter' })).toHaveLength(0);
});

test('异常雷次不展示错误操作，旧响应中的未知建议不能改变焦点或跳转', () => {
  const send = mock();
  const invalid = {
    ...view,
    trials: [{ ...view.trials[0], strike: 4 }, ...view.trials.slice(1)],
  };
  const root = render(
    <TribulationPanel
      realm={1}
      view={invalid}
      prep={{ ...preview, strike: 0, readiness: 0 }}
      now={0}
      act={send}
    />,
  );
  act(() =>
    root.findByProps({ className: 'jn-thunder-heading' }).props.onClick(),
  );
  expect(root.findAllByProps({ role: 'meter' })).toHaveLength(0);
  expect(root.findAllByProps({ className: 'jn-thunder-rite' })).toHaveLength(0);
  expect(content(root)).not.toContain('wendao.');
  expect(send).not.toHaveBeenCalled();

  const onGo = mock();
  render(
    <TribulationPrepCard
      prep={{
        ...preview,
        tips: [
          null,
          { key: 'unknown', target: 'tribulation' },
          { key: 'heal', target: 'map' },
          { key: 'brew', target: 'constructor' },
          preview.tips[2],
        ],
      }}
      onGo={onGo}
    />,
  );
  const buttons = rendered.root.findAllByType('button');
  expect(buttons).toHaveLength(1);
  act(() => buttons[0].props.onClick());
  expect(onGo.mock.calls).toEqual([[{ part: 'cave', view: 'rooms' }]]);
});
