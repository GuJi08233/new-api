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
    const Button = ({ children, onClick, disabled, ...props }) => (
      <button
        type='button'
        data-testid={props['data-testid']}
        aria-label={props['aria-label']}
        aria-pressed={props['aria-pressed']}
        onClick={onClick}
        disabled={disabled}
      >
        {children}
      </button>
    );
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
    const Tabs = ({ children }) => <div>{children}</div>;
    Tabs.TabPane = ({ children }) => <div>{children}</div>;
    const Radio = ({ children, value }) => (
      <label>
        <input type='radio' value={value} readOnly />
        {children}
      </label>
    );
    Radio.Group = ({ children }) => <div>{children}</div>;
    return {
      Avatar: () => null,
      Badge: ({ children }) => <span>{children}</span>,
      Banner: ({ description, children }) => (
        <div>
          {description}
          {children}
        </div>
      ),
      Button,
      Card: ({ children }) => <div>{children}</div>,
      Checkbox: ({ children }) => <label>{children}</label>,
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
      Input: () => <input />,
      InputNumber: () => <input type='number' />,
      Modal: { confirm: () => ({ destroy() {} }) },
      Pagination: () => null,
      Popover: ({ children }) => <>{children}</>,
      Progress: () => null,
      Radio,
      RadioGroup: Radio.Group,
      Select,
      Spin: ({ children }) => <div>{children}</div>,
      Switch: () => <input type='checkbox' />,
      TabPane: Tabs.TabPane,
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
  });
  globalThis[flag] = true;
}

const i18n = i18next.createInstance();
let DungeonTextProvider;
let SectTextProvider;
let WendaoConfirmProvider;
let WendaoContext;
let WendaoPanelContext;
let MapPanel;
let StoryDialog;
let World;

const nodeText = (node) => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (node.children) return node.children.map(nodeText).join('');
  if (node.props?.children !== undefined) return nodeText(node.props.children);
  return '';
};

const QL_NODES = [
  {
    id: 'c1_oath',
    chapter: 0,
    kind: 'story',
    requires: [],
    exp: 0,
    first: { stone: 50 },
    repeat: {},
  },
  {
    id: 'c1_town',
    chapter: 0,
    kind: 'story',
    requires: ['c1_oath'],
    exp: 0,
    first: { herb: 40 },
    repeat: {},
  },
  {
    id: 'c1_imps',
    chapter: 0,
    kind: 'combat',
    requires: ['c1_town'],
    enemies: ['goblin', 'goblin'],
    scale: [100, 95],
    exp: 40,
    first: { stone: 50 },
    repeat: { stone: 12 },
  },
  {
    id: 'c1_rift',
    chapter: 0,
    kind: 'story',
    requires: ['c1_imps'],
    exp: 0,
    first: { rep: 10 },
    repeat: {},
  },
  {
    id: 'ql_well',
    chapter: 0,
    kind: 'story',
    side: 'qinglan_lamp',
    requires: ['c1_town'],
    options: [{ key: 'lamp', reward: {} }, { key: 'reflection', reward: {} }],
    exp: 0,
    first: {},
    repeat: {},
  },
  {
    id: 'ql_pavilion',
    chapter: 0,
    kind: 'story',
    side: 'qinglan_lamp',
    requires: ['ql_well', 'c1_imps'],
    exp: 0,
    first: {},
    repeat: {},
  },
  {
    id: 'ql_cave',
    chapter: 0,
    kind: 'story',
    side: 'qinglan_lamp',
    requires: ['ql_pavilion'],
    options: [
      { key: 'spring_pine_moon', reward: {} },
      { key: 'moon_pine_spring', reward: {} },
    ],
    exp: 0,
    first: {},
    repeat: {},
  },
  {
    id: 'ql_return',
    chapter: 0,
    kind: 'story',
    side: 'qinglan_lamp',
    requires: ['ql_cave', 'c1_rift'],
    exp: 0,
    first: { stone: 30, herb: 20 },
    repeat: {},
  },
];

beforeAll(async () => {
  ensureSemiMock();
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
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    interpolation: { escapeValue: false },
  });
  ({ DungeonTextProvider } = await import('../../dungeon/parts'));
  ({ SectTextProvider } = await import('../../sect/parts'));
  ({ WendaoConfirmProvider } = await import('../confirm'));
  ({ WendaoContext, WendaoPanelContext } = await import('../store'));
  ({ default: MapPanel } = await import('./MapPanel'));
  ({ default: StoryDialog } = await import('./StoryDialog'));
  ({ default: World } = await import('../world/World'));
});

