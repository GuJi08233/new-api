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
import { expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import golden from '../../../../../../pkg/acesup/testdata/golden.json';
import en from '../../../i18n/locales/en.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { GAME_ICONS, GAME_PAGES } from '../registry';
import { AcesUpIcon } from '../common/GameIcons';
import AcesUpGame from './AcesUpGame';
import { useAcesUpSessions } from './useAcesUpSessions';
import { submitClear } from './settlement';
import {
  MAX_ACTIONS,
  apply,
  canDiscard,
  createGame,
  deadlocked,
  deal,
  replay,
  restore,
  undo,
  won,
} from './engine';

test('Go and JS agree on every card, step, undo and final ace, including the hard fallback', () => {
  expect(golden.map((r) => r.difficulty)).toEqual([
    1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3,
  ]);
  for (const round of golden) {
    const { seed, difficulty, board, stock, actions, opening, final } = round;
    const generated = deal(seed, difficulty);
    expect(generated.board).toEqual(board);
    expect(generated.stock).toEqual(stock);
    expect(stock.length).toBe([28, 40, 48][difficulty - 1]);
    expect(generated.solution).toEqual(actions);
    expect([0, 1, 2, 3].filter((i) => canDiscard(generated, i))).toEqual(
      opening,
    );
    let game = createGame(round);
    for (const step of actions) {
      expect(deadlocked(game)).toBe(false);
      const next = apply(game, step);
      expect(next).not.toBe(game);
      expect(undo(next)).toBe(game);
      if (step.type === 'deal') {
        expect(next.board.map((cards) => cards.at(-1))).toEqual(
          game.stock.slice(0, 4),
        );
        expect(next.stock).toEqual(game.stock.slice(4));
      } else if (step.type === 'move') {
        expect(game.board[step.to]).toHaveLength(0);
        expect(next.board[step.to]).toEqual(game.board[step.from].slice(-1));
        expect(next.board[step.from]).toEqual(
          game.board[step.from].slice(0, -1),
        );
      } else {
        expect(canDiscard(game, step.pile)).toBe(true);
        expect(next.board[step.pile]).toEqual(
          game.board[step.pile].slice(0, -1),
        );
      }
      game = next;
    }
    expect(game.actions).toEqual(actions);
    expect(game.board).toEqual(final);
    expect(game.stock).toEqual([]);
    expect(won(game)).toBe(true);
    expect(won(undo(game))).toBe(false);
    expect(apply(game, { type: 'deal' })).toBe(game);
    expect(replay(seed, difficulty, actions).board).toEqual(final);
  }
});

test('consecutive seeds change suits, ranks and winning sequences on each level', () => {
  for (const difficulty of [1, 2, 3]) {
    const ranks = new Set(),
      suits = new Set(),
      paths = new Set();
    for (let seed = 0; seed < 96; seed++) {
      const game = deal(seed, difficulty);
      const deck = [...game.board.flat(), ...game.stock];
      expect(new Set(deck).size).toBe([32, 44, 52][difficulty - 1]);
      ranks.add(deck.map((c) => c % 13).join(','));
      suits.add(deck.map((c) => Math.floor((c - 1) / 13)).join(''));
      paths.add(JSON.stringify(game.solution));
      expect(won(restore(game, game.solution))).toBe(true);
    }
    expect(ranks.size).toBe(96);
    expect(suits.size).toBe(96);
    expect(paths.size).toBe(96);
  }
});

test('only a higher exposed card of the same suit beats a card, and empty piles accept any top', () => {
  const game = { ...createGame(golden[2]), board: [[1, 13], [2], [14], []] };
  expect(canDiscard(game, 0)).toBe(false);
  expect(canDiscard(game, 1)).toBe(true);
  expect(canDiscard(game, 2)).toBe(false);
  const moved = apply(game, { type: 'move', from: 0, to: 3 });
  expect(moved.board).toEqual([[1], [2], [14], [13]]);
  expect(canDiscard(moved, 3)).toBe(true);
  expect(canDiscard(moved, 0)).toBe(false);
  expect(apply(game, { type: 'move', from: 1, to: 3 }).board[3]).toEqual([2]);
  expect(apply(game, { type: 'deal' }).board[3]).toEqual([game.stock[3]]);
  for (const bad of [
    { type: 'move', from: 3, to: 3 },
    { type: 'move', from: 1, to: 0 },
    { type: 'move', from: 0, to: 4 },
    { type: 'move', from: -1, to: 3 },
    { type: 'move', from: 0, to: 3, pile: null },
    { type: 'discard', pile: 3 },
    { type: 'discard', pile: 0 },
    { type: 'discard', pile: 1, extra: 0 },
    { type: 'deal', to: null },
  ])
    expect(apply(game, bad)).toBe(game);
});

test('deadlock checks productive splits and never treats swapping singletons as progress', () => {
  expect(deadlocked({ stock: [], board: [[1, 13], [14], [27], [40]] })).toBe(
    true,
  );
  expect(deadlocked({ stock: [], board: [[1, 13], [14, 27], [40], []] })).toBe(
    false,
  );
  expect(deadlocked({ stock: [], board: [[1, 13, 14], [27], [40], []] })).toBe(
    true,
  );
  expect(deadlocked({ stock: [], board: [[1, 14], [27], [40], []] })).toBe(
    false,
  );
  for (const board of [
    [[1], [14], [27], [39]],
    [[1], [14], [27], [53]],
    [[1], [14], [27], [40], [40]],
    [[1], [14], [27], [27]],
    [[1, 14], [], [27], [40]],
  ]) {
    expect(won({ stock: [], board })).toBe(false);
  }
  expect(won({ stock: [2, 3, 4, 5], board: [[1], [14], [27], [40]] })).toBe(
    false,
  );
});

test('replay permits alternate clears but rejects invalid logs and forged deals', () => {
  const { actions, stock } = golden[0];
  const alt = [actions[1], actions[0], ...actions.slice(2)];
  expect(won(replay(0, 1, alt))).toBe(true);
  for (const bad of [
    null,
    {},
    [],
    { type: 'undo' },
    { type: 'discard' },
    { type: 'discard', pile: 0, from: 0 },
    { __proto__: { pile: 0 }, type: 'discard', extra: true },
    ...[-1, 1, 4, 0.5, '0', false, null].map((pile) => ({
      type: 'discard',
      pile,
    })),
  ]) {
    expect(replay(0, 1, [bad, ...actions.slice(1)])).toBeNull();
  }
  for (const bad of [
    null,
    [],
    actions.slice(0, -1),
    [...actions, { type: 'deal' }],
    Array(MAX_ACTIONS + 1).fill(actions[0]),
  ])
    expect(replay(0, 1, bad)).toBeNull();
  expect(replay(1, 1, actions)).toBeNull();
  for (const seed of [-1, 1.5, null, 0x100000000])
    expect(deal(seed, 1)).toBeNull();
  expect(deal(0, 0)).toBeNull();
  for (const patch of [
    { difficulty: 2 },
    { board: [1, 2, 3, 4] },
    { stock: stock.slice(4) },
    ...[2, 0, 1.5, 53, stock[1]].map((card) => ({
      stock: [card, ...stock.slice(1)],
    })),
  ])
    expect(createGame({ ...golden[0], ...patch })).toBeNull();
});

test('one free skill game in the cards section with its own badge and levels', () => {
  expect(GAME_PAGES.acesup).toBeDefined();
  expect(GAME_ICONS.acesup).toBe(AcesUpIcon);
  expect(GAME_ORDER.filter((key) => key === 'acesup')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('acesup')).map((s) => s.key),
  ).toEqual(['cards']);
  const t = (key) => en.translation[key];
  expect(getGameMetaMap(t).acesup).toMatchObject({
    kind: 'skill',
    score: 'level',
    name: 'Aces Up Solitaire',
  });
  expect(getGameLevelNames(t).acesup).toEqual(['Easy', 'Medium', 'Hard']);
});

