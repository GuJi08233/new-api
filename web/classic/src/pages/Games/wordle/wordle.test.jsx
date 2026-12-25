import React from 'react';
import { create, act } from 'react-test-renderer';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  mock,
  test,
} from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import {
  GAME_ORDER,
  GAME_SECTIONS,
  getGameLevelNames,
  getGameMetaMap,
} from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';

const i18n = i18next.createInstance();
const get = mock();
const post = mock();
const patch = mock();
const feedback = mock();
const clipboard = mock();
const base = {
  session_id: 42,
  version: 0,
  difficulty: 3,
  status: 'playing',
  guesses: [],
  keyboard: {},
};
const first = {
  ...base,
  version: 1,
  guesses: [{ word: 'alley', feedback: [2, 1, 0, 1, 0] }],
  keyboard: { a: 2, l: 1, e: 1, y: 0 },
};
const finish = {
  ...first,
  status: 'won',
  version: 2,
  answer: 'apple',
  guesses: [...first.guesses, { word: 'apple', feedback: [2, 2, 2, 2, 2] }],
  result: {
    balance: 7,
    best_score: 3,
    progress: { earned_today: 1 },
    reward: 1,
    score: 3,
  },
};
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const previousClipboard = Object.getOwnPropertyDescriptor(
  navigator,
  'clipboard',
);
let Wordle, shareText, tree;

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en }, fallbackLng: false });
  mock.module('@douyinfe/semi-ui', () => ({
    Button: ({ onClick, children, disabled }) => (
      <button disabled={disabled} onClick={onClick}>
        {children}
      </button>
    ),
  }));
  mock.module('../common/GameLayout', () => ({
    default: ({ children, loading }) => (loading ? null : children),
  }));
  mock.module('../common/api', () => ({
    gameGet: get,
    gamePost: post,
    withTurnstile: (url, token) => url + '?turnstile=' + token,
  }));
  mock.module('../common/useGameInfo', () => ({
    useGameInfo: () => ({ info: { symbol: '★' }, patch, loading: false }),
  }));
  mock.module('../common/usePlayTurnstile', () => ({
    PlayTurnstile: () => null,
    usePlayTurnstile: () => ({ ready: true, take: () => 'test' }),
  }));
  mock.module('../common/skill', () => ({
    SkillSide: () => null,
    skillResultMessage,
    playSkillFeedback: feedback,
  }));
  ({ default: Wordle, shareText } = await import('./index.jsx'));
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: clipboard },
  });
});
beforeEach(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: new EventTarget(),
  });
  get.mockReset();
  post.mockReset();
  patch.mockClear();
  clipboard.mockReset();
  feedback.mockClear();
});
afterEach(() => {
  if (tree) act(() => tree.unmount());
  tree = null;
  if (previousWindow)
    Object.defineProperty(globalThis, 'window', previousWindow);
  else delete globalThis.window;
});
afterAll(() => {
  if (previousClipboard)
    Object.defineProperty(navigator, 'clipboard', previousClipboard);
  else delete navigator.clipboard;
  mock.restore();
});

async function mount(session) {
  get.mockResolvedValueOnce({ data: { session } });
  await act(async () => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <Wordle />
      </I18nextProvider>,
    );
  });
}
function findButton(text) {
  return tree.root
    .findAllByType('button')
    .find((node) => node.children.includes(text));
}
function key(name) {
  return tree.root
    .findAllByType('button')
    .find((node) => node.props['aria-label']?.split(' · ')[0] === name);
}
function type(letter, options = {}) {
  const event = Object.assign(new Event('keydown', { cancelable: true }), {
    key: letter,
    ...options,
  });
  act(() => {
    window.dispatchEvent(event);
  });
  return event.defaultPrevented;
}
function cells() {
  return tree.root.findAllByProps({ role: 'gridcell' });
}

test('puzzles registration connects the localized levels, page and custom icon', async () => {
  const { GAME_ICONS, GAME_PAGES } = await import('../registry');
  expect(GAME_ORDER.filter((name) => name === 'wordle')).toHaveLength(1);
  expect(
    GAME_SECTIONS.filter((s) => s.games.includes('wordle')).map((s) => s.key),
  ).toEqual(['puzzles']);
  expect(GAME_PAGES.wordle).toBeDefined();
  expect(GAME_ICONS.wordle.displayName).toBe('WordleIcon');
  expect(getGameMetaMap(i18n.t).wordle.name).toBe(
    en.translation['games.wordle.title'],
  );
  expect(getGameLevelNames(i18n.t).wordle).toEqual([
    'Classic',
    'Advanced',
    'Hard',
  ]);
});

