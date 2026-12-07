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

class FakeElement {
  constructor(tag) {
    this.tag = tag;
    this.blurred = false;
    this.style = {};
  }
  closest(selector) {
    if (this.tag === 'input' && selector.includes('input')) return this;
    return null;
  }
  blur() {
    this.blurred = true;
  }
  setAttribute() {}
  appendChild() {}
  getContext() {
    return {
      fillStyle: '',
      fillRect: () => {},
      clearRect: () => {},
      scale: () => {},
    };
  }
}

let BetInput;
let useWagerShortcut;
let prevGlobals;
let listeners;

function installWindowStub() {
  listeners = new Map();
  prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    Element: globalThis.Element,
    HTMLElement: globalThis.HTMLElement,
  };
  globalThis.Element = FakeElement;
  globalThis.HTMLElement = FakeElement;
  globalThis.document = {
    body: new FakeElement('body'),
    head: new FakeElement('head'),
    documentElement: new FakeElement('html'),
    createElement: (tag) => new FakeElement(tag),
    getElementsByTagName: () => [],
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.window = {
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => {
      listeners.get(type)?.delete(fn);
    },
  };
}

function teardownWindowStub() {
  globalThis.window = prevGlobals.window;
  globalThis.document = prevGlobals.document;
  globalThis.Element = prevGlobals.Element;
  globalThis.HTMLElement = prevGlobals.HTMLElement;
}

function dispatchKeyDown(event) {
  for (const fn of listeners.get('keydown') || []) {
    fn(event);
  }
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
  const Modal = ({ visible, children }) => (visible ? <div>{children}</div> : null);
  Modal.confirm = () => {};
  const Toast = { info: () => {}, success: () => {}, error: () => {}, warning: () => {} };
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
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));
  ({ default: BetInput } = await import('./BetInput'));
  ({ useWagerShortcut } = await import('./wager'));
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
  afterEach(teardownWindowStub);

  test('空格键在非输入焦点触发主操作，在输入框内不触发', () => {
    let triggered = 0;
    const Harness = ({ enabled = true }) => {
      useWagerShortcut(() => {
        triggered += 1;
      }, enabled);
      return null;
    };

    let renderer;
    act(() => {
      renderer = create(<Harness enabled />);
    });

    const inputEl = new FakeElement('input');
    let prevented = false;
    act(() => {
      dispatchKeyDown({
        code: 'Space',
        repeat: false,
        target: inputEl,
        preventDefault: () => {
          prevented = true;
        },
      });
    });
    expect(triggered).toBe(0);
    expect(prevented).toBe(false);

    const buttonEl = new FakeElement('button');
    act(() => {
      dispatchKeyDown({
        code: 'Space',
        repeat: false,
        target: buttonEl,
        preventDefault: () => {
          prevented = true;
        },
      });
    });
    expect(triggered).toBe(1);
    expect(prevented).toBe(true);
    expect(buttonEl.blurred).toBe(true);

    act(() => {
      renderer.update(<Harness enabled={false} />);
    });
    act(() => {
      dispatchKeyDown({
        code: 'Space',
        repeat: false,
        target: globalThis.document.body,
        preventDefault: () => {},
      });
    });
    expect(triggered).toBe(1);

    act(() => {
      renderer.unmount();
    });
  });
});