const prevMatchMedia = globalThis.window?.matchMedia;

beforeEach(() => {
  if (!globalThis.window) globalThis.window = {};
  // 测试中直接展开全文，避免定时器干扰。
  globalThis.window.matchMedia = () => ({ matches: true });
});

afterEach(() => {
  if (globalThis.window) {
    globalThis.window.matchMedia = prevMatchMedia;
  }
});

function makeHero(overrides = {}) {
  return {
    identity: 'loose',
    class: 'warrior',
    realm: 0,
    layer: 1,
    nodes: { c1_oath: { clears: 1 }, c1_town: { clears: 1 } },
    open: ['c1_imps', 'ql_well'],
    ready: {},
    repeats_left: 10,
    companions: [],
    ...overrides,
  };
}

function makeWorldShell(heroOverrides = {}, includeQl = true) {
  return {
    inPhoneShell: true,
    info: {
      world: {
        contract_tries: 2,
        regions: [{ sect: 'tianjian' }, {}, {}, {}, {}],
      },
      journey: {
        chapters: 5,
        nodes: includeQl ? QL_NODES : QL_NODES.filter((n) => !n.side),
      },
    },
    now: 1000,
    focus: null,
    clearFocus: mock(() => {}),
    go: mock(() => {}),
    patchState: mock(() => {}),
    syncTravelHero: mock(() => Promise.resolve()),
    syncDuelState: mock(() => Promise.resolve()),
    refreshAgenda: mock(() => {}),
    setCombatLock: mock(() => {}),
    registerBackHandler: mock(() => () => {}),
    portalContainer: () => null,
    heroState: {
      hero: makeHero(heroOverrides),
      loaded: true,
      loading: false,
      error: '',
    },
    worldState: {
      travel: {
        now: 1000,
        available: [true, false, false, false, false],
        rates: [{ exp: 100, res: { stone: 24, herb: 12, ore: 6 } }],
        active: null,
      },
      meditation: {
        now: 1000,
        available: [true, false, false, false, false],
        bonuses: [65],
        active: null,
      },
      riftActive: false,
      duelBook: {
        open: [true, false, false, false, false],
        bounties: [],
        arms: {
          weapons: ['sword'],
          skills: ['quake'],
          loadout: { weapons: ['sword'], skill: 'quake' },
        },
        active: null,
      },
      standing: { identity: 'loose', realm: 0 },
      loaded: true,
      loading: false,
      error: '',
    },
  };
}

