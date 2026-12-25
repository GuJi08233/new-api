import React from 'react';
import { afterEach, beforeAll, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import zhCN from '../../../../i18n/locales/zh-CN.json';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext, WendaoContext } from '../context';
import SparBountyCard from './SparBountyCard';

const i18n = createInstance();
const today = {
  day: '2024-01-01',
  friend_id: 'sword_friend',
  portrait: 'sword',
  style: 'sword',
  omens: ['ember', 'jade', 'star'],
  claimed: false,
  wins: 2,
};
const solved = {
  ...today,
  claimed: true,
  result: {
    day: today.day,
    moves: [0, 1, 2],
    friend_moves: [2, 0, 1],
    wins: 3,
    outcome: 'grand',
    exp: 120,
    reward: { stone: 80, herb: 30 },
    rounds: [
      { player_move: 0, friend_move: 2, result: 'win' },
      { player_move: 1, friend_move: 0, result: 'win' },
      { player_move: 2, friend_move: 1, result: 'win' },
    ],
  },
};
let tree;
const post = mock(async () => ({ data: { success: true, data: {} } }));
let gamePostOnce;
let DoufaPractice;

beforeAll(async () => {
  // common/api 的 ../../../helpers 在当前测试目录要再向上一级。
  mock.module('../../../../helpers', () => ({
    API: { get: mock(), post },
    showError: mock(),
  }));
  ({ gamePostOnce } = await import('../../common/api'));
  ({ default: DoufaPractice } = await import('./index'));
  await i18n.init({
    lng: 'zh-CN',
    keySeparator: false,
    resources: { 'zh-CN': zhCN, en },
  });
});

afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('zh-CN');
});

function render(element, now = 1704153599) {
  const page = (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={{ now }}>{element}</WendaoContext.Provider>
    </I18nextProvider>
  );
  act(() => {
    if (tree) tree.update(page);
    else tree = create(page);
  });
}

const buttons = () => tree.root.findAllByType('button');

test('sealed omens expose three round pickers and submit exactly the selected moves', async () => {
  const send = mock(async () => null);
  render(<SparBountyCard view={{ ...solved, claimed: false }} act={send} />);
  expect(tree.root.findAllByProps({ role: 'status' })).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).not.toContain('三招全胜');
  expect(buttons()[9].props.disabled).toBe(true);
  await buttons()[9].props.onClick();
  expect(send).not.toHaveBeenCalled();
  expect(buttons()).toHaveLength(10);
  expect(JSON.stringify(tree.toJSON())).not.toContain('friend_moves');
  await act(async () => {
    await buttons()[0].props.onClick();
    await buttons()[4].props.onClick();
    await buttons()[8].props.onClick();
  });
  expect(buttons()[9].props.disabled).toBe(false);
  await act(async () => buttons()[9].props.onClick());
  expect(send).toHaveBeenCalledWith('spar_bounty', {
    moves: [0, 1, 2],
    expected_day: today.day,
  });
});

test('settled result reveals the replay and locks the controls', async () => {
  const send = mock();
  render(<SparBountyCard view={solved} act={send} />);
  expect(JSON.stringify(tree.toJSON())).toContain('三招全胜');
  expect(JSON.stringify(tree.toJSON())).toContain('强攻');
  expect(buttons()).toHaveLength(0);
  expect(
    tree.root.findAllByProps({ className: 'df-spar-replay-row' }),
  ).toHaveLength(3);
  await act(async () => {
    await i18n.changeLanguage('en');
  });
  const text = JSON.stringify(tree.toJSON());
  expect(text).toContain('Grand victory');
  expect(text).toContain('Cultivation +120');
  expect(text).not.toMatch(/\p{Script=Han}|wendao\.sparBounty/u);
});

test('incomplete, mismatched or stale reports never reveal a result', () => {
  for (const view of [
    { ...today, omens: ['ember', null, 'star'] },
    { ...today, omens: ['ember', 'jade', 2] },
    { ...today, claimed: 'false' },
    { ...today, claimed: true },
    { ...solved, result: { ...solved.result, day: '2023-12-31' } },
    { ...solved, result: { ...solved.result, rounds: [null, null, null] } },
    { ...solved, result: { ...solved.result, moves: [null, 1, 2] } },
    { ...solved, result: { ...solved.result, friend_moves: [2, 1, 0] } },
  ]) {
    render(<SparBountyCard view={view} act={mock()} />);
    expect(tree.toJSON()).toBeNull();
  }
});

test('the practice panel submits once with a request ID and excludes the creation trial', async () => {
  const hero = { class: 'warrior', spar_bounty: today };
  const send = (action, fields) =>
    gamePostOnce('/api/game/wendao/hero/action', { action, ...fields }, i18n.t);
  render(<DoufaPractice hero={hero} act={send} trialMode />);
  expect(tree.root.findAllByProps({ className: 'df-spar' })).toHaveLength(0);
  render(<DoufaPractice key='pick' hero={hero} act={send} busy />);
  const picks = () =>
    tree.root.findByProps({ className: 'df-spar' }).findAllByType('button');
  expect(picks().every((button) => button.props.disabled)).toBe(true);
  render(<DoufaPractice key='pick' hero={hero} act={send} />);
  act(() => {
    for (const i of [2, 3, 7]) picks()[i].props.onClick();
  });
  await act(async () => {
    const click = picks()[9].props.onClick;
    await Promise.all([click(), click()]);
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post.mock.calls[0][1]).toEqual({
    action: 'spar_bounty',
    moves: [2, 0, 1],
    expected_day: today.day,
    request_id: expect.stringMatching(/.+/),
  });
});

test('UTC midnight discards selections, waits for writes and hides a future report on rollback', () => {
  let now = 1704153599;
  const listeners = new Set();
  const refresh = mock();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const card = (view, busy = false) => (
    <WendaoClockContext.Provider value={clock}>
      <SparBountyCard
        view={view}
        act={mock()}
        busy={busy}
        onRefresh={refresh}
      />
    </WendaoClockContext.Provider>
  );
  render(card(today));
  act(() => {
    for (const i of [0, 4, 8]) buttons()[i].props.onClick();
  });
  expect(buttons()[9].props.disabled).toBe(false);
  render(card(today, true));
  act(() => {
    now += 1;
    listeners.forEach((listener) => listener());
  });
  expect(tree.toJSON()).toBeNull();
  expect(refresh).not.toHaveBeenCalled();
  render(card(solved));
  expect(tree.toJSON()).toBeNull();
  expect(refresh).toHaveBeenCalledTimes(1);
  const day = '2024-01-02';
  render(card({ ...today, day }));
  expect(buttons()[9].props.disabled).toBe(true);
  expect(buttons().some((button) => button.props['aria-pressed'])).toBe(false);
  render(card({ ...solved, day, result: { ...solved.result, day } }));
  expect(tree.toJSON()).not.toBeNull();
  act(() => {
    now -= 1;
    listeners.forEach((listener) => listener());
  });
  expect(tree.toJSON()).toBeNull();
});
