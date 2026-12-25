import React from 'react';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import en from '../../../../i18n/locales/en.json';
import SpiritTreeDewCard from './SpiritTreeDewCard';

const i18n = i18next.createInstance();

beforeAll(() => {
  i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en },
    initImmediate: false,
  });
});

const baseDew = {
  day: '2026-12-25',
  claimed_today: false,
  streak: 2,
  total_days: 7,
  cycle_count: 0,
  progress: 2,
  progress_max: 5,
};

const renderCard = (dew, act = mock(() => Promise.resolve(null))) => {
  const renderer = create(
    <I18nextProvider i18n={i18n}>
      <SpiritTreeDewCard dew={dew} busy={false} act={act} />
    </I18nextProvider>,
  );
  return { renderer, act };
};

describe('SpiritTreeDewCard', () => {
  test('renders five progress beads and sends the expected UTC day', async () => {
    const actFn = mock(() =>
      Promise.resolve({
        events: [
          {
            k: 'tree_dew',
            dew: {
              fortune: 'root_awakes',
              resources: { stone: 12, herb: 6 },
              nourishment: 1,
            },
          },
        ],
      }),
    );
    const { renderer } = renderCard(baseDew, actFn);
    expect(
      renderer.root.findAll((node) =>
        String(node.props.className || '')
          .split(/\s+/)
          .includes('wd-tree-dew-bead'),
      ),
    ).toHaveLength(5);
    const button = renderer.root.findByProps({
      className: 'wd-tree-dew-claim',
    });
    await act(async () => button.props.onClick());
    expect(actFn).toHaveBeenCalledWith('tree_dew', {
      expected_day: '2026-12-25',
    });
    expect(renderer.root.findByProps({ role: 'status' })).toBeTruthy();
  });

  test('disables claiming after the daily dew is gathered', () => {
    const { renderer } = renderCard({ ...baseDew, claimed_today: true });
    expect(
      renderer.root.findByProps({ className: 'wd-tree-dew-claim' }).props
        .disabled,
    ).toBe(true);
  });

  test('shows the five-day bounty badge', () => {
    const { renderer } = renderCard({
      ...baseDew,
      claimed_today: true,
      progress: 5,
      cycle_count: 1,
      fortune: 'jade_leaves',
      last_reward: {
        grand: true,
        cycle: 1,
        fortune: 'jade_leaves',
        resources: { stone: 24, herb: 12 },
        nourishment: 2,
        exp: 120,
      },
    });
    expect(
      renderer.root.findByProps({ className: 'wd-tree-dew-badge' }),
    ).toBeTruthy();
  });
});
