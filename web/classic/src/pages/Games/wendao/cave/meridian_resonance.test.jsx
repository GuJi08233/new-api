import React from 'react';
import { create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, expect, test } from 'bun:test';
import en from '../../../../i18n/locales/en.json';
import MeridianResonancePanel from './MeridianResonancePanel';

const i18n = i18next.createInstance({
  lng: 'en',
  resources: { en },
  interpolation: { escapeValue: false },
});

beforeAll(async () => {
  await i18n.init();
});

const render = (hero) =>
  create(
    <I18nextProvider i18n={i18n}>
      <MeridianResonancePanel hero={hero} />
    </I18nextProvider>,
  );

test('renders a zero-progress chart without requiring Semi UI', () => {
  const tree = render({});
  expect(
    tree.root.findByProps({ 'data-testid': 'meridian-resonance-panel' }),
  ).toBeTruthy();
  expect(
    tree.root.findByProps({ 'data-testid': 'meridian-resonance-chart' }),
  ).toBeTruthy();
  expect(
    tree.root.findAllByProps({ 'data-testid': 'meridian-resonance-master' }),
  ).toHaveLength(0);
  expect(tree.root.findAllByType('article')).toHaveLength(4);
  expect(tree.root.findByProps({ className: 'mrc-muted' }).children).toEqual([
    'No resonance is lit yet',
  ]);
  expect(JSON.stringify(tree.toJSON())).not.toContain(
    'wendao.meridianResonance.',
  );
});

test('old saves count only known meridians and require a whole level on each', () => {
  const tree = render({
    meridian_summary: {
      levels: { ren: 9, du: 0.5, chong: -1, unknown: 3 },
    },
  });
  expect(
    tree.root
      .findByProps({ className: 'mrc-total' })
      .findByType('strong')
      .children.join(''),
  ).toBe('3/24');
  expect(
    tree.root.findAllByProps({ className: 'mrc-card is-locked' }),
  ).toHaveLength(4);
  expect(tree.root.findAllByProps({ className: 'mrc-chip' })).toHaveLength(0);
});

test('uses the server stage and percentages with localized labels', () => {
  const tree = render({
    meridians: { ren: 3, du: 2 },
    meridian_resonance: {
      total_level: 5,
      max_level: 24,
      sets: [
        {
          id: 'rendu',
          state: 'nascent',
          required: ['ren', 'du'],
          progress: 2,
          target: 3,
          bonus: { cultivate_pct: 7 },
          summary: '任督相接',
        },
      ],
      summary: { cultivate_pct: 7 },
    },
  });
  const card = tree.root.findByProps({
    'data-testid': 'meridian-resonance-set-rendu',
  });
  expect(card.findByProps({ className: 'mrc-state' }).children).toEqual([
    'Nascent',
  ]);
  expect(card.findByProps({ className: 'mrc-card-bonus' }).children).toEqual([
    'Cultivation +7%',
  ]);
  expect(tree.root.findByProps({ className: 'mrc-chip' }).children).toEqual([
    'Cultivation +7%',
  ]);
  expect(JSON.stringify(tree.toJSON())).not.toMatch(/\p{Script=Han}/u);
});

test('derives nascent and grand cycle states from meridian levels', () => {
  const hero = {
    meridians: {
      ren: 1,
      du: 1,
      chong: 1,
      dai: 1,
      yangqiao: 1,
      yinqiao: 1,
      yangwei: 1,
      yinwei: 1,
    },
  };
  const nascent = render(hero);
  expect(
    nascent.root.findByProps({
      'data-testid': 'meridian-resonance-set-grand_cycle',
    }).props.className,
  ).toContain('is-nascent');
  expect(
    nascent.root.findAllByProps({ 'data-testid': 'meridian-resonance-master' }),
  ).toHaveLength(0);

  Object.keys(hero.meridians).forEach((key) => {
    hero.meridians[key] = 3;
  });
  const master = render(hero);
  expect(
    master.root.findByProps({ 'data-testid': 'meridian-resonance-master' }),
  ).toBeTruthy();
  expect(
    master.root.findByProps({
      'data-testid': 'meridian-resonance-set-grand_cycle',
    }).props.className,
  ).toContain('is-grand');
  expect(
    master.root
      .findAllByProps({ className: 'mrc-chip' })
      .map((chip) => chip.children.join('')),
  ).toEqual([
    'Cultivation +20%',
    'Travel spirit stones +10%',
    'Beast feeding exp +10%',
    'Spirit basin yield +10%',
  ]);
});
