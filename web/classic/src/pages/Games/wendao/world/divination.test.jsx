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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';
import DailyDivinationCard from './DivinationCard';

const i18n = i18next.createInstance();
const day = '2024-01-03';
let card;

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zh } });
});

afterEach(() => act(() => card.unmount()));

function actions() {
  return card.root.findByProps({ className: 'wd-divination-content' });
}

function renderCard(divination, stone = 120) {
  const onAction = mock();
  act(() => {
    card = create(
      <I18nextProvider i18n={i18n}>
        <DailyDivinationCard
          divination={{ day, reroll_cost: 120, ...divination }}
          utcDay={day}
          stone={stone}
          onAction={onAction}
        />
      </I18nextProvider>,
    );
  });
  return onAction;
}

test('首签预览签礼，点击时带上页面日期', () => {
  const onAction = renderCard({
    lot: 0,
    can_draw: true,
    gift: { stone: 60, herb: 24, essence: 4 },
  });
  const button = actions().findByType('button');
  expect(button.children).toEqual(['诚心求签（今日免费）']);
  expect(button.props.disabled).toBe(false);
  expect(card.toJSON()).toMatchObject({ props: { 'aria-label': '每日问卦' } });
  expect(card.root.findByType('span').children).toEqual([
    '签礼 · 灵石 +60 · 灵草 +24 · 器魂 +4',
  ]);
  act(() => button.props.onClick());
  expect(onAction.mock.calls).toEqual([
    [{ action: 'divine_lot', expected_day: day }],
  ]);
});

for (const [lot, seal, blessing, bonus, effect] of [
  [1, '中平签', 'travel', 10, '今日出发的游历收益 +10%'],
  [2, '上签', 'alchemy', 4, '今日成丹品质分 +4'],
]) {
  test(`${seal}展示签语、祝福及改运报价，只提交改运动作和日期`, () => {
    const onAction = renderCard({ lot, blessing, bonus, can_reroll: true });
    const text = JSON.stringify(card.toJSON());
    expect(text).toContain(seal);
    expect(text).toContain(zh.translation[`wendao.divination.verse.${lot}`]);
    expect(text).toContain(effect);
    const button = actions().findByType('button');
    expect(button.children).toEqual(['焚香改运（消耗 120 灵石，至少升一档）']);
    expect(button.props.disabled).toBe(false);
    act(() => button.props.onClick());
    expect(onAction.mock.calls).toEqual([
      [{ action: 'reroll_lot', expected_day: day }],
    ]);
  });
}

test('上上签不再显示改运入口', () => {
  renderCard({ lot: 3, blessing: 'forge', bonus: 28, can_reroll: false });
  const text = JSON.stringify(card.toJSON());
  expect(text).toContain('上上签');
  expect(text).toContain('今日熔炼器魂 +28%');
  expect(actions().findAllByType('button')).toHaveLength(0);
});

test('改运后的上签保留祝福，不能再次焚香', () => {
  renderCard({
    lot: 2,
    blessing: 'cultivate',
    bonus: 18,
    rerolled: 1,
    can_reroll: false,
  });
  const text = JSON.stringify(card.toJSON());
  expect(text).toContain('今日已改运');
  expect(text).toContain('今日闭关与打坐修为 +18%');
  expect(actions().findAllByType('button')).toHaveLength(0);
});

test('灵石不足时展示差额并禁用焚香', () => {
  renderCard({ lot: 1, blessing: 'travel', bonus: 10, can_reroll: true }, 90);
  expect(actions().findByType('button').props.disabled).toBe(true);
  expect(card.root.findByType('small').children).toEqual(['还差 30 灵石']);
});

test('损坏的签面不泄露翻译键、异常数值或改运按钮', () => {
  renderCard({
    lot: 2,
    blessing: 'alchemy',
    bonus: 18,
    can_reroll: true,
  });
  expect(actions().findAllByType('button')).toHaveLength(0);
  expect(actions().findAllByType('strong')).toHaveLength(1);
  const text = JSON.stringify(card.toJSON());
  expect(text).toContain('无法核实今日卦象');
  expect(text).not.toContain('品质分');
  expect(text).not.toContain('wendao.divination.');
});

test('缺失签礼字段时仍能免费求签，不显示虚构或未插值的奖励', () => {
  const onAction = renderCard({ lot: 0, can_draw: true, gift: { stone: 30 } });
  expect(actions().findAllByType('span')).toHaveLength(0);
  act(() => actions().findByType('button').props.onClick());
  expect(onAction).toHaveBeenCalledWith({
    action: 'divine_lot',
    expected_day: day,
  });
});

test('余额未知不按零计算差额，改运按钮保持禁用', () => {
  const onAction = renderCard(
    { lot: 1, blessing: 'travel', can_reroll: true },
    NaN,
  );
  expect(actions().findByType('button').props.disabled).toBe(true);
  act(() => actions().findByType('button').props.onClick());
  expect(onAction).not.toHaveBeenCalled();
  const text = JSON.stringify(card.toJSON());
  expect(text).toContain('灵石余额未知');
  expect(text).not.toContain('还差');
});

test('超出安全整数的余额不能启用改运，顾问与操作栏保持一致', () => {
  const onAction = renderCard(
    { lot: 2, blessing: 'alchemy', bonus: 4, can_reroll: true },
    Number.MAX_SAFE_INTEGER + 1,
  );
  const button = actions().findByType('button');
  expect(button.props.disabled).toBe(true);
  act(() =>
    card.root
      .findByProps({ 'data-testid': 'divination-advisor-toggle' })
      .props.onClick(),
  );
  act(() => button.props.onClick());
  expect(onAction).not.toHaveBeenCalled();
  const text = JSON.stringify(card.toJSON());
  expect(text.match(/灵石余额未知/g)).toHaveLength(2);
  expect(text).not.toMatch(/还差|灵石足够/);
});
