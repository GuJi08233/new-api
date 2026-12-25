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

function ensureSemiMock() {
  const resolved = require.resolve('@douyinfe/semi-ui');
  const flag = Symbol.for(`wendao.test.mockSuperset:${resolved}`);
  const cached = require.cache[resolved];
  if (
    !globalThis[flag] &&
    cached?.exports &&
    SEMI_KEYS.some((key) => !(key in cached.exports))
  ) {
    delete require.cache[resolved];
  }
  mock.module('@douyinfe/semi-ui', () => {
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
    const Modal = ({ visible, children }) =>
      visible ? <div>{children}</div> : null;
    Modal.confirm = () => {};

    return {
      Avatar: () => null,
      Badge: ({ children }) => <span>{children}</span>,
      Banner: ({ description, children }) => (
        <div>
          {description}
          {children}
        </div>
      ),
      Button: ({ children, onClick, disabled, ...rest }) => (
        <button
          type='button'
          disabled={disabled}
          onClick={onClick}
          data-testid={rest['data-testid']}
          aria-label={rest['aria-label']}
        >
          {children}
        </button>
      ),
      Card: ({ children }) => <div>{children}</div>,
      Checkbox: ({ checked, onChange, children }) => (
        <label>
          <input
            type='checkbox'
            checked={Boolean(checked)}
            onChange={(e) =>
              onChange?.({ target: { checked: e.target.checked } })
            }
          />
          {children}
        </label>
      ),
      Collapse,
      ConfigProvider: ({ children }) => <>{children}</>,
      Divider: () => <hr />,
      Dropdown,
      Empty: ({ title, children }) => (
        <div>
          {title}
          {children}
        </div>
      ),
      Input: ({ value, onChange, ...rest }) => (
        <input
          value={value ?? ''}
          onChange={(e) => onChange?.(e.target.value, e)}
          {...rest}
        />
      ),
      InputNumber: ({ value, onChange }) => (
        <input
          type='number'
          value={value ?? 0}
          onChange={(e) => onChange?.(Number(e.target.value))}
        />
      ),
      Modal,
      Pagination: () => null,
      Popover: ({ children }) => <>{children}</>,
      Progress: () => null,
      Radio,
      RadioGroup,
      Select,
      Spin: ({ children }) => <div>{children}</div>,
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
        success: () => {},
        warning: () => {},
        error: () => {},
      },
      Tooltip: ({ children }) => <>{children}</>,
      Typography: {
        Text: ({ children }) => <span>{children}</span>,
        Title: ({ children }) => <h4>{children}</h4>,
        Paragraph: ({ children }) => <p>{children}</p>,
      },
    };
  });
  globalThis[flag] = true;
}

ensureSemiMock();

function ensureLeafMock(specifier, requiredKey, factory) {
  const resolved = require.resolve(specifier);
  const cached = require.cache[resolved];
  if (cached?.exports && requiredKey in cached.exports) {
    if (requiredKey === 'API' && cached.exports.API) {
      if (typeof cached.exports.API.get !== 'function') {
        cached.exports.API.get = () =>
          Promise.resolve({ data: { success: true, data: {} } });
      }
      if (typeof cached.exports.API.post !== 'function') {
        cached.exports.API.post = () =>
          Promise.resolve({ data: { success: true, data: {} } });
      }
    }
    return;
  }
  mock.module(specifier, factory);
}

const i18n = i18next.createInstance();
let API;
let Modal;
let RiftPanel;
let WendaoConfirmProvider;
let WendaoContext;
let WendaoPanelContext;
const spies = [];

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  ensureLeafMock('../../../../helpers', 'API', () => ({
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));
  ensureLeafMock(
    '../../../../helpers/utils',
    'getUserIdFromLocalStorage',
    () => ({
      getUserIdFromLocalStorage: () => 42,
    }),
  );
  ensureLeafMock('../../common/sound', 'playSound', () => ({
    playSound: () => {},
    useGameSound: () => [true, () => {}],
  }));

  ({ API } = await import('../../../../helpers'));
  ({ Modal } = await import('@douyinfe/semi-ui'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ WendaoContext, WendaoPanelContext } = await import('../store'));
  ({ default: RiftPanel } = await import('./RiftPanel'));
});

let savedDoc;
let hadDoc = false;

beforeEach(() => {
  hadDoc = 'document' in globalThis;
  savedDoc = globalThis.document;
  if (!globalThis.document) {
    globalThis.document = {
      hidden: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    };
  }
});

afterEach(() => {
  while (spies.length > 0) {
    spies.pop().mockRestore();
  }
  if (!hadDoc) {
    delete globalThis.document;
  } else {
    globalThis.document = savedDoc;
  }
});

const SAMPLE_INFO = {
  symbol: 'GC',
  balance: 100,
  play_turnstile: { required: false },
  meta: {
    crystals: 42,
    earned: 80,
    talents: {},
    items: { herb: 2 },
  },
  catalog: {
    floor_steps: 7,
    retreats: 2,
    max_item_stack: 5,
    items_per_run: 3,
    talents: [],
  },
  shop: {
    enabled: true,
    items: [{ id: 'herb', price: 1 }],
  },
};

