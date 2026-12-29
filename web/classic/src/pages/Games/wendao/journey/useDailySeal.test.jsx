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
import { afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { UserContext } from '../../../../context/User';
import en from '../../../../i18n/locales/en.json';
import TribulationWardCard from './TribulationWardCard';
import TowerSealCard from './TowerSealCard';
import FourPalaceCard from './FourPalaceCard';
import ArrayAlignCard from '../../sect/ArrayAlignCard';
import BellChimeCard from '../../sect/BellChimeCard';
import SwordStanceCard from '../doufa/SwordStanceCard';
import YinYangFlipCard from '../cave/YinYangFlipCard';
import JadeSortCard from '../cave/JadeSortCard';
import LanternHallCard from '../world/LanternHallCard';
import QiSlideCard from '../world/QiSlideCard';
import PillBalanceCard from '../cave/PillBalanceCard';
import RuneNonogramCard from '../../sect/RuneNonogramCard';
import { validWardView, replayWard, wardRequest } from './tribulation_ward';
import {
  validTowerSealView,
  replayTowerSeal,
  towerSealRequest,
} from './tower_seal';
import {
  validArrayAlignView,
  arrayAlignRequest,
  replayArrayAlign,
} from '../../sect/array_align';
import {
  validBellChimeView,
  bellChimeRequest,
  replayBellChime,
} from '../../sect/bell_chime';
import { fourPalacePuzzle } from './four_palace';
import { swordStancePuzzle } from '../doufa/sword_stance';
import { yinYangFlipPuzzle, replayYinYangFlip } from '../cave/yin_yang_flip';
import { jadeSortPuzzle, replayJadeSort } from '../cave/jade_sort';
import { lanternHallPuzzle, lanternHallGrid } from '../world/lantern_hall';
import vectors from '../../../../../../../pkg/wendao/testdata/lantern_hall.json';

const day = '2026-12-29';
const nextDay = '2026-12-30';
const start = { day, done: false, solves: 0 };
const milestones = [1, 5, 15].map((at) => ({ at, lit: false }));
const ward = { ...start, initial: [3, 2, 2, 3], par: 3, milestones };
const wardReport = {
  ...ward,
  done: true,
  solves: 1,
  steps: 0,
  final: ward.initial,
  tier: 'steady',
  milestones: [{ at: 1, lit: true }, ...milestones.slice(1)],
  reward: { stone: 12, ore: 6, exp: 0 },
};
const tower = {
  ...start,
  initial: [1, 8, 3, 6, 7, 5, 4, 9, 2],
  par: 3,
  milestones,
};
const array = { ...start, initial: [0, 5, 0], par: 4, milestones };
const bell = { ...start, initial: [1, 0, 1, 0, 2], par: 4, milestones };
const jade = { ...start, initial: [3, 2, 1, 5, 4], par: 4 };
const flip = {
  ...start,
  initial: [0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1, 0],
};
const sword = { ...start, enemy_stances: [0, 1, 2, 3, 4] };
const palace = {
  ...start,
  clues: [
    [1, 2, 0, 0],
    [0, 4, 0, 0],
    [2, 0, 0, 0],
    [0, 0, 2, 3],
  ],
};
const lantern = { ...start, initial: vectors[1].initial };
const cards = [
  ['ward', TribulationWardCard, ward, validWardView],
  ['tower', TowerSealCard, tower, validTowerSealView],
  ['array', ArrayAlignCard, array, validArrayAlignView],
  ['bell', BellChimeCard, bell, validBellChimeView],
  ['sword', SwordStanceCard, sword, swordStancePuzzle.validate],
  ['palace', FourPalaceCard, palace, fourPalacePuzzle.validate],
  ['flip', YinYangFlipCard, flip, yinYangFlipPuzzle.validate],
  ['jade', JadeSortCard, jade, jadeSortPuzzle.validate],
  ['lantern', LanternHallCard, lantern, lanternHallPuzzle.validate],
];

test.each(cards)(
  '%s 只接收公开盘面的自有数据，拒绝缺损基准、负零与访问器',
  (_, Card, view, validate) => {
    expect(validate(view)).toBe(true);
    expect(validate(Object.create(view))).toBe(false);
    const getter = mock(() => {
      throw Error('accessor');
    });
    expect(
      validate(Object.defineProperty({ ...view }, 'day', { get: getter })),
    ).toBe(false);
    expect(getter).not.toHaveBeenCalled();
    expect(validate({ ...view, solves: -0 })).toBe(false);
    expect(validate({ ...view, day: '-000001-09' })).toBe(false);
    expect(validate({ ...view, seed: 1 })).toBe(false);
    expect(validate(view, { day, solves: 0 })).toBe(false);
    const source = Proxy.revocable(view, {});
    source.revoke();
    expect(validate(source.proxy)).toBe(false);
    expect(validate(view, source.proxy)).toBe(false);
  },
);

test.each([
  ['ward', wardRequest, 'moves', [0, 1, 2], [-0]],
  [
    'tower',
    towerSealRequest,
    'swaps',
    [
      [0, 1],
      [2, 3],
      [4, 5],
    ],
    [[8, 8]],
  ],
  [
    'array',
    arrayAlignRequest,
    'moves',
    [{ lever: 0, dir: 1 }],
    [{ lever: -0, dir: 1 }],
  ],
  ['bell', bellChimeRequest, 'moves', [0, 2, 1, 1], [-0]],
  [
    'sword',
    swordStancePuzzle.request,
    'picks',
    [3, 0, 4, 2, 1],
    [0, 1, 2, 3, -0],
  ],
  [
    'palace',
    fourPalacePuzzle.request,
    'grid',
    [
      [1, 2, 3, 4],
      [3, 4, 1, 2],
      [2, 3, 4, 1],
      [4, 1, 2, 3],
    ],
    palace.clues,
  ],
  [
    'flip',
    yinYangFlipPuzzle.request,
    'moves',
    [
      [0, 0],
      [1, 2],
      [3, 3],
    ],
    [
      [0, 0],
      [0, 0],
    ],
  ],
  ['jade', jadeSortPuzzle.request, 'swaps', [0, 1, 0, 3], [0, 1, 0, -0]],
  [
    'lantern',
    lanternHallPuzzle.request,
    'grid',
    lanternHallGrid(536),
    lanternHallGrid(536).with(0, [0, 0, 0, -0]),
  ],
])(
  '%s 编号与载荷共用不可变手顺，拒绝撤销代理、非法日期与残缺手顺',
  (_, request, field, steps, invalid) => {
    const { proxy, revoke } = Proxy.revocable(steps, {
      get() {
        throw Error('ordinary read');
      },
    });
    const body = request(day, proxy);
    revoke();
    expect(body).toEqual(request(day, steps));
    expect(body[field]).toEqual(steps);
    expect(Object.isFrozen(body[field])).toBe(true);
    expect(Object.isFrozen(body[field][0])).toBe(true);
    expect(request(day, proxy)).toBeNull();
    expect(request(day, invalid)).toBeNull();
    expect(request('2026-02-29', steps)).toBeNull();
    const sparse = steps.slice();
    delete sparse[0];
    expect(request(day, sparse)).toBeNull();
  },
);

test.each([
  ['ward', replayWard, ward, [0, 1, 2], [-0]],
  [
    'tower',
    replayTowerSeal,
    tower,
    [
      [0, 1],
      [2, 3],
      [4, 5],
    ],
    [[1, 1]],
  ],
  [
    'array',
    replayArrayAlign,
    array,
    [{ lever: 0, dir: 1 }],
    [Object.create({ lever: 0, dir: 1 })],
  ],
  ['bell', replayBellChime, bell, [0, 2], [-0]],
  [
    'flip',
    replayYinYangFlip,
    flip,
    [[1, 2]],
    [
      [0, 0],
      [0, 0],
    ],
  ],
  ['jade', replayJadeSort, jade, [0, 1, 0, 3], [-0]],
])(
  '%s 重放只核对一次自有数据，不信代理的普通取值或继承的坐标',
  (_, replay, view, steps, invalid) => {
    const trap = {
      get() {
        throw Error('unexpected read');
      },
    };
    expect(
      replay(new Proxy(view.initial, trap), new Proxy(steps, trap)),
    ).toEqual(replay(view.initial, steps));
    expect(replay(view.initial, invalid)?.length ?? 0).toBe(0);
    const revoked = Proxy.revocable(steps, {});
    revoked.revoke();
    expect(replay(view.initial, revoked.proxy)?.length ?? 0).toBe(0);
  },
);

test('道印不能缺档、借用原型或夹带额外收益', () => {
  const sparse = milestones.slice();
  delete sparse[1];
  expect(validWardView({ ...ward, milestones: sparse })).toBe(false);
  expect(
    validTowerSealView({
      ...tower,
      milestones: milestones.map((m) => Object.create(m)),
    }),
  ).toBe(false);
  expect(validWardView(wardReport)).toBe(true);
  expect(
    validWardView({ ...wardReport, reward: { ...wardReport.reward, rep: 1 } }),
  ).toBe(false);
});

test('四宫拒绝无直接冲突但无解的题面', () => {
  expect(
    fourPalacePuzzle.validate({
      ...start,
      clues: [
        [1, 2, 3, 0],
        [0, 0, 0, 4],
        [2, 0, 0, 0],
        [0, 0, 2, 0],
      ],
    }),
  ).toBe(false);
});

const i18n = i18next.createInstance();
beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);
let tree, clock;
const originals = new Map();
function override(key, value) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, value });
}
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
  clock?.mockRestore();
  clock = null;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
  originals.clear();
});
const toggle = () => tree.root.findAllByType('button')[0];
const click = async (button) =>
  act(async () => {
    button.props.onClick();
  });