function receiptFor({ difficulty, actions, stock }) {
  return {
    session_id: 81,
    score: difficulty,
    reward: 1,
    balance: 4.25,
    best_score: difficulty,
    limited_by: '',
    free_daily_limit: 10,
    rule: {
      daily_rewards: 1,
      min_seconds_per_coin: 180,
      tiers: [{ score: 2, coins: 1 }],
    },
    progress: {
      plays_today: 1,
      rewards_today: 1,
      ip_rewards_today: 1,
      earned_today: 1,
      free_earned_today: 1,
      ip_free_earned_today: 1,
      seconds_today: 180,
      pending_reward: 0,
    },
    detail: {
      difficulty,
      won: true,
      discarded: stock.length,
      deals: stock.length / 4,
      stock_left: 0,
      moves: actions.filter((a) => a.type === 'move').length,
    },
  };
}

// Renderer, keyboard target, translations and transport are all instance-local.
async function mount(round, overrides = {}) {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en }, keySeparator: false });
  const { board, stock, difficulty } = round;
  const data = { session_id: 81, board, stock, difficulty };
  const receipt = receiptFor(round);
  const props = {
    ready: true,
    canResume: true,
    symbol: 'coin',
    startRound: mock(async () => ({ data })),
    resumeRound: mock(async () => ({ data: { session: data } })),
    clearDraft: mock(() => {}),
    saveDraft: mock(() => {}),
    replay: {
      hasPending: mock(() => false),
      release: mock(() => {}),
      complete: mock(() => {}),
      beginSession: mock(() => {}),
      send: mock(async () => ({ data: receipt })),
    },
    onSettled: mock(() => {}),
    ...overrides,
  };
  const keyboard = new EventTarget();
  function press(key, modifiers = {}) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), {
      key,
      ...modifiers,
    });
    act(() => {
      keyboard.dispatchEvent(event);
    });
    return event.defaultPrevented;
  }
  let view;
  act(() => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <AcesUpGame {...props} />
      </I18nextProvider>,
      {
        createNodeMock: ({ props }) => ({
          ownerDocument: { defaultView: keyboard },
          focus() {
            if (props.tabIndex === -1) delete keyboard.closest;
          },
        }),
      },
    );
  });
  const find = (className) => view.root.findByProps({ className });
  const button = (label) =>
    view.root
      .findAllByType('button')
      .find((node) => node.children.includes(label));
  const card = (i) => view.root.findByProps({ 'data-pile': i });
  function click(node) {
    expect(node.props.disabled).not.toBe(true);
    act(() => {
      node.props.onClick();
    });
  }
  async function start() {
    click(find('acesup-levels').findAllByType('button')[difficulty - 1]);
    await act(async () => {
      await find('acesup-start').props.onClick();
    });
  }
  function step(action) {
    if (action.type === 'deal') click(find('acesup-stock'));
    else if (action.type === 'discard') click(card(action.pile));
    else {
      click(card(action.to));
      click(card(action.from));
    }
  }
  const close = () => act(() => view.unmount());
  return {
    view,
    props,
    receipt,
    press,
    keyboard,
    find,
    button,
    click,
    card,
    start,
    step,
    close,
  };
}

