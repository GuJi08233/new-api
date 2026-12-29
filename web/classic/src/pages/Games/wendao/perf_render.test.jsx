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
import { MemoryRouter } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createFight, trialSetup } from './doufa/engine';
import { createRenderer } from './doufa/render';

const i18n = i18next.createInstance();
let WendaoStoreProvider, WendaoPanelContext, useWendao, useWendaoNow, Fight;
let rendered;
const saved = new Map();
function replaceGlobal(key, value) {
  saved.set(key, globalThis[key]);
  globalThis[key] = value;
}
const realNow = Date.now;

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
  });
  // Bun 在同进程的测试文件间共享模块，保持和 shell/store 一致的具名导出。
  mock.module('@douyinfe/semi-ui', () => ({
    ...Object.fromEntries(
      'Avatar Badge Banner Card Checkbox Collapse ConfigProvider Divider Dropdown Empty Input InputNumber Modal Pagination Popover Progress Radio RadioGroup Select Spin Switch TabPane Table Tabs Tag Toast Typography'
        .split(' ')
        .map((name) => [name, () => null]),
    ),
    Button: ({ children, onClick }) => (
      <button onClick={onClick}>{children}</button>
    ),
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
  ({ WendaoStoreProvider, WendaoPanelContext, useWendao, useWendaoNow } =
    await import('./store'));
  ({ default: Fight } = await import('./doufa/Fight'));
});

afterEach(() => {
  act(() => rendered?.unmount());
  rendered = null;
  Date.now = realNow;
  for (const [key, value] of saved) {
    if (value === undefined) delete globalThis[key];
    else globalThis[key] = value;
  }
  saved.clear();
});

test('无 DOM 静态渲染支持共享时钟、旧版 Context 与顶栏音效订阅', async () => {
  // React 18 的服务端和测试渲染器不能共用同一个 Provider 实例。
  const { WendaoContext, WendaoClockContext, useWendao, useWendaoNow } =
    await import('./context?ssr');
  const { useGameSound } = await import('../common/sound?ssr');
  function Status() {
    const { part, now } = useWendao();
    const shared = useWendaoNow();
    const [sound] = useGameSound();
    return (
      <time data-sound={sound}>
        {part}/{now}/{shared}
      </time>
    );
  }
  const clock = { getSnapshot: () => 1700000000, subscribe: mock(() => {}) };
  const markup = renderToStaticMarkup(
    <WendaoClockContext.Provider value={clock}>
      <WendaoContext.Provider value={{ part: 'cave' }}>
        <Status />
      </WendaoContext.Provider>
    </WendaoClockContext.Provider>,
  );
  expect(markup).toContain('cave/1700000000/1700000000');
  expect(markup).toContain('data-sound="true"');
  expect(clock.subscribe).not.toHaveBeenCalled();
  expect(
    renderToStaticMarkup(
      <WendaoContext.Provider value={{ part: 'world', now: 123 }}>
        <Status />
      </WendaoContext.Provider>,
    ),
  ).toContain('world/123/123');
});

test('共享时钟只刷新可见倒计时，保活面板回来时立即追平', async () => {
  // 星图依赖宗门控件和确认框，在本文件完成无 DOM 环境初始化后再加载。
  const { default: MeridianPanel } = await import('./cave/MeridianPanel');
  const { SectTextProvider } = await import('../sect/parts');
  const { default: info } = await import('./cave/meridian_rules.fixture.json');
  const hero = { realm: 1, essence: 15, meridians: {} };
  const res = { stone: 120 };
  function MeridianClockParent() {
    const now = useWendaoNow();
    return (
      <div data-second={now}>
        <MeridianPanel hero={hero} info={info} res={res} />
      </div>
    );
  }
  replaceGlobal('document', new EventTarget());
  replaceGlobal('window', new EventTarget());
  let ms = 1700000000000;
  Date.now = () => ms;
  let tick;
  replaceGlobal('setInterval', (fn, delay) => {
    if (delay === 1000) {
      tick = fn;
      return 0;
    }
    return delay;
  });
  replaceGlobal('clearInterval', (id) => {
    if (id === 0) tick = null;
  });
  let renders = 0;
  const times = [];
  const hiddenTimes = [];
  const readiness = [];
  const panelTimes = [];
  const optionalTimes = [];
  function PanelTime() {
    panelTimes.push(useWendaoNow());
    return null;
  }
  function OptionalTime({ enabled }) {
    const shell = useWendao();
    optionalTimes.push(enabled ? shell.now : null);
    return null;
  }
  function Cooldown() {
    const ready = useWendaoNow((now) => now >= 1700000003);
    readiness.push(ready);
    return null;
  }
  function Static() {
    const { part } = useWendao();
    renders++;
    return <button>{part}</button>;
  }
  function Countdown({ values }) {
    const { now } = useWendao();
    values.push(now);
    return <span>{now}</span>;
  }
  const tree = (children) => (
    <I18nextProvider i18n={i18n}>
      <MemoryRouter>
        <WendaoStoreProvider>{children}</WendaoStoreProvider>
      </MemoryRouter>
    </I18nextProvider>
  );
  // 先完成真实 Store 的启动同步，再挂载探针，单独计量时钟更新。
  await act(async () => {
    rendered = create(tree(null));
  });
  const probes = (isActive, enabled = false) =>
    tree(
      <>
        <Static />
        <SectTextProvider>
          <MeridianClockParent />
        </SectTextProvider>
        <OptionalTime enabled={enabled} />
        <Cooldown />
        <Countdown values={times} />
        <WendaoPanelContext.Provider value={{ panelKey: 'world', isActive }}>
          <Countdown values={hiddenTimes} />
          <PanelTime />
        </WendaoPanelContext.Provider>
      </>,
    );
  act(() => rendered.update(probes(false)));
  const chart = rendered.root.findByProps({ className: 'mr-chart' });
  const chartProps = chart.props;
  const start = ms / 1000;
  for (let i = 1; i <= 10; i++) {
    ms += 1000;
    act(() => tick());
    if (i === 5) {
      expect(renders).toBe(1);
      expect(times).toHaveLength(6);
    }
  }
  expect(renders).toBe(1);
  expect(
    rendered.root.findByProps({ 'data-second': start + 10 }),
  ).toBeDefined();
  expect(chart.props).toBe(chartProps);
  expect(times).toEqual(Array.from({ length: 11 }, (_, i) => start + i));
  expect(hiddenTimes).toEqual([start]);
  expect(readiness).toEqual([false, true]);
  act(() => rendered.update(probes(true)));
  expect(hiddenTimes).toEqual([start, start + 10]);
  expect(panelTimes).toEqual(hiddenTimes);
  act(() => rendered.update(probes(true, true)));
  act(() => rendered.update(probes(true, false)));
  ms += 1000;
  act(() => tick());
  expect(hiddenTimes.at(-1)).toBe(start + 11);
  expect(panelTimes.at(-1)).toBe(start + 11);
  expect(optionalTimes).toEqual([null, null, start + 10, null]);

  document.hidden = true;
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(tick).toBeNull();
  ms += 60000;
  document.hidden = false;
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  expect(panelTimes.at(-1)).toBe(start + 71);
  expect(hiddenTimes.at(-1)).toBe(start + 71);
  ms += 1000;
  act(() => tick());
  expect(panelTimes.at(-1)).toBe(start + 72);
  expect(hiddenTimes.at(-1)).toBe(start + 72);
});

test('父状态连刷不重绘十个轻量面板，忙碌状态仍能更新操作按钮', async () => {
  const { WendaoContext } = await import('./context');
  const { default: SparkCard } = await import('./SparkCard');
  const { default: NewbieTrack } = await import('./NewbieTrack');
  const { default: ActivityChestsBar } =
    await import('./journey/ActivityChestsBar');
  const { default: BeastBondsPanel } = await import('./cave/BeastBondsPanel');
  const { default: BeastPatrolPanel } = await import('./cave/BeastPatrolPanel');
  const { default: RiftHistoryPanel } =
    await import('./doufa/RiftHistoryPanel');
  const { default: MasteryTrialsPanel } =
    await import('./doufa/MasteryTrialsPanel');
  const { default: AllianceBanquetPanel } =
    await import('../sect/AllianceBanquetPanel');
  const { default: SpiritSpringCard } =
    await import('../sect/SpiritSpringCard');
  const { default: SectThemePanel } = await import('../sect/SectThemePanel');
  const state = { now: 100 };
  const spark = { id: 'spark', expires_at: 200 };
  const track = {
    step: 1,
    total: 5,
    done_count: 0,
    current_key: 'create_hero',
    target_part: 'journey',
    target_view: 'create',
    completed: false,
    steps: [
      'create_hero',
      'first_battle',
      'cave_awakening',
      'craft_or_brew',
      'enter_sect',
    ].map((key) => ({ key, done: false })),
  };
  const chests = {
    day: '2026-12-24',
    points: 10,
    max_points: 100,
    tiers: [{ tier: 0, threshold: 30, claimed: false, claimable: false }],
  };
  const hero = { beasts: [] };
  const history = [];
  const trials = {
    mask: 0,
    graduated: false,
    graduation_claimed: false,
    rewards: [
      { key: 'footwork', stone: 150, essence: 8 },
      { key: 'combo', stone: 200, essence: 12 },
      { key: 'burst', stone: 250, essence: 15 },
      { key: 'cleave', stone: 300, essence: 20 },
      { key: 'graduation', stone: 500, essence: 30, herb: 120 },
    ],
  };
  const banquet = { day: 'today', count: 0, guests: [], tiers: [] };
  const sect = {
    spirit_spring: { day: 'today' },
    courtyard_themes: { catalog: [{ key: 'bamboo' }] },
  };
  const submit = mock(() => {});
  const titles = [
    'spark.remaining',
    'newbie.progress',
    'activityChests.title',
    'beastBonds.title',
    'beastPatrol.title',
    'riftHistory.title',
    'masteryTrials.title',
    'banquet.count',
    'spiritSpring.title',
    'sectTheme.title',
  ];
  // 每个面板选一处文案在一次渲染中只翻译一次。先核验首屏，防止空视图让守卫误通过。
  const translate = spyOn(i18n, 't');
  const counts = () =>
    titles.map(
      (title) =>
        translate.mock.calls.filter(([key]) => key === 'wendao.' + title)
          .length,
    );
  function Parent({ busy }) {
    const [revision, setRevision] = React.useState(0);
    return (
      <I18nextProvider i18n={i18n}>
        <WendaoContext.Provider value={state}>
          <button id='refresh' onClick={() => setRevision(revision + 1)}>
            {revision}
          </button>
          <SparkCard spark={spark} busy={busy} act={submit} />
          <NewbieTrack track={track} go={submit} />
          <ActivityChestsBar view={chests} busy={busy} act={submit} />
          <BeastBondsPanel hero={hero} />
          <BeastPatrolPanel hero={hero} busy={busy} act={submit} />
          <RiftHistoryPanel history={history} />
          <MasteryTrialsPanel
            view={trials}
            busy={busy}
            onStart={submit}
            onClaim={submit}
          />
          <AllianceBanquetPanel
            banquet={banquet}
            busy={busy}
            onToast={submit}
          />
          <SpiritSpringCard sect={sect} busy={busy} act={submit} />
          <SectThemePanel sect={sect} busy={busy} act={submit} />
        </WendaoContext.Provider>
      </I18nextProvider>
    );
  }
  try {
    act(() => {
      rendered = create(<Parent busy={false} />);
    });
    expect(counts()).toEqual(titles.map(() => 1));
    translate.mockClear();
    const refresh = rendered.root.findByProps({ id: 'refresh' });
    for (let i = 0; i < 5; i++) act(() => refresh.props.onClick());
    expect(refresh.children).toEqual(['5']);
    expect(counts()).toEqual(titles.map(() => 0));
    const draw = rendered.root.findByProps({
      className: 'sc-spirit-spring-draw',
    });
    expect(draw.props.disabled).toBe(false);
    act(() => rendered.update(<Parent busy />));
    expect(draw.props.disabled).toBe(true);
    expect(counts()).toEqual([1, 0, 1, 0, 1, 0, 1, 1, 1, 1]);
  } finally {
    translate.mockRestore();
  }
});

test('抽屉变化不重绘顶栏和底栏，切换板块会更新导航', async () => {
  const { WendaoContext } = await import('./context');
  const { default: TopHud } = await import('./TopHud');
  const { default: BottomDock } = await import('./BottomDock');
  const state = {
    part: 'journey',
    agenda: { todos: [] },
    heroState: { hero: null },
  };
  const tree = (changes) => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ ...state, ...changes }}>
        <TopHud />
        <BottomDock />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    rendered = create(tree());
  });
  const hud = rendered.root.findByProps({ 'data-testid': 'wendao-top-hud' });
  const dock = rendered.root.findByProps({
    'data-testid': 'wendao-bottom-dock',
  });
  const headerProps = hud.props;
  const navProps = dock.props;
  act(() => rendered.update(tree({ activeSheet: { id: 'bag' } })));
  expect(hud.props).toBe(headerProps);
  expect(dock.props).toBe(navProps);
  act(() => rendered.update(tree({ part: 'sect', balance: 42 })));
  expect(
    rendered.root.findByProps({ 'data-testid': 'wendao-tab-sect' }).props[
      'aria-current'
    ],
  ).toBe('page');
  expect(
    rendered.root
      .findByProps({ 'data-testid': 'wendao-hud-resources' })
      .findAllByType('span')
      .some((node) => node.children.includes('42')),
  ).toBe(true);
});