const submit = () => tree.root.findByProps({ className: 'wd-ward-submit' });
function mount(Card, props, createNodeMock, account) {
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <UserContext.Provider value={account ? [account] : []}>
          <Card post={mock()} {...props} />
        </UserContext.Provider>
      </I18nextProvider>,
      { createNodeMock },
    );
  });
}
const allCards = [
  ...cards,
  [
    'qi',
    QiSlideCard,
    { ...start, initial: [0, 1, 3, 4, 2, 6, 7, 5, 8], par: 4 },
  ],
  ['pill', PillBalanceCard, { ...start, probes: [] }],
  [
    'rune',
    RuneNonogramCard,
    {
      ...start,
      rowClues: [[1], [1], [1], [3]],
      colClues: [[1], [1], [1, 1], [2]],
    },
  ],
];

test.each(allCards)('%s 不接受继承的登录标识或会抛错的用户字段', (_, Card) => {
  const trap = mock(() => {
    throw Error('account');
  });
  const get = mock();
  for (const account of [
    { user: Object.create({ id: 42 }) },
    Object.defineProperty({}, 'user', { get: trap }),
    Object.create({ user: { id: 42 } }),
  ]) {
    mount(Card, { get }, undefined, account);
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
  }
  expect(trap).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
});

test.each(cards)(
  '%s 手动折叠仅承接卡内焦点，跨午夜重开拒绝旧盘',
  async (_, Card, view) => {
    clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day + 'T23:59:50Z'));
    const get = mock(async () => ({ data: view }));
    const cell = {};
    const ownerDocument = { activeElement: cell };
    const focus = mock();
    mount(Card, { get }, ({ type, props }) => {
      if (type === 'section')
        return { ownerDocument, contains: (node) => node === cell };
      if (props['aria-expanded'] != null) return { focus, ownerDocument };
      return null;
    });
    expect(get).not.toHaveBeenCalled();
    await click(toggle());
    expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
    await click(toggle());
    expect(focus).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(Date.parse(nextDay));
    await click(toggle());
    expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
    ownerDocument.activeElement = {};
    await click(toggle());
    expect(focus).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
  },
);

