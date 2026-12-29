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
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import ja from '../../../../i18n/locales/ja.json';
import ru from '../../../../i18n/locales/ru.json';
import vi from '../../../../i18n/locales/vi.json';
import zh from '../../../../i18n/locales/zh-CN.json';
import tw from '../../../../i18n/locales/zh-TW.json';
import { ActiveDuelNotice, ContractList } from './Contracts';
import ContractsAdvisorPanel from './ContractsAdvisorPanel';
import {
  contractTriesLimit,
  deriveContractsAdvisor as advise,
  readContractBook,
} from './contracts_advisor';

const day = '2026-12-29';
const reset = Date.parse('2026-12-29T16:00:00Z') / 1000;
const daily = Object.freeze({ day, reset_at: reset });
const open = Object.freeze([true, true, true, false, false, true]);
const bounty = Object.freeze({
  id: 'b1',
  kind: 'bounty',
  region: 1,
  tier: 1,
  tries: 2,
  reward: Object.freeze({ stone: 40, herb: 16, ore: 8 }),
});
const task = Object.freeze({
  id: 't1',
  kind: 'task',
  region: 5,
  tier: 3,
  tries: 2,
  merit: 90,
  reward: Object.freeze({ stone: 180 }),
});
const board = Object.freeze({
  contracts: Object.freeze([bounty]),
  open,
  maxTries: 2,
  day,
  daily,
  seconds: reset - 7200,
});
const i18n = i18next.createInstance();
const resources = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
beforeAll(async () => {
  await i18n.init({ lng: 'zh-CN', resources, fallbackLng: false });
});

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

function mount(child) {
  act(() => {
    tree = create(<I18nextProvider i18n={i18n}>{child}</I18nextProvider>);
  });
  return tree.root;
}

function toggle() {
  const button = tree.root.findByProps({
    'data-testid': 'contracts-advisor-toggle',
  });
  act(() => button.props.onClick());
}

test('契约的真实波次、地域加成和报酬按类型独立比较，保留原榜序', () => {
  const elite = {
    ...bounty,
    id: 'b2',
    tier: 2,
    reward: { stone: 80, herb: 32, ore: 16 },
  };
  const report = advise({ ...board, contracts: [bounty, elite, task] });
  expect(report.rows.map((c) => c.id)).toEqual(['b1', 'b2', 't1']);
  expect(report.rows[0]).toMatchObject({
    hp: 110,
    damage: 98,
    waves: 2,
    perWave: 20,
    priority: 2,
    status: 'ready',
    reward: { herb: 16, ore: 8 },
  });
  expect(report.rows[1]).toMatchObject({
    hp: 122,
    damage: 106,
    waves: 3,
    perWave: 80 / 3,
    priority: 1,
  });
  expect(report.rows[2]).toMatchObject({
    hp: 166,
    damage: 134,
    waves: 3,
    perWave: 30,
    priority: 1,
    reward: { stone: 180, herb: 0, ore: 0 },
  });
  expect(report.period).toBe('current');
});

test('重试余地优先于收益，收益相同时先看难度再保留榜序', () => {
  const risky = { ...task, tries: 1 };
  const low = { ...task, id: 't2', tier: 1, merit: 30 };
  const middle = { ...task, id: 't3', tier: 2, merit: 60 };
  const rank = (contracts) =>
    advise({ ...board, contracts }).rows.map((r) => r.priority);
  expect(rank([risky, low, middle])).toEqual([3, 2, 1]);
  expect(rank([{ ...middle, merit: 45 }, low, { ...low, id: 't1' }])).toEqual([
    3, 1, 2,
  ]);
  expect(advise({ ...board, contracts: [risky] }).rows[0]).toMatchObject({
    lastTry: true,
    priority: 1,
    perWave: 30,
  });
});

