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

import { describe, expect, test } from 'bun:test';
// 规则导出的内容清单，由 pkg/wendao 的 TestContentManifestIsCurrent 生成并核对与规则一致。
import content from '../../../../../../pkg/wendao/testdata/content.json';
import doufaContent from './doufa/content.json';
import { getEnemyNames, getPotionText, getRelicText } from '../dungeon/text';
import { getCropText, getPillText, getRareText } from '../sect/text';
import { hasEnemyArt } from './art/EnemyArt';
import { hasPortrait } from './art/Portrait';
import {
  getBiomeNames,
  getBlessingText,
  getFloorPoolNames,
  getSkillNames,
  getSkillText,
  getTalentText,
  getWeaponNames,
  getWeaponText,
} from './doufa/text';
import {
  getBaitText,
  getBeastText,
  getElixirText,
  getRefineKindText,
  getRoomText,
} from './cave/text';
import {
  ALL_SUBMAP_SIDES,
  BEIMING_BLADE_NODES,
  CHIXIA_FURNACE_NODES,
  GUIXU_SEA_NODES,
  GUIXU_SEA_SIDE,
  QINGLAN_LAMP_NODES,
  QINGLAN_LAMP_SIDE,
  REGIONAL_MYSTERY_SIDES,
  WANYAO_BELL_NODES,
  getCast,
  getChapterText,
  getCodexText,
  getCodexTitleNames,
  getGuixuEnemyNames,
  getGuixuSeaMeta,
  getKeyText,
  getNodeText,
  getPostEpilogueHint,
  getQinglanLampMeta,
  getRegionalQuestsMeta,
  getSideText,
  getSignText,
  storyLines,
} from './journey/text';
import { hasQinglanRune } from './journey/QinglanArt';

// 只核对文案在不在，不用真的翻译。
const t = (key) => key;

const nodes = getNodeText(t);
const cast = getCast(t);
const enemyNames = { ...getEnemyNames(t), ...getGuixuEnemyNames(t) };

