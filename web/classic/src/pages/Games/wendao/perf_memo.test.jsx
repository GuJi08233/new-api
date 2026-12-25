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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, expect, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import { WendaoClockContext, useWendaoNow } from './context';
import CaveArt from './art/CaveArt';
import DailyDivinationCard from './world/DivinationCard';
import TreasurePavilion from './world/TreasurePavilion';
import WorldMapSvg from './world/WorldMapSvg';
import DaoTitlePanel from './DaoTitlePanel';
import BuildGuidePanel from './doufa/BuildGuidePanel';
import RiftHistoryPanel from './doufa/RiftHistoryPanel';
import BeastBondsPanel from './cave/BeastBondsPanel';
import BeastAdvisorPanel from './cave/BeastAdvisorPanel';
import { beastAdvisorView } from './cave/beast_advisor';
import MeridianCodexPanel from './cave/MeridianCodexPanel';
import { meridianView } from './cave/meridian_codex';
import MeridianResonancePanel from './cave/MeridianResonancePanel';
import GearRatingCard from './journey/GearRatingCard';
import ForgeTemperCard from './cave/ForgeTemperCard';
import StarObservatoryCard from './world/StarObservatoryCard';
import RealmCompassCard from './journey/RealmCompassCard';
import ArenaDrillCard from '../sect/ArenaDrillCard';
import GardenAlmanacPanel from '../sect/GardenAlmanacPanel';
import OutpostAdvisorPanel from '../sect/OutpostAdvisorPanel';
import { outpostAdvisorView } from '../sect/outpost_advisor';
import MarketAppraiseCard from '../sect/MarketAppraiseCard';
import TravelAtlasPanel from './world/TravelAtlasPanel';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});

const rating = {
  score: 86,
  grade: 'A',
  equipped_slots: 4,
  best_set_pieces: 4,
  affix_coverage: 92,
  recommendation: 'upgrade_lowest_slot',
  builds: [],
};

const hero = {
  cave: { forge: 1 },
  meridians: {},
  beasts: [],
  beast_dex: {},
  dao_titles: [{ id: 'dao_initiate', progress: 1, target: 3, unlocked: false }],
};

const atlas = {
  found: 1,
  total: 6,
  claimable: 0,
  regions: [
    {
      id: 'qinglan',
      region: 0,
      found: 1,
      curios: [
        {
          id: 'lamp',
          found: true,
          name_key: 'wendao.atlas.unknown',
          source_key: 'wendao.atlas.unknown',
          story_key: 'wendao.atlas.unknown',
        },
      ],
      exp: 1,
      stone: 1,
      claimed: true,
      claimable: false,
    },
  ],
};

const almanac = {
  term: { key: 'spring_rain' },
  entries: [],
};
const divination = { day: '2026-12-25', lot: 0, can_draw: true };
const shop = {
  day: divination.day,
  version: 3,
  refreshes: 0,
  refresh_limit: 3,
  refresh_stone: 80,
  offers: [
    {
      item: 'herb',
      count: 1,
      base_stone: 100,
      price_stone: 50,
      discount_pct: 50,
    },
  ],
};
const noOp = () => {};
const temper = {
  day: '2023-11-14',
  steps: [],
  temperature: 50,
  impurity: 30,
  purity: 40,
  hint: 'cold',
  solves: 0,
  done: false,
  milestones: [1, 3, 10, 25].map((at) => ({ at, lit: false })),
};
const compass = {
  day: '2023-11-14',
  attempts: [{ row: 0, col: 0, dir: 'SE', dist: 3, vein_hit: false }],
  solves: 0,
  done: false,
  solved: false,
  milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
};
const observatory = {
  day: compass.day,
  row_counts: [1, 1, 1],
  col_counts: [0, 1, 2],
  attempts: [],
  hits: 0,
  done: false,
  solves: 0,
  milestones: [1, 3, 7, 15].map((at) => ({ at, lit: false })),
};
const appraisal = {
  day: compass.day,
  count: 1,
  done: false,
  probes: [{ slot: 1, method: 'tap', clue: 'clear' }],
  milestones: [1, 3, 7, 21].map((at) => ({ at, lit: at === 1 })),
};
const emptyInfo = {};
const emptyHistory = [];
const advisorHero = {
  cave: { den: 4 },
  beasts: [{ id: 1, kind: 'baihu', level: 1, stage: 0, aptitude: 3 }],
};

