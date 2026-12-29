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
import { afterEach, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import fr from '../../../../i18n/locales/fr.json';
import ja from '../../../../i18n/locales/ja.json';
import ru from '../../../../i18n/locales/ru.json';
import vi from '../../../../i18n/locales/vi.json';
import zh from '../../../../i18n/locales/zh-CN.json';
import tw from '../../../../i18n/locales/zh-TW.json';
import DefeatReview from './DefeatReview';
import DefeatReviewAdvisorPanel from './DefeatReviewAdvisorPanel';
import {
  deriveDefeatReviewAdvisor as advise,
  readBattleResult,
  readDefeatReview,
  readDefeatRecap,
} from './defeat_review_advisor';

const review = (s) => ({ k: 'hero_review', s });
const tip = (s, n) =>
  n === undefined ? { k: 'hero_tip', s } : { k: 'hero_tip', s, n };

test.each([
  [
    'close',
    [tip('potions'), tip('beast'), tip('team', 2)],
    ['beast', 'team', 'potions'],
  ],
  [
    'burst',
    [tip('break', 1), tip('jingang', 8), tip('refine_guard', 2)],
    ['jingang', 'break', 'refine_guard'],
  ],
  [
    'slow',
    [tip('break', 1), tip('upgrade', 2), tip('wear', 1)],
    ['wear', 'break', 'upgrade'],
  ],
])('%s 只重排本场服务端给出的三条建议，同档保持原序', (cause, tips, order) => {
  const events = Object.freeze(
    [
      { k: 'hero_lost', s: 'c1_backhill' },
      { k: 'injured', n: 1 },
      review(cause),
      ...tips,
    ].map(Object.freeze),
  );
  const result = advise(events);
  expect(result.cause).toBe(cause);
  expect(result.steps.map((step) => step.s)).toEqual(order);
  expect(readDefeatReview(events).tips).toEqual(
    tips.map(({ s, n }) => ({ s, n: n ?? 0 })),
  );
});

test('同样的提示依失利原因改变排序，不将剩余额度、等级间隔、属性增益混作分数', () => {
  const options = [tip('cuiti', 70), tip('longhu', 1), tip('jingang', 8)];
  expect(advise([review('burst'), ...options]).steps.map((x) => x.s)).toEqual([
    'jingang',
    'cuiti',
    'longhu',
  ]);
  expect(advise([review('slow'), ...options]).steps.map((x) => x.s)).toEqual([
    'longhu',
    'cuiti',
    'jingang',
  ]);
  expect(advise([review('close'), ...options]).steps.map((x) => x.s)).toEqual([
    'longhu',
    'jingang',
    'cuiti',
  ]);
  expect(advise([review('slow')])).toEqual({ cause: 'slow', steps: [] });
});

test.each([
  ['cultivate', 5],
  ['spring', 3],
  ['jingang', 8],
  ['longhu', 1],
  ['refine_vital', 3],
  ['refine_guard', 2],
  ['refine_edge', 5],
])('%s 的固定增益或间隔必须与服务端一致，伪值不能占用名额', (s, n) => {
  const cause = ['longhu', 'refine_edge'].includes(s) ? 'slow' : 'burst';
  const events = [
    review(cause),
    tip(s, n - 1),
    tip(s, n + 1),
    tip(s, 5 + n),
    tip(s, n),
  ];
  expect(readDefeatReview(events).tips).toEqual([{ s, n }]);
  expect(advise(events).steps).toEqual([
    { s, n, tier: s === 'jingang' || s === 'longhu' ? 1 : 2 },
  ]);
});

test('缺失原因、伪原因、撤销代理及超长数组不凭空推断输法或提升项', () => {
  const proxy = Proxy.revocable([], {});
  proxy.revoke();
  const oversized = [];
  oversized.length = 2 ** 31;
  const read = mock(() => review('burst'));
  Object.defineProperty(oversized, 0, { get: read });
  for (const events of [
    null,
    undefined,
    {},
    'burst',
    proxy.proxy,
    oversized,
    new Proxy([], {
      get: () => {
        throw Error();
      },
    }),
    [tip('beast')],
    [review('constructor')],
    [review('__proto__')],
    [review({ toString: () => 'close' }), tip('wear', 1)],
    [
      { k: 'hero_lost', s: 'slow' },
      { k: 'hero_review', cause: 'close' },
    ],
  ]) {
    expect(advise(events)).toEqual({ cause: null, steps: [] });
  }
  expect(read).not.toHaveBeenCalled();
});

test('原型字段、继承槽位和特殊键均不能注入原因、数量或跳转', () => {
  const getter = mock(() => review('close'));
  const events = [
    ,
    Object.create(review('burst')),
    Object.assign(Object.create({ s: 'burst' }), { k: 'hero_review' }),
    review('slow'),
    tip('constructor'),
    tip('__proto__'),
    tip('toString'),
    Object.assign(Object.create({ n: 2 }), tip('upgrade')),
    Object.assign(Object.create({ s: 'beast' }), { k: 'hero_tip' }),
    Object.assign(Object.create({ k: 'hero_tip' }), { s: 'beast' }),
    tip('wear', 2),
  ];
  Object.setPrototypeOf(events, Object.defineProperty([], 0, { get: getter }));
  expect(advise(events)).toEqual({
    cause: 'slow',
    steps: [{ s: 'wear', n: 2, tier: 0 }],
  });
  expect(getter).not.toHaveBeenCalled();
});

test('数值字段拒绝隐式转换、非安全整数及越界；零值提示可省略 n，重复和超额项丢弃', () => {
  const coerce = mock(() => 2);
  const invalid = [
    null,
    undefined,
    true,
    0,
    -1,
    1.5,
    '2',
    1n,
    NaN,
    Infinity,
    2 ** 53,
    { valueOf: coerce },
  ];
  const result = advise([
    null,
    [],
    review('close'),
    review('burst'),
    ...invalid.map((n) => tip('wear', n)),
    tip('break', 7),
    tip('team', 3),
    tip('jiuzhuan', 3),
    tip('upgrade', 81),
    tip('beast', 1),
    tip('potions', null),
    tip('unknown', 1),
    tip('potions'),
    tip('beast', 0),
    tip('beast'),
    tip('team', 1),
    tip('team', 2),
    tip('wear', 1),
  ]);
  expect(result.cause).toBe('close');
  expect(result.steps.map(({ s, n }) => [s, n])).toEqual([
    ['beast', 0],
    ['team', 1],
    ['potions', 0],
  ]);
  expect(coerce).not.toHaveBeenCalled();
});

const languages = { en, fr, ja, ru, vi, 'zh-CN': zh, 'zh-TW': tw };
let tree;
function render(child, lng = 'zh-CN') {
  const i18n = i18next.createInstance();
  i18n.init({
    lng,
    resources: { [lng]: languages[lng] },
    fallbackLng: false,
    interpolation: { escapeValue: false },
  });
  const element = <I18nextProvider i18n={i18n}>{child}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(element);
    else tree = create(element);
  });
}
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});
const find = (part) =>
  tree.root.findByProps({ 'data-testid': 'defeat-review-advisor-' + part });
