import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../i18n/locales/en.json';
import ja from '../../../i18n/locales/ja.json';
import DaoRiddleCard from './DaoRiddleCard';

const i18n = i18next.createInstance();
const today = { day: '2026-12-25', key: 'q02', streak: 2, answered: false };
const reveal = {
  ...today,
  answered: true,
  choice: 0,
  correct_choice: 0,
  streak: 3,
  gain: { stone: 45, qi: 1 },
  explanation: { en: 'A note from the server', ja: '長老から届いた言葉' },
};
let tree;

beforeAll(async () => {
  await i18n.init({
    lng: 'en',
    resources: { en, ja },
    initImmediate: false,
  });
});

afterEach(async () => {
  act(() => tree?.unmount());
  tree = null;
  await i18n.changeLanguage('en');
});

function render(
  riddle,
  busy = false,
  now = Date.parse('2026-12-25T23:59:59Z') / 1000,
) {
  const submit = mock(() => {});
  act(() => {
    tree = create(
      <I18nextProvider i18n={i18n}>
        <DaoRiddleCard
          sect={{ dao_riddle: riddle }}
          now={now}
          busy={busy}
          act={submit}
        />
      </I18nextProvider>,
    );
  });
  return submit;
}

describe('DaoRiddleCard', () => {
  test('offers three localized choices and submits an explicit zero with the displayed UTC day', () => {
    const submit = render(today);
    const buttons = tree.root.findAllByType('button');
    expect(buttons).toHaveLength(3);
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(en.translation['wendao.riddle.q02.question']);
    expect(text).toContain('Scholar’s streak 2');
    expect(text).not.toContain(en.translation['wendao.riddle.q02.explanation']);
    expect(tree.root.findAllByProps({ role: 'status' })).toHaveLength(0);
    buttons.forEach((button, index) => {
      expect(button.props.disabled).toBe(false);
      expect(button.props.className).toBe('');
      expect(text).toContain(
        en.translation[`wendao.riddle.q02.choice${index}`],
      );
    });
    act(() => buttons[0].props.onClick());
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith('dao_riddle', {
      choice: 0,
      expected_day: today.day,
    });
  });

  test('busy state blocks all choices and never reveals provisional feedback', () => {
    const submit = render({ ...reveal, answered: false }, true);
    for (const button of tree.root.findAllByType('button')) {
      expect(button.props.disabled).toBe(true);
      expect(button.props.className).toBe('');
      act(() => button.props.onClick());
    }
    expect(submit).not.toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).not.toContain(reveal.explanation.en);
  });

  test('a miss marks both choices, retains the consolation gift and locks the answer', () => {
    const submit = render({
      ...reveal,
      choice: 2,
      streak: 0,
      gain: { stone: 8 },
    });
    const buttons = tree.root.findAllByType('button');
    expect(buttons.map((button) => button.props.className)).toEqual([
      'is-correct',
      '',
      'is-wrong',
    ]);
    for (const button of buttons) {
      expect(button.props.disabled).toBe(true);
      act(() => button.props.onClick());
    }
    expect(submit).not.toHaveBeenCalled();
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(en.translation['wendao.riddle.wrong']);
    expect(text).toContain('Spirit Stones +8');
    expect(text).not.toContain('Qi Gathering Pill');
    expect(text).toContain(reveal.explanation.en);
  });

  test('uses the returned note and switches language without another answer', async () => {
    render(reveal);
    expect(tree.root.findAllByType('button')[0].props.className).toBe(
      'is-correct',
    );
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(en.translation['wendao.riddle.third']);
    expect(text).toContain('Spirit Stones +45');
    expect(text).toContain('Qi Gathering Pill +1');
    expect(text).toContain(reveal.explanation.en);
    await act(async () => {
      await i18n.changeLanguage('ja');
    });
    const translated = JSON.stringify(tree.toJSON());
    expect(translated).toContain(ja.translation['wendao.riddle.third']);
    expect(translated).toContain(reveal.explanation.ja);
    expect(translated).not.toContain(reveal.explanation.en);
  });

  test('the seventh seal reflects actual delivery when the pill inventory is full', () => {
    render({ ...reveal, streak: 7, gain: { stone: 65 } });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(en.translation['wendao.riddle.seventh']);
    expect(text).toContain(en.translation['wendao.riddle.full']);
    expect(text).not.toContain('Qi Gathering Pill +1');
  });

  test('drops yesterday’s answer at midnight UTC even before the next sync', () => {
    render(reveal, false, Date.parse('2026-12-26T00:00:00Z') / 1000);
    expect(tree.toJSON()).toBeNull();
  });

  test('old snapshots without a riddle render no controls', () => {
    render(undefined);
    expect(tree.toJSON()).toBeNull();
  });
});
