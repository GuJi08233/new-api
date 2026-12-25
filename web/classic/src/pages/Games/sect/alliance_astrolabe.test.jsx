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
import { beforeAll, expect, mock, test } from 'bun:test';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, create } from 'react-test-renderer';
import zhCN from '../../../i18n/locales/zh-CN.json';
import AllianceAstrolabePanel from './AllianceAstrolabePanel';

const i18n = createInstance();

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
});

function chart({ infused = false, points = 8, participated = true } = {}) {
  return {
    week: '2027-W01',
    day: '2027-01-04',
    points,
    target: 15,
    infused,
    participated,
    infuse_reward: { stone: 30, rep: 3 },
    infuse_contribution: 6,
    tiers: [3, 8, 15].map((target, index) => ({
      target,
      reached: points >= target,
      claimed: index === 0 && points >= target,
      contribution: [10, 18, 30][index],
      reward: { stone: [50, 90, 140][index], herb: [10, 20, 35][index] },
    })),
  };
}

function panel(props) {
  return (
    <I18nextProvider i18n={i18n}>
      <AllianceAstrolabePanel {...props} />
    </I18nextProvider>
  );
}

test('星盘面板使用原生控件显示圆环进度与三档礼', async () => {
  const onInfuse = mock();
  const onClaim = mock();
  const rendered = create(panel({ astrolabe: chart(), onInfuse, onClaim }));
  try {
    const root = rendered.root.findByProps({
      'data-testid': 'alliance-astrolabe',
    });
    const progress = root.findByProps({ className: 'sc-astrolabe-progress' });
    expect(progress.props['aria-valuenow']).toBe(8);
    expect(
      root.findAll(
        ({ props }) =>
          typeof props.className === 'string' &&
          /^sc-astrolabe-tier(?:\s|$)/.test(props.className),
      ),
    ).toHaveLength(3);
    const infuse = root.findByProps({ className: 'sc-astrolabe-action' });
    expect(infuse.props.disabled).toBe(false);
    await act(async () => infuse.props.onClick());
    expect(onInfuse).toHaveBeenCalledWith({
      expected_day: '2027-01-04',
      expected_week: '2027-W01',
    });
    const claim = root.findAllByProps({ className: 'sc-astrolabe-claim' });
    expect(claim[0].props.disabled).toBe(true);
    expect(claim[1].props.disabled).toBe(false);
    await act(async () => claim[1].props.onClick());
    expect(onClaim).toHaveBeenCalledWith({
      expected_week: '2027-W01',
      tier: 1,
    });
  } finally {
    rendered.unmount();
  }
});

test('当日已注灵或尚未参与时按钮分别锁定', () => {
  const rendered = create(
    panel({ astrolabe: chart({ infused: true, participated: true }) }),
  );
  try {
    expect(
      rendered.root.findByProps({ className: 'sc-astrolabe-action' }).props
        .disabled,
    ).toBe(true);
  } finally {
    rendered.unmount();
  }
  const noParticipant = create(
    panel({ astrolabe: chart({ points: 15, participated: false }) }),
  );
  try {
    const buttons = noParticipant.root.findAllByProps({
      className: 'sc-astrolabe-claim',
    });
    expect(buttons.every((button) => button.props.disabled)).toBe(true);
  } finally {
    noParticipant.unmount();
  }
});

test('旧快照隐藏星盘，忙碌时锁定所有操作，领奖遵从服务端资格', () => {
  const onRefresh = mock();
  const rendered = create(panel({}));
  try {
    expect(rendered.toJSON()).toBeNull();
    const astrolabe = chart({ points: 16 });
    astrolabe.tiers[1].claimable = false;
    rendered.update(panel({ astrolabe, busy: true, onRefresh }));
    const buttons = rendered.root.findAllByType('button');
    expect(buttons).toHaveLength(5);
    expect(buttons.every((button) => button.props.disabled)).toBe(true);
    rendered.update(panel({ astrolabe, onRefresh }));
    const tiers = rendered.root.findAllByProps({
      className: 'sc-astrolabe-claim',
    });
    expect(tiers.map((button) => button.props.disabled)).toEqual([
      true,
      true,
      false,
    ]);
    expect(
      rendered.root
        .findAllByProps({ role: 'progressbar' })
        .map((bar) => bar.props['aria-valuenow']),
    ).toEqual([15, 3, 8, 15]);
    rendered.root
      .findByProps({ className: 'sc-astrolabe-refresh' })
      .props.onClick();
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(rendered.toJSON())).toContain(
      '灵石 +30 · 声望 +3 · 贡献 +6',
    );
  } finally {
    rendered.unmount();
  }
});