test.each([
  ['继承响应', Object.create({ response: { status: 401 } })],
  ['继承状态', { response: Object.create({ status: 401 }) }],
  [
    '读取状态抛错',
    {
      response: {
        get status() {
          throw Error('status');
        },
      },
    },
  ],
  [
    '状态访问器',
    {
      response: {
        get status() {
          return 401;
        },
      },
    },
  ],
])('POST %s 时只 GET 校准，手动重试保持编号', async (_, error) => {
  const get = mock(async () => ({ data: ward }));
  const post = mock(async () => {
    throw error;
  });
  mount(TribulationWardCard, { get, post });
  await click(toggle());
  await click(submit());
  await click(submit());
  expect(get).toHaveBeenCalledTimes(2);
  expect(post).toHaveBeenCalledTimes(1);
  await click(submit());
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
  expect(Object.isFrozen(post.mock.calls[0][1].moves)).toBe(true);
});

test('GET 忽略继承的 auth，拒绝继承的 data，断线时仍允许刷新', async () => {
  const get = mock(async () => ({ data: ward }))
    .mockResolvedValueOnce(Object.create({ data: ward }))
    .mockResolvedValueOnce(
      Object.assign(Object.create({ auth: true }), { data: ward }),
    );
  mount(TribulationWardCard, { get });
  await click(toggle());
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(1);
  await click(tree.root.findAllByType('button').at(-1));
  expect(submit().props.disabled).toBeFalsy();
});