const ACTIVE_SESSION = {
  session_id: 'rift-1',
  version: 2,
  status: 'playing',
  floor_pool: 'abyss',
  max_hp: 100,
  crystals: 5,
  mods: {},
  run: {
    floor: 1,
    step: 1,
    hp: 88,
    mp: 40,
    stones: 12,
    kills: 4,
    retreats: 2,
    used: 0,
    weapons: ['blade'],
    blessings: [],
    choices: ['battle', 'rest'],
  },
};

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('RiftPanel 移动端手机壳适配契约', () => {
  test('营地展示道韵与玩法说明入口，并把状态回写统一 Store', async () => {
    const patchStateCalls = [];
    const openedSheets = [];
    spies.push(
      spyOn(API, 'get').mockResolvedValue({
        data: {
          success: true,
          data: {
            session: null,
            best: 3,
            travel: { active: null },
            meditation: { active: null },
          },
        },
      }),
    );

    const shellValue = {
      inPhoneShell: true,
      patchState: (payload) => patchStateCalls.push(payload),
      openSheet: (id) => openedSheets.push(id),
      setCombatLock: () => {},
      registerBackHandler: () => () => {},
      portalContainer: () => null,
      worldState: { travel: null, meditation: null },
    };

    let renderer;
    await act(async () => {
      renderer = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider>
            <WendaoContext.Provider value={shellValue}>
              <WendaoPanelContext.Provider
                value={{ panelKey: 'abyss', isActive: true }}
              >
                <RiftPanel
                  info={SAMPLE_INFO}
                  patch={() => {}}
                  reload={() => {}}
                  refreshAgenda={() => {}}
                />
              </WendaoPanelContext.Provider>
            </WendaoContext.Provider>
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });
    await flush();

    expect(
      renderer.root.findAllByProps({ 'data-testid': 'rift-camp' }).length,
    ).toBe(1);
    expect(
      patchStateCalls.some((p) => p.best === 3 && p.rift_active === false),
    ).toBe(true);

    const rulesBtn = renderer.root
      .findAllByType('button')
      .find((b) => b.props.children === '玩法说明');
    expect(rulesBtn).toBeDefined();
    await act(async () => {
      rulesBtn.props.onClick();
    });
    expect(openedSheets).toEqual(['rules']);

    await act(async () => {
      renderer.unmount();
    });
  });

  test('探索中使用屏内 PhoneSheet 道具袋，放弃走 useWendaoConfirm 而非静态 Modal.confirm', async () => {
    const modalSpy = spyOn(Modal, 'confirm').mockImplementation(() => {});
    spies.push(modalSpy);

    spies.push(
      spyOn(API, 'get').mockResolvedValue({
        data: {
          success: true,
          data: {
            session: ACTIVE_SESSION,
            best: 2,
          },
        },
      }),
    );

    const posted = [];
    spies.push(
      spyOn(API, 'post').mockImplementation(async (url, body) => {
        posted.push({ url, body });
        return {
          data: {
            success: true,
            data: {
              session: {
                ...ACTIVE_SESSION,
                status: 'finished',
                floors: 0,
                result: {
                  balance: 100,
                  progress: {},
                  best_score: 2,
                  detail: { abandoned: true, crystals: 5 },
                },
              },
            },
          },
        };
      }),
    );

    const patchStateCalls = [];
    const shellValue = {
      inPhoneShell: true,
      patchState: (payload) => patchStateCalls.push(payload),
      openSheet: () => {},
      setCombatLock: () => {},
      registerBackHandler: () => () => {},
      portalContainer: () => null,
      worldState: { travel: null, meditation: null },
    };

    let renderer;
    await act(async () => {
      renderer = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider>
            <WendaoContext.Provider value={shellValue}>
              <WendaoPanelContext.Provider
                value={{ panelKey: 'abyss', isActive: true }}
              >
                <RiftPanel
                  info={SAMPLE_INFO}
                  patch={() => {}}
                  reload={() => {}}
                  refreshAgenda={() => {}}
                />
              </WendaoPanelContext.Provider>
            </WendaoContext.Provider>
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });
    await flush();

    // 打开屏内道具抽屉
    const bagBtn = renderer.root.findByProps({ 'data-testid': 'rift-bag-btn' });
    await act(async () => {
      bagBtn.props.onClick();
    });
    expect(
      renderer.root.findAllByProps({ 'data-sheet-id': 'rift-bag' }).length,
    ).toBe(1);

    // 关闭道具抽屉
    const closeBtn = renderer.root.findByProps({
      'data-testid': 'wendao-sheet-close',
    });
    await act(async () => {
      closeBtn.props.onClick();
    });
    expect(
      renderer.root.findAllByProps({ 'data-sheet-id': 'rift-bag' }).length,
    ).toBe(0);

    // 点击放弃 -> 触发壳内 confirm 弹窗而非 Modal.confirm
    const abandonBtn = renderer.root
      .findAllByType('button')
      .find((b) => b.props.children === '放弃这一轮');
    expect(abandonBtn).toBeDefined();
    await act(async () => {
      abandonBtn.props.onClick();
    });
    expect(modalSpy).not.toHaveBeenCalled();
    expect(
      renderer.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' })
        .length,
    ).toBe(1);

    // 确认放弃
    const okBtn = renderer.root.findByProps({
      'data-testid': 'wendao-confirm-ok',
    });
    await act(async () => {
      await okBtn.props.onClick();
    });
    await flush();

    expect(posted.length).toBe(1);
    expect(posted[0].body.action).toBe('abandon');
    expect(patchStateCalls.some((p) => p.rift_active === false)).toBe(true);

    await act(async () => {
      renderer.unmount();
    });
  });
});
