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
import { renderToStaticMarkup } from 'react-dom/server';
import { act, create } from 'react-test-renderer';
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { beforeAll, describe, expect, test } from 'bun:test';
import { ReturnReport, agendaTarget } from './AgendaReport';
import WorldMapSvg from './world/WorldMapSvg';
import { getRegionText } from './duel/text';
import {
  activeModsList,
  activeTalentEffects,
  restRoomDesc,
} from './doufa/text';
import { bestCompanions, companionBonusSummary } from './journey/text';
import {
  buildingEffectText,
  getPillText,
  getRealmNames,
  getResourceNames,
} from '../sect/text';

const i18n = i18next.createInstance();
beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': { translation: {} } },
    nsSeparator: false,
    keySeparator: false,
    interpolation: { escapeValue: false },
  });
});

const t = (key, values = {}) =>
  key.replace(/{{(\w+)}}/g, (_, name) => String(values[name] ?? `{{${name}}}`));
const text = { regions: getRegionText(t), resources: getResourceNames(t) };
const returned = {
  id: 'return-one',
  since: 1000,
  at: 1000 + 18 * 3600,
  cap_seconds: 12 * 3600,
  seen: false,
};

function renderReport(parts) {
  return renderToStaticMarkup(
    <ReturnReport report={{ ...returned, ...parts }} text={text} t={t} />,
  );
}

describe('问道回流说明', () => {
  test('洞府修为和宗门资源分别写明本次已入账与离线截断', () => {
    const html = renderReport({
      cultivation: { kind: 'cave', seconds: 43200, exp: 240, capped: true },
      sect: {
        seconds: 43200,
        res: { stone: 24, herb: 12, ore: 6 },
        capped: true,
      },
    });
    expect(html).toContain('离开了 18 小时 0 分');
    expect(html).toContain('洞府闭关（已入账）');
    expect(html).toContain('修为 +240');
    expect(html).toContain('宗门产出（已入账）');
    expect(html).toContain('灵石 +24 · 灵草 +12 · 玄铁 +6');
    expect(html).toContain('已达 12 小时 0 分补算上限');
    expect(html).not.toContain('累计待领取');
  });

  test('游历快照只显示累计待领，不会跟宗门到账行混成已发奖励', () => {
    const html = renderReport({
      sect: { seconds: 3600, res: { stone: 10 }, capped: false },
      travel: {
        region: 0,
        elapsed: 43200,
        exp: 480,
        res: { stone: 288, herb: 144, ore: 72 },
        capped: true,
      },
    });
    const rows = html.match(/<li>.*?<\/li>/g);
    const travel = rows.find((row) => row.includes('游历'));
    expect(travel).toContain('青岚山游历（累计待领取）');
    expect(travel).toContain('累计 12 小时 0 分 · 修为 +480');
    expect(travel).toContain('灵石 +288 · 灵草 +144 · 玄铁 +72');
    expect(travel).toContain('已达本次行程上限，结束游历后入账');
    expect(travel).not.toContain('已入账');
    expect(rows.find((row) => row.includes('宗门产出'))).toContain('已入账');
  });

  test('灵脉回流保留地域零和其他地域的自然闭关来源', () => {
    for (const [region, name] of [
      [undefined, '青岚山'],
      [2, '北冥寒渊'],
    ]) {
      const html = renderReport({
        cultivation: {
          kind: 'vein',
          region,
          seconds: 3600,
          exp: 33,
          capped: false,
        },
      });
      expect(html).toContain(`${name}灵脉闭关（已入账）`);
      expect(html).toContain('补算 1 小时 0 分 · 修为 +33');
      expect(html).not.toContain('洞府闭关');
      expect(html).not.toContain('补算上限');
    }
  });

  test('圆满时展示实际零修为，空报告给明确无收益说明', () => {
    const bottleneck = renderReport({
      cultivation: { kind: 'cave', seconds: 3600, exp: 0, capped: false },
      sect: { seconds: 3600, res: {}, capped: false },
    });
    expect(bottleneck).toContain('修为 +0');
    expect(bottleneck).toContain('补算 1 小时 0 分 · 没有');
    expect(bottleneck).not.toContain('undefined');
    expect(renderReport({})).toContain('这次没有可入账或待领取的收益。');
  });
});

describe('目标和待办定位', () => {
  test('世界目标与待办保留青岚山零号地域，并定位对应活动', () => {
    expect(agendaTarget({ key: 'travel', part: 'world' })).toEqual({
      part: 'world',
      region: 0,
      view: 'travel',
    });
    expect(
      agendaTarget({ key: 'meditation', part: 'world', region: 4 }),
    ).toEqual({
      part: 'world',
      region: 4,
      view: 'meditation',
    });
    expect(agendaTarget({ key: 'duel', part: 'world', region: 2 })).toEqual({
      part: 'world',
      region: 2,
      view: 'bounties',
    });
    expect(
      agendaTarget({
        key: 'bounties',
        part: 'world',
        region: 0,
        view: 'bounties',
      }),
    ).toEqual({
      part: 'world',
      region: 0,
      view: 'bounties',
    });
  });

  test('宗门契约与历练节点保持自己的页签和节点，不带世界地域', () => {
    expect(
      agendaTarget({ key: 'duel', part: 'sect', tab: 'overview', region: 0 }),
    ).toEqual({
      part: 'sect',
      tab: 'overview',
    });
    expect(
      agendaTarget({ key: 'node', part: 'journey', tab: 'map', s: 'c1_town' }),
    ).toEqual({
      part: 'journey',
      tab: 'map',
      node: 'c1_town',
    });
    expect(
      agendaTarget({ key: 'can_found', part: 'sect', tab: 'overview' }),
    ).toEqual({
      part: 'sect',
      tab: 'overview',
    });
  });
});