test('keyboard and pointer support both move orders, undo, cancel and same-deal restart', async () => {
  const { props, press, keyboard, find, button, click, card, start, close } =
    await mount(golden[0]);
  try {
    await start();
    expect(props.startRound).toHaveBeenCalledWith(1);
    expect(props.replay.beginSession).toHaveBeenCalledWith(81);
    expect(card(0).props['aria-label']).toContain('9 of diamonds');
    expect(card(0).props['data-playable']).toBe(true);
    expect(card(1).props.disabled).toBe(true);
    expect(button('Undo').props.disabled).toBe(true);
    expect(press('1', { ctrlKey: true })).toBe(false);
    expect(press('1', { isComposing: true })).toBe(false);
    press('1', { repeat: true });
    expect(button('Undo').props.disabled).toBe(true);
    expect(press('1')).toBe(true);
    expect(card(0).props['data-empty']).toBe(true);
    press('2');
    expect(card(0).props['data-target']).toBe(true);
    press('1');
    expect(card(1).props['data-empty']).toBe(true);
    press('Z');
    click(card(0));
    click(card(3)); // A discardable card can still move to a selected space.
    expect(card(3).props['data-empty']).toBe(true);
    expect(card(0).props['aria-label']).toContain('8 of diamonds');
    press('z');
    press('2');
    expect(press('Escape')).toBe(true);
    expect(card(1).props['aria-pressed']).toBe(false);
    keyboard.closest = (selector) =>
      selector.startsWith('button') ? {} : null;
    expect(press(' ')).toBe(false);
    delete keyboard.closest;
    expect(press(' ')).toBe(true);
    expect(find('acesup-stock').findByType('b').children).toEqual(['24']);
    click(button('Undo'));
    expect(find('acesup-stock').findByType('b').children).toEqual(['28']);
    click(button('Restart'));
    expect(press('1')).toBe(false);
    click(button('Cancel'));
    click(button('Restart'));
    keyboard.closest = (selector) =>
      selector.startsWith('button') ? {} : null;
    click(button('Restart'));
    expect(button('Undo').props.disabled).toBe(true);
    expect(card(0).props['data-playable']).toBe(true);
    press('1');
    expect(press(' ')).toBe(true);
    expect(find('acesup-stock').findByType('b').children).toEqual(['24']);
    expect(props.startRound).toHaveBeenCalledTimes(1);
    click(button('Leave'));
    click(button('Leave'));
    expect(props.replay.release).toHaveBeenCalledTimes(1);
    expect(props.replay.send).not.toHaveBeenCalled();
    expect(press('1')).toBe(false);
  } finally {
    close();
  }
});

