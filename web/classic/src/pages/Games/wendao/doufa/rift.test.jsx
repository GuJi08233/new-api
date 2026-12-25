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
import { trialSetup } from './engine';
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
  mock.module('../../../../helpers', () => ({
    showError: () => {},
    API: {
      get: () => Promise.resolve({ data: { success: true, data: {} } }),
      post: () => Promise.resolve({ data: { success: true, data: {} } }),
    },
  }));
  mock.module('../../../../helpers/utils', () => ({
    getUserIdFromLocalStorage: () => 42,
  }));
  mock.module('../../common/sound', () => ({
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
    best_tribulation: 1,
    talents: {},
    items: { herb: 2 },
  },
  catalog: {
    floor_steps: 7,
    retreats: 2,
    max_item_stack: 5,
    items_per_run: 3,
    max_tribulation: 3,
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

function sessionResponse(session) {
  return { data: { success: true, data: { session, best: 2 } } };
}

async function mountRift(info = SAMPLE_INFO) {
  let renderer;
  await act(async () => {
    renderer = create(
      <I18nextProvider i18n={i18n}>
        <WendaoConfirmProvider>
          <RiftPanel
            info={info}
            patch={() => {}}
            reload={() => {}}
            refreshAgenda={() => {}}
          />
        </WendaoConfirmProvider>
      </I18nextProvider>,
    );
  });
  return renderer;
}

function riftButton(root, label) {
  return root.findAllByType('button').find((b) => b.props.children === label);
}

describe('RiftPanel 存档恢复', () => {
  let renderer;
  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = null;
  });

  test('精简快照可试算并按原劫数出征，进行中保留选房、背包和放弃入口', async () => {
    const session = {
      session_id: 42,
      version: 1,
      max_hp: 140,
      run: {
        floor: 1,
        step: 0,
        hp: 140,
        weapons: ['sword'],
        blessings: [],
        choices: ['fight', 'rest'],
      },
    };
    const post = spyOn(API, 'post').mockResolvedValue(sessionResponse(session));
    spies.push(
      post,
      spyOn(API, 'get').mockResolvedValue(sessionResponse(null)),
    );
    renderer = await mountRift({ meta: { crystals: 0 } });
    const { root } = renderer;
    const button = (id) => root.findByProps({ 'data-testid': id });
    act(() => button('rift-tribulation-2').props.onClick());
    act(() => button('rift-codex-toggle').props.onClick());
    const preview = root.findByProps({ className: 'wd-rift-codex-controls' });
    expect(preview.findByType('select').props.value).toBe(2);
    act(() =>
      preview
        .findByType('select')
        .props.onChange({ currentTarget: { value: '3' } }),
    );
    expect(button('rift-tribulation-2').props['aria-checked']).toBe(true);
    expect(post).not.toHaveBeenCalled();
    await act(async () => {
      await riftButton(root, '入秘境').props.onClick();
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({ class: 'warrior', tribulation: 2 });
    expect(button('rift-run')).toBeDefined();
    expect(button('rift-bag-btn')).toBeDefined();
    expect(riftButton(root, '放弃这一轮')).toBeDefined();
    expect(root.findByProps({ className: 'df-choice is-rest' })).toBeDefined();
    expect(
      root.findAllByProps({ 'data-testid': 'rift-codex-panel' }),
    ).toHaveLength(0);
  });

  test.each([
    [
      '战斗数据为空',
      { floor: 0, step: 0, hp: 0, weapons: null, blessings: null },
    ],
    ['缺少本轮数据', undefined],
  ])('旧局%s时也能取消或确认放弃，结算后可重新开局', async (_, run) => {
    const old = {
      session_id: 37,
      version: 8,
      status: 'playing',
      outdated: true,
      max_hp: 0,
      run,
    };
    const post = spyOn(API, 'post')
      .mockResolvedValueOnce(
        sessionResponse({
          ...old,
          status: 'finished',
          floors: 0,
          result: {
            balance: 100,
            progress: {},
            best_score: 2,
            detail: { abandoned: true },
          },
        }),
      )
      .mockResolvedValueOnce(sessionResponse(ACTIVE_SESSION));
    spies.push(post, spyOn(API, 'get').mockResolvedValue(sessionResponse(old)));
    renderer = await mountRift();
    const { root } = renderer;
    expect(root.findAllByProps({ 'data-testid': 'rift-run' })).toHaveLength(0);
    expect(root.findAllByProps({ className: 'df-bars' })).toHaveLength(0);
    expect(root.findAllByProps({ children: '选一间房进去' })).toHaveLength(0);
    expect(
      root.findByProps({ className: 'df-error' }).children.join(''),
    ).toContain('旧版规则');
    expect(riftButton(root, '重新读取对局')).toBeDefined();

    act(() => {
      riftButton(root, '放弃这一轮').props.onClick();
    });
    act(() => {
      root
        .findByProps({ 'data-testid': 'wendao-confirm-cancel' })
        .props.onClick();
    });
    expect(post).not.toHaveBeenCalled();
    act(() => {
      riftButton(root, '放弃这一轮').props.onClick();
    });
    await act(async () => {
      await root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toContain('/rift/act');
    expect(post.mock.calls[0][1]).toEqual({
      action: 'abandon',
      session_id: 37,
      version: 8,
    });
    expect(root.findByProps({ 'data-testid': 'rift-camp' })).toBeDefined();
    await act(async () => {
      await riftButton(root, '入秘境').props.onClick();
    });
    expect(post.mock.calls[1][0]).toContain('/rift/start');
    expect(root.findByProps({ 'data-testid': 'rift-run' })).toBeDefined();
  });

  test.each([
    ['缺少本轮数据', { run: undefined }],
    ['法宝缺失', { run: { ...ACTIVE_SESSION.run, weapons: null } }],
    ['祝福缺失', { run: { ...ACTIVE_SESSION.run, blessings: null } }],
    ['生命上限无效', { max_hp: 0 }],
  ])('当前版本%s时只能重新读取对局', async (_, partial) => {
    const get = spyOn(API, 'get')
      .mockResolvedValueOnce(sessionResponse({ ...ACTIVE_SESSION, ...partial }))
      .mockResolvedValueOnce(sessionResponse(ACTIVE_SESSION));
    const post = spyOn(API, 'post');
    spies.push(get, post);
    renderer = await mountRift();
    const { root } = renderer;
    expect(root.findAllByType('button')).toHaveLength(1);
    await act(async () => {
      await riftButton(root, '重新读取对局').props.onClick();
    });
    expect(root.findByProps({ 'data-testid': 'rift-run' })).toBeDefined();
    expect(post).not.toHaveBeenCalled();
  });

  test.each([
    ['祝福候选为 null', { kind: 'blessing', items: null }, '都不要'],
    ['祝福候选缺失', { kind: 'blessing' }, '都不要'],
    ['祝福候选为空数组', { kind: 'blessing', items: [] }, '都不要'],
    ['祭坛候选为 null', { kind: 'altar', items: null }, '悄然离去'],
  ])('%s时由玩家主动跳过，重读后可继续选房', async (_, offer, skip) => {
    const saved = {
      ...ACTIVE_SESSION,
      run: { ...ACTIVE_SESSION.run, choices: null, offer },
    };
    const next = {
      ...ACTIVE_SESSION,
      version: 3,
      run: { ...ACTIVE_SESSION.run, step: 2, choices: ['fight'] },
    };
    const get = spyOn(API, 'get')
      .mockResolvedValueOnce(sessionResponse(saved))
      .mockResolvedValueOnce(sessionResponse(next));
    const post = spyOn(API, 'post').mockResolvedValue(sessionResponse(next));
    spies.push(get, post);
    renderer = await mountRift();
    expect(
      renderer.root.findByProps({ children: '暂无可选奖励' }),
    ).toBeDefined();
    expect(post).not.toHaveBeenCalled();
    await act(async () => {
      await riftButton(renderer.root, skip).props.onClick();
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({
      action: 'pick',
      choice: -1,
      session_id: 'rift-1',
      version: 2,
    });
    expect(
      renderer.root.findByProps({ className: 'df-choice is-fight' }),
    ).toBeDefined();
    act(() => renderer.unmount());
    renderer = await mountRift();
    expect(riftButton(renderer.root, skip)).toBeUndefined();
    expect(
      renderer.root.findByProps({ className: 'df-choice is-fight' }),
    ).toBeDefined();
    expect(post).toHaveBeenCalledTimes(1);
  });

  test('有可选祝福时按原索引提交选择', async () => {
    const offer = {
      kind: 'blessing',
      items: ['star_pierce', 'gale_step', 'jade_barrier'],
    };
    const saved = {
      ...ACTIVE_SESSION,
      run: { ...ACTIVE_SESSION.run, choices: null, offer },
    };
    const post = spyOn(API, 'post').mockResolvedValue(
      sessionResponse(ACTIVE_SESSION),
    );
    spies.push(
      post,
      spyOn(API, 'get').mockResolvedValue(sessionResponse(saved)),
    );
    renderer = await mountRift();
    const choices = renderer.root.findAllByProps({ className: 'df-choice' });
    expect(choices).toHaveLength(3);
    await act(async () => {
      await choices[1].props.onClick();
    });
    expect(post.mock.calls[0][1]).toEqual({
      session_id: 'rift-1',
      version: 2,
      action: 'pick',
      choice: 1,
    });
  });
});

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

  test('核对中禁止撤退、重复提交及旧确认，旧房核对失败不清掉新房', async () => {
    const check = Promise.withResolvers();
    const reply = (session) => ({ data: { success: true, data: { session } } });
    const get = spyOn(API, 'get').mockResolvedValue(reply(ACTIVE_SESSION));
    let seed = 0;
    const post = spyOn(API, 'post').mockImplementation(async (_, body) => {
      if (body.action === 'clear') return check.promise;
      seed += 11;
      const room = { kind: 'battle', seed, setup: trialSetup('warrior') };
      return reply({
        ...ACTIVE_SESSION,
        run: { ...ACTIVE_SESSION.run, room },
      });
    });
    spies.push(get, post);
    const shell = {
      inPhoneShell: true,
      patchState: () => {},
      setCombatLock: () => {},
      registerBackHandler: () => () => {},
      portalContainer: () => null,
    };
    let renderer;
    await act(async () => {
      renderer = create(
        <I18nextProvider i18n={i18n}>
          <WendaoConfirmProvider>
            <WendaoContext.Provider value={shell}>
              <RiftPanel info={SAMPLE_INFO} />
            </WendaoContext.Provider>
          </WendaoConfirmProvider>
        </I18nextProvider>,
      );
    });
    const enter = renderer.root.findByProps({
      className: 'df-choice is-battle',
    }).props.onClick;
    const fight = () =>
      renderer.root.find((node) => typeof node.props.onEnd === 'function')
        .props;
    const dialogs = () =>
      renderer.root.findAllByProps({ 'data-testid': 'wendao-confirm-dialog' });
    await act(async () => enter());
    const first = fight();
    act(() => first.onExit());
    let pending;
    act(() => {
      pending = first.onEnd({ inputs: [0] });
      first.onEnd({ inputs: [0] });
    });
    await act(async () => {
      await renderer.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
    });
    act(() => first.onExit());
    expect(dialogs()).toHaveLength(0);
    expect(post.mock.calls.map(([, body]) => body.action)).toEqual([
      'enter',
      'clear',
    ]);

    // 模拟另一条进房响应先建立 B 局，然后才收到 A 局的核对失败。
    await act(async () => enter());
    expect(fight().seed).toBe(22);
    await act(async () => {
      check.resolve({ data: { success: false, message: '旧房核对失败' } });
      await pending;
    });
    expect(fight().seed).toBe(22);
    expect(get).toHaveBeenCalledTimes(1);
    act(() => first.onExit());
    expect(dialogs()).toHaveLength(0);
    const second = fight();
    act(() => second.onExit());
    expect(dialogs()).toHaveLength(1);
    await act(async () => {
      const retreat = renderer.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick();
      await second.onEnd({ inputs: [0] });
      await retreat;
    });
    expect(post.mock.calls.map(([, body]) => body.action)).toEqual([
      'enter',
      'clear',
      'enter',
      'retreat',
    ]);
    expect(fight().seed).toBe(33);
    await act(async () => renderer.unmount());
  });

  test('营地可选择劫数挑战(0..3)并在入秘境时携带 tribulation 参数', async () => {
    spies.push(
      spyOn(API, 'get').mockResolvedValue({
        data: {
          success: true,
          data: {
            session: null,
            best: 2,
            travel: { active: null },
            meditation: { active: null },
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
                tribulation: body.tribulation,
                run: { ...ACTIVE_SESSION.run, tribulation: body.tribulation },
              },
            },
          },
        };
      }),
    );

    const shellValue = {
      inPhoneShell: true,
      patchState: () => {},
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

    expect(
      renderer.root.findAllByProps({ 'data-testid': 'rift-tribulation-picker' })
        .length,
    ).toBe(1);

    const trib2Btn = renderer.root.findByProps({
      'data-testid': 'rift-tribulation-2',
    });
    await act(async () => {
      trib2Btn.props.onClick();
    });
    expect(trib2Btn.props['aria-checked']).toBe(true);

    const startBtn = renderer.root
      .findAllByType('button')
      .find((b) => b.props.children === '入秘境');
    expect(startBtn).toBeDefined();
    await act(async () => {
      await startBtn.props.onClick();
    });
    await flush();

    expect(posted.length).toBe(1);
    expect(posted[0].url).toContain('/api/game/wendao/rift/start');
    expect(posted[0].body.tribulation).toBe(2);
    expect(
      renderer.root.findAllByProps({ 'data-testid': 'rift-run-tribulation' })
        .length,
    ).toBe(1);

    await act(async () => {
      renderer.unmount();
    });
  });

  test('神秘祭坛三选一奇遇展示数值预览、低血量禁用血祭并提交选择', async () => {
    const altarSession = {
      ...ACTIVE_SESSION,
      max_hp: 140,
      max_mp: 70,
      altar_blood_cost: 1,
      max_retreats: 4,
      tribulation: 1,
      run: {
        ...ACTIVE_SESSION.run,
        cls: 'warrior',
        hp: 1,
        mp: 20,
        retreats: 2,
        tribulation: 1,
        choices: null,
        offer: {
          kind: 'altar',
          items: ['blood_pact', 'spirit_spring', 'soul_forge'],
        },
      },
    };
    spies.push(
      spyOn(API, 'get').mockResolvedValue({
        data: {
          success: true,
          data: {
            session: altarSession,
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
                ...altarSession,
                version: altarSession.version + 1,
                run: {
                  ...altarSession.run,
                  hp: 36,
                  mp: 55,
                  offer: null,
                  choices: ['fight', 'altar'],
                },
              },
            },
          },
        };
      }),
    );

    const shellValue = {
      inPhoneShell: true,
      patchState: () => {},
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

    expect(
      renderer.root.findAllByProps({ 'data-testid': 'rift-altar-offer' })
        .length,
    ).toBe(1);
    const bloodBtn = renderer.root.findByProps({
      'data-testid': 'altar-choice-blood_pact',
    });
    const springBtn = renderer.root.findByProps({
      'data-testid': 'altar-choice-spirit_spring',
    });
    const forgeBtn = renderer.root.findByProps({
      'data-testid': 'altar-choice-soul_forge',
    });
    expect(bloodBtn.props.disabled).toBe(true);
    expect(springBtn.props.disabled).toBe(false);
    expect(forgeBtn.props.disabled).toBe(false);

    await act(async () => {
      await springBtn.props.onClick();
    });
    await flush();

    expect(posted.length).toBe(1);
    expect(posted[0].body.action).toBe('pick');
    expect(posted[0].body.choice).toBe(1);

    await act(async () => {
      renderer.unmount();
    });
  });

  test('四项新祝福与神秘祭坛文案完整映射', async () => {
    const { getAltarText, getBlessingText, getRoomText, getTribulationLevels } =
      await import('./text');
    const t = (s) => s;
    const blessings = getBlessingText(t);
    for (const id of [
      'star_pierce',
      'gale_step',
      'jade_barrier',
      'void_focus',
    ]) {
      expect(blessings[id]?.name).toBeTruthy();
      expect(blessings[id]?.desc).toBeTruthy();
    }
    expect(getRoomText(t).altar?.name).toBe('神秘祭坛');
    expect(Object.keys(getAltarText(t))).toEqual([
      'blood_pact',
      'spirit_spring',
      'soul_forge',
    ]);
    expect(getTribulationLevels(t).map((lv) => lv.level)).toEqual([0, 1, 2, 3]);
  });

  test('429 后同一 session_id + version 保留已打完输入并允许原样重交', async () => {
    const reply = (session) => ({
      data: { success: true, data: { session, best: 2 } },
    });
    const room = {
      kind: 'battle',
      seed: 91,
      setup: trialSetup('warrior'),
    };
    const roomSession = {
      ...ACTIVE_SESSION,
      version: 3,
      run: { ...ACTIVE_SESSION.run, room },
    };
    const cleared = {
      ...ACTIVE_SESSION,
      version: 4,
      run: { ...ACTIVE_SESSION.run, step: 2, choices: ['battle'] },
    };
    const get = spyOn(API, 'get')
      .mockResolvedValueOnce(reply(ACTIVE_SESSION))
      .mockResolvedValue(reply(roomSession));
    let clearCount = 0;
    const post = spyOn(API, 'post').mockImplementation(async (_, body) => {
      if (body.action === 'enter') return reply(roomSession);
      if (body.action === 'clear' && clearCount++ === 0) {
        const error = new Error('rate limited');
        error.response = { status: 429 };
        throw error;
      }
      return reply(cleared);
    });
    spies.push(get, post);
    const renderer = await mountRift();
    const enter = renderer.root.findByProps({
      className: 'df-choice is-battle',
    });
    await act(async () => enter.props.onClick());
    const fight = () =>
      renderer.root.find((node) => typeof node.props.onEnd === 'function')
        .props;
    const inputs = [0, 1, 0, 1];
    await act(async () => fight().onEnd({ inputs }));
    expect(fight().seed).toBe(91);
    expect(
      renderer.root
        .findAllByProps({ className: 'df-error' })
        .some((node) => node.children.join('').includes('操作太快了')),
    ).toBe(true);

    await act(async () => fight().onEnd({ inputs }));
    const clears = post.mock.calls.filter(
      ([, body]) => body.action === 'clear',
    );
    expect(clears).toHaveLength(2);
    expect(clears[0][1].session_id).toBe(clears[1][1].session_id);
    expect(clears[0][1].version).toBe(clears[1][1].version);
    expect(clears[0][1].inputs).toBe(clears[1][1].inputs);
    await act(async () => renderer.unmount());
  });

  test('撤退丢响应后服务端版本推进会立即淘汰旧房与旧输入', async () => {
    const reply = (session) => ({
      data: { success: true, data: { session, best: 2 } },
    });
    const room = {
      kind: 'battle',
      seed: 101,
      setup: trialSetup('warrior'),
    };
    const issued = {
      ...ACTIVE_SESSION,
      version: 3,
      run: { ...ACTIVE_SESSION.run, room },
    };
    const advanced = {
      ...ACTIVE_SESSION,
      version: 4,
      run: {
        ...ACTIVE_SESSION.run,
        retreats: 1,
        room: { kind: 'battle', hidden: true },
      },
    };
    const get = spyOn(API, 'get')
      .mockResolvedValueOnce(reply(ACTIVE_SESSION))
      .mockResolvedValue(reply(advanced));
    const lost = () => {
      throw new Error('connection lost after commit');
    };
    const post = spyOn(API, 'post').mockImplementation(async (_, body) => {
      if (body.action === 'enter') return reply(issued);
      if (body.action === 'retreat') return lost();
      return reply(advanced);
    });
    spies.push(get, post);
    const renderer = await mountRift();
    await act(async () => {
      await renderer.root
        .findByProps({ className: 'df-choice is-battle' })
        .props.onClick();
    });
    const fight = () =>
      renderer.root.find((node) => typeof node.props.onExit === 'function')
        .props;
    act(() => {
      fight().onExit();
    });
    await act(async () =>
      renderer.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick(),
    );
    expect(
      post.mock.calls.filter(([, body]) => body.action === 'retreat'),
    ).toHaveLength(2);
    expect(
      renderer.root.findAll((node) => typeof node.props.onEnd === 'function'),
    ).toHaveLength(0);
    await act(async () => renderer.unmount());
  });

  test('buyItem 双丢包后手动重试复用同一 request_id', async () => {
    const get = spyOn(API, 'get').mockResolvedValue({
      data: {
        success: true,
        data: { session: null, best: 2, travel: null, meditation: null },
      },
    });
    let attempts = 0;
    const post = spyOn(API, 'post').mockImplementation(async () => {
      attempts += 1;
      if (attempts < 3) throw new Error('connection lost');
      return {
        data: {
          success: true,
          data: {
            meta: SAMPLE_INFO.meta,
            balance: 98,
          },
        },
      };
    });
    spies.push(get, post);
    const renderer = await mountRift();
    const buy = () =>
      renderer.root
        .findAllByType('button')
        .find((button) => button.props.children === '购买');
    const confirmBuy = async () => {
      act(() => {
        buy().props.onClick();
      });
      await act(async () =>
        renderer.root
          .findByProps({ 'data-testid': 'wendao-confirm-ok' })
          .props.onClick(),
      );
    };
    await confirmBuy();
    await confirmBuy();
    await confirmBuy();
    const requests = post.mock.calls.map(([, body]) => body);
    expect(requests).toHaveLength(3);
    expect(requests[0].request_id).toBeTruthy();
    expect(requests.map((body) => body.request_id)).toEqual([
      requests[0].request_id,
      requests[0].request_id,
      requests[0].request_id,
    ]);
    expect(
      requests.every((body) => body.item === 'herb' && body.count === 1),
    ).toBe(true);
    await act(async () => renderer.unmount());
  });

  test('零退路有护命符时点放弃走 abandon，不调用 retreat', async () => {
    const wardSession = {
      ...ACTIVE_SESSION,
      version: 6,
      run: {
        ...ACTIVE_SESSION.run,
        retreats: 0,
        ward: true,
        room: { kind: 'battle', hidden: true },
      },
    };
    const finished = {
      ...wardSession,
      status: 'finished',
      floors: 0,
      result: {
        balance: 100,
        progress: {},
        best_score: 2,
        detail: { abandoned: true },
      },
    };
    const get = spyOn(API, 'get').mockResolvedValue(
      sessionResponse(wardSession),
    );
    const posted = [];
    const post = spyOn(API, 'post').mockImplementation(async (_, body) => {
      posted.push(body);
      return sessionResponse(finished);
    });
    spies.push(get, post);
    const renderer = await mountRift();
    const abandon = renderer.root
      .findAllByType('button')
      .find((button) => button.props.children === '放弃本轮');
    expect(abandon).toBeDefined();
    act(() => {
      abandon.props.onClick();
    });
    await act(async () =>
      renderer.root
        .findByProps({ 'data-testid': 'wendao-confirm-ok' })
        .props.onClick(),
    );
    expect(posted).toHaveLength(1);
    expect(posted[0].action).toBe('abandon');
    expect(posted[0].action).not.toBe('retreat');
    await act(async () => renderer.unmount());
  });
});
