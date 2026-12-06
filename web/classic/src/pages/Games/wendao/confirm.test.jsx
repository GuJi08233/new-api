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
  spyOn,
  test,
} from 'bun:test';

const i18n = i18next.createInstance();

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function ensureModuleMock(specifier, requiredKeys, factory) {
  const resolved = require.resolve(specifier);
  const flag = Symbol.for(`wendao.test.mockSuperset:${resolved}`);
  const cached = require.cache[resolved];
  if (
    !globalThis[flag] &&
    cached?.exports &&
    requiredKeys.some((key) => !(key in cached.exports))
  ) {
    delete require.cache[resolved];
  }
  mock.module(specifier, factory);
  globalThis[flag] = true;
}

const SEMI_KEYS = [
  'Avatar',
  'Badge',
  'Banner',
  'Button',
  'Card',
  'Checkbox',
  'Collapse',
  'ConfigProvider',
  'Divider',
  'Dropdown',
  'Empty',
  'Input',
  'InputNumber',
  'Modal',
  'Pagination',
  'Popover',
  'Progress',
  'Radio',
  'RadioGroup',
  'Select',
  'Spin',
  'Switch',
  'TabPane',
  'Table',
  'Tabs',
  'Tag',
  'Toast',
  'Tooltip',
  'Typography',
];

function createSemiMock() {
  const Select = ({ children, value, onChange }) => (
    <select value={value} onChange={(e) => onChange?.(e.target.value)}>
      {children}
    </select>
  );
  Select.Option = ({ children, value }) => (
    <option value={value}>{children}</option>
  );
  const Dropdown = ({ children }) => <>{children}</>;
  Dropdown.Menu = ({ children }) => <div>{children}</div>;
  Dropdown.Item = ({ children, onClick }) => (
    <button type='button' onClick={onClick}>
      {children}
    </button>
  );
  const Collapse = ({ children }) => <div>{children}</div>;
  Collapse.Panel = ({ children }) => <div>{children}</div>;
  const TabPane = ({ children }) => <div>{children}</div>;
  const Tabs = ({ children }) => <div>{children}</div>;
  Tabs.TabPane = TabPane;
  const Radio = ({ children, value }) => (
    <label>
      <input type='radio' value={value} readOnly />
      {children}
    </label>
  );
  const RadioGroup = ({ children }) => <div>{children}</div>;
  Radio.Group = RadioGroup;

  return {
    Avatar: () => null,
    Badge: ({ children }) => <span>{children}</span>,
    Banner: ({ description, children }) => (
      <div>
        {description}
        {children}
      </div>
    ),
    Button: ({ children, onClick, disabled, ...props }) => (
      <button
        type='button'
        aria-label={props['aria-label']}
        aria-pressed={props['aria-pressed']}
        onClick={onClick}
        disabled={disabled}
      >
        {children}
      </button>
    ),
    Card: ({ children }) => <div>{children}</div>,
    Checkbox: ({ children, checked, disabled, onChange }) => (
      <label>
        <input
          type='checkbox'
          checked={checked}
          disabled={disabled}
          onChange={(e) =>
            onChange?.({ target: { checked: e.target.checked } })
          }
        />
        {children}
      </label>
    ),
    Collapse,
    ConfigProvider: ({ children }) => <>{children}</>,
    Divider: () => null,
    Dropdown,
    Empty: ({ title, children }) => (
      <div>
        <div>{title}</div>
        {children}
      </div>
    ),
    Input: ({ value, onChange, ...props }) => (
      <input
        value={value}
        placeholder={props.placeholder}
        onChange={(e) => onChange?.(e.target.value)}
      />
    ),
    InputNumber: ({ value, onChange }) => (
      <input
        type='number'
        value={value}
        onChange={(e) => onChange?.(Number(e.target.value))}
      />
    ),
    Modal: { confirm: () => ({ destroy() {} }) },
    Pagination: () => null,
    Popover: ({ children }) => <>{children}</>,
    Progress: () => null,
    Radio,
    RadioGroup,
    Select,
    Spin: ({ children }) => <div data-testid='semi-spin'>{children}</div>,
    Switch: ({ checked, onChange }) => (
      <input
        type='checkbox'
        checked={Boolean(checked)}
        onChange={(e) => onChange?.(e.target.checked)}
      />
    ),
    TabPane,
    Table: () => null,
    Tabs,
    Tag: ({ children }) => <span>{children}</span>,
    Toast: {
      info: () => {},
      error: () => {},
      warning: () => {},
      success: () => {},
    },
    Tooltip: ({ children }) => <>{children}</>,
    Typography: {
      Text: ({ children }) => <span>{children}</span>,
      Title: ({ children }) => <h3>{children}</h3>,
      Paragraph: ({ children }) => <p>{children}</p>,
    },
  };
}