function StaticPanelsWithClock() {
  const now = useWendaoNow();
  return (
    <>
      <time>{now}</time>
      <main>
        <GearRatingCard rating={rating} />
        <ForgeTemperCard view={temper} act={noOp} />
        <StarObservatoryCard view={observatory} act={noOp} onRefresh={noOp} />
        <RealmCompassCard view={compass} act={noOp} onRefresh={noOp} />
        <CaveArt levels={hero.cave} />
        <MeridianResonancePanel hero={hero} />
        <BeastBondsPanel hero={hero} info={emptyInfo} />
        <BeastAdvisorPanel
          {...beastAdvisorView({
            info: emptyInfo,
            hero: advisorHero,
            res: { herb: 100 },
          })}
        />
        <WorldMapSvg selected={0} onSelect={noOp} onOpenActivity={noOp} />
        <DailyDivinationCard
          divination={divination}
          stone={100}
          onAction={noOp}
        />
        <TreasurePavilion shop={shop} stone={100} onAction={noOp} />
        <TravelAtlasPanel
          atlas={atlas}
          region={0}
          busy={false}
          onAction={noOp}
        />
        <GardenAlmanacPanel almanac={almanac} busy={false} act={noOp} />
        <MarketAppraiseCard view={appraisal} busy={false} onAction={noOp} />
        <DaoTitlePanel
          titles={hero.dao_titles}
          activeTitle=''
          busy={false}
          onEquip={noOp}
        />
        <RiftHistoryPanel history={emptyHistory} />
        <BuildGuidePanel hero={hero} onGoCave={noOp} onGoPractice={noOp} />
      </main>
    </>
  );
}

test('共享时钟逐秒刷新父级，十五个静态面板均不重绘', () => {
  // 只替换时钟的数据源，走真实订阅，不修改全局定时器或共享模块。
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <StaticPanelsWithClock />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    // 每个面板必须渲染真实根节点。重新执行 JSX 会生成新的 props，即使文案相同。
    const panels = tree.root.findByType('main');
    const outputs = () =>
      panels.children.map(
        (panel) => panel.find((node) => typeof node.type === 'string').props,
      );
    const beastToggle = panels.findByProps({
      'data-testid': 'beast-advisor-toggle',
    });
    act(() => beastToggle.props.onClick());
    const advisorBody = panels.findByProps({
      'data-testid': 'beast-advisor-beast-1',
    });
    const initialBody = advisorBody.props;
    const temperControls = panels.findByProps({
      className: 'wd-temper-controls',
    });
    const initialControls = temperControls.props;
    expect(temperControls.findAllByType('button')).toHaveLength(4);
    const toggle = panels.findByProps({ className: 'wd-observatory-toggle' });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() =>
      panels.findByProps({ className: 'sc-appraise-toggle' }).props.onClick(),
    );
    const table = panels.findByProps({ className: 'sc-appraise-table' }).props;
    expect(panels.findAllByProps({ 'data-cell': 0 })).toHaveLength(1);
    const closed = toggle.props;
    act(() => {
      now += 1;
      for (const listener of listeners) listener();
    });
    expect(toggle.props).toBe(closed);
    act(() => toggle.props.onClick());
    const chart = panels.findByProps({ className: 'wd-observatory-chart' });
    const spots = () => chart.findAllByType('button').map((b) => b.props);
    const initialSpots = spots();
    expect(initialSpots).toHaveLength(9);
    const initial = outputs();
    expect(initial).toHaveLength(17);
    const time = tree.root.findByType('time');
    expect(time.children).toEqual([String(now)]);
    for (let second = 1; second <= 10; second += 1) {
      act(() => {
        now += 1;
        for (const listener of listeners) listener();
      });
      expect(time.children).toEqual([String(now)]);
      const current = outputs();
      expect(panels.findByProps({ className: 'sc-appraise-table' }).props).toBe(
        table,
      );
      initial.forEach((props, i) => expect(current[i]).toBe(props));
      expect(temperControls.props).toBe(initialControls);
      const currentSpots = spots();
      initialSpots.forEach((props, i) => expect(currentSpots[i]).toBe(props));
      expect(advisorBody.props).toBe(initialBody);
    }
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('刷新报价、忙碌状态或操作回调后，珍宝阁只提交最新报价给最新回调', () => {
  const actions = [];
  const page = (quote, busy, onAction) => (
    <I18nextProvider i18n={i18n}>
      <TreasurePavilion
        shop={quote}
        stone={100}
        busy={busy}
        onAction={onAction}
      />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(shop, false, noOp));
    });
    const buy = tree.root.findByType('article').findByType('button');
    const refresh = tree.root
      .findByProps({ className: 'wd-treasure-tools' })
      .findByType('button');
    expect(refresh.props.disabled).toBe(false);
    expect(buy.props.disabled).toBe(false);
    act(() => tree.update(page(shop, true, noOp)));
    expect(buy.props.disabled).toBe(true);
    act(() => tree.update(page(shop, false, noOp)));
    expect(buy.props.disabled).toBe(false);
    const next = {
      ...shop,
      day: '2026-12-26',
      version: 4,
      refresh_stone: 120,
    };
    act(() => tree.update(page(next, false, noOp)));
    expect(refresh.props.disabled).toBe(true);
    act(() => tree.update(page(next, false, (action) => actions.push(action))));
    act(() => {
      buy.props.onClick();
    });
    expect(actions).toEqual([
      {
        action: 'treasure_buy',
        index: 0,
        expected_day: next.day,
        expected_version: next.version,
      },
    ]);
  } finally {
    act(() => tree?.unmount());
  }
});