describe('秘境与宗门效果展示', () => {
  test('秘境营地汇总已激活天赋，静修房按服务端回复量展示', () => {
    const catalog = [
      { id: 'vitality', costs: [20, 40, 60], mods: { vigor: 8 } },
      { id: 'might', costs: [30, 60, 90], mods: { damage: 4 } },
      { id: 'anchor', costs: [40], retreats: 1 },
      { id: 'medic', costs: [40], rest: 10 },
      { id: 'fortune', costs: [80], blessings: 1 },
    ];
    expect(
      activeTalentEffects(
        catalog,
        { vitality: 2, might: 5, anchor: 1, medic: 1, fortune: 1 },
        t,
      ),
    ).toEqual(['生命 +16', '伤害 +12%', '退路 +1', '静修 +10%', '开局祝福 +1']);
    expect(
      restRoomDesc({ rest_heal_pct: 45, rest_heal_hp: 52 }, '默认', t),
    ).toBe('回复 45% 生命（+52）');
    expect(
      restRoomDesc({ rest_heal_pct: 45, rest_heal_hp: 0 }, '默认', t),
    ).toBe('回复 45% 生命（生命已满）');
    expect(restRoomDesc(null, '默认', t)).toBe('默认');
  });

  test('宗门建筑效果格式化覆盖未建、产出与丹房解锁', () => {
    const pills = getPillText(t);
    expect(buildingEffectText('mine', null, pills, t)).toBe('尚未建造');
    expect(
      buildingEffectText(
        'hall',
        { stone_h: 60, cap: 5, missions: 2 },
        pills,
        t,
      ),
    ).toBe('灵石 60/时 · 弟子 5 名 · 派遣 2 队');
    expect(
      buildingEffectText(
        'alchemy',
        { double_pct: 8, unlocks: ['qi', 'peiyuan'] },
        pills,
        t,
      ),
    ).toBe('多出一颗 8% · 解锁 聚气丹、培元丹');
  });

  test('秘境总加成列表过滤零项，随行优选按境界层数挑空闲弟子并汇总加成', () => {
    expect(
      activeModsList(
        { damage: 24, speed: 12, haste: 0, pierce: 1, ward: 2 },
        t,
      ),
    ).toEqual(['伤害 +24%', '移速 +12%', '穿透 +1', '护心 ×2']);
    expect(activeModsList({}, t)).toEqual([]);

    const companions = [
      { id: 1, realm: 0, layer: 8, ready: true, damage_pct: 3, hp: 5 },
      { id: 2, realm: 3, layer: 1, ready: false, damage_pct: 6, hp: 11 },
      { id: 3, realm: 2, layer: 4, ready: true, damage_pct: 5, hp: 9 },
      { id: 4, realm: 2, layer: 7, ready: true, damage_pct: 5, hp: 9 },
    ];
    const picked = bestCompanions(companions, 2);
    expect(picked).toEqual([4, 3]);
    expect(companionBonusSummary([4, 2, 3], companions)).toEqual({
      damage: 10,
      hp: 18,
    });
  });

  test('新增道韵天赋（疾行/灵悟/道心）按契约汇总效果', () => {
    const catalog = [
      { id: 'tempo', costs: [30, 60], mods: { haste: 5, dodge: 5 } },
      { id: 'focus_mind', costs: [35, 70], mods: { focus: 6 } },
      { id: 'iron_will', costs: [75], mods: { ward: 1 } },
    ];
    expect(
      activeTalentEffects(
        catalog,
        { tempo: 2, focus_mind: 2, iron_will: 1 },
        t,
      ),
    ).toEqual(['法宝冷却 -10%', '身法冷却 -10%', '法术冷却 -12%', '护心 ×1']);
  });
});

describe('沧澜界舆图', () => {
  test('渲染五域节点、游历与打坐状态和境界解锁提示', () => {
    let tree;
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WorldMapSvg
            selected={0}
            open={[true, true, true, false, false]}
            bounties={[
              { id: 'b1', region: 2, done: false },
              { id: 'b2', region: 2, done: false },
            ]}
            travelRegion={1}
            meditationRegion={0}
            realms={getRealmNames(t)}
            onSelect={() => {}}
          />
        </I18nextProvider>,
      );
    });
    const textContent = JSON.stringify(tree.toJSON());
    expect(textContent).toContain('青岚山');
    expect(textContent).toContain('赤霞原');
    expect(textContent).toContain('北冥寒渊');
    expect(textContent).toContain('万妖林');
    expect(textContent).toContain('九幽');
    expect(textContent).toContain('2 悬赏');
    expect(textContent).toContain('游历中');
    expect(textContent).toContain('打坐中');
    expect(textContent).toContain('元婴');
    act(() => {
      tree.unmount();
    });
  });

  test('点击和方向键可切换舆图选中的地域', () => {
    const picked = [];
    let tree;
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WorldMapSvg
            selected={0}
            open={[true, true, true, false, false]}
            bounties={[]}
            realms={getRealmNames(t)}
            onSelect={(idx) => picked.push(idx)}
          />
        </I18nextProvider>,
      );
    });

    const tabs = tree.root.findAllByProps({ role: 'tab' });
    expect(tabs).toHaveLength(6);
    act(() => {
      tabs[2].props.onClick();
      tabs[0].props.onKeyDown({
        key: 'ArrowRight',
        preventDefault: () => {},
      });
      tabs[0].props.onKeyDown({
        key: 'ArrowLeft',
        preventDefault: () => {},
      });
    });
    expect(picked).toEqual([2, 1, 5]);
    act(() => {
      tree.unmount();
    });
  });
});
