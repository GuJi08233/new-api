import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import DaoCardModal, { buildDaoCardText } from './DaoCardModal';

const i18n = i18next.createInstance();
await i18n.init({
  lng: 'en',
  fallbackLng: 'en',
  resources: { en },
  interpolation: { escapeValue: false },
});

const card = {
  realm: 4,
  layer: 9,
  class: 'mage',
  title: 'star_walker',
  seals: 6,
  gear_score: 888,
  active_set: 2,
  beast_kind: 'hu',
  beast_stage: 2,
  beast_awaken: 3,
  beast_resonance: true,
  tower_best: 35,
  tower_week: 12,
  codex_done: 50,
  codex_total: 50,
  spirit_tree_level: 10,
  wins: 42,
  sect_name: 'taixu',
  alliance_name: 'Star River',
};

const wrap = (node) => <I18nextProvider i18n={i18n}>{node}</I18nextProvider>;
const content = (renderer) => JSON.stringify(renderer.toJSON());

const originalNavigator = Object.getOwnPropertyDescriptor(
  globalThis,
  'navigator',
);

afterEach(() => {
  if (originalNavigator) {
    Object.defineProperty(globalThis, 'navigator', originalNavigator);
  } else {
    delete globalThis.navigator;
  }
});

describe('DaoCardModal', () => {
  test('renders all six seals and the long-term identity fields', () => {
    const renderer = create(
      wrap(<DaoCardModal open card={card} onClose={() => {}} />),
    );
    expect(
      renderer.root.findAll((node) =>
        node.props['data-testid']?.startsWith('dao-card-seal-'),
      ),
    ).toHaveLength(6);
    expect(
      renderer.root.findAllByProps({
        className: 'wd-dao-card-seal-slot is-lit',
      }),
    ).toHaveLength(6);
    expect(content(renderer)).toContain('Dao Card');
    expect(content(renderer)).toContain('Beyond-Realm Walker');
    expect(content(renderer)).toContain('888');
  });

  test('copies structured Dao Card text through the clipboard', async () => {
    const writeText = mock(async () => {});
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { clipboard: { writeText } },
    });
    const renderer = create(
      wrap(<DaoCardModal open target='self' card={card} onClose={() => {}} />),
    );
    await act(async () => {
      await renderer.root
        .findByProps({ 'data-testid': 'dao-card-copy' })
        .props.onClick();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    const copied = writeText.mock.calls[0][0];
    expect(copied).toContain(
      '[Dao Card]\nRealm: Spirit Transformation · Layer 9',
    );
    expect(copied).toContain('Title: Beyond-Realm Walker');
    expect(copied).toContain('Tribulation seals: 6/6');
    expect(copied).toContain('Beast: Nine-Tailed Fox · Sacred · Awakening 3');
    expect(copied).toContain('Codex: 50/50');
    expect(copied).toContain('Great Void Temple · Star River');
    expect(copied).not.toMatch(/\{\{|wendao\.|\p{Script=Han}/u);
    expect(content(renderer)).toContain('Dao Card copied');
  });

  test('keeps the same text selected for manual copy when clipboard access is denied', async () => {
    const select = mock(() => {});
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        clipboard: {
          writeText: async () => {
            throw new Error('denied');
          },
        },
      },
    });
    const renderer = create(
      wrap(<DaoCardModal open card={card} onClose={() => {}} />),
      {
        createNodeMock: ({ type }) =>
          type === 'textarea' ? { focus: () => {}, select } : null,
      },
    );
    await act(async () => {
      await renderer.root
        .findByProps({ 'data-testid': 'dao-card-copy' })
        .props.onClick();
    });
    expect(select).toHaveBeenCalledTimes(1);
    expect(content(renderer)).toContain('Select the text above');
    const textarea = renderer.root.findByProps({
      className: 'wd-dao-card-copy-text is-manual',
    });
    expect(textarea.props.value).toBe(buildDaoCardText(card, i18n.t));
  });

  test('shares only public progress and omits stages when no beast is deployed', () => {
    const text = buildDaoCardText(
      {
        ...card,
        beast_kind: '',
        email: 'secret@example.com',
        password: 'secret',
        ip: '203.0.113.1',
        api_key: 'secret',
        game_coins: 987654,
        alliance_contribution: 123456,
        seed: 'secret',
      },
      i18n.t,
    );
    expect(text).toContain('None deployed');
    expect(text).toContain('Journey wins: 42');
    expect(text).not.toMatch(
      /secret|203\.0\.113|987654|123456|Awakening|Sacred/,
    );
  });
});