function createWindowStub() {
  const listeners = new Map();
  return {
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false }),
    addEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      const list = listeners.get(key) || [];
      list.push(fn);
      listeners.set(key, list);
    },
    removeEventListener(type, fn, capture = false) {
      const key = `${type}:${Boolean(capture)}`;
      const list = listeners.get(key) || [];
      listeners.set(
        key,
        list.filter((item) => item !== fn),
      );
    },
    dispatchEvent(event) {
      const target = {
        defaultPrevented: false,
        stopped: false,
        preventDefault() {
          this.defaultPrevented = true;
        },
        stopPropagation() {
          this.stopped = true;
        },
        ...event,
      };
      for (const capture of [true, false]) {
        const key = `${target.type}:${capture}`;
        for (const fn of [...(listeners.get(key) || [])]) {
          fn(target);
          if (target.stopped) return target;
        }
      }
      return target;
    },
  };
}

let Semi;
let WendaoConfirmProvider;
let useWendaoConfirm;
let WinBanner;
let announceWin;
let celebrate;
let setCelebrateContainer;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    nsSeparator: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  });

  ensureModuleMock('../common/sound', ['playSound', 'useGameSound'], () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));

  // 仅在前序测试留下不完整局部桩时升级导出表，避免孤立已加载模块绑定。
  ensureModuleMock('@douyinfe/semi-ui', SEMI_KEYS, createSemiMock);

  mock.module('../../../helpers', () => ({
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));

  Semi = await import('@douyinfe/semi-ui');
  ({ WendaoConfirmProvider, useWendaoConfirm } = await import('./confirm'));
  ({ WinBanner, announceWin, celebrate, setCelebrateContainer } = await import(
    '../common/effects'
  ));
});

let rendered;
let confirmApi;
const nativeGlobals = {
  window: globalThis.window,
  document: globalThis.document,
  requestAnimationFrame: globalThis.requestAnimationFrame,
  cancelAnimationFrame: globalThis.cancelAnimationFrame,
  CustomEvent: globalThis.CustomEvent,
};
const spies = [];

function CaptureConfirm() {
  confirmApi = useWendaoConfirm();
  return null;
}

beforeEach(() => {
  confirmApi = null;
  globalThis.window = createWindowStub();
  globalThis.document = {
    body: {
      children: [],
      appendChild(node) {
        this.children.push(node);
        node.parentNode = this;
        return node;
      },
    },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        className: '',
        attrs: {},
        width: 0,
        height: 0,
        parentNode: null,
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        getContext() {
          return {
            scale() {},
            clearRect() {},
            save() {},
            translate() {},
            rotate() {},
            fillRect() {},
            restore() {},
          };
        },
        remove() {
          if (this.parentNode?.children) {
            this.parentNode.children = this.parentNode.children.filter(
              (c) => c !== this,
            );
          }
        },
      };
    },
  };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.CustomEvent = class FakeCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
});

