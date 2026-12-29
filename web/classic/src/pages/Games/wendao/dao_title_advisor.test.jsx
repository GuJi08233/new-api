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
import { afterEach, expect, mock, test } from 'bun:test';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import DaoTitlePanel from './DaoTitlePanel';
import DaoTitleAdvisorPanel from './DaoTitleAdvisorPanel';
import { deriveDaoTitleAdvisor as derive } from './dao_title_advisor';

const titles = [
  { id: 'dao_initiate', progress: 1, target: 1, unlocked: true },
  { id: 'dao_smith', progress: 0, target: 1, unlocked: false },
  { id: 'dao_alchemist', progress: 6, target: 10, unlocked: false },
  { id: 'dao_tamer', progress: 5, target: 6, unlocked: false },
  { id: 'dao_starwalker', progress: 5, target: 5, unlocked: true },
  { id: 'dao_pillar', progress: 0, target: 1, unlocked: false },
  { id: 'dao_roamer', progress: 1, target: 9, unlocked: false },
  { id: 'dao_evergreen', progress: 27, target: 30, unlocked: false },
];
const hero = { dao_titles: titles, title: 'dao_starwalker' };
const complete = titles.map(({ id, target }) => ({
  id,
  target,
  progress: target,
  unlocked: true,
}));

test('Go HeroView and stele props agree on progress, equipped title and stable unlock order', () => {
  const report = derive({ hero });
  expect(derive(hero)).toEqual(report);
  expect(
    derive({ titles: [...titles].reverse(), activeTitle: hero.title }),
  ).toEqual(report);
  expect(report).toMatchObject({
    total: 8,
    unlocked: 2,
    locked: 6,
    partial: false,
    worn: 'dao_starwalker',
    codexTitle: null,
    suggested: null,
  });
  expect(report.priority.map(({ id, remaining }) => [id, remaining])).toEqual([
    ['dao_tamer', 1],
    ['dao_smith', 1],
    ['dao_pillar', 1],
    ['dao_evergreen', 3],
    ['dao_alchemist', 4],
    ['dao_roamer', 8],
  ]);
  expect(report.priority[0]).toEqual({
    id: 'dao_tamer',
    target: 6,
    progress: 5,
    remaining: 1,
  });
});

test('the shared slot accepts legacy Codex titles and never equips an unknown or locked seal', () => {
  expect(derive({ titles, activeTitle: 'star_walker' })).toMatchObject({
    worn: null,
    codexTitle: 'star_walker',
    suggested: null,
    unlocked: 2,
  });
  for (const activeTitle of [
    '',
    'dao_smith',
    'unknown',
    'toString',
    '__proto__',
    ['dao_initiate'],
  ]) {
    expect(derive({ titles, activeTitle })).toMatchObject({
      worn: null,
      codexTitle: null,
      suggested: 'dao_initiate',
    });
  }
  expect(derive({ titles: [titles[1]] })).toMatchObject({
    unlocked: 0,
    locked: 1,
    suggested: null,
    partial: true,
  });
  expect(derive({ titles: complete })).toMatchObject({
    unlocked: 8,
    locked: 0,
    partial: false,
    priority: [],
  });
});

test('missing, failed or inherited envelopes cannot fall back to stale titles', () => {
  const revoked = Proxy.revocable([], {});
  revoked.revoke();
  const huge = new Array(2 ** 30);
  const read = mock(() => titles[0]);
  Object.defineProperty(huge, 0, { get: read });
  for (const snapshot of [
    null,
    undefined,
    {},
    Object.create(hero),
    { hero: null, ...hero },
    { hero: undefined, ...hero },
    { titles: [] },
    { titles: revoked.proxy },
    { titles: huge },
    { titles: { 0: titles[0], length: 1 } },
    { titles, dao_titles: null },
    { titles, dao_titles: undefined },
    {
      ...hero,
      get hero() {
        throw Error('missing hero');
      },
    },
    {
      titles,
      get dao_titles() {
        throw Error('missing titles');
      },
    },
  ])
    expect(derive(snapshot)).toBeNull();
  expect(read).not.toHaveBeenCalled();
});

