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
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  mock,
  test,
} from 'bun:test';

const i18n = i18next.createInstance();

let BetInput;
let useWagerShortcut;
let prevGlobals;
let listeners;
let renderer;

function installWindowStub() {
  listeners = new Set();
  prevGlobals = { window: globalThis.window, document: globalThis.document };
  const body = { tagName: 'BODY' };
  globalThis.document = {
    body,
    activeElement: body,
    querySelector: () => null,
  };
  globalThis.window = {
    addEventListener(type, fn) {
      if (type === 'keydown') listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'keydown') listeners.delete(fn);
    },
  };
}

function dispatchKeyDown(overrides = {}) {
  const event = {
    code: 'Space',
    target: document.body,
    preventDefault: mock(),
    ...overrides,
  };
  act(() => {
    for (const listener of listeners) listener(event);
  });
  return event.preventDefault;
}

function Harness({ action, enabled }) {
  useWagerShortcut(action, enabled);
  return null;
}

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  const Stub = ({ children }) => <>{children}</>;
  const Select = ({ children, value, onChange }) => (
    <select value={value} onChange={(e) => onChange?.(e.target.value)}>
      {children}
    </select>
  );
  Select.Option = ({ children, value }) => (
    <option value={value}>{children}</option>
  );
  const Tabs = ({ children }) => <div>{children}</div>;
  Tabs.TabPane = ({ children }) => <div>{children}</div>;
  const Collapse = ({ children }) => <div>{children}</div>;
  Collapse.Panel = ({ children }) => <div>{children}</div>;
  const Radio = ({ children }) => <label>{children}</label>;
  Radio.Group = ({ children }) => <div>{children}</div>;
  const Typography = { Text: Stub, Title: Stub, Paragraph: Stub };
  const Modal = ({ visible, children }) =>
    visible ? <div>{children}</div> : null;
  Modal.confirm = () => {};
  const Toast = {
    info: () => {},
    success: () => {},
    error: () => {},
    warning: () => {},
  };
  const Dropdown = ({ children }) => <>{children}</>;
  Dropdown.Menu = Stub;
  Dropdown.Item = Stub;
  mock.module('@douyinfe/semi-ui', () => ({
    Avatar: Stub,
    Badge: Stub,
    Banner: Stub,
    Button: ({ children, ...props }) => <button {...props}>{children}</button>,
    Card: Stub,
    Checkbox: ({ children }) => <label>{children}</label>,
    Collapse,
    ConfigProvider: Stub,
    Divider: () => <hr />,
    Dropdown,
    Empty: Stub,
    Input: (props) => <input {...props} />,
    InputNumber: (props) => <input {...props} />,
    Modal,
    Pagination: Stub,
    Popover: Stub,
    Progress: Stub,
    Radio,
    RadioGroup: Radio.Group,
    Select,
    Spin: Stub,
    Switch: (props) => <input type='checkbox' {...props} />,
    TabPane: Tabs.TabPane,
    Table: Stub,
    Tabs,
    Tag: Stub,
    Toast,
    Tooltip: Stub,
    Typography,
  }));
  mock.module('../../../helpers', () => ({
    timestamp2string: () => '',
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));
  ({ default: BetInput } = await import('./BetInput'));
  ({ useWagerShortcut } = await import('./wager'));
});

describe('achievement feedback', () => {
  let previousWindow;
  let previousStorage;

  beforeEach(() => {
    previousWindow = globalThis.window;
    previousStorage = globalThis.localStorage;
    globalThis.window = new EventTarget();
    window.matchMedia = () => ({ matches: true });
    const data = new Map();
    globalThis.localStorage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => data.set(key, value),
    };
  });

  afterEach(() => {
    globalThis.window = previousWindow;
    globalThis.localStorage = previousStorage;
  });

  test('outcome and wager callbacks for one session enqueue a single unlock', async () => {
    const { useOutcomeFeedback } = await import('./effects');
    const { playWagerFeedback } = await import('./wager');
    const { ACHIEVEMENT_UNLOCK_EVENT, readGameProgress } =
      await import('./gameAchievements');
    const unlocked = [];
    window.addEventListener(ACHIEVEMENT_UNLOCK_EVENT, ({ detail }) =>
      unlocked.push(detail.id),
    );
    const Outcome = ({ outcome }) => {
      useOutcomeFeedback(43, outcome);
      return null;
    };
    let renderer;
    act(() => {
      renderer = create(<Outcome />);
    });
    act(() => renderer.update(<Outcome outcome='win' />));
    playWagerFeedback({ session_id: 43, bet: 1, win: 2 });
    expect(readGameProgress().wins).toBe(1);
    expect(unlocked).toEqual(['first_win']);
    act(() => renderer.unmount());
  });

  test('skill settlement retries reuse the session even with a fresh response object', async () => {
    const { playSkillFeedback } = await import('./skill?real');
    const { readGameProgress } = await import('./gameAchievements');
    playSkillFeedback({ session_id: 71 }, true);
    playSkillFeedback({ session_id: 71 }, true);
    expect(readGameProgress().wins).toBe(1);
  });

  test('hub displays one storage warning until progress is saved', async () => {
    const { default: GameHubAchievements } =
      await import('../GameHubAchievements');
    const { UserContext } = await import('../../../context/User');
    const { recordGameVisit, setActiveGameUserId } =
      await import('./gameAchievements');
    const save = localStorage.setItem;
    localStorage.setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    let renderer;
    act(() => {
      renderer = create(
        <I18nextProvider i18n={i18n}>
          <UserContext.Provider value={[{ user: { id: 9 } }]}>
            <GameHubAchievements
              games={[{ key: 'slots', enabled: true }]}
              gameMetaMap={{}}
            />
          </UserContext.Provider>
        </I18nextProvider>,
      );
    });
    const warnings = () => renderer.root.findAllByProps({ role: 'status' });
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0].children).toEqual([
      '本设备无法保存成就与每日挑战进度。',
    ]);
    localStorage.setItem = save;
    act(() => {
      recordGameVisit('slots', 9);
    });
    expect(warnings()).toHaveLength(0);
    act(() => renderer.unmount());
    setActiveGameUserId(0);
  });
});

