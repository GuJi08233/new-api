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
import { beforeAll, expect, mock, test } from 'bun:test';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createSemiMock, mockSectDependencies } from './sectTestMocks';

const i18n = i18next.createInstance();
let ExpeditionPanel;
let Disciples;
let SectTextProvider;

beforeAll(async () => {
  mock.module('@douyinfe/semi-ui', createSemiMock);
  mockSectDependencies();
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
  });
  ({ SectTextProvider } = await import('./parts'));
  ({ default: ExpeditionPanel } = await import('./ExpeditionPanel'));
  ({ default: Disciples } = await import('./Disciples'));
});

function renderSect(child) {
  return (
    <I18nextProvider i18n={i18n}>
      <SectTextProvider>{child}</SectTextProvider>
    </I18nextProvider>
  );
}

const sect = {
  buildings: [{ key: 'hall', level: 3 }],
  disciples: [1, 2, 3, 4].map((id) => ({
    id,
    name: [0, 0, id],
    realm: 1,
    layer: 1,
    injured: 0,
    mission: 0,
    power: 40,
    combat_power: 44,
    power_without_guardian: 40,
    job: 'cultivate',
    exp: 0,
    need: 100,
    rate: 1,
    talent: 3,
    trait: 'steady',
    element: 0,
  })),
  officers: [
    { post: 'guardian', disciple_id: 1, active: true, combat_pct: 10 },
  ],
  expedition: {
    sites: [
      {
        key: 'ember_ruin',
        min_hall: 3,
        min_realm: 1,
        power: 85,
        unlocked: true,
        stage_loot: {},
      },
    ],
  },
  cap: 5,
  res: {},
  pills: {},
  recruits: [],
  charms: [],
};

test('三种远征战术都携带本次出征编号与页面所见阶段', async () => {
  const action = mock();
  const active = {
    site: 'ember_ruin',
    team: [1, 2],
    stage: 2,
    run_id: 'run:test',
    loot: {},
  };
  const current = { ...sect, expedition: { ...sect.expedition, active } };
  const tree = create(
    renderSect(<ExpeditionPanel sect={current} now={0} act={action} />),
  );
  const steps = tree.root.findAllByProps({ role: 'listitem' });
  expect(steps.map((step) => step.props['aria-current'])).toEqual([
    undefined,
    'step',
    undefined,
  ]);
  for (const option of ['bold', 'steady', 'extract']) {
    await act(async () => {
      tree.root
        .findByProps({ 'data-testid': 'expedition-btn-' + option })
        .props.onClick();
    });
    expect(action).toHaveBeenLastCalledWith('expedition_step', {
      option,
      run_id: 'run:test',
      expected_stage: 2,
    });
  }
  tree.unmount();
});

test('占用名单变化后可补选，出发时不会提交已被占用的弟子', async () => {
  const action = mock(() => Promise.resolve(true));
  const render = (busy) => {
    const current = { ...sect, expedition: { ...sect.expedition, busy } };
    return renderSect(<ExpeditionPanel sect={current} now={0} act={action} />);
  };
  const tree = create(render([]));
  const choices = () => tree.root.findAllByType('input');
  for (const index of [0, 1, 2]) {
    act(() => choices()[index].props.onChange({ target: { checked: true } }));
  }
  act(() => tree.update(render([1])));
  expect(choices()).toHaveLength(3);
  expect(choices()[2].props.disabled).toBe(false);
  act(() => choices()[2].props.onChange({ target: { checked: true } }));
  await act(async () => {
    await tree.root
      .findByProps({ 'data-testid': 'expedition-start-btn' })
      .props.onClick();
  });
  expect(action).toHaveBeenCalledWith('start_expedition', {
    key: 'ember_ruin',
    team: [2, 3, 4],
  });
  tree.unmount();
});