test('frozen records with no prototype keep their progress and use the stele order for ties', () => {
  const rows = Object.freeze(
    [...titles]
      .reverse()
      .map((row) => Object.freeze(Object.assign(Object.create(null), row))),
  );
  const snapshot = Object.freeze({ dao_titles: rows, title: 'star_walker' });
  expect(derive(snapshot)).toEqual(
    derive({ titles, activeTitle: 'star_walker' }),
  );
});

test('inherited fields and array holes, coercion and inconsistent Go progress are ignored', () => {
  const rows = new Array(1);
  Object.setPrototypeOf(rows, [titles[0]]);
  rows.push(
    Object.create(titles[4]),
    Object.assign(Object.create({ unlocked: true }), {
      id: 'dao_smith',
      progress: 1,
      target: 1,
    }),
    { ...titles[0], id: '__proto__' },
    { ...titles[0], id: 'constructor' },
    { ...titles[0], id: 'future_title' },
    {
      ...titles[0],
      id: {
        toString() {
          throw Error('unexpected coercion');
        },
      },
    },
    { ...titles[0], progress: 0, unlocked: false },
    null,
    titles[2],
  );
  expect(derive({ titles: rows })).toMatchObject({
    total: 1,
    unlocked: 0,
    locked: 1,
    partial: true,
  });
  for (const value of [
    NaN,
    Infinity,
    -Infinity,
    -1,
    0.5,
    Number.MAX_SAFE_INTEGER + 1,
    '1',
    null,
  ]) {
    for (const field of ['progress', 'target'])
      expect(derive({ titles: [{ ...titles[3], [field]: value }] })).toBeNull();
  }
  for (const bad of [
    { progress: 7 },
    { progress: 6 },
    { target: 8 },
    { target: 0 },
    { unlocked: true },
    { unlocked: 0 },
    { unlocked: 'false' },
  ])
    expect(derive({ titles: [{ ...titles[3], ...bad }] })).toBeNull();
});

test('duplicates count once and conflicting records cannot win by order', () => {
  const smith = titles[1];
  const ready = complete[1];
  expect(derive({ titles: [...titles, smith, { ...smith }] })).toEqual(
    derive({ titles }),
  );
  for (const copies of [
    [smith, ready, smith],
    [ready, smith, ready],
  ]) {
    expect(
      derive({ titles: [titles[0], ...copies], activeTitle: smith.id }),
    ).toMatchObject({
      total: 1,
      unlocked: 1,
      locked: 0,
      worn: null,
      priority: [],
      partial: true,
    });
  }
});

test('throwing accessors fail locally and aliased rows and indices are read once', () => {
  const broken = mock(() => {
    throw Error('bad row');
  });
  const index = mock(() => titles[3]);
  const rows = [{}, {}, titles[2]];
  Object.defineProperty(rows, 0, { get: broken });
  Object.defineProperty(rows, 1, { get: index });
  const row = {
    ...titles[1],
    get progress() {
      return broken();
    },
  };
  rows.push(row, row);
  const list = mock(() => rows);
  const active = mock(() => {
    throw Error('bad title');
  });
  const source = Object.defineProperties(
    {},
    {
      dao_titles: { get: list },
      title: { get: active },
    },
  );
  expect(derive({ hero: source })).toMatchObject({
    total: 2,
    locked: 2,
    worn: null,
    codexTitle: null,
  });
  for (const read of [index, list, active])
    expect(read).toHaveBeenCalledTimes(1);
  expect(broken).toHaveBeenCalledTimes(2);
});

const prefix = 'games.wendao.daoTitleAdvisor.';
async function locale(lang) {
  const source = await import(`../../../i18n/locales/${lang}.json`);
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: lang,
    fallbackLng: false,
    resources: { [lang]: source.default },
    interpolation: { escapeValue: false },
  });
  return i18n;
}

let tree;
afterEach(() => {
  act(() => tree?.unmount());
  tree = null;
});
const find = (id) =>
  tree.root.findByProps({ 'data-testid': 'dao-title-advisor-' + id });
const toggle = () => act(() => find('toggle').props.onClick());
const output = () => JSON.stringify(tree.toJSON());