afterEach(async () => {
  while (spies.length > 0) {
    spies.pop().mockRestore();
  }
  await act(async () => rendered?.unmount());
  rendered = null;
  setCelebrateContainer?.(null);
  for (const [key, value] of Object.entries(nativeGlobals)) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
});

describe('useWendaoConfirm 手机壳内确认弹窗与壳外回退', () => {
  test('壳内渲染 wendao-confirm-dialog，异步 onOk 期间禁用按钮并在完成后关闭', async () => {
    const openChanges = [];
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider onOpenChange={(v) => openChanges.push(v)}>
            <CaptureConfirm />
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });

    const job = deferred();
    let resultPromise;
    await act(async () => {
      resultPromise = confirmApi({
        title: '确认撤退',
        content: '撤退后本场挑战不退。',
        onOk: () => job.promise,
      });
    });

    const dialog = rendered.root.findByProps({
      'data-testid': 'wendao-confirm-dialog',
    });
    expect(dialog.props.role).toBe('alertdialog');
    const okBtn = rendered.root.findByProps({
      'data-testid': 'wendao-confirm-ok',
    });
    const cancelBtn = rendered.root.findByProps({
      'data-testid': 'wendao-confirm-cancel',
    });
    expect(okBtn.props.disabled).toBe(false);
    expect(cancelBtn.props.disabled).toBe(false);

    // 触发异步提交：按钮禁用，Escape 在提交期间被忽略。
    act(() => {
      okBtn.props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(true);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-cancel' })
        .props.disabled,
    ).toBe(true);

    act(() => {
      window.dispatchEvent({ type: 'keydown', key: 'Escape' });
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);

    await act(async () => {
      job.resolve();
      await resultPromise;
    });
    expect(await resultPromise).toBe(true);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(0);
    expect(openChanges[openChanges.length - 1]).toBe(false);
  });

  test('点击取消与按 Escape 关闭弹窗并回调 onCancel，onOk 抛错保持打开以便重试', async () => {
    const errSpy = spyOn(console, 'error').mockImplementation(() => {});
    spies.push(errSpy);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider>
            <CaptureConfirm />
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });

    const onCancel = mock();
    let p1;
    await act(async () => {
      p1 = confirmApi({
        title: '放生灵兽',
        content: '确定放生？',
        onCancel,
      });
    });
    await act(async () => {
      window.dispatchEvent({ type: 'keydown', key: 'Escape' });
    });
    expect(await p1).toBe(false);
    expect(onCancel).toHaveBeenCalledTimes(1);

    // onOk 失败时保持打开并恢复按钮可用，再点击取消可正常关闭。
    let p2;
    await act(async () => {
      p2 = confirmApi({
        title: '购买道具',
        content: '确认花费？',
        onOk: () => Promise.reject(new Error('network fail')),
      });
    });
    await act(async () => {
      await rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(false);

    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-cancel' })
        .props.onClick();
    });
    expect(await p2).toBe(false);
  });

  test('前一次异步 onOk 延迟结束或失败时，不得解除后续 confirm 弹窗的 submitting 锁定', async () => {
    const errSpy = spyOn(console, 'error').mockImplementation(() => {});
    spies.push(errSpy);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider>
            <CaptureConfirm />
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });

    // 场景 1：旧弹窗 onOk 延迟 resolve 不应解除新弹窗的 submitting 锁定
    const job1 = deferred();
    const job2 = deferred();
    const onCancel1 = mock();
    let p1;
    await act(async () => {
      p1 = confirmApi({
        title: 'confirm-1',
        content: 'body-1',
        onOk: () => job1.promise,
        onCancel: onCancel1,
      });
    });

    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(true);

    let p2;
    await act(async () => {
      p2 = confirmApi({
        title: 'confirm-2',
        content: 'body-2',
        onOk: () => job2.promise,
      });
    });
    expect(await p1).toBe(false);
    expect(onCancel1).toHaveBeenCalledTimes(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(false);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-cancel' })
        .props.disabled,
    ).toBe(false);

    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(true);

    // 旧 job1 完成，新弹窗仍保持打开且按钮保持禁用
    await act(async () => {
      job1.resolve();
      await Promise.resolve();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(true);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-cancel' })
        .props.disabled,
    ).toBe(true);

    await act(async () => {
      job2.resolve();
      await p2;
    });
    expect(await p2).toBe(true);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(0);

    // 场景 2：旧弹窗 onOk 延迟 reject 同样不得解除新弹窗的 submitting 锁定
    const job3 = deferred();
    const job4 = deferred();
    let p3;
    await act(async () => {
      p3 = confirmApi({
        title: 'confirm-3',
        content: 'body-3',
        onOk: () => job3.promise,
      });
    });
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });

    let p4;
    await act(async () => {
      p4 = confirmApi({
        title: 'confirm-4',
        content: 'body-4',
        onOk: () => job4.promise,
      });
    });
    expect(await p3).toBe(false);
    act(() => {
      rendered.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(true);

    await act(async () => {
      job3.reject(new Error('stale reject'));
      await Promise.resolve();
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(1);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-ok' }).props
        .disabled,
    ).toBe(true);
    expect(
      rendered.root.findByProps({ 'data-testid': 'wendao-confirm-cancel' })
        .props.disabled,
    ).toBe(true);

    await act(async () => {
      job4.resolve();
      await p4;
    });
    expect(await p4).toBe(true);
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' }),
    ).toHaveLength(0);
  });

  test('壳外挂载回退到 Semi Modal.confirm 并保持 onOk/onCancel 契约', async () => {
    let captured;
    const modalSpy = spyOn(Semi.Modal, 'confirm').mockImplementation(
      (options) => {
        captured = options;
        return { destroy() {} };
      },
    );
    spies.push(modalSpy);

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <CaptureConfirm />
        </I18nextProvider>,
      );
    });

    const onOk = mock(() => Promise.resolve('ok'));
    const promise = confirmApi({ title: '外部确认', content: '继续？', onOk });
    expect(modalSpy).toHaveBeenCalledTimes(1);
    expect(captured.title).toBe('外部确认');
    await captured.onOk();
    expect(onOk).toHaveBeenCalledTimes(1);
    expect(await promise).toBe(true);
  });
});