test('待办与战斗锁独立更新，九幽入口和快捷键使用最新回调', async () => {
  const { WendaoContext } = await import('./context');
  const { default: TopHud } = await import('./TopHud');
  const { ContextStrip } = await import('./PhoneShell');
  const { default: BottomDock } = await import('./BottomDock');
  const state = {
    part: 'journey',
    worldState: { riftActive: true },
    agenda: { todos: [] },
  };
  const tree = () => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ ...state }}>
        <TopHud />
        <ContextStrip />
        <BottomDock />
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    rendered = create(tree());
  });
  const byId = (id) => rendered.root.findByProps({ 'data-testid': id });
  const cave = byId('wendao-tab-cave');
  expect(cave.props['aria-disabled']).toBeUndefined();
  state.combatLock = true;
  act(() => rendered.update(tree()));
  expect(cave.props['aria-disabled']).toBe('true');

  state.agenda = { todos: [{ key: 'furnace_done', part: 'journey' }] };
  act(() => rendered.update(tree()));
  for (const button of [cave, byId('wendao-hud-agenda')]) {
    expect(button.findByProps({ 'aria-label': '1 件待办' }).children).toEqual([
      '1',
    ]);
  }

  state.openSheet = mock(() => {});
  state.go = mock(() => {});
  state.setPart = mock(() => {});
  act(() => rendered.update(tree()));
  byId('wendao-hud-agenda').props.onClick();
  rendered.root.findByProps({ className: 'wd-context-action' }).props.onClick();
  byId('wendao-tab-journey').props.onClick();
  expect(state.openSheet).toHaveBeenCalledWith('agenda');
  expect(state.go).toHaveBeenCalledWith({ part: 'abyss' });
  expect(state.setPart).toHaveBeenCalledWith('journey');
});

