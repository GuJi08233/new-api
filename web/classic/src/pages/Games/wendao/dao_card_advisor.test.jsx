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
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import DaoCardModal, { buildDaoCardText } from './DaoCardModal';
import DaoCardAdvisorPanel from './DaoCardAdvisorPanel';
import { deriveDaoCardAdvisor } from './dao_card_advisor';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en },
    interpolation: { escapeValue: false },
  });
});

const full = Object.freeze({
  realm: 6,
  layer: 9,
  class: 'mage',
  seals: 6,
  gear_score: 888,
  active_set: 0,
  beast_kind: 'hu',
  beast_stage: 2,
  beast_awaken: 3,
  beast_resonance: true,
  codex_done: 50,
  codex_total: 50,
  title: 'dao_initiate',
});
const start = Object.freeze({
  ...full,
  realm: 0,
  layer: 1,
  seals: 0,
  gear_score: 0,
  active_set: -1,
  beast_kind: '',
  beast_stage: 0,
  beast_awaken: 0,
  beast_resonance: false,
  codex_done: 0,
  title: '',
});

let tree;
function render(node) {
  const page = <I18nextProvider i18n={i18n}>{node}</I18nextProvider>;
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});

const find = (id) =>
  tree.root.findByProps({ 'data-testid': 'dao-card-advisor-' + id });
const toggle = () => act(() => find('toggle').props.onClick());
const content = () => JSON.stringify(tree.toJSON());
const text = (key) => en.translation['games.wendao.daoCardAdvisor.' + key];

test('frozen projections produce six display measures and at most three easy changes', () => {
  const report = deriveDaoCardAdvisor(start, true);
  expect(report.isSelf).toBe(true);
  expect(report.dimensions).toEqual([
    { id: 'realm', done: 1, total: 63 },
    { id: 'seals', done: 0, total: 6 },
    { id: 'gear', done: 0, total: 2 },
    { id: 'beast', done: 0, total: 1 },
    { id: 'codex', done: 0, total: 50 },
    { id: 'title', done: 0, total: 1 },
  ]);
  expect(report.complete).toBe(0);
  expect(report.priority).toEqual([
    { id: 'title', remaining: 1 },
    { id: 'beast', remaining: 1 },
    { id: 'gear', remaining: 2 },
  ]);
  expect(deriveDaoCardAdvisor(full)).toMatchObject({
    isSelf: false,
    complete: 6,
    priority: [],
  });
});

test('active set zero is valid, and progress goals follow the smallest remaining gap', () => {
  const card = Object.freeze({
    ...full,
    realm: 5,
    layer: 8,
    title: 'star_walker',
    codex_done: 49,
    seals: 4,
  });
  const report = deriveDaoCardAdvisor(card);
  expect(report.complete).toBe(3);
  expect(report.priority).toEqual([
    { id: 'codex', remaining: 1 },
    { id: 'seals', remaining: 2 },
    { id: 'realm', remaining: 10 },
  ]);
  expect(deriveDaoCardAdvisor({ ...full, active_set: -1 }).priority).toEqual([
    { id: 'gear', remaining: 1 },
  ]);
});

test('null-prototype snapshots and inherited priorities cannot change gap order', () => {
  const card = Object.freeze(
    Object.assign(Object.create(null), full, { realm: 0, seals: 5 }),
  );
  const probe = mock(() => {
    throw new Error('inherited priority');
  });
  Object.defineProperty(Object.prototype, 'realm', {
    configurable: true,
    get: probe,
  });
  try {
    expect(deriveDaoCardAdvisor(card).priority).toEqual([
      { id: 'seals', remaining: 1 },
      { id: 'realm', remaining: 54 },
    ]);
    expect(probe).not.toHaveBeenCalled();
  } finally {
    delete Object.prototype.realm;
  }
});