const toggle = () => act(() => find('toggle').props.onClick());
function content(node) {
  return typeof node === 'string' ? node : node.children.map(content).join('');
}

test('险败包含最后一波恰好剩四分之一生命，折叠与展开口径一致', () => {
  render(<DefeatReview events={[review('close')]} />);
  const cause = tree.root.findByProps({ className: 'jn-review-cause' });
  expect(content(cause)).toContain('最多还剩四分之一');
  toggle();
  expect(content(find('report'))).toContain('四分之一或更少');
});

test('折叠时不读快照，展开后复用结果，替换事件流不会显示旧归因', () => {
  const first = mock(() => 'slow');
  const second = mock(() => 'burst');
  for (const read of [first, second]) {
    const events = [
      Object.defineProperty({ k: 'hero_review' }, 's', { get: read }),
    ];
    render(<DefeatReviewAdvisorPanel events={events} />);
    expect(read).not.toHaveBeenCalled();
    const button = find('toggle');
    expect(button.props.type).toBe('button');
    expect(button.props['aria-expanded']).toBe(false);
    const region = tree.root.findByProps({ id: button.props['aria-controls'] });
    expect(region.props.hidden).toBe(true);
    toggle();
    expect(region.props.hidden).toBe(false);
    expect(content(find('report'))).toContain(
      read === first ? '输出不足' : '15 秒',
    );
    expect(content(find('report'))).toContain('没有可列出的提升项');
    toggle();
    toggle();
    toggle();
    expect(read).toHaveBeenCalledTimes(1);
  }
  render(<DefeatReviewAdvisorPanel events={[review('close'), tip('beast')]} />);
  toggle();
  expect(content(find('report'))).toContain('最后一波');
  render(<DefeatReviewAdvisorPanel events={[tip('beast')]} />);
  expect(content(find('report'))).toContain('复盘信息不足');
  expect(find('report').findAllByType('li')).toHaveLength(0);
});

