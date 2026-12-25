import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import { WendaoContext } from './context';

const i18n = i18next.createInstance();
await i18n.init({
  lng: 'en',
  resources: { en },
  interpolation: { escapeValue: false },
});

let CodexHubModal;
beforeAll(async () => {
  ({ default: CodexHubModal } = await import('./CodexHubModal'));
});

const dimensions = [
  'travel_atlas',
  'gazette',
  'affix_codex',
  'beast_bonds',
  'meridian',
  'dao_titles',
  'garden_almanac',
  'manuals',
].map((key, index) => ({
  key,
  collected: index,
  total: 8,
  percent: index * 12,
  target: { part: 'journey', tab: 'gear' },
}));

const hub = {
  dimensions,
  collected: 20,
  total: 64,
  percent: 31,
  rank: 1,
  next_hints: dimensions.slice(0, 3).map((item) => ({ ...item })),
};

const wrap = (node, value = {}) => (
  <I18nextProvider i18n={i18n}>
    <WendaoContext.Provider value={value}>{node}</WendaoContext.Provider>
  </I18nextProvider>
);

describe('CodexHubModal', () => {
  test('renders the derived ring, rank seal, eight dimensions and hints', () => {
    const renderer = create(
      wrap(<CodexHubModal open hub={hub} onClose={() => {}} />),
    );
    expect(
      renderer.root.findByProps({ 'data-testid': 'codex-hub-modal' }),
    ).toBeTruthy();
    expect(renderer.root.findByProps({ role: 'img' }).type).toBe('svg');
    expect(
      renderer.root.findAll(
        (node) =>
          typeof node.props.className === 'string' &&
          node.props.className.split(/\s+/).includes('wd-codex-hub-card'),
      ),
    ).toHaveLength(8);
    expect(
      renderer.root.findAll(
        (node) => node.props.className === 'wd-codex-hub-hint',
      ),
    ).toHaveLength(3);
    expect(JSON.stringify(renderer.toJSON())).toContain('Broad Learning');
  });

  test('closes and navigates when a dimension is tapped', async () => {
    const close = mock();
    const go = mock();
    const renderer = create(
      wrap(<CodexHubModal open hub={hub} onClose={close} />, { go }),
    );
    await act(async () => {
      renderer.root
        .findByProps({ 'data-testid': 'codex-hub-dimension-gazette' })
        .props.onClick();
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith({ part: 'journey', tab: 'gear' });
  });

  test('does not mount anything while closed', () => {
    const renderer = create(
      wrap(<CodexHubModal open={false} hub={hub} onClose={() => {}} />),
    );
    expect(renderer.toJSON()).toBeNull();
  });
});