test('start sends the chosen difficulty and verification, then renders 30 cells and the full keyboard', async () => {
  await mount(null);
  act(() => findButton('Hard').props.onClick());
  post.mockResolvedValueOnce({ data: base });
  await act(async () => {
    findButton('Start guessing').props.onClick();
  });
  expect(post).toHaveBeenCalledWith(
    '/api/game/wordle/start?turnstile=test',
    { difficulty: 3 },
    expect.any(Function),
  );
  expect(cells()).toHaveLength(30);
  expect(tree.root.findAllByProps({ role: 'row' })).toHaveLength(6);
  expect(
    tree.root.findAllByType('button').map((node) => node.props['aria-label']),
  ).toEqual([...'QWERTYUIOPASDFGHJKL', 'Enter', ...'ZXCVBNM', 'Backspace']);
  act(() => key('A').props.onClick());
  expect(cells()[0].props['aria-label']).toBe('A');
  act(() => key('Backspace').props.onClick());
  act(() => key('Enter').props.onClick());
  expect(tree.root.findByProps({ role: 'alert' }).children).toEqual([
    'Enter five letters first.',
  ]);
  expect(post).toHaveBeenCalledTimes(1);
});

test('restored colors distinguish absent from unused and only the submitted row flips', async () => {
  await mount(first);
  expect(
    cells().filter((cell) => cell.props.className.includes('is-flipping')),
  ).toHaveLength(0);
  for (const [letter, mark] of [
    ['A', 'correct'],
    ['L', 'present'],
    ['Y', 'absent'],
  ]) {
    expect(key(letter).props.className).toContain('is-' + mark);
  }
  expect(key('P').props.className).not.toContain('is-absent');
  for (const letter of 'ApPlEX') type(letter);
  post.mockResolvedValueOnce({ data: finish });
  await act(async () => {
    key('Enter').props.onClick();
  });
  expect(post).toHaveBeenCalledWith(
    '/api/game/wordle/guess',
    { session_id: 42, version: 1, word: 'apple' },
    expect.any(Function),
  );
  expect(
    cells().filter((cell) => cell.props.className.includes('is-flipping')),
  ).toEqual(cells().slice(5, 10));
  expect(patch).toHaveBeenCalledWith({
    balance: 7,
    best_score: 3,
    progress: { earned_today: 1 },
  });
  expect(feedback).toHaveBeenCalledWith(finish.result, true);
  expect(type('x')).toBe(false);
  await act(async () => {
    await findButton('Copy results').props.onClick();
  });
  expect(clipboard).toHaveBeenCalledWith(
    'Word Master · Wordle 2/6\n\n🟩🟨⬛🟨⬛\n🟩🟩🟩🟩🟩',
  );
  expect(findButton('Results copied')).toBeDefined();
});

test('physical keyboard leaves shortcuts, composition and open drawers alone', async () => {
  await mount(base);
  for (const opts of [
    { metaKey: true },
    { ctrlKey: true },
    { altKey: true },
    { isComposing: true },
  ]) {
    expect(type('q', opts)).toBe(false);
  }
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        querySelector: (selector) => selector.includes('.game-drawer-panel'),
      },
    });
    expect(type('w')).toBe(false);
    expect(type('Enter')).toBe(false);
  } finally {
    if (old) Object.defineProperty(globalThis, 'document', old);
    else delete globalThis.document;
  }
  expect(cells()[0].props['aria-label']).toBe('');
  expect(type('e')).toBe(true);
  expect(type('Backspace')).toBe(true);
  expect(cells()[0].props['aria-label']).toBe('');
  expect(post).not.toHaveBeenCalled();
});

test('hard mode errors preserve the editable word and do not fetch a new board', async () => {
  await mount(first);
  for (const letter of 'actor') type(letter);
  post.mockResolvedValueOnce({
    error: 'fallback',
    code: 'games.wordle.lettersRequired',
  });
  await act(async () => {
    type('Enter');
  });
  expect(tree.root.findByProps({ role: 'alert' }).children).toEqual([
    en.translation['games.wordle.lettersRequired'],
  ]);
  expect(
    cells()
      .slice(5, 10)
      .map((cell) => cell.props['aria-label'])
      .join(''),
  ).toBe('ACTOR');
  expect(get).toHaveBeenCalledTimes(1);
  type('Backspace');
  expect(tree.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
});

test('a lost response restores the settled board by ID and clipboard refusal leaves a selectable grid', async () => {
  await mount(first);
  post.mockResolvedValueOnce({ network: true, error: 'offline' });
  get.mockResolvedValueOnce({ data: { session: finish } });
  for (const letter of 'apple') type(letter);
  await act(async () => {
    type('Enter');
  });
  expect(get).toHaveBeenLastCalledWith(
    '/api/game/wordle/state?session_id=42',
    expect.any(Function),
  );
  clipboard.mockRejectedValueOnce(new Error('denied'));
  await act(async () => {
    await findButton('Copy results').props.onClick();
  });
  expect(tree.root.findByType('textarea').props.value).toBe(
    shareText(finish, en.translation['games.wordle.title']),
  );
  expect(
    shareText(
      { ...finish, status: 'lost', guesses: Array(6).fill(first.guesses[0]) },
      'Game',
    ),
  ).toBe('Game X/6\n' + '\n🟩🟨⬛🟨⬛'.repeat(6));
});