// 每条检查都把问题收成一张单子，失败时一次看到全部缺漏。
describe('问道的内容在前端都有文案与画像', () => {
  test('每个节点都有名字、地图坐标，剧情节点有对白、其他节点有说明，说话的人都在人物表里', () => {
    const problems = [];
    for (const node of content.nodes) {
      const text = nodes[node.id];
      if (!text) {
        problems.push(`${node.id}: 没有文案`);
        continue;
      }
      if (!text.name) problems.push(`${node.id}: 没有名字`);
      const { x, y } = text;
      if (!(x >= 4 && x <= 96 && y >= 4 && y <= 94)) {
        problems.push(`${node.id}: 坐标 ${x},${y} 不在底图里`);
      }
      if (node.kind === 'story' && !text.lines?.length) {
        problems.push(`${node.id}: 剧情节点没有对白`);
      }
      if (node.kind !== 'story' && !text.desc) {
        problems.push(`${node.id}: 没有说明`);
      }
      for (const line of [...(text.lines || []), ...(text.intro || [])]) {
        if (!cast[line.who])
          problems.push(`${node.id}: 不认识说话的人 ${line.who}`);
        if (!line.text) problems.push(`${node.id}: 有一句空对白`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('剧情抉择的每个选项都有文字与后话，按抉择换话的节点每一支都写了，说话的人都在人物表里', () => {
    const byId = Object.fromEntries(
      content.nodes.map((node) => [node.id, node]),
    );
    // before(id, from) 表示 from 是 id 的前置(隔几层也算)：按抉择换话时，抉择一定已经做过。
    const before = (id, from) =>
      (byId[id]?.requires || []).some((r) => r === from || before(r, from));
    const problems = [];
    const checkLines = (where, lines) => {
      if (!lines?.length) problems.push(`${where}: 没有对白`);
      for (const line of lines || []) {
        if (!cast[line.who])
          problems.push(`${where}: 不认识说话的人 ${line.who}`);
        if (!line.text) problems.push(`${where}: 有一句空对白`);
      }
    };
    for (const node of content.nodes) {
      const text = nodes[node.id];
      if (!text) continue;
      const want = node.options || [];
      const got = Object.keys(text.options || {});
      if (want.join() !== got.join()) {
        problems.push(`${node.id}: 选项 ${got.join()}，规则是 ${want.join()}`);
      }
      for (const key of got) {
        if (!text.options[key].label)
          problems.push(`${node.id}.${key}: 没有选项文字`);
        checkLines(`${node.id}.${key}`, text.options[key].after);
      }
      if (!text.branch) continue;
      const from = byId[text.branch.from];
      if (!from?.options || !before(node.id, from.id)) {
        problems.push(
          `${node.id}: 按 ${text.branch.from} 换话，但它不是走到这里之前的抉择`,
        );
        continue;
      }
      const branches = Object.keys(text.branch.lines);
      if (from.options.join() !== branches.join()) {
        problems.push(
          `${node.id}: 分支 ${branches.join()}，抉择是 ${from.options.join()}`,
        );
      }
      for (const key of branches) {
        checkLines(`${node.id}.${key}`, text.branch.lines[key]);
      }
    }
    expect(problems).toEqual([]);
  });

  test('每段支线都有名字，主角在人物表里', () => {
    const sides = getSideText(t);
    const problems = [];
    for (const side of new Set(content.nodes.map((node) => node.side))) {
      if (!side) continue;
      if (!sides[side]?.name) problems.push(`${side}: 没有名字`);
      if (!cast[sides[side]?.who]) problems.push(`${side}: 不认识主角`);
    }
    expect(problems).toEqual([]);
  });

  test('没有规则里不存在的节点文案', () => {
    const known = new Set(content.nodes.map((node) => node.id));
    expect(Object.keys(nodes).filter((id) => !known.has(id))).toEqual([]);
  });

  test('同一图层内的节点在地图上不挤在一起（井底回灯旧井初访与回访有意共用同一地标）', () => {
    // 坐标是底图的百分比。底图 800×520，按 720px 宽算，横向 8 个单位约 58px、纵向 11 个单位约 51px，大约是一个节点
    // (圆点加下面的名字)占的地方，两个节点横竖都靠得比这还近就会叠在一起。
    // 四大山河奇遇与归墟海均在独立子图层中渲染，其中 ql_well 与 ql_return 合并在落枫镇旧井 (18,72)。
    const layerOf = (node) =>
      ALL_SUBMAP_SIDES.has(node.side) ? node.side : `ch${node.chapter}`;
    const problems = [];
    const shown = content.nodes.filter((node) => nodes[node.id]);
    for (let i = 0; i < shown.length; i++) {
      for (let j = i + 1; j < shown.length; j++) {
        const [a, b] = [shown[i], shown[j]];
        if (layerOf(a) !== layerOf(b)) continue;
        if (
          (a.id === 'ql_well' && b.id === 'ql_return') ||
          (a.id === 'ql_return' && b.id === 'ql_well')
        ) {
          continue;
        }
        const [p, q] = [nodes[a.id], nodes[b.id]];
        if (Math.abs(p.x - q.x) < 8 && Math.abs(p.y - q.y) < 11) {
          problems.push(`${a.id}(${p.x},${p.y}) 与 ${b.id}(${q.x},${q.y})`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  test('青岚山「井底回灯」坐标、分支、三纹刻纹图符、缺失选择兜底与结局后身份提示完整', () => {
    const meta = getQinglanLampMeta(t);
    expect(nodes.ql_well.x).toBe(18);
    expect(nodes.ql_well.y).toBe(72);
    expect(nodes.ql_pavilion.x).toBe(43);
    expect(nodes.ql_pavilion.y).toBe(32);
    expect(nodes.ql_cave.x).toBe(78);
    expect(nodes.ql_cave.y).toBe(30);
    expect(nodes.ql_return.x).toBe(18);
    expect(nodes.ql_return.y).toBe(72);

    expect(meta.runes.map((r) => r.key)).toEqual(['pine', 'moon', 'spring']);
    for (const rune of meta.runes) {
      expect(rune.label).toBeTruthy();
      expect(hasQinglanRune(rune.key)).toBe(true);
    }

    for (const id of QINGLAN_LAMP_NODES) {
      expect(nodes[id]?.place).toBeTruthy();
    }

    // 缺少历史 ql_well.pick 时，不静默回落到 lamp 分支。
    const missingPavilion = storyLines('ql_pavilion', nodes.ql_pavilion, {
      ql_well: { clears: 1, pick: '' },
      ql_pavilion: { clears: 1 },
    });
    expect(missingPavilion.some((l) => l.text.includes('无法读取旧井'))).toBe(
      true,
    );
    expect(missingPavilion.some((l) => l.text.includes('泉出石隙'))).toBe(
      false,
    );

    const missingCave = storyLines('ql_cave', nodes.ql_cave, {
      ql_well: { clears: 1, pick: '' },
      ql_cave: { clears: 1, pick: '' },
    });
    expect(missingCave.some((l) => l.text.includes('无法读取旧井'))).toBe(true);

    const missingReturn = storyLines('ql_return', nodes.ql_return, {
      ql_well: { clears: 1 },
      ql_return: { clears: 1 },
    });
    expect(missingReturn.some((l) => l.text.includes('无法读取旧井'))).toBe(
      true,
    );
    expect(missingReturn.some((l) => l.text.includes('挂起了一串小灯'))).toBe(
      false,
    );

    // 结局后三种身份提示均有效。
    for (const identity of ['loose', 'disciple', 'master']) {
      expect(getPostEpilogueHint(t, identity)).toBeTruthy();
    }
  });

  test('归墟海先行篇、深海篇与星宫第二幕节点、阵眼/古鲲/镜影修士画像、问心登顶彩蛋与 48 项仙途图鉴文案完整', () => {
    const gxMeta = getGuixuSeaMeta(t);
    expect(gxMeta.title).toBeTruthy();
    expect(GUIXU_SEA_NODES).toHaveLength(10);
    for (const id of GUIXU_SEA_NODES) {
      expect(nodes[id]?.name).toBeTruthy();
      expect(nodes[id]?.place).toBeTruthy();
    }
    expect(hasEnemyArt('array_warden')).toBe(true);
    expect(hasEnemyArt('array_node')).toBe(true);
    expect(hasEnemyArt('gx_leviathan')).toBe(true);
    expect(hasEnemyArt('leviathan')).toBe(true);
    expect(hasEnemyArt('mirror_cultivator')).toBe(true);
    expect(enemyNames.array_warden).toBeTruthy();
    expect(enemyNames.array_node).toBeTruthy();
    expect(enemyNames.gx_leviathan).toBeTruthy();
    expect(enemyNames.leviathan).toBeTruthy();
    expect(enemyNames.mirror_cultivator).toBeTruthy();

    // 问心登顶(steps >= 50) 在第一块界碑触发额外对白，未登顶时不触发。
    const baseLines = storyLines(
      'gx_stele',
      nodes.gx_stele,
      { gx_stele: { clears: 1, pick: 'inscribe' } },
      { steps: 40 },
    );
    const summitLines = storyLines(
      'gx_stele',
      nodes.gx_stele,
      { gx_stele: { clears: 1, pick: 'inscribe' } },
      { steps: 50 },
    );
    expect(summitLines.length).toBeGreaterThan(baseLines.length);
    expect(summitLines.some((l) => l.text.includes('问心无愧'))).toBe(true);

    // 48 项仙途图鉴文案与 41+ 称号名表完整
    const codexText = getCodexText(t);
    expect(Object.keys(codexText)).toHaveLength(48);
    for (const [id, entry] of Object.entries(codexText)) {
      expect(entry.name, `codex ${id} name`).toBeTruthy();
      expect(entry.desc, `codex ${id} desc`).toBeTruthy();
    }
    const titleNames = getCodexTitleNames(t);
    expect(Object.keys(titleNames).length).toBeGreaterThanOrEqual(41);
    for (const key of [
      'tower_floor_5',
      'tower_floor_15',
      'gear_enchant',
      'world_explorer',
      'expedition_clear',
      'cave_themes',
      'road_tier_5',
      'leviathan_slayer',
      'body_merge',
      'gear_ascend',
      'star_emperor',
      'cave_realm_cap',
    ]) {
      expect(codexText[key]?.name).toBeTruthy();
      expect(codexText[key]?.desc).toBeTruthy();
    }
    for (const titleKey of [
      'spire_scout',
      'spire_warden',
      'rune_artisan',
      'realm_wanderer',
      'expedition_marshal',
      'sanctum_lord',
      'dao_devotee',
      'tide_vanquisher',
      'body_sovereign',
      'immortal_forger',
      'primordial_dao',
      'sanctum_apex',
    ]) {
      expect(titleNames[titleKey]).toBeTruthy();
    }
  });

  test('三大地域山河奇遇（赤霞原/北冥寒渊/万妖林）节点文案、线索答案、双结局与缺失选择兜底完整', () => {
    const metas = getRegionalQuestsMeta(t);
    expect(REGIONAL_MYSTERY_SIDES).toEqual([
      'chixia_furnace',
      'beiming_blade',
      'wanyao_bell',
    ]);
    expect(CHIXIA_FURNACE_NODES).toHaveLength(3);
    expect(BEIMING_BLADE_NODES).toHaveLength(3);
    expect(WANYAO_BELL_NODES).toHaveLength(3);

    for (const side of REGIONAL_MYSTERY_SIDES) {
      const meta = metas[side];
      expect(meta.title).toBeTruthy();
      expect(meta.rumor).toBeTruthy();
      expect(meta.essenceBonus).toBeGreaterThan(0);
      for (const id of meta.nodes) {
        expect(nodes[id]?.name, `${id} name`).toBeTruthy();
        expect(nodes[id]?.place, `${id} place`).toBeTruthy();
      }

      // 缺少前置抉择时，试炼与终章不静默回退到第一支。
      const missingPuzzle = storyLines(
        meta.puzzleNode,
        nodes[meta.puzzleNode],
        {
          [meta.startNode]: { clears: 1, pick: '' },
          [meta.puzzleNode]: { clears: 1, pick: '' },
        },
      );
      expect(missingPuzzle.some((l) => l.text.includes('无法读取'))).toBe(true);

      const missingEnd = storyLines(meta.endNode, nodes[meta.endNode], {
        [meta.startNode]: { clears: 1, pick: '' },
        [meta.endNode]: { clears: 1 },
      });
      expect(missingEnd.some((l) => l.text.includes('无法读取'))).toBe(true);
    }
  });

  test('节点与问心阶上的敌人都有名字与画像', () => {
    const enemies = new Set([
      ...content.nodes.flatMap((node) => node.enemies || []),
      ...content.step_enemies,
    ]);
    const problems = [];
    for (const id of enemies) {
      if (!enemyNames[id]) problems.push(`${id}: 没有名字`);
      if (!hasEnemyArt(id)) problems.push(`${id}: 没有画像`);
    }
    expect(problems).toEqual([]);
  });

  test('剧情里的人物都有立绘或敌人画像', () => {
    const problems = [];
    for (const [who, person] of Object.entries(cast)) {
      if (person.portrait && !hasPortrait(person.portrait)) {
        problems.push(`${who}: 没有立绘 ${person.portrait}`);
      }
      if (person.enemy && !hasEnemyArt(person.enemy)) {
        problems.push(`${who}: 没有敌人画像 ${person.enemy}`);
      }
    }
    expect(problems).toEqual([]);
  });

  test('章节、机缘、奖励的法宝与丹符都有文案', () => {
    expect(getChapterText(t)).toHaveLength(content.chapters);
    const keys = getKeyText(t);
    const relics = getRelicText(t);
    const potions = getPotionText(t);
    const problems = [];
    for (const key of content.break_keys) {
      if (!keys[key]?.name) problems.push(`机缘 ${key}`);
    }
    for (const node of content.nodes) {
      if (node.key && !keys[node.key]?.name) problems.push(`机缘 ${node.key}`);
      if (node.relic && !relics[node.relic]?.name) {
        problems.push(`法宝 ${node.relic}`);
      }
      for (const potion of node.potions || []) {
        if (!potions[potion]?.name) problems.push(`丹符 ${potion}`);
      }
    }
    for (const potion of content.potions) {
      if (!potions[potion]?.name) problems.push(`丹符 ${potion}`);
    }
    expect(problems).toEqual([]);
  });

  test('洞府、祭炼路数、丹方、灵兽、饵料、丹药、灵药、灵种与天象都有文案', () => {
    const tables = {
      signs: getSignText(t),
      rooms: getRoomText(t),
      refine_kinds: getRefineKindText(t, {}),
      elixirs: getElixirText(t, {}, 0),
      beasts: getBeastText(t),
      baits: getBaitText(t),
      pills: getPillText(t),
      crops: getCropText(t),
    };
    const problems = [];
    for (const [table, text] of Object.entries(tables)) {
      for (const id of content[table]) {
        if (!text[id]?.name) problems.push(`${table}: ${id}`);
      }
    }
    const rares = getRareText(t);
    for (const id of content.rares) {
      if (!rares[id]) problems.push(`rares: ${id}`);
    }
    expect(problems).toEqual([]);
  });

  test('斗法与九幽秘境的法宝、法术、场地、境域、祝福与天赋都有文案', () => {
    const weaponNames = getWeaponNames(t);
    const weaponText = getWeaponText(t);
    const skillNames = getSkillNames(t);
    const skillText = getSkillText(t);
    const biomeNames = getBiomeNames(t);
    const poolNames = getFloorPoolNames(t);
    const blessings = getBlessingText(t);
    const talents = getTalentText(t);
    const problems = [];

    for (const id of new Set([
      ...Object.keys(doufaContent.weapons),
      ...doufaContent.weapon_pool,
    ])) {
      if (!weaponNames[id]) problems.push(`weapon name: ${id}`);
      if (!weaponText[id]) problems.push(`weapon desc: ${id}`);
    }

    const skillIds = new Set([
      ...Object.values(doufaContent.classes).map((c) => c.skill.kind),
      ...Object.keys(doufaContent.skills || {}),
    ]);
    for (const id of skillIds) {
      if (!skillNames[id]) problems.push(`skill name: ${id}`);
      if (!skillText[id]) problems.push(`skill desc: ${id}`);
    }

    for (const id of Object.keys(doufaContent.rooms)) {
      if (!biomeNames[id]) problems.push(`biome: ${id}`);
    }

    for (const id of ['mist', 'flame', 'nether', 'wanyao', 'jiuyou']) {
      if (!poolNames[id]) problems.push(`floor pool: ${id}`);
    }

    for (const b of doufaContent.blessings) {
      if (!blessings[b.id]?.name) problems.push(`blessing name: ${b.id}`);
      if (!blessings[b.id]?.desc) problems.push(`blessing desc: ${b.id}`);
    }

    for (const tal of doufaContent.talents) {
      if (!talents[tal.id]?.name) problems.push(`talent name: ${tal.id}`);
      if (!talents[tal.id]?.desc) problems.push(`talent desc: ${tal.id}`);
    }

    expect(problems).toEqual([]);
  });
});