test('选人界面随时钟解禁，顾问只在宗门快照更新时重算伤愈', () => {
  const disciples = [sect.disciples[0], { ...sect.disciples[1], injured: 101 }];
  const render = (snapshotAt, now) =>
    renderSect(
      <ExpeditionPanel
        sect={{ ...sect, now: snapshotAt, disciples }}
        now={now}
        occupied={[]}
      />,
    );
  const tree = create(render(100, 100));
  const panel = () =>
    tree.root.findByProps({ 'data-testid': 'expedition-advisor-panel' });
  try {
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'expedition-advisor-toggle' })
        .props.onClick(),
    );
    const expanded = panel().props;
    expect(tree.root.findAllByType('input')).toHaveLength(0);
    expect(panel().findAllByType('table')).toHaveLength(0);
    act(() => tree.update(render(100, 101)));
    expect(tree.root.findAllByType('input')).toHaveLength(2);
    expect(panel().props).toBe(expanded);
    expect(panel().findAllByType('table')).toHaveLength(0);
    act(() => tree.update(render(101, 101)));
    expect(panel().findAllByType('table')).toHaveLength(1);
  } finally {
    act(() => tree.unmount());
  }
});

test('一键选强和顾问一致，跳过历练队员并比较护法留守的双人队', async () => {
  const action = mock(() => Promise.resolve(true));
  const current = {
    ...sect,
    missions: [{ team: [4] }],
    disciples: sect.disciples.map((d, i) => ({
      ...d,
      mission: undefined,
      combat_power: [33, 220, 220, 550][i],
      power_without_guardian: [30, 200, 200, 500][i],
    })),
  };
  const tree = create(
    renderSect(<ExpeditionPanel sect={current} now={0} act={action} />),
  );
  try {
    const pick = tree.root
      .findAllByType('button')
      .find((b) => b.children.includes('一键选强'));
    act(() => pick.props.onClick());
    expect(
      tree.root.findAllByType('input').map((el) => el.props.checked),
    ).toEqual([false, true, true]);
    expect(JSON.stringify(tree.toJSON())).toContain('小队战力 440 / 推荐 85');
    await act(async () => {
      await tree.root
        .findByProps({ 'data-testid': 'expedition-start-btn' })
        .props.onClick();
    });
    expect(action).toHaveBeenCalledWith('start_expedition', {
      key: 'ember_ruin',
      team: [2, 3],
    });
  } finally {
    act(() => tree.unmount());
  }
});

test('护法加入或离队时，全队战力与首重成功率同步变化', () => {
  const tree = create(renderSect(<ExpeditionPanel sect={sect} now={0} />));
  const toggle = (index, checked) =>
    act(() =>
      tree.root
        .findAllByType('input')
        [index].props.onChange({ target: { checked } }),
    );
  toggle(1, true);
  toggle(2, true);
  expect(JSON.stringify(tree.toJSON())).toContain('小队战力 88 / 推荐 85');
  toggle(2, false);
  toggle(0, true);
  const preview = JSON.stringify(tree.toJSON());
  expect(preview).toContain('护法随队出征期间，全队的护法战力加成暂停。');
  expect(preview).toContain('小队战力 80 / 推荐 85');
  expect(preview).toContain('首重预估：强攻 58% · 稳健 91%');
  toggle(0, false);
  expect(JSON.stringify(tree.toJSON())).toContain('小队战力 44 / 推荐 85');
  tree.unmount();
});

test('只有待决故事的主角不能下山', () => {
  const current = {
    ...sect,
    pending_story: { key: 'herbal_codex', disciple_id: 2 },
  };
  const tree = create(
    renderSect(<Disciples sect={current} now={0} elapsed={0} busy={false} />),
  );
  const dismiss = tree.root
    .findAllByType('button')
    .filter((button) => button.children.includes('下山'));
  expect(dismiss.map((button) => button.props.disabled)).toEqual([
    false,
    true,
    false,
    false,
  ]);
  tree.unmount();
});