test('结算摘要与复盘共用事件读取，保留非复盘收益，不信任外部伪造的快照', () => {
  const kind = mock(() => 'hero_review');
  const amount = mock(() => 8);
  const events = mock(() => [
    { k: 'hero_exp', exp: 2.5 },
    { k: 'res', s: 'herb', n: 4 },
    Object.defineProperty({ s: 'burst' }, 'k', { get: kind }),
    Object.defineProperty(tip('jingang'), 'n', { get: amount }),
  ]);
  const recap = readDefeatRecap(
    Object.defineProperty({}, 'events', { get: events }),
  );
  expect(recap.summary).toEqual([
    { k: 'hero_exp', exp: 2.5 },
    { k: 'res', s: 'herb', n: 4 },
  ]);
  render(<DefeatReview snapshot={recap.review} />);
  toggle();
  expect(content(find('report'))).toContain('护体 +8');
  for (const read of [events, kind, amount])
    expect(read).toHaveBeenCalledTimes(1);
  const fake = { cause: 'slow', tips: [{ s: '__proto__', n: 1 }] };
  expect(advise(fake)).toEqual({ cause: null, steps: [] });
  expect(
    readDefeatRecap(Object.create({ events: [review('burst')] })).review.cause,
  ).toBeNull();
  const fail = mock(() => {
    throw Error('unavailable');
  });
  const bad = readDefeatRecap(
    Object.defineProperty({}, 'events', { get: fail }),
  );
  expect(bad.review.cause).toBeNull();
  expect(fail).toHaveBeenCalledTimes(1);
});

test('结算入口只取一次自有字段，保留零值，过滤无效统计与错配的复盘前提示', () => {
  const fail = mock(() => {
    throw Error('bad counter');
  });
  const won = mock(() => false);
  const cause = mock(() => 'burst');
  const ended = mock(() =>
    Object.freeze(
      Object.defineProperties(Object.create({ damage_taken: 77, fled: true }), {
        won: { get: won },
        ticks: { get: fail },
        kills: { value: 0 },
        damage_dealt: { value: 2 ** 53 },
        unused: { enumerable: true, get: fail },
      }),
    ),
  );
  const events = mock(() =>
    Object.freeze([
      tip('beast'),
      { k: 'hero_exp', exp: -10 },
      { k: 'res', s: '__proto__', n: 5 },
      { k: 'res', s: 'herb', n: Infinity },
      { k: 'res', s: 'herb', n: 2 ** 53 },
      { k: 'res', s: 'herb', n: -3 },
      Object.defineProperty({ k: 'hero_review' }, 's', { get: cause }),
      tip('jingang', 8),
    ]),
  );
  const response = Object.defineProperties(
    {},
    { ended: { get: ended }, events: { get: events } },
  );
  const result = readBattleResult(response, {});
  expect(result.won).toBe(false);
  expect(result.fled).toBe(false);
  expect(result.kills).toBe(0);
  expect(result.ticks).toBeUndefined();
  expect(result.damage_dealt).toBeUndefined();
  expect(result.damage_taken).toBeUndefined();
  expect(result.summary).toEqual([{ k: 'res', s: 'herb', n: -3 }]);
  expect(result.review).toEqual({
    cause: 'burst',
    tips: [{ s: 'jingang', n: 8 }],
  });
  render(<DefeatReview snapshot={readBattleResult(result).review} />);
  toggle();
  expect(content(find('report'))).toContain('护体 +8');
  for (const read of [ended, events, won, cause, fail])
    expect(read).toHaveBeenCalledTimes(1);
});

test('结算事件读取失败仍能返回本关，畸形或继承的胜负状态不能生成战败', () => {
  const fail = mock(() => {
    throw Error('unavailable');
  });
  const returnTarget = { node: 'c1_backhill' };
  const response = Object.defineProperty({ ended: { won: false } }, 'events', {
    get: fail,
  });
  const result = readBattleResult(response, { returnTarget });
  expect(result.returnTarget).toBe(returnTarget);
  expect(result.review.cause).toBeNull();
  expect(result.summary).toEqual([]);
  expect(fail).toHaveBeenCalledTimes(1);
  for (const ended of [
    Object.create({ won: false }),
    { won: 0 },
    { won: false, fled: 'false' },
    Object.defineProperty({}, 'won', { get: fail }),
  ]) {
    expect(
      readBattleResult({ ended, events: [review('close')] }, {}),
    ).toBeNull();
  }
  expect(fail).toHaveBeenCalledTimes(2);
});