test('九宫 GET 后代理撤销不影响落子，发出的对调序列不可改写', async () => {
  const { proxy, revoke } = Proxy.revocable(tower, {});
  const post = mock(async () => ({}));
  mount(TowerSealCard, { get: async () => ({ data: proxy }), post });
  await click(toggle());
  revoke();
  for (const i of [0, 1])
    await click(
      tree.root.findAll((node) => node.props['data-cell'] != null)[i],
    );
  const settle = () => tree.root.findByProps({ className: 'wd-tseal-submit' });
  await click(settle());
  await click(settle());
  const body = post.mock.calls[0][1];
  expect(body.request_id).toBe('tower:' + day + ':01');
  expect(Object.isFrozen(body.swaps[0])).toBe(true);
});

const swordReport = {
  ...sword,
  done: true,
  solves: 1,
  matches: [true, true, true, true, true],
  reward: { exp: 10 },
};

test('剑意离线重开保留战报日期，不能把昨日实收叫作今日', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day));
  const get = mock(async () => null).mockResolvedValueOnce({
    data: swordReport,
  });
  mount(SwordStanceCard, { get });
  await click(toggle());
  await click(toggle());
  clock.mockReturnValue(Date.parse(nextDay));
  await click(toggle());
  const content = JSON.stringify(tree.toJSON());
  expect(content).toContain(day);
  expect(content).not.toContain('cultivation today');
});

test.each([true, false])(
  '跨日移除棋盘后跳过更早战报，焦点随读盘转到新控件（原焦点在卡内 %s）',
  async (inside) => {
    clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day));
    const doc = new EventTarget();
    override('document', doc);
    const pending = Promise.withResolvers();
    const get = mock(() => pending.promise).mockResolvedValueOnce({
      data: {
        ...sword,
        solves: 1,
        history: { ...swordReport, day: '2026-12-28' },
      },
    });
    const ownerDocument = { body: {} };
    const cell = { ownerDocument };
    const focus = mock();
    const waiting = {
      ownerDocument,
      focus: mock(() => {
        ownerDocument.activeElement = waiting;
      }),
    };
    const root = {
      contains: () => false,
      querySelector: (selector) => {
        if (selector.includes('data-recover')) {
          const target = tree.root.findAll(
            (node) => node.props['data-recover'],
          );
          if (target.length) {
            expect(target[0].children).toContain(
              i18n.t('games.wendao.swordStance.loading'),
            );
            return waiting;
          }
          return null;
        }
        return { ownerDocument, focus };
      },
    };
    mount(SwordStanceCard, { get }, ({ props }) =>
      props.className === 'df-sword-session' ? root : null,
    );
    await click(toggle());
    const panel = tree.root.findByProps({ className: 'df-sword-session' });
    panel.props.onFocusCapture?.({ target: cell });
    ownerDocument.activeElement = inside ? ownerDocument.body : {};
    clock.mockReturnValue(Date.parse(nextDay));
    await act(async () => doc.dispatchEvent(new Event('visibilitychange')));
    expect(waiting.focus).toHaveBeenCalledTimes(inside ? 1 : 0);
    await act(async () =>
      pending.resolve({ data: { ...sword, day: nextDay, solves: 1 } }),
    );
    expect(focus).toHaveBeenCalledTimes(inside ? 1 : 0);
  },
);

