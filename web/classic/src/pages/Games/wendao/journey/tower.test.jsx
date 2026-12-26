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
import { beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zh from '../../../../i18n/locales/zh-CN.json';

const i18n = i18next.createInstance();
let TowerPanel;
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    initImmediate: false,
  });
  // 父面板依赖 Semi，延迟至集成测试初始化后加载，九宫卡片本身无需替换 UI 模块。
  ({ default: TowerPanel } = await import('./TowerPanel'));
});

test.each([
  ['未解锁', undefined],
  ['仅返回层数', { unlocked: true, floor: 0 }],
])(
  '无尽塔%s时可独立推演九宫，心跳保留选牌，战斗中禁止提交',
  async (_, tower) => {
    const initial = [1, 8, 3, 6, 7, 5, 4, 9, 2];
    const get = mock(async () => ({
      data: {
        day: '2026-12-25',
        initial,
        par: 3,
        done: false,
        solves: 0,
        milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
      },
    }));
    const post = mock();
    const onRefresh = mock();
    const panel = (now, battle) => (
      <I18nextProvider i18n={i18n}>
        <TowerPanel
          hero={{ now, tower, battle }}
          sealApi={{ get, post }}
          onRefresh={onRefresh}
        />
      </I18nextProvider>
    );
    let tree;
    try {
      act(() => {
        tree = create(panel(100));
      });
      expect(get).not.toHaveBeenCalled();
      await act(async () =>
        tree.root.findByProps({ className: 'wd-tseal-toggle' }).props.onClick(),
      );
      const cell = tree.root.findByProps({ 'data-cell': 1 });
      act(() => cell.props.onClick());
      const selected = cell.props;
      expect(selected['aria-pressed']).toBe(true);
      act(() => tree.update(panel(101)));
      expect(cell.props).toBe(selected);
      act(() => tree.update(panel(102, { active: true })));
      expect(cell.props.disabled).toBe(true);
      const submit = tree.root.findByProps({ className: 'wd-tseal-submit' });
      expect(submit.props.disabled).toBe(true);
      act(() => tree.update(panel(103)));
      expect(submit.props.disabled).toBe(false);
      expect(cell.props['aria-pressed']).toBe(true);
      expect(get).toHaveBeenCalledTimes(1);
      expect(post).not.toHaveBeenCalled();
      expect(onRefresh).not.toHaveBeenCalled();
    } finally {
      act(() => tree?.unmount());
    }
    expect(get.mock.calls[0][2].signal.aborted).toBe(true);
  },
);
