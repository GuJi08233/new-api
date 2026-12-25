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
import zhCN from '../../../i18n/locales/zh-CN.json';

const i18n = i18next.createInstance();
let KeepAliveStage, WendaoContext, WendaoPhoneShell, PhoneOverlay, tree;
const nativeGlobals = {
  window: globalThis.window,
  localStorage: globalThis.localStorage,
  document: globalThis.document,
};

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zhCN },
    keySeparator: false,
    nsSeparator: false,
    interpolation: { escapeValue: false },
  });
  // Bun 同进程共享模块。加载外壳前补齐 Semi 具名导出，避免引入依赖 DOM 的真实组件。
  mock.module('@douyinfe/semi-ui', () => ({
    ...Object.fromEntries(
      'Avatar Badge Banner Card Checkbox Collapse Divider Dropdown Empty Input InputNumber Modal Pagination Popover Progress Radio RadioGroup Select Spin Switch TabPane Table Tabs Tag Toast Typography'
        .split(' ')
        .map((name) => [name, () => null]),
    ),
    Button: 'button',
    ConfigProvider: ({ children }) => children,
    Tooltip: ({ children }) => children,
  }));
  const ok = async () => ({ data: { success: true, data: {} } });
  mock.module('../../../helpers', () => ({
    API: { get: ok, post: ok },
    showError() {},
  }));
  mock.module('../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));
  ({ WendaoContext } = await import('./store'));
  ({ PhoneOverlay } = await import('./Sheet'));
  ({ default: WendaoPhoneShell } = await import('./PhoneShell'));
  ({ KeepAliveStage } = await import('./index'));
});

afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  for (const [key, value] of Object.entries(nativeGlobals)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
});

const byId = (id) => tree.root.findByProps({ 'data-testid': id });

function stageFixture(overrides = {}) {
  const unmounted = [];
  const mountedParts = new Set();
  const components = {};

  function Stage({ part }) {
    const [combatLock, setCombatLock] = React.useState(false);
    return (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider
          value={{ part, combatLock, setCombatLock, mountedParts }}
        >
          <KeepAliveStage components={components} />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
  }

  return (part, active = part) => {
    mountedParts.add(part);
    components[part] ??= function Panel() {
      React.useEffect(
        () => () => {
          unmounted.push(part);
        },
        [],
      );
      const Content = overrides[part];
      return Content ? <Content /> : <div>{part}</div>;
    };
    const stage = <Stage part={part} />;
    act(() => {
      if (tree) tree.update(stage);
      else tree = create(stage);
    });
    const panels = tree.root.findAllByType('section');
    expect(panels.filter((panel) => !panel.props.hidden)).toHaveLength(1);
    expect(byId('wendao-panel-' + active).props.hidden).toBe(false);
    expect(panels.length).toBeLessThanOrEqual(2);
    return unmounted;
  };
}

test('保活只挂载最近两个板块，回访会更新淘汰顺序', () => {
  const visit = stageFixture();
  expect(visit('journey')).toEqual([]);
  expect(visit('cave')).toEqual([]);
  expect(visit('world')).toEqual(['journey']);
  expect(byId('wendao-panel-cave').props.hidden).toBe(true);
  expect(visit('cave')).toEqual(['journey']);
  expect(visit('sect')).toEqual(['journey', 'world']);
  expect(byId('wendao-panel-cave').props.hidden).toBe(true);
});

test('战斗锁期间外部路由连续变化仍保留原战斗，解锁后恢复淘汰', () => {
  function Battle() {
    const [open, setOpen] = React.useState(true);
    return (
      <PhoneOverlay open={open} lockCombat>
        <button data-testid='end-battle' onClick={() => setOpen(false)} />
      </PhoneOverlay>
    );
  }
  const visit = stageFixture({ journey: Battle });
  visit('cave');
  visit('journey');
  const battle = byId('end-battle');
  expect(visit('world', 'journey')).toEqual(['cave']);
  expect(visit('sect', 'journey')).toEqual(['cave', 'world']);
  expect(byId('end-battle')).toBe(battle);
  act(() => battle.props.onClick());
  expect(byId('wendao-panel-sect').props.hidden).toBe(false);
  expect(byId('wendao-panel-journey').props.hidden).toBe(true);
  expect(visit('abyss')).toEqual(['cave', 'world', 'journey']);
});

test('懒加载只替换目标面板的内容，保留上一板块', async () => {
  let resolve;
  const load = mock(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const visit = stageFixture({ world: React.lazy(load) });
  visit('journey');
  expect(load).not.toHaveBeenCalled();
  visit('world');
  expect(
    byId('wendao-panel-world').findByProps({ role: 'status' }),
  ).toBeTruthy();
  expect(byId('wendao-panel-journey').props.hidden).toBe(true);
  await act(async () => {
    resolve({ default: () => <div data-testid='world-content' /> });
  });
  expect(byId('world-content')).toBeTruthy();
  expect(visit('journey')).toEqual([]);
  expect(load).toHaveBeenCalledTimes(1);
});

function mountShell() {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={{ part: 'journey', balance: 0 }}>
          <WendaoPhoneShell />
        </WendaoContext.Provider>
      </I18nextProvider>,
    );
  });
}

const motion = () => byId('wendao-phone-shell').props['data-motion'];
const toggle = () => byId('wendao-motion-toggle').props;

test('没有 DOM、存储和媒体查询时仍能在本次会话切换动效', () => {
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.localStorage;
  mountShell();
  expect(motion()).toBe('standard');
  act(() => toggle().onClick());
  expect(motion()).toBe('lite');
  act(() => toggle().onClick());
  expect(motion()).toBe('standard');
});

test('手动切换轻量动效并在重新挂载手机壳后恢复', () => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  };
  mountShell();
  expect(motion()).toBe('standard');
  act(() => toggle().onClick());
  expect(motion()).toBe('lite');
  expect(storage.get('wendao-motion-lite')).toBe('true');
  act(() => tree.unmount());
  mountShell();
  expect(motion()).toBe('lite');
  expect(toggle()['aria-pressed']).toBe(true);
  act(() => toggle().onClick());
  expect(motion()).toBe('standard');
  expect(storage.get('wendao-motion-lite')).toBe('false');
});

test('随系统减少动态效果实时切换，不覆盖手动选择', () => {
  const query = new EventTarget();
  query.matches = true;
  const setItem = mock();
  globalThis.localStorage = { getItem: () => 'false', setItem };
  globalThis.window = new EventTarget();
  window.matchMedia = (name) =>
    name === '(prefers-reduced-motion: reduce)' ? query : null;
  mountShell();
  expect(motion()).toBe('lite');
  expect(toggle().disabled).toBe(true);
  act(() => {
    query.matches = false;
    query.dispatchEvent(new Event('change'));
  });
  expect(motion()).toBe('standard');
  expect(toggle().disabled).toBe(false);
  expect(setItem).not.toHaveBeenCalled();
});