test.each(allCards.filter(([, Card]) => Card !== LanternHallCard))(
  '%s 点击卡外空白后换日，加载提示和新盘均不夺回焦点',
  async (_, Card, view) => {
    clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day));
    const doc = new EventTarget();
    override('document', doc);
    const body = {};
    const ownerDocument = { body, activeElement: body };
    const focus = mock();
    const cell = { ownerDocument, isConnected: true, disabled: false, focus };
    const panel = { contains: () => false, querySelector: () => cell };
    const get = mock(async () => ({
      data: { ...view, day: nextDay },
    })).mockResolvedValueOnce({ data: view });
    mount(Card, { get }, ({ props }) =>
      props['aria-busy'] !== undefined ? panel : cell,
    );
    await click(toggle());
    const session = tree.root.find((node) => node.props['aria-busy'] === false);
    session.props.onFocusCapture({ target: cell });
    session.props.onBlurCapture?.({ target: cell, relatedTarget: null });
    cell.isConnected = false;
    clock.mockReturnValue(Date.parse(nextDay));
    await act(async () => doc.dispatchEvent(new Event('visibilitychange')));
    expect(get).toHaveBeenCalledTimes(2);
    expect(focus).not.toHaveBeenCalled();
  },
);

test('外部忙碌暂时禁用按钮，解锁后恢复原控件焦点', async () => {
  const body = {};
  const ownerDocument = { body, activeElement: body };
  const cell = {
    ownerDocument,
    isConnected: true,
    disabled: false,
    focus: mock(),
  };
  const panel = {
    contains: (node) => node === cell,
    querySelector: () => null,
  };
  const api = { get: async () => ({ data: ward }), post: mock() };
  const page = (busy) => (
    <I18nextProvider i18n={i18n}>
      <TribulationWardCard {...api} busy={busy} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(false), { createNodeMock: () => panel });
  });
  await click(toggle());
  const session = tree.root.findByProps({ className: 'wd-ward-body' });
  session.props.onFocusCapture({ target: cell });
  cell.disabled = true;
  act(() => tree.update(page(true)));
  session.props.onBlurCapture({ target: cell, relatedTarget: null });
  expect(cell.focus).not.toHaveBeenCalled();
  cell.disabled = false;
  act(() => tree.update(page(false)));
  expect(cell.focus).toHaveBeenCalledTimes(1);
});

test('跨午夜断线重连后，昨日签收仅广播一次，连续重读不重复同步', async () => {
  clock = spyOn(Date, 'now').mockReturnValue(Date.parse(day));
  const win = new EventTarget();
  override('window', win);
  const setItem = mock();
  override('localStorage', { getItem: () => '{"id":41}', setItem });
  const history = wardReport;
  const get = mock(async () => ({
    data: {
      ...ward,
      day: nextDay,
      solves: 1,
      milestones: history.milestones,
      history,
    },
  }))
    .mockResolvedValueOnce({ data: ward })
    .mockImplementationOnce(async () => {
      throw Error('offline');
    });
  const post = mock(async () => {
    throw Error('offline');
  });
  const onRefresh = mock(async () => true);
  mount(TribulationWardCard, { get, post, onRefresh }, undefined, {
    user: { id: 41 },
  });
  await click(toggle());
  await click(submit());
  await click(submit());
  expect(setItem).not.toHaveBeenCalled();
  clock.mockReturnValue(Date.parse(nextDay));
  for (let i = 0; i < 2; i++)
    await act(async () => win.dispatchEvent(new Event('online')));
  expect(onRefresh).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledTimes(1);
  expect(setItem.mock.calls).toEqual([
    ['wendao:tribulation-ward:41', JSON.stringify(day)],
  ]);
});