test('invalid, inherited and sparse fields cannot earn credit or create a gap', () => {
  const inherited = Object.create(full);
  const { seals, ...other } = full;
  const missingSeal = Object.assign(Object.create({ seals }), other);
  const sparse = Object.assign(new Array(3), full);
  const revoked = Proxy.revocable(full, {});
  revoked.revoke();
  for (const card of [
    null,
    0,
    'bad',
    {},
    inherited,
    missingSeal,
    sparse,
    revoked.proxy,
  ]) {
    expect(deriveDaoCardAdvisor(card, true)).toBeNull();
  }
  for (const [key, values] of Object.entries({
    realm: [-1, 7, '6'],
    layer: [0, 10, 2.5],
    seals: [undefined, -1, 7, NaN, new Array(6)],
    gear_score: [-1, Infinity, NaN, 1.5, Number.MAX_SAFE_INTEGER + 1, '888', 0],
    active_set: [-2, 5, false],
    beast_kind: ['constructor', 'unknown', [], null],
    codex_done: [-1, 51, true],
    codex_total: [0, 49, 51, '50'],
    title: [' ', '__proto__', 'unverified', new Array(1)],
  })) {
    for (const value of values) {
      expect(deriveDaoCardAdvisor({ ...full, [key]: value }), key).toBeNull();
    }
  }
});