function installCanvas() {
  const counts = {
    width: 0,
    height: 0,
    layers: 0,
    arcs: 0,
    texts: 0,
    frames: 0,
  };
  const noop = () => {};
  const context = new Proxy(
    {
      arc: () => counts.arcs++,
      fillText: () => counts.texts++,
      drawImage: () => counts.frames++,
      measureText: () => ({ width: 10 }),
    },
    { get: (target, key) => target[key] ?? noop },
  );
  const canvas = Object.assign(new EventTarget(), {
    getContext: () => context,
    getBoundingClientRect: () => ({ width: 360, height: 480 }),
    width: 0,
    height: 0,
  });
  replaceGlobal(
    'window',
    Object.assign(new EventTarget(), { devicePixelRatio: 1 }),
  );
  replaceGlobal(
    'document',
    Object.assign(new EventTarget(), {
      documentElement: { classList: { contains: () => false } },
      body: { getAttribute: () => null },
      createElement: () => {
        counts.layers++;
        return {
          getContext: () =>
            new Proxy({}, { get: (target, key) => target[key] ?? noop }),
        };
      },
    }),
  );
  replaceGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
  return {
    counts,
    canvas: new Proxy(canvas, {
      get(target, key) {
        const value = target[key];
        return typeof value === 'function' ? value.bind(target) : value;
      },
      set(target, key, value) {
        if (key === 'width' || key === 'height') counts[key]++;
        target[key] = value;
        return true;
      },
    }),
  };
}