test('换日以同日功课的服务端零点为准，最后一小时警告，过期、错日或越界不推荐', () => {
  for (const [seconds, period] of [
    [reset - 25 * 3600 - 1, 'unknown'],
    [reset - 25 * 3600, 'current'],
    [reset - 3601, 'current'],
    [reset - 3600, 'soon'],
    [reset - 1, 'soon'],
    [reset, 'stale'],
    [NaN, 'unknown'],
    [Infinity, 'unknown'],
  ]) {
    const report = advise({ ...board, seconds });
    expect(report.period).toBe(period);
    expect(report.rows[0].priority).toBe(
      ['current', 'soon'].includes(period) ? 1 : null,
    );
  }
  for (const patch of [
    { day: '2026-02-29' },
    { day: undefined },
    { daily: { day: '2026-12-28' } },
    { daily: { day, reset_at: reset - 86400 } },
    { daily: { day, reset_at: reset + 1 } },
    { daily: { day, reset_at: 0 } },
    { daily: { day, reset_at: '0' } },
  ]) {
    expect(advise({ ...board, ...patch }).rows[0].priority).toBeNull();
  }
  expect(advise({ ...board, daily: undefined }).period).toBe('daily');
  expect(advise({ ...board, daily: { day } }).period).toBe('daily');
});

test('已扣次数的进行中场次、其他占用、已完成、耗尽、锁区和忙碌均不进入排序', () => {
  for (const [changes, props, expected] of [
    [{ tries: 0 }, { active: { kind: 'bounty', id: 'b1' } }, 'active'],
    [{}, { active: { kind: 'trial', id: 'tianjian' } }, 'occupied'],
    [{}, { active: { kind: 'task', id: 'b1' } }, 'occupied'],
    [{ done: true, tries: 0 }, {}, 'done'],
    [{ tries: 0 }, {}, 'spent'],
    [{ region: 4 }, {}, 'locked'],
    [{}, { blocked: true }, 'blocked'],
    [{}, { busy: true }, 'busy'],
    [{}, { open: [true, 1] }, 'unknown'],
    [{}, { open: [] }, 'unknown'],
    [{ done: 'false' }, {}, 'unknown'],
  ]) {
    const row = advise({
      ...board,
      ...props,
      contracts: [{ ...bounty, ...changes }],
    }).rows[0];
    expect(row).toMatchObject({
      status: expected,
      priority: null,
      lastTry: false,
    });
  }
});

test('不猜测缺失报价，拒绝非安全数量、畸形次数和零分母', () => {
  for (const n of [
    -1,
    1.5,
    '1',
    null,
    false,
    NaN,
    Infinity,
    2 ** 53,
    {},
    Symbol(),
  ]) {
    for (const change of [
      { tries: n },
      { reward: { stone: n } },
      { reward: { stone: 1, ore: n } },
      { reward: { stone: 1, herb: n } },
      { reward: { stone: 1, rep: n } },
      { merit: n },
    ]) {
      expect(
        advise({ ...board, contracts: [{ ...bounty, ...change }] }).rows[0]
          .priority,
      ).toBeNull();
    }
    expect(advise({ ...board, maxTries: n }).rows[0].priority).toBeNull();
    expect(contractTriesLimit({ contract_tries: n })).toBeNull();
  }
  for (const c of [
    { ...bounty, reward: {} },
    { ...bounty, reward: { stone: 0 } },
    { ...bounty, reward: null },
    { ...task, merit: undefined },
    { ...bounty, merit: 1 },
  ]) {
    expect(advise({ ...board, contracts: [c] }).rows[0]).toMatchObject({
      priority: null,
      perWave: null,
    });
  }
  expect(advise({ ...board, maxTries: 0 }).rows[0].priority).toBeNull();
  expect(advise({ ...board, maxTries: 1 }).rows[0].priority).toBeNull();
  expect(
    advise({ ...board, contracts: [{ ...bounty, tries: 0 }] }).rows[0].perWave,
  ).toBe(20);
});

test('榜单只读取三个自有槽位，跳过未知标识、重复契约、越界地域和档位', () => {
  for (const patch of [
    { id: '__proto__' },
    { id: 'constructor' },
    { id: 'b4' },
    { id: 't1' },
    { kind: 'trial' },
    { tier: 0 },
    { tier: 4 },
    { tier: '1' },
    { region: 6 },
    { region: -1 },
    { region: 0.5 },
  ]) {
    expect(
      advise({ ...board, contracts: [{ ...bounty, ...patch }] }).rows,
    ).toEqual([]);
  }
  expect(advise({ ...board, kind: 'task' }).rows).toEqual([]);
  const list = [bounty, { ...bounty, tier: 3 }, task];
  list.length = 0xffffffff;
  const beyond = mock(() => {
    throw Error('off board');
  });
  Object.defineProperty(list, 3, { get: beyond });
  const report = advise({ ...board, contracts: list });
  expect(report.partial).toBe(true);
  expect(report.rows.map((r) => r.id)).toEqual(['t1']);
  expect(beyond).not.toHaveBeenCalled();
});