test('the disclosure is labelled, lazy, read-only and reuses its report on reopening', async () => {
  const i18n = await locale('en');
  const read = mock(() => 1);
  const rows = [
    {
      ...titles[0],
      get progress() {
        return read();
      },
    },
  ];
  const page = (value) => (
    <I18nextProvider i18n={i18n}>
      <DaoTitleAdvisorPanel titles={value} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page(rows));
  });
  const control = find('toggle');
  const target = tree.root.findByProps({ id: control.props['aria-controls'] });
  expect(control.props.type).toBe('button');
  expect(control.props['aria-expanded']).toBe(false);
  expect(target.props.hidden).toBe(true);
  expect(find('panel').props['aria-labelledby']).toBe(
    control.findByType('strong').props.id,
  );
  expect(read).not.toHaveBeenCalled();
  toggle();
  expect(control.props['aria-expanded']).toBe(true);
  expect(target.props.hidden).toBe(false);
  expect(tree.root.findAllByType('button')).toHaveLength(1);
  expect(output()).toContain(i18n.t(prefix + 'partial'));
  expect(output()).toContain(
    i18n.t(prefix + 'suggest', { name: 'Dao Initiate' }),
  );
  expect(output()).not.toContain(i18n.t(prefix + 'complete'));
  toggle();
  toggle();
  expect(read).toHaveBeenCalledTimes(1);
  act(() => tree.update(page(complete)));
  expect(output()).toContain(i18n.t(prefix + 'complete'));
  act(() => tree.update(page(null)));
  expect(output()).toContain(i18n.t(prefix + 'empty'));
});

test('the stele and advisor share one safe read across busy and equipped changes', async () => {
  const i18n = await locale('en');
  const read = mock(() => 1);
  const first = {
    ...titles[0],
    get progress() {
      return read();
    },
  };
  const rows = [first, first, null, titles[1], { ...titles[4], progress: -1 }];
  const onEquip = mock(() => {});
  const page = (activeTitle, busy) => (
    <I18nextProvider i18n={i18n}>
      <DaoTitlePanel {...{ titles: rows, activeTitle, busy, onEquip }} />
    </I18nextProvider>
  );
  act(() => {
    tree = create(page('dao_smith', true));
  });
  expect(tree.root.findAllByType('article')).toHaveLength(2);
  expect(tree.root.findAllByProps({ 'data-state': 'worn' })).toHaveLength(0);
  toggle();
  expect(find('report').findAllByType('li')).toHaveLength(1);
  act(() => tree.update(page('dao_initiate', false)));
  expect(find('report').findAllByType('dd')[2].children).toEqual([
    'Dao Initiate',
  ]);
  expect(read).toHaveBeenCalledTimes(1);
  expect(onEquip).not.toHaveBeenCalled();
});

test.each(['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi'])(
  '%s shows localized names, requirements, gaps and the shared title slot',
  async (lang) => {
    const i18n = await locale(lang);
    const t = i18n.t.bind(i18n);
    const page = (activeTitle) => (
      <I18nextProvider i18n={i18n}>
        <DaoTitlePanel titles={titles} activeTitle={activeTitle} />
      </I18nextProvider>
    );
    act(() => {
      tree = create(page(hero.title));
    });
    for (const button of tree.root.findAllByType('button')) {
      if ('aria-pressed' in button.props)
        expect(button.props['aria-label']).toContain(button.children.join(''));
    }
    toggle();
    const text = output();
    const goals = find('report').findAllByType('li');
    expect(goals).toHaveLength(6);
    expect(goals[0].findByType('strong').children).toEqual([
      t('wendao.titles.dao_tamer.name'),
    ]);
    expect(goals[0].findByType('p').children).toEqual([
      t('wendao.titles.dao_tamer.hint', { target: 6 }),
    ]);
    expect(text).toContain(t(prefix + 'remaining', { n: 3 }));
    expect(find('report').findAllByType('dd')[2].children).toEqual([
      t('wendao.titles.dao_starwalker.name'),
    ]);
    expect(text).not.toMatch(/wendao\.|dao_\w+|\{\{|NaN|Infinity/);
    act(() => tree.update(page('star_walker')));
    expect(find('report').findAllByType('dd')[2].children).toEqual([
      t(prefix + 'codex', { name: t('界外行者') }),
    ]);
  },
);