test.each([false, true])(
  '高密度命中限制粒子、飘字与残影且等尺寸不重建画布 (reduced=%s)',
  (reduced) => {
    const { canvas, counts } = installCanvas();
    const renderer = createRenderer(canvas, {
      externalHud: true,
      labels: {},
      reduced,
    });
    const fight = createFight(17, trialSetup('warrior'));
    renderer.resize(360, 480);
    renderer.draw(fight, []);
    const baseArcs = counts.arcs;
    const events = Array.from({ length: 256 }, (_, i) => ({
      k: 'hit',
      foeId: i,
      x: 8000 + i,
      y: 8000,
      n: 5,
    }));
    fight.p.dash = 1;
    fight.p.shadow = 1;
    const particleLimit = reduced ? 64 : 192;
    const trailLimit = reduced ? 8 : 16;
    for (let frame = 0; frame < 10; frame++) {
      counts.texts = counts.arcs = 0;
      renderer.resize(360, 480);
      renderer.draw(fight, events);
      expect(counts.texts).toBeGreaterThan(0);
      expect(counts.texts).toBeLessThanOrEqual(32);
      expect(counts.arcs - baseArcs).toBeGreaterThan(0);
      expect(counts.arcs - baseArcs).toBeLessThanOrEqual(
        particleLimit + trailLimit,
      );
    }
    expect(counts.width).toBe(1);
    expect(counts.height).toBe(1);
    expect(counts.layers).toBe(1);
    // 原有效果耗尽后，池中槽位仍能响应后续攻击。
    fight.p.dash = fight.p.shadow = 0;
    for (let i = 0; i < 40; i++) renderer.draw(fight, []);
    counts.texts = counts.arcs = 0;
    renderer.draw(fight, []);
    expect(counts.texts).toBe(0);
    expect(counts.arcs).toBe(baseArcs);
    renderer.draw(fight, [events[0]]);
    expect(counts.texts).toBe(1);
    renderer.resize(360, 500);
    expect(counts.width).toBe(1);
    expect(counts.height).toBe(2);
    window.devicePixelRatio = 2;
    renderer.resize(360, 500);
    expect(canvas.width).toBe(720);
    expect(canvas.height).toBe(1000);
  },
);