describe('BetInput quick-bet controls', () => {
  test('最小、½、×2、最大按钮按上下限与余额正确调整下注', () => {
    const changes = [];
    let renderer;
    act(() => {
      renderer = create(
        <I18nextProvider i18n={i18n}>
          <BetInput
            value={10}
            min={0.5}
            max={100}
            balance={40}
            symbol='币'
            onChange={(next) => changes.push(next)}
          />
        </I18nextProvider>,
      );
    });

    const buttons = renderer.root.findAllByProps({
      className: 'game-bet-quick',
    });
    expect(buttons.length).toBe(4);

    act(() => buttons[0].props.onClick()); // 最小
    act(() => buttons[1].props.onClick()); // ½
    act(() => buttons[2].props.onClick()); // ×2
    act(() => buttons[3].props.onClick()); // 最大 (capped to balance 40)

    expect(changes).toEqual([0.5, 5, 20, 40]);

    act(() => {
      renderer.unmount();
    });
  });
});

describe('useWagerShortcut', () => {
  beforeEach(installWindowStub);
  afterEach(() => {
    act(() => renderer.unmount());
    Object.assign(globalThis, prevGlobals);
  });

  test('控件保留空格和焦点，即使事件目标与当前焦点不同也不下注', () => {
    const action = mock();
    act(() => {
      renderer = create(<Harness action={action} />);
    });

    for (const tagName of [
      'BUTTON',
      'A',
      'INPUT',
      'SELECT',
      'TEXTAREA',
      'DIV',
    ]) {
      const control = {
        tagName,
        role: tagName === 'DIV' ? 'button' : undefined,
        blur: mock(),
      };
      document.activeElement = control;
      expect(dispatchKeyDown({ target: control })).not.toHaveBeenCalled();
      expect(dispatchKeyDown()).not.toHaveBeenCalled();
      document.activeElement = document.body;
      expect(dispatchKeyDown({ target: control })).not.toHaveBeenCalled();
      expect(control.blur).not.toHaveBeenCalled();
    }
    expect(action).not.toHaveBeenCalled();
  });

  test('已处理、输入法合成、长按和组合键均不触发主操作', () => {
    const action = mock();
    act(() => {
      renderer = create(<Harness action={action} />);
    });
    for (const flag of [
      'defaultPrevented',
      'isComposing',
      'repeat',
      'shiftKey',
      'altKey',
      'ctrlKey',
      'metaKey',
    ]) {
      expect(dispatchKeyDown({ [flag]: true })).not.toHaveBeenCalled();
    }
    expect(dispatchKeyDown({ code: 'Enter' })).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
  });

  test('只在背景且允许操作时触发一次，抽屉、禁用和卸载均不拦截', () => {
    const action = mock();
    act(() => {
      renderer = create(<Harness action={action} enabled={false} />);
    });
    expect(dispatchKeyDown()).not.toHaveBeenCalled();
    act(() =>
      renderer.update(<Harness action={action} enabled={() => true} />),
    );
    for (const panel of [
      '.game-drawer-panel',
      '.semi-modal-wrap',
      '.semi-sidesheet',
    ]) {
      document.querySelector = (selector) =>
        selector.includes(panel) ? {} : null;
      expect(dispatchKeyDown()).not.toHaveBeenCalled();
    }
    expect(action).not.toHaveBeenCalled();
    document.querySelector = () => null;
    expect(dispatchKeyDown()).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
    expect(dispatchKeyDown()).not.toHaveBeenCalled();
    act(() => {
      renderer = create(<Harness action={action} />);
    });
    expect(dispatchKeyDown()).toHaveBeenCalledTimes(1);
    expect(action).toHaveBeenCalledTimes(2);
  });
});