test('neither scope probes private fields or infers ownership from the payload', () => {
  const probe = mock(() => {
    throw new Error('private field');
  });
  const card = new Proxy(
    { ...full, isSelf: true, self: true },
    {
      ownKeys: probe,
      getOwnPropertyDescriptor(target, key) {
        if (!Object.hasOwn(full, key)) return probe();
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    },
  );
  for (const scope of [true, false, undefined, 'self', 1]) {
    expect(deriveDaoCardAdvisor(card, scope)).toEqual({
      ...deriveDaoCardAdvisor(full),
      isSelf: scope === true,
    });
  }
  expect(probe).not.toHaveBeenCalled();
});

test('a throwing getter is read once and never replaced by a display default', () => {
  const read = mock(() => {
    throw new Error('broken');
  });
  const card = Object.freeze(
    Object.defineProperty({ ...full }, 'seals', {
      enumerable: true,
      get: read,
    }),
  );
  expect(deriveDaoCardAdvisor(card)).toBeNull();
  expect(read).toHaveBeenCalledTimes(1);
  read.mockClear();
  render(<DaoCardModal open target={7} card={card} />);
  toggle();
  expect(content()).toContain(text('unavailable'));
  expect(tree.root.findAllByType('li')).toHaveLength(0);
  expect(read).toHaveBeenCalledTimes(1);
});

test('the disclosure ignores inherited props and defers own getters until expansion', () => {
  // Pass props directly so JSX cannot flatten getters before the panel runs.
  const inherited = mock(() => true);
  const read = mock(() => start);
  const prototype = Object.defineProperties(
    {},
    {
      card: { get: inherited },
      isSelf: { get: inherited },
      target: { get: inherited },
    },
  );
  const props = Object.create(prototype);
  function Panel({ input }) {
    return DaoCardAdvisorPanel.type(input);
  }
  render(<Panel input={props} />);
  expect(inherited).not.toHaveBeenCalled();
  toggle();
  expect(content()).toContain(text('unavailable'));
  toggle();
  const ownCard = Object.freeze(
    Object.create(prototype, { card: { get: read } }),
  );
  render(<Panel input={ownCard} />);
  expect(read).not.toHaveBeenCalled();
  toggle();
  expect(content()).toContain('public Dao Card · 0/6');
  expect(inherited).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  const broken = mock(() => {
    throw new Error('unavailable card');
  });
  render(<Panel input={Object.create(null, { card: { get: broken } })} />);
  expect(content()).toContain(text('unavailable'));
  expect(broken).toHaveBeenCalledTimes(1);
});

test.each([
  ['public', () => 99],
  [
    'unreadable',
    () => {
      throw new Error('invalid target');
    },
  ],
])(
  'a %s target is read once and overrides a conflicting owner flag',
  (_, readTarget) => {
    const target = mock(readTarget);
    const isSelf = mock(() => true);
    const props = Object.freeze(
      Object.create(null, {
        card: { value: start },
        target: { get: target },
        isSelf: { get: isSelf },
      }),
    );
    function Panel() {
      return DaoCardAdvisorPanel.type(props);
    }
    render(<Panel />);
    expect(target).not.toHaveBeenCalled();
    expect(isSelf).not.toHaveBeenCalled();
    toggle();
    toggle();
    toggle();
    expect(target).toHaveBeenCalledTimes(1);
    expect(isSelf).not.toHaveBeenCalled();
    expect(content()).toContain('public Dao Card · 0/6');
    expect(content()).not.toContain(text('wearTitle'));
  },
);

test('the collapsed control reads nothing and exposes one labelled, keyboard-operable disclosure', () => {
  const read = mock(() => '');
  const card = Object.freeze(
    Object.defineProperty({ ...start }, 'title', { get: read }),
  );
  render(<DaoCardAdvisorPanel card={card} isSelf />);
  const button = find('toggle');
  expect(button.type).toBe('button');
  expect(button.props.type).toBe('button');
  expect(button.props['aria-expanded']).toBe(false);
  expect(button.findByType('strong').props.id).toBe(
    find('panel').props['aria-labelledby'],
  );
  const region = tree.root.findByProps({ id: button.props['aria-controls'] });
  expect(region.props.hidden).toBe(true);
  expect(region.children).toHaveLength(0);
  expect(read).not.toHaveBeenCalled();
  toggle();
  expect(button.props['aria-expanded']).toBe(true);
  expect(region.props.hidden).toBe(false);
  expect(find('report').findAllByType('dt')).toHaveLength(6);
  expect(find('report').findAllByType('li')).toHaveLength(3);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  for (const key of ['wearTitle', 'deployBeast', 'equipGear']) {
    expect(content()).toContain(text(key));
  }
  toggle();
  expect(region.children).toHaveLength(0);
  toggle();
  expect(read).toHaveBeenCalledTimes(1);
  render(<DaoCardAdvisorPanel card={full} isSelf />);
  expect(content()).toContain(text('complete'));
  expect(tree.root.findAllByType('li')).toHaveLength(0);
});

test('only an explicit owner target can read affiliation in the modal or share text', () => {
  const read = mock(() => 'Private River');
  const card = Object.freeze(
    Object.defineProperties(
      { ...start, sect_name: 'taixu', isSelf: true, target: 'self' },
      {
        alliance_name: { enumerable: true, get: read },
        alliance_contribution: { enumerable: true, get: read },
      },
    ),
  );
  render(<DaoCardModal open card={card} />);
  toggle();
  expect(content()).toContain('public Dao Card · 0/6');
  expect(content()).not.toMatch(/Private River|alliance|contribution/i);
  const share = buildDaoCardText(card, i18n.t);
  expect(share).toContain('Great Void Temple');
  expect(share).not.toMatch(/Private River|alliance|contribution/i);
  expect(read).not.toHaveBeenCalled();
});

test('owner contribution is read only for display and never when building share text', () => {
  const amount = mock(() => 12345);
  const card = Object.freeze(
    Object.defineProperty(
      { ...full, alliance_name: 'Private River' },
      'alliance_contribution',
      { get: amount, enumerable: true },
    ),
  );
  expect(buildDaoCardText(card, i18n.t, 'self')).toContain('Private River');
  expect(amount).not.toHaveBeenCalled();
  render(<DaoCardModal open target='self' card={card} />);
  toggle();
  expect(content()).toContain('Alliance contribution 12345');
  expect(tree.root.findByType('textarea').props.value).not.toContain('12345');
  expect(amount).toHaveBeenCalledTimes(1);
});

test('failed loading and error getters cannot expose a stale card', () => {
  const card = mock(() => full);
  function Modal({ input }) {
    return DaoCardModal(input);
  }
  for (const key of ['loading', 'error']) {
    const fail = mock(() => {
      throw new Error(key);
    });
    const input = Object.freeze(
      Object.create(null, {
        open: { value: true },
        target: { value: 'self' },
        [key]: { get: fail },
        card: { get: card },
      }),
    );
    render(<Modal input={input} />);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(card).not.toHaveBeenCalled();
    expect(tree.root.findAllByType('textarea')).toHaveLength(0);
  }
});

test('unknown title keys and inherited owner scope stay out of the card and clipboard', () => {
  const inherited = mock(() => 'self');
  const card = Object.freeze({
    ...start,
    title: 'games.wendao.daoCardAdvisor.title',
    alliance_name: 'Private River',
  });
  const prototype = Object.defineProperty({}, 'target', { get: inherited });
  const props = Object.assign(Object.create(prototype), { open: true, card });
  function Modal() {
    return DaoCardModal(props);
  }
  render(<Modal />);
  toggle();
  expect(content()).toContain(text('unavailable'));
  expect(content()).not.toMatch(/games\.wendao|Private River/);
  expect(tree.root.findByType('textarea').props.value).toContain(
    'Title: No title',
  );
  expect(inherited).not.toHaveBeenCalled();
});

test('the modal excludes private data and resets without replacing the focused toggle', () => {
  const onClose = mock(() => {});
  const owner = Object.freeze({
    ...full,
    active_set: -1,
    alliance_name: 'Private River',
    alliance_contribution: 12345,
  });
  const forbidden = mock(() => {
    throw new Error('unexpected read');
  });
  const publicCard = Object.freeze(
    Object.defineProperties(
      { ...start },
      {
        alliance_name: { enumerable: true, get: forbidden },
        alliance_contribution: { enumerable: true, get: forbidden },
        inventory: { enumerable: true, get: forbidden },
      },
    ),
  );
  const modal = (target, card) => (
    <DaoCardModal open target={target} card={card} onClose={onClose} />
  );
  render(modal('self', owner));
  const button = find('toggle');
  const share = buildDaoCardText(owner, i18n.t, 'self');
  expect(share).toContain('Private River');
  toggle();
  expect(content()).toContain('Your Dao Card · 5/6');
  expect(content()).toContain(text('activateSet'));
  expect(content()).toContain('Alliance contribution 12345');
  expect(tree.root.findByType('textarea').props.value).toBe(share);
  expect(find('panel').findAllByType('button')).toHaveLength(1);
  render(modal(5, owner));
  expect(find('toggle')).toBe(button);
  expect(find('toggle').props['aria-expanded']).toBe(false);
  toggle();
  expect(content()).not.toMatch(/Private River|12345|alliance|contribution/i);
  expect(tree.root.findByType('textarea').props.value).toBe(
    buildDaoCardText({ ...full, active_set: -1 }, i18n.t),
  );
  for (const target of [7, 9]) {
    render(modal(target, publicCard));
    expect(find('toggle')).toBe(button);
    expect(find('toggle').props['aria-expanded']).toBe(false);
    toggle();
    expect(content()).toContain('public Dao Card · 0/6');
    expect(content()).toContain('Equipped title · 1 to go');
    expect(content()).not.toMatch(
      /Private River|12345|alliance|contribution|games\.wendao|\{\{/i,
    );
    expect(content()).not.toContain(text('wearTitle'));
    expect(forbidden).not.toHaveBeenCalled();
  }
  render(modal('self', full));
  expect(find('toggle')).toBe(button);
  expect(find('toggle').props['aria-expanded']).toBe(false);
  render(modal(9, publicCard));
  expect(find('toggle').props['aria-expanded']).toBe(false);
  expect(onClose).not.toHaveBeenCalled();
  act(() =>
    tree.root.findByProps({ className: 'wd-dao-card-close' }).props.onClick(),
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('closed, loading, missing and failed cards do not mount the advisor', () => {
  for (const props of [
    { open: false, card: full },
    { open: true, loading: true, card: full },
    { open: true },
    { open: true, error: 'unavailable', card: full },
  ]) {
    render(<DaoCardModal {...props} />);
    expect(
      tree.root.findAllByProps({ 'data-testid': 'dao-card-advisor-panel' }),
    ).toHaveLength(0);
  }
});