test('a real dead end allows undo and never submits a loss', async () => {
  const { props, step, find, button, click, start, close } = await mount(
    golden[0],
  );
  try {
    await start();
    let game = createGame(golden[0]);
    while (!deadlocked(game)) {
      const action = game.stock.length
        ? { type: 'deal' }
        : {
            type: 'discard',
            pile: game.board.findIndex((_, i) => canDiscard(game, i)),
          };
      const next = apply(game, action);
      expect(next).not.toBe(game);
      step(action);
      game = next;
    }
    expect(find('acesup-status').children).toEqual([
      en.translation['games.acesup.deadlock'],
    ]);
    expect(find('acesup-stock').props.disabled).toBe(true);
    click(button('Undo'));
    expect(find('acesup-status').props['data-stuck']).toBeUndefined();
    expect(props.replay.send).not.toHaveBeenCalled();
  } finally {
    close();
  }
});

test('resume replays only a legal prefix of the same live session', async () => {
  const draft = {
    session_id: 81,
    actions: golden[1].actions.slice(0, 6),
    difficulty: 2,
  };
  for (const mode of ['valid', 'expired', 'illegal', 'malformed']) {
    const { props, find, button, click, close } = await mount(golden[1], {
      draft:
        mode === 'illegal'
          ? { ...draft, actions: [{ type: 'move', from: 1, to: 2 }] }
          : draft,
    });
    try {
      if (mode === 'expired')
        props.resumeRound.mockResolvedValueOnce({
          data: { session: { ...golden[1], session_id: 82 } },
        });
      if (mode === 'malformed')
        props.resumeRound.mockResolvedValueOnce({ data: {} });
      await act(async () => {
        await find('acesup-resume').props.onClick();
      });
      expect(props.startRound).not.toHaveBeenCalled();
      if (mode === 'valid') {
        expect(props.replay.beginSession).toHaveBeenCalledWith(81);
        click(button('Undo'));
        expect(props.saveDraft.mock.calls.at(-1)[0].actions).toEqual(
          draft.actions.slice(0, -1),
        );
      } else {
        expect(props.replay.beginSession).not.toHaveBeenCalled();
        if (mode === 'expired')
          expect(props.clearDraft).toHaveBeenCalledWith(81);
        else expect(props.clearDraft).not.toHaveBeenCalled();
      }
    } finally {
      close();
    }
  }
});