test('原复盘与顾问共享单次读取，异常 getter、共享对象、数组方法和代理陷阱不会重试', () => {
  const k = mock(() => 'hero_tip');
  const s = mock(() => 'team');
  const n = mock(() => 2);
  const shared = Object.defineProperties(
    {},
    { k: { get: k }, s: { get: s }, n: { get: n } },
  );
  const fail = mock(() => {
    throw Error('bad field');
  });
  const bad = Object.defineProperty(tip('wear'), 'n', { get: fail });
  const slot = mock(() => shared);
  const row = new Proxy(
    {},
    {
      getOwnPropertyDescriptor() {
        throw Error('bad descriptor');
      },
    },
  );
  const events = [
    review('close'),
    shared,
    shared,
    bad,
    bad,
    row,
    null,
    tip('potions'),
  ];
  Object.defineProperty(events, 1, { get: slot });
  const method = mock(() => {
    throw Error('unsafe array method');
  });
  for (const key of ['map', 'filter', 'find', Symbol.iterator])
    Object.defineProperty(events, key, { get: method });
  const onGo = mock();
  render(<DefeatReview events={events} onGo={onGo} />);
  toggle();
  toggle();
  toggle();
  render(<DefeatReview events={events} onGo={onGo} />, 'en');
  for (const read of [k, s, n, fail, slot])
    expect(read).toHaveBeenCalledTimes(1);
  expect(method).not.toHaveBeenCalled();
  expect(find('report').findAllByType('li')).toHaveLength(2);
  expect(content(find('report'))).toContain('Available companions: 2');
  expect(onGo).not.toHaveBeenCalled();
});

test('顾问只读，原跳转顺序、试剑和回关入口保留，缺失有效原因时不显示顾问', () => {
  const onGo = mock();
  const onPractice = mock();
  const onReturnStage = mock();
  const actions = { onGo, onPractice, onReturnStage };
  const events = [
    review('slow'),
    tip('break', 1),
    tip('upgrade', 2),
    tip('wear', 1),
  ];
  render(<DefeatReview events={events} {...actions} />);
  toggle();
  expect(find('panel').findAllByType('button')).toHaveLength(1);
  expect(content(find('report').findAllByType('li')[0])).toContain('法宝');
  for (const fn of Object.values(actions)) expect(fn).not.toHaveBeenCalled();
  const links = tree.root.findAllByProps({ className: 'jn-review-link' });
  for (const link of links) {
    const description = tree.root.findByProps({
      id: link.props['aria-describedby'],
    });
    expect(description.parent).toBe(link.parent);
    act(() => link.props.onClick());
  }
  expect(onGo.mock.calls).toEqual([
    [{ part: 'journey', tab: 'hero' }],
    [{ part: 'journey', tab: 'cards' }],
    [{ part: 'journey', tab: 'gear' }],
  ]);
  render(
    <DefeatReview
      events={[review('__proto__'), tip('constructor')]}
      {...actions}
    />,
  );
  expect(tree.root.findAllByType(DefeatReviewAdvisorPanel)).toHaveLength(0);
  expect(
    tree.root.findAllByProps({ className: 'jn-review-link' }),
  ).toHaveLength(0);
  for (const id of ['practice', 'return'])
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'defeat-review-' + id })
        .props.onClick(),
    );
  expect(onPractice).toHaveBeenCalledTimes(1);
  expect(onReturnStage).toHaveBeenCalledTimes(1);
});

test.each(Object.keys(languages))(
  '%s 所有真实改善项可显示，无裸键、缺失境界或未替换变量',
  (lang) => {
    const groups = [
      [review('close'), tip('potions'), tip('beast'), tip('team', 2)],
      [
        review('burst'),
        tip('cultivate', 5),
        tip('spring', 3),
        tip('cuiti', 10),
      ],
      [
        review('burst'),
        tip('jingang', 8),
        tip('refine_guard', 2),
        tip('refine_vital', 3),
      ],
      [
        review('slow'),
        tip('longhu', 1),
        tip('jiuzhuan', 2),
        tip('refine_edge', 5),
      ],
      [review('slow'), tip('break', 6), tip('wear', 1), tip('upgrade', 80)],
    ];
    for (const events of groups) {
      render(<DefeatReviewAdvisorPanel events={events} />, lang);
      if (!find('toggle').props['aria-expanded']) toggle();
      const text = content(find('panel'));
      expect(text).not.toMatch(
        /games\.wendao|\{\{|\}\}|NaN|Infinity|undefined|null/,
      );
      expect(find('report').findAllByType('li')).toHaveLength(3);
      if (!['zh-CN', 'zh-TW', 'ja'].includes(lang))
        expect(text).not.toMatch(/\p{Script=Han}/u);
    }
    expect(content(find('report'))).toContain(
      languages[lang].translation['合体'],
    );
    expect(content(find('report'))).toContain('80');
  },
);