test('斗法切后台撤销动画帧，回到前台等待手动继续，卸载清理', () => {
  const { canvas, counts } = installCanvas();
  let now = 1000;
  replaceGlobal('performance', { now: () => now });
  const onFinish = mock(() => {});
  let next = 0;
  const frames = new Map();
  replaceGlobal('requestAnimationFrame', (fn) => {
    frames.set(++next, fn);
    return next;
  });
  replaceGlobal('cancelAnimationFrame', (id) => frames.delete(id));
  act(() => {
    rendered = create(
      <I18nextProvider i18n={i18n}>
        <Fight
          setup={trialSetup('warrior')}
          seed={17}
          phoneMode
          durationTicks={1800}
          onFinish={onFinish}
        />
      </I18nextProvider>,
      { createNodeMock: () => canvas },
    );
  });
  expect(frames.size).toBe(1);
  function advance(ms) {
    now += ms;
    const run = frames.get(next);
    frames.delete(next);
    act(() => run(now));
  }
  advance(10);
  const pending = frames.get(next);
  const before = counts.frames;
  document.hidden = true;
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(frames.size).toBe(0);
  now += 60000;
  expect(counts.frames).toBe(before);
  expect(frames.size).toBe(0);
  document.hidden = false;
  act(() => document.dispatchEvent(new Event('visibilitychange')));
  expect(frames.size).toBe(0);
  const overlay = rendered.root.findByProps({
    'data-testid': 'doufa-pause-overlay',
  });
  act(() => overlay.findAllByType('button')[0].props.onClick());
  expect(frames.size).toBe(1);
  // 切后台前已经排队的回调即使迟到，也不能启动第二条动画循环。
  act(() => pending(now));
  expect(counts.frames).toBe(before);
  expect(frames.size).toBe(1);
  advance(10);
  advance(15);
  expect(counts.frames).toBe(before + 2);
  expect(frames.size).toBe(1);
  const late = frames.get(next);
  act(() =>
    rendered.root
      .findByProps({ 'data-testid': 'doufa-dummy-stop' })
      .props.onClick(),
  );
  // 前台 10 + 10 + 15 ms 共两帧模拟，保留暂停前的余数且不补跑后台 60 秒。
  expect(onFinish).toHaveBeenCalledTimes(1);
  const [result] = onFinish.mock.calls[0];
  expect(result.tick).toBe(2);
  expect(result.inputs).toHaveLength(2);
  act(() => rendered.unmount());
  act(() => late(now + 20));
  rendered = null;
  expect(frames.size).toBe(0);
});