test('a full clear submits only retained actions, retries the same log and accepts one matching receipt', async () => {
  const round = golden[11];
  const { props, step, button, click, start, view, receipt, close } =
    await mount(round);
  props.replay.send
    .mockImplementationOnce(async () => {
      throw new Error('offline');
    })
    .mockResolvedValueOnce({ limited: true })
    .mockResolvedValueOnce({ data: null })
    .mockResolvedValueOnce({ data: { ...receipt, rule: { tiers: {} } } })
    .mockResolvedValueOnce({
      data: {
        ...receipt,
        progress: { ...receipt.progress, seconds_today: -1 },
      },
    })
    .mockResolvedValueOnce({ data: { ...receipt, balance: '4.25' } })
    .mockResolvedValueOnce({ data: { ...receipt, reward: NaN } })
    .mockResolvedValueOnce({ data: { ...receipt, session_id: 7 } })
    .mockResolvedValueOnce({
      data: { ...receipt, detail: { ...receipt.detail, discarded: 0 } },
    });
  try {
    await start();
    step({ type: 'deal' });
    click(button('Undo'));
    round.actions.forEach(step);
    await act(async () => {});
    for (let i = 0; i < 9; i++) {
      expect(props.replay.complete).not.toHaveBeenCalled();
      expect(props.onSettled).not.toHaveBeenCalled();
      const retry = button('Submit again');
      await act(async () => {
        await Promise.all([retry.props.onClick(), retry.props.onClick()]);
      });
    }
    expect(props.replay.send.mock.calls).toEqual(
      Array(10).fill([{ session_id: 81, actions: round.actions }]),
    );
    expect(props.replay.complete.mock.calls).toEqual([[81, true]]);
    expect(props.onSettled).toHaveBeenCalledTimes(1);
    expect(view.root.findByType('h2').children).toEqual([
      en.translation['games.acesup.won'],
    ]);
  } finally {
    close();
  }
});

test('verification, pending logs and invalid deals block a new session', async () => {
  for (const ready of [true, false]) {
    const { props, start, close } = await mount(golden[0], { ready });
    try {
      props.replay.hasPending.mockReturnValueOnce(true);
      await start();
      expect(props.startRound).not.toHaveBeenCalled();
      expect(props.replay.release).toHaveBeenCalledTimes(ready ? 1 : 0);
      if (!ready) continue;
      for (const bad of [{ session_id: 0 }, { difficulty: 3 }, { stock: [] }]) {
        props.startRound.mockResolvedValueOnce({
          data: { ...golden[0], session_id: 81, ...bad },
        });
        await start();
        expect(props.replay.beginSession).not.toHaveBeenCalled();
      }
    } finally {
      close();
    }
  }
});

test('a rejected finish preserves the last playable position for resume', async () => {
  const round = golden[0];
  const { props, step, start, close } = await mount(round);
  try {
    props.replay.send.mockResolvedValueOnce({ error: 'Rejected' });
    await start();
    round.actions.forEach(step);
    await act(async () => {});
    expect(props.onSettled).not.toHaveBeenCalled();
    const [saved, refresh] = props.saveDraft.mock.calls.at(-1);
    expect(refresh).toBe(true);
    expect(saved.actions).toEqual(round.actions.slice(0, -1));
    expect(won(saved)).toBe(false);
    expect(won(apply(saved, round.actions.at(-1)))).toBe(true);
  } finally {
    close();
  }
});