test('原型上的 POST 回执必须 GET 校准', async () => {
  const get = mock(async () => ({ data: ward }));
  const post = mock(async () => ({
    data: Object.create({ tribulation_ward_result: wardReport }),
  }));
  mount(TribulationWardCard, { get, post });
  await click(toggle());
  await click(submit());
  await click(submit());
  expect(get).toHaveBeenCalledTimes(2);
  expect(submit().props.disabled).toBeFalsy();
});

test('校验回执不能以已完成或容量不足的盘面为提交起点', () => {
  const picks = [3, 0, 4, 2, 1];
  for (const previous of [swordReport, { ...sword, full: true }])
    expect(
      swordStancePuzzle.validateSubmission(swordReport, previous, picks),
    ).toBe(false);
  const done = {
    ...jade,
    done: true,
    steps: 4,
    final: [1, 2, 3, 4, 5],
    solves: 1,
    reward: { exp: 10 },
  };
  for (const previous of [done, { ...jade, full: true }])
    expect(
      jadeSortPuzzle.validateSubmission(done, previous, [0, 1, 0, 3]),
    ).toBe(false);
});

test.each([
  [
    '剑意',
    swordStancePuzzle,
    { ...sword, retryable: true, matches: [false, true, true, true, true] },
    swordReport,
    [3, 0, 4, 2, 1],
  ],
  [
    '四宫',
    fourPalacePuzzle,
    {
      ...palace,
      retryable: true,
      conflicts: {
        rows: [true, false, false, false],
        columns: [false, false, true, false],
        boxes: [false, true, false, false],
      },
    },
    { ...palace, done: true, solves: 1, reward: { exp: 10 } },
    [
      [1, 2, 3, 4],
      [3, 4, 1, 2],
      [2, 3, 4, 1],
      [4, 1, 2, 3],
    ],
  ],
])(
  '%s 错招后成功重试不读取原型上的容量标记',
  (_, puzzle, miss, done, solution) => {
    const original = Object.getOwnPropertyDescriptor(Object.prototype, 'full');
    const get = mock(() => {
      throw Error('inherited full');
    });
    let accepted;
    try {
      Object.defineProperty(Object.prototype, 'full', {
        get,
        configurable: true,
      });
      accepted = puzzle.validateSubmission(done, miss, solution);
    } finally {
      if (original) Object.defineProperty(Object.prototype, 'full', original);
      else delete Object.prototype.full;
    }
    expect(get).not.toHaveBeenCalled();
    expect(accepted).toBe(true);
  },
);

test('原型不能替换封印步数和实收校验', () => {
  const getters = ['validSteps', 'validReward'];
  const descriptors = getters.map((key) =>
    Object.getOwnPropertyDescriptor(Object.prototype, key),
  );
  const trap = mock(() => {
    throw Error('prototype');
  });
  try {
    for (const key of getters)
      Object.defineProperty(Object.prototype, key, {
        get: trap,
        configurable: true,
      });
    expect(validWardView(wardReport)).toBe(true);
    expect(
      validWardView({
        ...wardReport,
        reward: { ...wardReport.reward, ore: 100 },
      }),
    ).toBe(false);
    expect(trap).not.toHaveBeenCalled();
  } finally {
    getters.forEach((key, i) => {
      if (descriptors[i])
        Object.defineProperty(Object.prototype, key, descriptors[i]);
      else delete Object.prototype[key];
    });
  }
});