describe('青岚山「井底回灯」前端交互（B2–B4）', () => {
  let rendered = null;

  afterEach(async () => {
    if (rendered) {
      await act(async () => rendered.unmount());
      rendered = null;
    }
  });

  test('World 传闻卡片：未到落枫镇显示先到落枫镇、未过黑松亭隐藏洞府名、旧服务端缺失定义时安全隐藏', async () => {
    // 1. 未到落枫镇
    const preTownShell = makeWorldShell({
      nodes: { c1_oath: { clears: 1 } },
      open: ['c1_town'],
    });
    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={preTownShell}>
            <WendaoPanelContext.Provider
              value={{ panelKey: 'world', isActive: true }}
            >
              <World />
            </WendaoPanelContext.Provider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    const card = rendered.root.findByProps({
      'data-testid': 'world-qinglan-rumor',
    });
    expect(nodeText(card)).toContain('井底回灯');
    expect(nodeText(card)).toContain('0 / 4');
    expect(nodeText(card)).toContain('先到落枫镇');
    expect(nodeText(card)).not.toContain('古修洞府');

    // 点按携带返回来源跳往历练奇遇图层
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'world-qinglan-enter' })
        .props.onClick();
    });
    expect(preTownShell.go).toHaveBeenCalledWith({
      part: 'journey',
      tab: 'map',
      chapter: 0,
      node: 'ql_well',
      layer: 'qinglan_lamp',
      from: { part: 'world', region: 0 },
    });

    // 2. 完成后展示对应结局图样（提灯 -> 沿路明灯）
    const doneShell = makeWorldShell({
      nodes: {
        c1_oath: { clears: 1 },
        c1_town: { clears: 1 },
        c1_imps: { clears: 1 },
        c1_rift: { clears: 1 },
        ql_well: { clears: 1, pick: 'lamp' },
        ql_pavilion: { clears: 1 },
        ql_cave: { clears: 1, pick: 'spring_pine_moon' },
        ql_return: { clears: 1 },
      },
      open: [],
    });
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={doneShell}>
            <WendaoPanelContext.Provider
              value={{ panelKey: 'world', isActive: true }}
            >
              <World />
            </WendaoPanelContext.Provider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    const doneCard = rendered.root.findByProps({
      'data-testid': 'world-qinglan-rumor',
    });
    expect(nodeText(doneCard)).toContain('4 / 4');
    expect(nodeText(doneCard)).toContain('沿路明灯');

    // 3. Q8：后端没有 qinglan_lamp 定义时安全隐藏入口
    const oldServerShell = makeWorldShell({}, false);
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <WendaoContext.Provider value={oldServerShell}>
            <WendaoPanelContext.Provider
              value={{ panelKey: 'world', isActive: true }}
            >
              <World />
            </WendaoPanelContext.Provider>
          </WendaoContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'world-qinglan-rumor' }),
    ).toHaveLength(0);
  });

  test('MapPanel 过滤主图、按 focused.node 自动切入井底回灯子图层、合并旧井双回顾并隐藏未解锁洞府名', async () => {
    const info = { chapters: 5, companion_max: 2, nodes: QL_NODES };
    const hero = makeHero({
      nodes: {
        c1_oath: { clears: 1 },
        c1_town: { clears: 1 },
        ql_well: { clears: 1, pick: 'lamp' },
      },
      open: ['c1_imps'],
    });
    const onSelect = mock(() => {});
    const onReturnOrigin = mock(() => {});

    const renderMap = (props) => (
      <I18nextProvider i18n={i18n}>
        <WendaoConfirmProvider>
          <DungeonTextProvider>
            <SectTextProvider>
              <MapPanel
                info={info}
                hero={hero}
                now={1000}
                busy={false}
                selected={null}
                nodeSheetOpen={false}
                onSelect={onSelect}
                onCloseNode={() => {}}
                onVisit={() => Promise.resolve(null)}
                onFight={() => {}}
                onStory={() => {}}
                {...props}
              />
            </SectTextProvider>
          </DungeonTextProvider>
        </WendaoConfirmProvider>
      </I18nextProvider>
    );

    // 主图不含 ql_* 节点，第一章进度分母只计主线节点(2/4)
    await act(async () => {
      rendered = create(renderMap({}));
    });
    expect(rendered.root.findAllByProps({ 'data-node-id': 'ql_well' })).toHaveLength(0);
    expect(nodeText(rendered.root)).toContain('青岚山 · 2/4');

    // 通过 focus.node=ql_pavilion 自动切入子图层，并携带返回世界按钮
    await act(async () => {
      rendered.update(
        renderMap({
          selected: 'ql_pavilion',
          focus: { part: 'journey', node: 'ql_pavilion', seq: 9 },
          returnOrigin: { part: 'world', region: 0 },
          onReturnOrigin,
        }),
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'qinglan-submap-canvas' }),
    ).toHaveLength(1);
    const caveLandmark = rendered.root.findByProps({
      'data-testid': 'ql-landmark-cave',
    });
    expect(nodeText(caveLandmark)).toContain('未知地点');
    expect(nodeText(caveLandmark)).not.toContain('古修洞府');

    // 返回世界按钮触发原路返回
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'qinglan-return-world' })
        .props.onClick();
    });
    expect(onReturnOrigin).toHaveBeenCalledWith({ part: 'world', region: 0 });
  });

  test('StoryDialog 三纹石门解谜：错序清空、两次错序给首纹提示、撤销/重置/回看线索、正确提交、回顾模式与缺失选择兜底', async () => {
    const onDone = mock(() => Promise.resolve(true));
    const onClose = mock(() => {});
    const lines = [{ who: 'narrator', text: '石门紧闭。' }];

    await act(async () => {
      rendered = create(
        <I18nextProvider i18n={i18n}>
          <StoryDialog
            lines={lines}
            chapter={0}
            title='三纹石门'
            doneLabel='确认点亮'
            puzzle={{ kind: 'qinglan_cave', wellPick: 'lamp', review: false }}
            onDone={onDone}
            onClose={onClose}
          />
        </I18nextProvider>,
      );
    });

    // 固定自左向右：松、月、泉
    const runeButtons = [
      rendered.root.findByProps({ 'data-testid': 'ql-rune-pine' }),
      rendered.root.findByProps({ 'data-testid': 'ql-rune-moon' }),
      rendered.root.findByProps({ 'data-testid': 'ql-rune-spring' }),
    ];
    expect(runeButtons.map((b) => nodeText(b))).toEqual(['松', '月', '泉']);

    // 回看线索
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'ql-puzzle-clue-btn' })
        .props.onClick();
    });
    expect(
      nodeText(rendered.root.findByProps({ 'data-testid': 'ql-puzzle-clue' })),
    ).toContain('泉出石隙，穿松而过，最后照见一轮月。');

    // 未选满 3 枚时不可提交；支持撤销与重置
    const submitBtn = () =>
      rendered.root.findByProps({ 'data-testid': 'ql-puzzle-submit' });
    expect(submitBtn().props.disabled).toBe(true);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'ql-rune-pine' })
        .props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'ql-rune-pine' }).props
        .disabled,
    ).toBe(true);
    await act(async () => {
      rendered.root
        .findByProps({ 'data-testid': 'ql-puzzle-undo' })
        .props.onClick();
    });
    expect(
      rendered.root.findByProps({ 'data-testid': 'ql-rune-pine' }).props
        .disabled,
    ).toBe(false);

    // 两次错误次序（月 → 松 → 泉）均提示「灯影散了，再看看亭中的碑文」并清空；第二次后显示首纹提示「泉」
    for (let attempt = 1; attempt <= 2; attempt++) {
      for (const key of ['moon', 'pine', 'spring']) {
        await act(async () => {
          rendered.root
            .findByProps({ 'data-testid': `ql-rune-${key}` })
            .props.onClick();
        });
      }
      await act(async () => {
        await submitBtn().props.onClick();
      });
      expect(onDone).not.toHaveBeenCalled();
      expect(
        nodeText(
          rendered.root.findByProps({ 'data-testid': 'ql-puzzle-error' }),
        ),
      ).toContain('灯影散了，再看看亭中的碑文');
      expect(
        nodeText(rendered.root.findByProps({ 'data-testid': 'ql-puzzle-seq' })),
      ).toContain('尚未点亮');
    }
    expect(
      nodeText(rendered.root.findByProps({ 'data-testid': 'ql-puzzle-hint' })),
    ).toContain('泉');

    // 正确次序（泉 → 松 → 月）提交 spring_pine_moon
    for (const key of ['spring', 'pine', 'moon']) {
      await act(async () => {
        rendered.root
          .findByProps({ 'data-testid': `ql-rune-${key}` })
          .props.onClick();
      });
    }
    await act(async () => {
      await submitBtn().props.onClick();
    });
    expect(onDone).toHaveBeenCalledWith('spring_pine_moon');

    // 回顾模式展示已解开次序
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <StoryDialog
            lines={lines}
            chapter={0}
            title='三纹石门'
            doneLabel='合上'
            puzzle={{
              kind: 'qinglan_cave',
              wellPick: 'reflection',
              cavePick: 'moon_pine_spring',
              review: true,
            }}
            onDone={onDone}
            onClose={onClose}
          />
        </I18nextProvider>,
      );
    });
    expect(
      nodeText(rendered.root.findByProps({ 'data-testid': 'ql-solved-1' })),
    ).toContain('月');
    expect(
      nodeText(rendered.root.findByProps({ 'data-testid': 'ql-solved-3' })),
    ).toContain('泉');

    // 缺失 ql_well.pick 时拒绝自动代选并给出安全提示
    await act(async () => {
      rendered.update(
        <I18nextProvider i18n={i18n}>
          <StoryDialog
            lines={lines}
            chapter={0}
            title='三纹石门'
            doneLabel='确认点亮'
            puzzle={{ kind: 'qinglan_cave', wellPick: '', review: false }}
            onDone={onDone}
            onClose={onClose}
          />
        </I18nextProvider>,
      );
    });
    expect(
      rendered.root.findAllByProps({ 'data-testid': 'ql-puzzle-submit' }),
    ).toHaveLength(0);
    expect(nodeText(rendered.root)).toContain('无法读取旧井中的抉择记录');
  });
});