test('rapid starts and last-card taps only send one request each', async () => {
  const round = golden[0];
  const { props, find, step, card, close } = await mount(round);
  try {
    const start = find('acesup-start').props.onClick;
    await act(async () => {
      await Promise.all([start(), start()]);
    });
    expect(props.startRound).toHaveBeenCalledTimes(1);
    round.actions.slice(0, -1).forEach(step);
    const { from, to } = round.actions.at(-1);
    act(() => card(to).props.onClick());
    const last = card(from).props.onClick;
    await act(async () => {
      last();
      last();
    });
    expect(props.replay.send).toHaveBeenCalledTimes(1);
    expect(props.replay.complete.mock.calls).toEqual([[81, true]]);
    expect(props.onSettled).toHaveBeenCalledTimes(1);
  } finally {
    close();
  }
});

async function sessionPage(host, userId = 7) {
  const i18n = i18next.createInstance();
  await i18n.init({ lng: 'en', resources: { en }, keySeparator: false });
  const post = mock(async () => ({
    data: { success: true, data: receiptFor(golden[1]) },
  }));
  const onSettled = mock(() => {});
  let page, view;
  function Page() {
    page = useAcesUpSessions(userId, post, onSettled, host);
    return null;
  }
  act(() => {
    view = create(
      <I18nextProvider i18n={i18n}>
        <Page />
      </I18nextProvider>,
    );
  });
  return {
    get current() {
      return page;
    },
    post,
    onSettled,
    close: () => act(() => view.unmount()),
  };
}