test.each([true, false])(
  '玉简最后一步禁用焦点按钮后，键盘可继续提交，移至卡外则不抢回（%s）',
  async (inside) => {
    const ownerDocument = { body: {} };
    const focus = mock();
    const prior = { ownerDocument, disabled: true };
    const board = {
      querySelector: (selector) =>
        selector === '.cv-jade-submit' ? { focus } : null,
    };
    mount(JadeSortCard, { get: async () => ({ data: jade }) }, ({ props }) =>
      props.className === 'cv-jade-board' ? board : null,
    );
    await click(toggle());
    for (const i of [0, 1, 0])
      await click(
        tree.root
          .findByProps({ className: 'cv-jade-swaps' })
          .findAllByType('button')[i],
      );
    tree.root
      .findByProps({ className: 'cv-jade-board' })
      .props.onFocusCapture?.({ target: prior });
    ownerDocument.activeElement = inside ? ownerDocument.body : {};
    await click(
      tree.root
        .findByProps({ className: 'cv-jade-swaps' })
        .findAllByType('button')[3],
    );
    expect(focus).toHaveBeenCalledTimes(inside ? 1 : 0);
  },
);

test('同一初盘在本次响应与上次基准中共用，只取一次数据描述符', () => {
  const seen = new Set();
  const initial = new Proxy(jade.initial, {
    getOwnPropertyDescriptor(source, key) {
      if (seen.has(key)) throw Error('repeat');
      seen.add(key);
      return Reflect.getOwnPropertyDescriptor(source, key);
    },
    get() {
      throw Error('getter');
    },
  });
  const done = {
    ...jade,
    initial,
    done: true,
    steps: 4,
    final: [1, 2, 3, 4, 5],
    solves: 1,
    reward: { exp: 10 },
  };
  expect(
    jadeSortPuzzle.validateSubmission(done, { ...jade, initial }, [0, 1, 0, 3]),
  ).toBe(true);
});

test('GET 抛出的状态访问器不触发登录失效，真正的自有 401 终止读盘', async () => {
  const getStatus = mock(() => 401);
  const get = mock(async () => {
    throw { response: { status: 401 } };
  }).mockImplementationOnce(async () => {
    throw { response: Object.defineProperty({}, 'status', { get: getStatus }) };
  });
  mount(TribulationWardCard, { get });
  await click(toggle());
  expect(getStatus).not.toHaveBeenCalled();
  await click(tree.root.findAllByType('button').at(-1));
  expect(get).toHaveBeenCalledTimes(2);
  expect(tree.root.findByProps({ role: 'alert' }).children[0]).toBe(
    i18n.t('登录已过期，请重新登录'),
  );
});

test('展开时只读一次账号，折叠会取消未完成的读盘、换日定时器和监听', async () => {
  const getItem = mock(() => '{"id":41}');
  override('localStorage', { getItem });
  const win = new EventTarget();
  const doc = new EventTarget();
  override('window', win);
  override('document', doc);
  const listeners = [win, doc].map((target) => ({
    add: spyOn(target, 'addEventListener'),
    remove: spyOn(target, 'removeEventListener'),
  }));
  const timers = new Set();
  override('setTimeout', (callback) => {
    timers.add(callback);
    return callback;
  });
  override('clearTimeout', (callback) => timers.delete(callback));
  const request = Promise.withResolvers();
  const get = mock(() => request.promise);
  mount(LanternHallCard, { get }, undefined, { user: { id: 41 } });
  await click(toggle());
  const { signal } = get.mock.calls[0][2];
  expect(timers.size).toBe(1);
  expect(signal.aborted).toBe(false);
  await click(toggle());
  expect(signal.aborted).toBe(true);
  expect(timers.size).toBe(0);
  for (const { add, remove } of listeners) {
    expect(add).toHaveBeenCalled();
    for (const [name, callback] of add.mock.calls)
      expect(remove).toHaveBeenCalledWith(name, callback);
  }
  await act(async () => request.resolve({ data: lantern }));
  expect(getItem.mock.calls).toEqual([['user']]);
});