test('经脉顾问折叠时不读取报价，展开后逐秒刷新只更新父级时钟', () => {
  let reads = 0;
  const spec = {
    id: 'ren',
    min_realm: 0,
    get costs() {
      reads++;
      return [
        { stone: 120, essence: 15 },
        { stone: 260, essence: 35 },
        { stone: 480, essence: 65 },
      ];
    },
    level_mods: [{ vigor: 12 }, { vigor: 24 }, { vigor: 36 }],
  };
  const info = { meridian: { max_level: 3, specs: [spec] } };
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  function Parent({ stone }) {
    const time = useWendaoNow();
    const view = meridianView({
      info,
      hero: { ...hero, realm: 0, essence: 15, now: time },
      res: { stone, herb: time },
    });
    return (
      <>
        <time>{time}</time>
        <MeridianCodexPanel {...view} />
      </>
    );
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(120));
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'meridian-codex-panel' });
    const toggle = () =>
      act(() => panel().findByType('button').props.onClick());
    for (const expanded of [false, true]) {
      if (expanded) toggle();
      expect(panel().findByType('button').props['aria-expanded']).toBe(
        expanded,
      );
      if (expanded) expect(reads).toBeGreaterThan(0);
      else expect(reads).toBe(0);
      const props = panel().props;
      const before = reads;
      act(() => {
        now++;
        for (const listener of listeners) listener();
      });
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
      expect(panel().props).toBe(props);
      expect(reads).toBe(before);
      expect(listeners.size).toBe(1);
    }
    expect(JSON.stringify(tree.toJSON())).toContain('Ready now');
    act(() => tree.update(page(119)));
    expect(JSON.stringify(tree.toJSON())).toContain('Missing 1');
    toggle();
    const before = reads;
    act(() => tree.update(page(0)));
    expect(reads).toBe(before);
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('下院顾问只在展开和快照变更时计算，逐秒心跳不渲染也不订阅', () => {
  let reads = 0;
  const regions = [
    {
      region: 1,
      built: true,
    },
  ];
  let now = 4600;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const disciples = [
    {
      id: 1,
      realm: 1,
      injured: 0,
      mission: 0,
      get outpost() {
        reads++;
        return 0;
      },
    },
  ];
  function Parent({ busy }) {
    const time = useWendaoNow();
    const view = outpostAdvisorView({
      sect: { founded: true, now: 1000, disciples },
      outposts: { regions, busy },
    });
    return (
      <>
        <time>{time}</time>
        <OutpostAdvisorPanel {...view} />
      </>
    );
  }
  const page = (busy) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent busy={busy} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page([]));
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'outpost-advisor-panel' });
    const toggle = () =>
      act(() => panel().findByType('button').props.onClick());
    for (const expanded of [false, true]) {
      if (expanded) toggle();
      expect(panel().findByType('button').props['aria-expanded']).toBe(
        expanded,
      );
      if (expanded) expect(reads).toBeGreaterThan(0);
      else expect(reads).toBe(0);
      const props = panel().props;
      const before = reads;
      act(() => {
        now++;
        for (const listener of listeners) listener();
      });
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
      expect(panel().props).toBe(props);
      expect(reads).toBe(before);
      expect(listeners.size).toBe(1);
    }
    expect(panel().findAllByType('li')).toHaveLength(1);
    act(() => tree.update(page([1])));
    expect(panel().findAllByType('li')).toHaveLength(0);
    toggle();
    const before = reads;
    act(() => tree.update(page([])));
    expect(reads).toBe(before);
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('论剑大厅每秒更新，演武破招阵收起和展开均零重绘', async () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let reads = 0;
  const load = async () => {
    reads++;
    return { day: '2023-11-14', probes: [], done: false };
  };
  function Lobby() {
    const current = useWendaoNow();
    return (
      <>
        <time>{current}</time>
        <ArenaDrillCard
          key={Math.floor(current / 86400)}
          busy={false}
          load={load}
          submit={noOp}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Lobby />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    for (const open of [false, true]) {
      const toggle = tree.root.findByProps({ className: 'sc-drill-toggle' });
      if (open) await act(async () => toggle.props.onClick());
      expect(toggle.props['aria-expanded']).toBe(open);
      const panel = tree.root.findByType('section');
      const initial = panel.props;
      const buttons = panel.findAllByType('button').map((node) => node.props);
      expect(buttons.length).toBe(open ? 14 : 1);
      expect(listeners.size).toBe(1);
      act(() => {
        now += 1;
        for (const notify of listeners) notify();
      });
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
      expect(panel.props).toBe(initial);
      panel.findAllByType('button').forEach((node, i) => {
        expect(node.props).toBe(buttons[i]);
      });
      expect(reads).toBe(Number(open));
    }
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});
