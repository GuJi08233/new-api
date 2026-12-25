import React from 'react';
import { create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, test } from 'bun:test';
import BeastBondsPanel from './BeastBondsPanel';

const i18n = i18next.createInstance();
await i18n.init({
  lng: 'en',
  fallbackLng: 'en',
  resources: { en: { translation: {} } },
  interpolation: { escapeValue: false },
});

const kinds = Object.fromEntries(
  [
    ['baihu', 'White Tiger'],
    ['lu', 'Azure Deer'],
    ['gui', 'Dark Turtle'],
    ['que', 'Vermilion Bird'],
    ['yuan', 'Stone Ape'],
    ['hu', 'Nine-Tailed Fox'],
  ].map((kind, element) => [kind[0], { name: kind[1], element }]),
);

const stages = ['Young', 'Mature', 'Sacred'];
const hero = {
  beast_dex: { baihu: 3, lu: 2, gui: 2, que: 1, yuan: 1, hu: 3 },
  beasts: [
    { id: 1, kind: 'baihu' },
    { id: 2, kind: 'lu' },
    { id: 3, kind: 'gui' },
    { id: 4, kind: 'que' },
    { id: 5, kind: 'yuan' },
    { id: 6, kind: 'hu' },
  ],
  beast_bonds: {
    owned_count: 6,
    current_owned_count: 6,
    total_count: 6,
    summary: { cultivate_pct: 10, travel_pct: 6, feed_exp_pct: 10 },
    bonds: [
      {
        id: 'element_trio', unlocked: true, progress: 3, target: 3,
        required_kinds: ['baihu', 'lu', 'gui'], bonus: { cultivate_pct: 2 },
      },
      {
        id: 'element_full', unlocked: true, progress: 5, target: 5,
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan'], bonus: { cultivate_pct: 5 },
      },
      {
        id: 'fox_aura', unlocked: true, progress: 1, target: 1,
        required_kinds: ['hu'], bonus: { travel_pct: 2 },
      },
      {
        id: 'sacred_chorus', unlocked: true, progress: 2, target: 2,
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'], bonus: { travel_pct: 4 },
      },
      {
        id: 'awakened_echo', unlocked: true, progress: 1, target: 1,
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'], bonus: { cultivate_pct: 3 },
      },
      {
        id: 'heart_companions', unlocked: false, progress: 2, target: 3,
        required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'], bonus: { feed_exp_pct: 10 },
      },
    ],
  },
};

const textOf = (node) =>
  (node.children || [])
    .map((child) => (typeof child === 'string' ? child : textOf(child)))
    .join('');

test('renders the compact summary and six bond scrolls without Semi UI', () => {
  const rendered = create(
    <I18nextProvider i18n={i18n}>
      <BeastBondsPanel hero={hero} info={{}} kinds={kinds} stages={stages} />
    </I18nextProvider>,
  );
  const panel = rendered.root.findByProps({ 'data-testid': 'beast-dex-panel' });
  expect(textOf(panel)).toContain('图鉴 6 / 6 · 羁绊 5 / 6');
  expect(textOf(panel)).toContain('闭关修为 +10%');
  expect(
    rendered.root.findAll((node) =>
      String(node.props?.['data-testid'] || '').startsWith('beast-bond-'),
    ),
  ).toHaveLength(6);
  expect(
    rendered.root.findByProps({ 'data-testid': 'beast-bond-element_full' }).props.className,
  ).toContain('is-unlocked');
  expect(
    rendered.root.findByProps({ 'data-testid': 'beast-bond-heart_companions' }).props.className,
  ).toContain('is-locked');
});