function tab() {
  const data = new Map();
  const host = new EventTarget();
  host.localStorage = {
    get length() {
      return data.size;
    },
    key: (index) => [...data.keys()][index],
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
  host.change = (key, value) => {
    if (value === null) data.delete(key);
    else data.set(key, JSON.stringify(value));
    act(() => {
      host.dispatchEvent(
        Object.assign(new Event('storage'), {
          key,
          newValue: host.localStorage.getItem(key),
        }),
      );
    });
  };
  return host;
}

test('a newer tab owns the draft, stale writes and cleanup cannot clobber it', async () => {
  const host = tab();
  const key = 'acesup:v1:7';
  const page = await sessionPage(host);
  const first = { session_id: 81, difficulty: 2, actions: [] };
  const next = {
    ...first,
    session_id: 82,
    actions: golden[1].actions.slice(0, 3),
  };
  try {
    act(() => page.current.saveDraft(first, true));
    host.change('acesup:v1:8', next);
    expect(page.current.draft).toEqual(first);
    const old = page.current;
    host.change(key, next);
    expect(page.current.generation).not.toBe(old.generation);
    expect(page.current.draft).toEqual(next);
    act(() => {
      old.saveDraft(first, true);
      old.clearDraft(first.session_id);
    });
    expect(page.current.draft).toEqual(next);
    expect(JSON.parse(host.localStorage.getItem(key))).toEqual(next);
    host.change(key, null);
    expect(page.current.draft).toBeNull();
    host.change(key, { ...next, difficulty: 100 });
    expect(page.current.draft).toBeNull();
  } finally {
    page.close();
  }
});

test('unavailable storage retains the playable draft and still permits settlement', async () => {
  const host = tab();
  Object.defineProperty(host, 'localStorage', {
    get() {
      throw new Error('denied');
    },
  });
  const page = await sessionPage(host);
  const payload = { session_id: 81, actions: golden[1].actions };
  try {
    expect(page.current.storageWarning).toBe(true);
    act(() => {
      page.current.replay.beginSession(81);
      page.current.saveDraft({ ...payload, difficulty: 2, actions: [] }, true);
    });
    expect(page.current.draft.session_id).toBe(81);
    await act(async () => {
      const response = await submitClear(page.current.replay, payload, 2);
      expect(response.data).toEqual(receiptFor(golden[1]));
    });
  } finally {
    page.close();
  }
});

test('unconfirmed clears survive reload, retry only once and require a matching receipt', async () => {
  const host = tab();
  const key = 'game-replay:v1:7:acesup:81';
  const payload = { session_id: 81, actions: golden[1].actions };
  const first = await sessionPage(host);
  try {
    first.post.mockResolvedValueOnce({
      data: { success: 'false', data: receiptFor(golden[1]) },
    });
    await act(async () => {
      first.current.replay.beginSession(81);
      const response = await submitClear(first.current.replay, payload, 2);
      expect(response.network).toBe(true);
    });
    expect(JSON.parse(host.localStorage.getItem(key)).payload).toEqual(payload);
  } finally {
    first.close();
  }
  const page = await sessionPage(host);
  const peer = await sessionPage(host, 8);
  try {
    expect(peer.current.replay.pending).toHaveLength(0);
    const { retry, pending } = page.current.replay;
    expect(pending).toHaveLength(1);
    page.post.mockResolvedValueOnce({
      data: { success: true, data: receiptFor(golden[0]) },
    });
    await act(async () => {
      await Promise.all([retry(pending[0]), retry(pending[0])]);
    });
    expect(page.post).toHaveBeenCalledTimes(1);
    expect(page.onSettled).not.toHaveBeenCalled();
    expect(page.current.replay.pending).toHaveLength(1);
    expect(host.localStorage.getItem(key)).not.toBeNull();
    await act(async () => {
      await page.current.replay.retry(pending[0]);
    });
    expect(page.post.mock.calls).toEqual([[payload], [payload]]);
    expect(page.onSettled.mock.calls).toEqual([[receiptFor(golden[1])]]);
    expect(host.localStorage.getItem(key)).toBeNull();
    expect(page.current.replay.pending).toHaveLength(0);
  } finally {
    peer.close();
    page.close();
  }
});

test('temporary transport errors preserve the clear until an explicit rejection', async () => {
  const host = tab();
  const page = await sessionPage(host);
  const key = 'game-replay:v1:7:acesup:81';
  const payload = { session_id: 81, actions: golden[1].actions };
  try {
    page.current.replay.beginSession(81);
    for (const status of [401, 429, 503]) {
      page.post.mockRejectedValueOnce({
        response: { status, data: { message: 'retry' } },
      });
      await act(async () => {
        const result = await submitClear(page.current.replay, payload, 2);
        expect(result.network).toBe(true);
      });
      expect(JSON.parse(host.localStorage.getItem(key)).payload).toEqual(
        payload,
      );
    }
    page.post.mockResolvedValueOnce({
      data: { success: false, message: 'expired' },
    });
    await act(async () => {
      const result = await submitClear(page.current.replay, payload, 2);
      expect(result).toEqual({ error: 'expired' });
    });
    expect(host.localStorage.getItem(key)).toBeNull();
    expect(page.onSettled).not.toHaveBeenCalled();
  } finally {
    page.close();
  }
});

test('a clear saved or confirmed in a second tab updates the pending queue', async () => {
  const host = tab();
  const page = await sessionPage(host);
  const key = 'game-replay:v1:7:acesup:81';
  const payload = { session_id: 81, actions: golden[1].actions };
  const other = await sessionPage(host);
  try {
    const old = page.current;
    old.replay.beginSession(81);
    other.current.replay.beginSession(81);
    other.post.mockResolvedValueOnce({ data: { success: true, data: null } });
    await act(async () => {
      await submitClear(other.current.replay, payload, 2);
    });
    host.change(key, JSON.parse(host.localStorage.getItem(key)));
    expect(page.current.replay.pending.map((r) => r.payload)).toEqual([
      payload,
    ]);
    await act(async () => {
      await submitClear(old.replay, payload, 2);
    });
    expect(page.post).not.toHaveBeenCalled();
    host.change(key, null);
    expect(page.current.replay.pending).toEqual([]);
    expect(page.current.replay.hasPending()).toBe(false);
  } finally {
    other.close();
    page.close();
  }
});
