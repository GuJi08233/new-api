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
import { beforeAll, describe, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '../../../../i18n/locales/en.json';
import { WendaoClockContext } from '../context';
import FolkloreGazetteCard from './FolkloreGazetteCard';

const i18n = i18next.createInstance();

beforeAll(() =>
  i18n.init({ lng: 'en', resources: { en }, initImmediate: false }),
);

const issue = {
  day: '2026-12-25',
  article_id: 'cloud_tea',
  region: 'qingyun',
  read_today: false,
  mask: 0b1010101010101,
  collected: 7,
  total: 14,
  stone: 12,
  exp: 10,
  milestones: [
    {
      tier: 1,
      need: 3,
      claimed: true,
      claimable: false,
      reward: { stone: 30, herb: 12, ore: 6 },
    },
    {
      tier: 2,
      need: 7,
      claimed: false,
      claimable: true,
      reward: { stone: 60, herb: 24, ore: 12 },
    },
    {
      tier: 3,
      need: 14,
      claimed: false,
      claimable: false,
      reward: { stone: 120, herb: 48, ore: 24 },
    },
  ],
};

function card(props) {
  return (
    <I18nextProvider i18n={i18n}>
      <FolkloreGazetteCard gazette={issue} {...props} />
    </I18nextProvider>
  );
}

describe('FolkloreGazetteCard', () => {
  test('shows the translated daily leaf and stamps only the displayed UTC issue', () => {
    const onAction = mock();
    const view = create(card({ onAction }));
    const article = view.root.findByType('article');
    expect(article.findByType('time').props.dateTime).toBe(issue.day);
    expect(article.findByType('h3').children).toContain('A Cup of Cloud Tea');
    expect(article.findByType('span').children).toEqual(['Azure Clouds']);
    expect(article.findByType('p').children).toEqual([
      en.translation['wendao.gazette.article.cloud_tea.body'],
    ]);
    expect(article.findByType('small').children).toEqual([
      'Spirit Stones +12 · Cultivation +10',
    ]);
    const button = article.findByType('button');
    expect(button.props.disabled).toBe(false);
    act(() => button.props.onClick());
    expect(onAction).toHaveBeenCalledWith({
      action: 'read_gazette',
      expected_day: issue.day,
    });

    view.update(card({ onAction, gazette: { ...issue, read_today: true } }));
    expect(button.props.disabled).toBe(true);
    expect(button.children).toEqual(['Stamped today']);
    view.update(card({ onAction, gazette: { ...issue, day: '2026-12-26' } }));
    expect(button.props.disabled).toBe(false);
    act(() => button.props.onClick());
    expect(onAction.mock.calls[1][0].expected_day).toBe('2026-12-26');
  });

  test('retires the stamped leaf at UTC midnight before the full refresh arrives', () => {
    let now = Date.parse('2026-12-25T23:59:59Z') / 1000;
    const listeners = new Set();
    const clock = {
      getSnapshot: () => now,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    const onRefresh = mock(() => Promise.resolve());
    const onAction = mock();
    const render = (gazette) => (
      <WendaoClockContext.Provider value={clock}>
        {card({ gazette, onRefresh, onAction })}
      </WendaoClockContext.Provider>
    );
    let view;
    act(() => {
      view = create(render({ ...issue, read_today: true }));
    });
    expect(view.root.findByType('article').props.className).toBe('is-stamped');
    expect(onRefresh).not.toHaveBeenCalled();

    act(() => {
      now++;
      listeners.forEach((tick) => tick());
    });
    expect(view.root.findAllByType('article')).toHaveLength(0);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    act(() => {
      now++;
      listeners.forEach((tick) => tick());
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
    const retry = view.root.findByType('button');
    expect(retry.children).toEqual(['Refresh daily leaf']);
    act(() => {
      retry.props.onClick();
    });
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(onAction).not.toHaveBeenCalled();

    const next = {
      ...issue,
      day: '2026-12-26',
      article_id: 'sunset_kiln',
      region: 'chixia',
    };
    act(() => view.update(render(next)));
    const article = view.root.findByType('article');
    expect(article.props.className).not.toBe('is-stamped');
    expect(article.findByType('h3').children).toContain('Sunset in a Kiln');
    const read = article.findByType('button');
    expect(read.props.disabled).toBe(false);
    act(() => read.props.onClick());
    expect(onAction).toHaveBeenCalledWith({
      action: 'read_gazette',
      expected_day: next.day,
    });
    act(() => view.unmount());
  });

  test('allows only a refresh when the server clock is behind the save', () => {
    const onRefresh = mock();
    const onAction = mock();
    const view = create(
      card({ gazette: { ...issue, clock_skew: true }, onAction, onRefresh }),
    );
    const refresh = view.root.findByType('button');
    act(() => refresh.props.onClick());
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });

  test('lights collected slots by mask and claims only the available one-based tier', () => {
    const onAction = mock();
    const view = create(card({ onAction }));
    const progress = view.root.findByProps({ role: 'progressbar' });
    expect(progress.props['aria-valuenow']).toBe(7);
    expect(progress.props['aria-valuemax']).toBe(14);
    const slots = progress.findAllByType('span');
    expect(slots).toHaveLength(14);
    expect(slots.map((slot) => slot.props.className === 'is-lit')).toEqual(
      Array.from({ length: 14 }, (_, i) => i % 2 === 0),
    );
    const [, first, second, third] = view.root.findAllByType('button');
    expect(first.props.disabled).toBe(true);
    expect(first.children).toEqual(['Claimed']);
    expect(third.props.disabled).toBe(true);
    expect(third.children).toEqual(['Locked']);
    expect(second.props.disabled).toBe(false);
    expect(second.props['aria-label']).toBe('Collect 7 tales · Claim');
    expect(second.parent.findByType('small').children).toEqual([
      'Spirit Stones +60 · Spirit Herbs +24 · Dark Iron +12',
    ]);
    act(() => second.props.onClick());
    expect(onAction).toHaveBeenCalledWith({
      action: 'claim_gazette_milestone',
      tier: 2,
    });
  });

  test('hides absent data and respects the shared action lock and errors', () => {
    const view = create(card({ gazette: undefined }));
    expect(view.toJSON()).toBeNull();
    const onAction = mock();
    view.update(card({ onAction, busy: true, error: 'Refresh this issue' }));
    expect(view.root.findByProps({ role: 'alert' }).children).toEqual([
      'Refresh this issue',
    ]);
    const buttons = view.root.findAllByType('button');
    expect(buttons).toHaveLength(4);
    expect(buttons.every((b) => b.props.disabled)).toBe(true);
    view.update(card({ onAction, busy: false }));
    expect(buttons.map((b) => b.props.disabled)).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  });
});
