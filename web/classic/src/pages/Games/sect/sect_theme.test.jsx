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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import zhCN from '../../../i18n/locales/zh-CN.json';
import { createSemiMock } from './sectTestMocks';

const i18n = i18next.createInstance();
let SectThemePanel;

beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources: { 'zh-CN': zhCN } });
  // 无 DOM 测试中先替换 Semi，再加载组件及其依赖。
  mock.module('@douyinfe/semi-ui', createSemiMock);
  ({ default: SectThemePanel } = await import('./SectThemePanel'));
});

const themes = {
  active: 'bamboo',
  unlocked: ['bamboo'],
  catalog: [
    { key: 'bamboo', min_hall: 1, cost: {} },
    { key: 'crimson', min_hall: 2, cost: { stone: 1200, rep: 120 } },
    { key: 'frost', min_hall: 4, cost: { stone: 2600, rep: 280 } },
    { key: 'starlight', min_hall: 6, cost: { stone: 4800, rep: 520 } },
  ],
};

function renderPanel(props = {}) {
  const send = mock(() => {});
  const sect = { courtyard_themes: themes, res: { stone: 4800, rep: 520 } };
  const panel = (overrides) => (
    <I18nextProvider i18n={i18n}>
      <SectThemePanel
        sect={sect}
        hall={6}
        busy={false}
        act={send}
        {...props}
        {...overrides}
      />
    </I18nextProvider>
  );
  const tree = create(panel());
  const toggle = () => tree.root.findByProps({ className: 'sc-theme-toggle' });
  const option = (key) => tree.root.findByProps({ 'data-swatch': key });
  return {
    tree,
    send,
    toggle,
    option,
    expand: () => act(() => toggle().props.onClick()),
    button: (key) => option(key).findByType('button'),
    update: (overrides) => act(() => tree.update(panel(overrides))),
  };
}

describe('SectThemePanel', () => {
  test('hides for an old response, folds by default and previews all four themes without spending', () => {
    expect(renderPanel({ sect: {} }).tree.toJSON()).toBeNull();
    const { tree, toggle, expand, send } = renderPanel();
    expect(toggle().props['aria-expanded']).toBe(false);
    expect(JSON.stringify(tree.toJSON())).toContain('青云竹苑');
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    expand();
    expect(toggle().props['aria-expanded']).toBe(true);
    const preview = JSON.stringify(tree.toJSON());
    for (const name of ['青云竹苑', '丹霞赤峰', '寒潭冰雪', '紫霄星殿']) {
      expect(preview).toContain(name);
    }
    expect(preview).toContain('主殿 6 级');
    expect(preview).toContain('4800');
    expect(preview).toContain('520');
    expand();
    expect(toggle().props['aria-expanded']).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  test('uses server prices, hall and both resources to gate unlocking', () => {
    const { expand, button, update, send } = renderPanel({ hall: 2 });
    expand();
    expect(button('bamboo').props.disabled).toBe(true);
    expect(button('crimson').props.disabled).toBe(false);
    expect(button('frost').props.disabled).toBe(true);
    expect(button('starlight').props.disabled).toBe(true);
    update({ busy: true });
    expect(button('crimson').props.disabled).toBe(true);
    act(() => button('crimson').props.onClick());
    expect(send).not.toHaveBeenCalled();
    for (const res of [
      { stone: 1199, rep: 120 },
      { stone: 1200, rep: 119 },
    ]) {
      update({ sect: { courtyard_themes: themes, res } });
      expect(button('crimson').props.disabled).toBe(true);
      expect(button('crimson').props['aria-label']).toContain('资源不足');
    }
    update({
      sect: { courtyard_themes: themes, res: { stone: 1200, rep: 120 } },
    });
    expect(button('crimson').props.disabled).toBe(false);
    act(() => button('crimson').props.onClick());
    expect(send.mock.calls).toEqual([
      ['unlock_sect_theme', { key: 'crimson' }],
    ]);
  });

  test('only changes the active theme on a server update and allows free switching back', () => {
    const { expand, option, button, update, send } = renderPanel();
    expand();
    const owned = { ...themes, unlocked: ['bamboo', 'frost'] };
    const sect = { courtyard_themes: owned, res: {} };
    update({ sect, busy: true });
    expect(button('frost').props.disabled).toBe(true);
    update({ sect });
    expect(button('frost').props.disabled).toBe(false);
    act(() => button('frost').props.onClick());
    expect(option('bamboo').props['aria-current']).toBe(true);
    update({
      sect: { courtyard_themes: { ...owned, active: 'frost' }, res: {} },
    });
    expect(option('frost').props['aria-current']).toBe(true);
    expect(button('frost').props.disabled).toBe(true);
    act(() => button('bamboo').props.onClick());
    expect(send.mock.calls).toEqual([
      ['set_sect_theme', { key: 'frost' }],
      ['set_sect_theme', { key: 'bamboo' }],
    ]);
  });
});