test('原型链上的榜单、契约、资源、完成标记和开放标记都不生效', () => {
  const trap = mock(() => {
    throw Error('inherited');
  });
  const inherited = (obj, key) =>
    Object.setPrototypeOf(obj, Object.defineProperty({}, key, { get: trap }));
  expect(advise(Object.create(board)).rows).toEqual([]);
  expect(contractTriesLimit(inherited({}, 'contract_tries'))).toBe(2);
  expect(advise({ ...board, contracts: inherited(Array(1), 0) }).rows).toEqual(
    [],
  );
  expect(advise({ ...board, contracts: [Object.create(bounty)] }).rows).toEqual(
    [],
  );
  const row = inherited(
    { ...bounty, reward: inherited({ stone: 40 }, 'herb') },
    'done',
  );
  expect(advise({ ...board, contracts: [row] }).rows[0]).toMatchObject({
    priority: 1,
    done: false,
    reward: { herb: 0 },
  });
  expect(
    advise({ ...board, open: inherited(Array(2), 1) }).rows[0].priority,
  ).toBeNull();
  expect(
    advise({
      ...board,
      contracts: [{ ...row, reward: Object.create({ stone: 100 }) }],
    }).rows[0].priority,
  ).toBeNull();
  expect(trap).not.toHaveBeenCalled();
});

test('异常代理和抛错 getter 局部降级，共用奖励、开放标记及槽位只读取一次', () => {
  const broken = Proxy.revocable([], {});
  broken.revoke();
  for (const bad of [
    null,
    {},
    Symbol(),
    broken.proxy,
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw Error('bad');
        },
      },
    ),
  ]) {
    expect(advise(bad).rows).toEqual([]);
    expect(advise({ ...board, contracts: bad }).rows).toEqual([]);
  }
  const throws = mock(() => {
    throw Error('bad');
  });
  const reward = Object.defineProperty({ stone: 40 }, 'herb', { get: throws });
  const first = { ...bounty, reward };
  const getSlot = mock(() => first);
  const getOpen = mock(() => true);
  const list = Object.defineProperty(
    [null, { ...first, id: 'b2' }, { ...bounty, id: 'b3' }],
    0,
    { get: getSlot },
  );
  const report = advise({
    ...board,
    contracts: list,
    open: Object.defineProperty([false, false], 1, { get: getOpen }),
  });
  expect(report.rows.map((r) => r.priority)).toEqual([null, null, 1]);
  for (const read of [throws, getOpen, getSlot])
    expect(read).toHaveBeenCalledTimes(1);
  const badDay = Object.defineProperty({ ...board }, 'day', { get: throws });
  expect(advise(badDay).rows[0].priority).toBeNull();
  expect(throws).toHaveBeenCalledTimes(2);
});