describe('common/effects.jsx 手机壳内彩带与获奖横幅容器隔离', () => {
  test('setCelebrateContainer 将 celebrate() 彩带限制在容器内，卸载清理后回到 document.body', () => {
    const fakePortal = {
      clientWidth: 430,
      clientHeight: 824,
      children: [],
      appendChild(node) {
        this.children.push(node);
        node.parentNode = this;
        return node;
      },
    };
    const cleanup = setCelebrateContainer(() => fakePortal);
    celebrate(1);
    expect(fakePortal.children).toHaveLength(1);
    expect(fakePortal.children[0].className).toBe('game-confetti is-contained');
    expect(fakePortal.children[0].width).toBe(430);
    expect(fakePortal.children[0].height).toBe(824);
    expect(document.body.children).toHaveLength(0);

    cleanup();
    celebrate(1);
    expect(document.body.children).toHaveLength(1);
    expect(document.body.children[0].className).toBe('game-confetti');
  });

  test('WinBanner 在 contained 模式下渲染 is-contained 并在点击后关闭', async () => {
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WinBanner symbol='币' contained />
        </I18nextProvider>,
      );
    });
    expect(rendered.toJSON()).toBeNull();

    await act(async () => {
      announceWin({ win: 18, reward: true });
    });
    const banner = rendered.root.findByProps({ role: 'status' });
    expect(banner.props.className).toContain('game-win-banner');
    expect(banner.props.className).toContain('is-contained');
    expect(banner.props.className).toContain('is-reward');

    await act(async () => {
      banner.props.onClick();
    });
    expect(rendered.toJSON()).toBeNull();
  });
});