test('独立面板折叠不读取；展开、重开和切换七语均沿用同一份报价', async () => {
  const quote = mock(() => 40);
  const item = {
    ...bounty,
    reward: {
      get stone() {
        return quote();
      },
    },
  };
  const root = mount(
    <ContractsAdvisorPanel {...board} contracts={[item, task]} />,
  );
  const button = root.findByType('button');
  expect(button.props['aria-expanded']).toBe(false);
  expect(quote).not.toHaveBeenCalled();
  toggle();
  expect(button.props['aria-expanded']).toBe(true);
  expect(
    root.findByProps({ id: button.props['aria-controls'] }).props.hidden,
  ).toBe(false);
  toggle();
  toggle();
  for (const [lang, locale] of Object.entries(resources)) {
    await act(async () => {
      await i18n.changeLanguage(lang);
    });
    const html = JSON.stringify(tree.toJSON());
    expect(html).toContain(
      locale.translation['games.wendao.contractsAdvisor.title'],
    );
    expect(html).toContain(
      locale.translation['games.wendao.contractsAdvisor.boss'],
    );
    expect(html).not.toMatch(
      /games\.wendao|\{\{|NaN|Infinity|undefined|\[object Object\]/,
    );
    expect(root.findAllByType('button')).toHaveLength(1);
  }
  expect(quote).toHaveBeenCalledTimes(1);
  await act(async () => {
    await i18n.changeLanguage('zh-CN');
  });
});

test('接取仍只由原按钮触发，列表与顾问共享一次读取，坏报价不可接', () => {
  const start = mock(() => {});
  const quote = mock(() => 40);
  const bad = mock(() => {
    throw Error('bad');
  });
  const contracts = [
    { ...bounty, reward: Object.defineProperty({}, 'stone', { get: quote }) },
    {
      ...bounty,
      id: 'b2',
      reward: Object.defineProperty({}, 'stone', { get: bad }),
    },
  ];
  const root = mount(
    <ContractList {...board} contracts={contracts} onStart={start} />,
  );
  toggle();
  expect(start).not.toHaveBeenCalled();
  const actions = root.findAllByProps({ className: 'dl-accept' });
  expect(actions.map((b) => b.props.disabled)).toEqual([false, true]);
  const descriptions = actions.map((button) =>
    button.props['aria-describedby']
      .split(' ')
      .map((id) => root.findByProps({ id })),
  );
  expect(descriptions[0][0]).not.toBe(descriptions[1][0]);
  expect(descriptions[0][1].children).toEqual(['灵石 40']);
  expect(descriptions[1][1].children).toEqual(['—']);
  expect(
    root
      .findByProps({ 'data-testid': 'contracts-advisor-panel' })
      .findAllByType('button'),
  ).toHaveLength(1);
  act(() => actions[0].props.onClick());
  expect(start).toHaveBeenCalledTimes(1);
  expect(start.mock.calls[0][0]).toMatchObject({
    id: 'b1',
    kind: 'bounty',
    tier: 1,
  });
  expect(quote).toHaveBeenCalledTimes(1);
  expect(bad).toHaveBeenCalledTimes(1);
});

test('未完成契约仍须走页面确认后才可放弃', () => {
  const confirm = mock(() => {});
  const giveUp = mock(() => {});
  const root = mount(
    <ActiveDuelNotice
      active={{ kind: 'task' }}
      confirm={confirm}
      onGiveUp={giveUp}
    />,
  );
  act(() => root.findByType('button').props.onClick());
  expect(giveUp).not.toHaveBeenCalled();
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(confirm.mock.calls[0][0]).toMatchObject({
    okType: 'danger',
    onOk: giveUp,
  });
});

test('展开后随新榜单、占用与错日更新，不复用旧优先级或外部伪造的报告', () => {
  const start = mock(() => {});
  const list = (props) => (
    <I18nextProvider i18n={i18n}>
      <ContractList {...board} {...props} onStart={start} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(list({}));
  });
  toggle();
  const update = (props) => {
    act(() => tree.update(list(props)));
    return JSON.stringify(tree.toJSON());
  };
  expect(update({ busy: true })).not.toContain('接取优先级');
  expect(update({ blocked: true })).toContain('游历、打坐或战斗中无法接取');
  const changed = update({ contracts: [task] });
  expect(changed).toContain('每波约 30 贡献');
  expect(changed).not.toContain('每波约 20 灵石');
  expect(update({ daily: { day: '2026-12-30' } })).toContain('榜单已过期');
  expect(tree.root.findByProps({ className: 'dl-accept' }).props.disabled).toBe(
    true,
  );
  act(() => tree.root.findByProps({ className: 'dl-accept' }).props.onClick());
  expect(start).not.toHaveBeenCalled();
  const forged = {
    ...board,
    view: { rows: [task] },
    period: 'current',
    seconds: reset,
  };
  expect(advise(forged).rows[0]).toMatchObject({
    id: 'b1',
    status: 'stale',
    priority: null,
  });
});

test('换日收到新契约后收起旧报告，不沿用昨日的接取优先级', () => {
  const start = mock();
  const list = (day, contracts) => (
    <I18nextProvider i18n={i18n}>
      <ContractList
        {...board}
        day={day}
        daily={{ day }}
        contracts={contracts}
        onStart={start}
      />
    </I18nextProvider>
  );
  act(() => {
    tree = create(list(day, [bounty]));
  });
  toggle();
  act(() => tree.update(list('2026-12-30', [task])));
  const button = tree.root.findByProps({
    'data-testid': 'contracts-advisor-toggle',
  });
  expect(button.props['aria-expanded']).toBe(false);
  toggle();
  expect(JSON.stringify(tree.toJSON())).toContain('每波约 30 贡献');
  expect(start).not.toHaveBeenCalled();
});

test('按编号接取时，即使同号记录的档位、地域或种类损坏也不能推荐', () => {
  for (const patch of [{ tier: 0 }, { region: -1 }, { kind: 'task' }]) {
    const bad = { ...bounty, ...patch };
    for (const contracts of [
      [bad, bounty, task],
      [bounty, bad, task],
    ]) {
      const report = advise({ ...board, contracts });
      expect(report.partial).toBe(true);
      expect(report.rows.map((row) => row.id)).toEqual(['t1']);
    }
  }
});

test('安全整数除以三后显示值可能相同，排序仍按真实收益', () => {
  const merit = Number.MAX_SAFE_INTEGER - 2;
  const contracts = [
    { ...task, merit: merit - 1 },
    { ...task, id: 't2', merit },
  ];
  expect(
    advise({ ...board, contracts }).rows.map((row) => row.priority),
  ).toEqual([2, 1]);
});

test('代理不能伪造列表标记绕过校验或将过期榜单改为有效', () => {
  const view = new Proxy(
    {},
    {
      getOwnPropertyDescriptor: () => ({ configurable: true }),
      get: () => true,
    },
  );
  const report = advise({ ...board, view, period: 'current', seconds: reset });
  expect(report.rows[0]).toMatchObject({ status: 'stale', priority: null });
});

test('两个入口只取自有榜单和开放标记，异常读取在重新挂载后仍只发生一次', () => {
  const poison = mock(() => {
    throw Error('inherited');
  });
  const quote = mock(() => {
    throw Error('unavailable');
  });
  const readOpen = mock(() => true);
  const readActive = mock(() => 'task');
  const record = Object.create(
    Object.defineProperty({}, 'tasks', { get: poison }),
  );
  const flags = Object.defineProperty([false, true], 1, { get: readOpen });
  Object.setPrototypeOf(flags, Object.defineProperty({}, 2, { get: poison }));
  const contracts = Object.freeze([
    {
      ...bounty,
      reward: Object.freeze(Object.defineProperty({}, 'stone', { get: quote })),
    },
    { ...bounty, id: 'b2', region: 2 },
  ]);
  const book = Object.freeze(
    Object.assign(record, {
      day,
      open: flags,
      bounties: contracts,
      active: Object.defineProperty({ id: 't1' }, 'kind', { get: readActive }),
    }),
  );
  for (let i = 0; i < 2; i++) {
    const snapshot = readContractBook(book);
    expect(snapshot.tasks?.length ?? 0).toBe(0);
    const report = advise({
      ...board,
      ...snapshot,
      contracts: snapshot.bounties,
    });
    expect(report.rows.map((row) => row.status)).toEqual([
      'unknown',
      'unknown',
    ]);
    expect(snapshot.active.kind).toBe('task');
  }
  expect(poison).not.toHaveBeenCalled();
  for (const read of [readActive, quote, readOpen])
    expect(read).toHaveBeenCalledTimes(1);
});

test('StrictMode、反复展开、父级忙碌变更和重新挂载不会重读报价或截止时间', () => {
  const quote = mock(() => 40);
  const deadline = mock(() => reset);
  const item = {
    ...bounty,
    reward: Object.defineProperty({}, 'stone', { get: quote }),
  };
  const snapshot = {
    ...board,
    contracts: [item],
    daily: Object.defineProperty({ day }, 'reset_at', { get: deadline }),
  };
  const page = (key, busy) => (
    <React.StrictMode>
      <I18nextProvider i18n={i18n}>
        <ContractsAdvisorPanel key={key} {...snapshot} busy={busy} />
      </I18nextProvider>
    </React.StrictMode>
  );
  act(() => {
    tree = create(page('one', false));
  });
  expect(quote).not.toHaveBeenCalled();
  toggle();
  toggle();
  toggle();
  act(() => tree.update(page('one', true)));
  expect(JSON.stringify(tree.toJSON())).toContain('正在处理');
  act(() => tree.update(page('two', false)));
  toggle();
  expect(JSON.stringify(tree.toJSON())).toContain('每波约 20 灵石');
  expect(quote).toHaveBeenCalledTimes(1);
  expect(deadline).toHaveBeenCalledTimes(1);
});
