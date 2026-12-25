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

import { formatAmount } from '../../sect/parts';
import { getKeyText, getNodeText, getSignText } from './text';
import {
  getBeastStageNames,
  getBeastText,
  getElixirText,
  getEquipQualityText,
  getEquipSlotText,
  getGradeNames,
  getRoomText,
} from '../cave/text';

// 历练之外的事(通过节点、登上问心阶、突破、参悟)写成几句话，显示在台面上方。
export function heroEventLines(events, t, text, sectText) {
  const nodes = getNodeText(t);
  const keys = getKeyText(t);
  const rooms = getRoomText(t);
  const elixirs = getElixirText(t, {}, 0);
  const gearSlots = getEquipSlotText(t);
  const gearQualities = getEquipQualityText(t);
  const grades = getGradeNames(t);
  const beasts = getBeastText(t);
  const stages = getBeastStageNames(t);
  const signs = getSignText(t);
  const lines = [];
  const gains = [];
  let essenceTotal = 0;
  let hasEssenceEvent = false;
  for (const ev of events || []) {
    switch (ev.k) {
      case 'hero_exp': {
        // 抚灵临近瓶颈时实收可能不到一点，整数 n 会截掉小数。
        const amount = ev.exp ?? ev.n ?? 0;
        const n = Number.isInteger(amount)
          ? formatAmount(amount)
          : amount.toLocaleString(undefined, { maximumSignificantDigits: 4 });
        gains.push(t('修为 +{{n}}', { n }));
        break;
      }
      case 'hero_tower':
        lines.push(
          (ev.v ?? 0) > 0
            ? t('星渊塔 · 第 {{n}} 层首领通关', { n: ev.n ?? 0 })
            : t('星渊塔 · 第 {{n}} 层通关', { n: ev.n ?? 0 }),
        );
        break;
      case 'hero_tower_milestone':
        lines.push(t('wendao.towerIntel.event', { floor: ev.n }));
        gains.push(
          t('wendao.towerIntel.reward', {
            stone: ev.stone ?? 0,
            herb: ev.herb ?? 0,
            exp: (ev.exp ?? 0).toLocaleString(undefined, {
              maximumFractionDigits: 2,
            }),
          }),
        );
        break;
      case 'hero_tower_jump':
        lines.push(
          t('wendao.towerJump.event', {
            defaultValue:
              '星枢跃层 · 已跃至第 {{to}} 层，扫荡获得灵石 +{{stone}}、器魂 +{{essence}}',
            to: ev.n,
            stone: formatAmount(ev.stone),
            essence: formatAmount(ev.essence),
          }),
        );
        break;
      case 'hero_forge_temper':
        lines.push(t('wendao.forgePity.tempered'));
        break;
      case 'hero_forge_resonance':
        lines.push(
          t('wendao.forgePity.triggered', { quality: gearQualities[ev.v] }),
        );
        break;
      case 'hero_gear_drop':
        lines.push(
          t('获得{{quality}}{{slot}}', {
            quality: gearQualities[ev.v ?? 0] || t('本命法器'),
            slot: gearSlots[ev.s]?.name || ev.s,
          }),
        );
        break;
      case 'hero_gear_overflow':
        lines.push(
          t('行囊已满，{{quality}}{{slot}}熔炼为器魂 +{{n}}', {
            quality: gearQualities[ev.v ?? 0] || t('本命法器'),
            slot: gearSlots[ev.s]?.name || ev.s,
            n: formatAmount(ev.n ?? 0),
          }),
        );
        break;
      case 'hero_essence':
        essenceTotal += ev.n ?? 0;
        hasEssenceEvent = true;
        break;
      case 'basin':
        essenceTotal += ev.n ?? 0;
        hasEssenceEvent = true;
        lines.push(t('聚宝盆收取灵石 +{{n}}', { n: formatAmount(ev.v ?? 0) }));
        break;
      case 'batch_dismantle':
        lines.push(
          t('批量熔炼 {{n}} 件法器，获得器魂 +{{ess}}', {
            n: ev.n ?? 0,
            ess: formatAmount(ev.v ?? 0),
          }),
        );
        break;
      case 'meridian_reset':
        lines.push(
          t('散功重修，返还器魂 +{{n}}', {
            n: formatAmount(ev.n ?? 0),
          }),
        );
        break;
      case 'res':
        gains.push(
          `${sectText.resources[ev.s]} ${ev.n > 0 ? '+' : '-'}${formatAmount(Math.abs(ev.n))}`,
        );
        break;
      case 'pill':
        gains.push(
          `${sectText.pills[ev.s]?.name} ${ev.n > 0 ? '+' : ''}${ev.n}`,
        );
        break;
      case 'rare':
        gains.push(`${sectText.rares[ev.s]} ${ev.n > 0 ? '+' : ''}${ev.n}`);
        break;
      case 'hero_refine':
        lines.push(
          t('祭炼成功：{{name}} +{{n}}', {
            name: text.relics[ev.s]?.name,
            n: ev.n,
          }),
        );
        break;
      case 'hero_refine_fail':
        lines.push(
          t('祭炼未成：{{name}}，下一次成功率 +{{n}}%', {
            name: text.relics[ev.s]?.name,
            n: ev.n,
          }),
        );
        break;
      case 'hero_brew':
        lines.push(t('{{name}}开炉了', { name: elixirs[ev.s]?.name }));
        break;
      case 'hero_stoke':
        lines.push(
          t('调过了火，{{name}}的品质会更好', { name: elixirs[ev.s]?.name }),
        );
        break;
      case 'hero_elixir':
        lines.push(
          t('丹成：{{grade}}{{name}} × {{n}}', {
            grade: grades[ev.v || 0],
            name: elixirs[ev.s]?.name,
            n: ev.n,
          }),
        );
        break;
      case 'hero_brew_fail':
        lines.push(
          t('武火太旺，{{name}}炸炉了，材料化作一缕青烟', {
            name: elixirs[ev.s]?.name,
          }),
        );
        break;
      case 'hero_take':
        lines.push(
          t('服下{{grade}}{{name}}', {
            grade: grades[ev.v || 0],
            name: elixirs[ev.s]?.name,
          }),
        );
        break;
      case 'hero_temper':
        gains.push(t('最大生命 +{{n}}', { n: ev.n }));
        break;
      case 'hero_buff':
        gains.push(t('药力持续 {{n}} 场', { n: ev.n }));
        break;
      case 'hero_golden':
        lines.push(
          t('金丹九转，开战力量永久 +1（已服 {{n}} 颗）', { n: ev.n }),
        );
        break;
      case 'hero_beast_egg':
        lines.push(t('引来了一颗灵兽蛋，过几个小时孵化'));
        break;
      case 'hero_beast_hatch':
        lines.push(
          t('灵兽蛋孵化了：是一只{{name}}', { name: beasts[ev.s]?.name }),
        );
        break;
      case 'hero_beast_level':
        lines.push(
          t('{{name}}长到了 {{n}} 级', { name: beasts[ev.s]?.name, n: ev.n }),
        );
        break;
      case 'hero_beast_pet':
        if (ev.n > 0) gains.push(t('亲密 {{n}}', { n: `+${ev.n}` }));
        if (ev.exp > 0) gains.push(t('灵兽经验 +{{n}}', { n: ev.exp }));
        break;
      case 'hero_beast_fed':
        gains.push(t('灵兽经验 +{{n}}', { n: ev.n ?? 0 }));
        break;
      case 'hero_beast_feed_batch':
        lines.push(`${t('一键喂满今日次数')} × ${ev.n ?? 0}`);
        break;
      case 'hero_beast_play':
        lines.push(
          t('和{{name}}玩了一会儿，亲密 {{n}}', {
            name: beasts[ev.s]?.name,
            n: ev.n,
          }),
        );
        break;
      case 'hero_beast_evolve':
        lines.push(
          t('{{name}}进化成了{{stage}}', {
            name: beasts[ev.s]?.name,
            stage: stages[ev.n],
          }),
        );
        break;
      case 'hero_beast_awaken':
        lines.push(
          t('{{name}}（#{{id}}）觉醒至 {{n}} 阶', {
            name: beasts[ev.s]?.name || t('未知灵兽'),
            id: ev.v,
            n: ev.n,
          }),
        );
        break;
      case 'hero_beast_release':
        lines.push(t('{{name}}回到了山林', { name: beasts[ev.s]?.name }));
        break;
      case 'hero_layer':
        lines.push(t('修为精进，连破 {{n}} 层', { n: ev.n }));
        break;
      case 'hero_bottleneck':
        lines.push(t('已修到第九层圆满，可以尝试突破'));
        break;
      case 'hero_relic':
        lines.push(t('获得法宝：{{name}}', { name: text.relics[ev.s]?.name }));
        break;
      case 'hero_potion':
        lines.push(t('获得丹符：{{name}}', { name: text.potions[ev.s]?.name }));
        break;
      case 'hero_key':
        lines.push(t('获得机缘：{{name}}', { name: keys[ev.s]?.name }));
        break;
      case 'hero_card':
        lines.push(t('收下功法：{{name}}', { name: text.cards[ev.s] }));
        break;
      case 'hero_salvage':
        lines.push(
          t('拆解：{{name}}', {
            name: `${text.cards[ev.s]}${ev.v ? '+' : ''}`,
          }),
        );
        break;
      case 'hero_upgrade':
        lines.push(t('参悟：{{name}}', { name: `${text.cards[ev.s]}+` }));
        break;
      case 'hero_realm':
        lines.push(
          t('突破成功，晋入{{realm}}', { realm: sectText.realms[ev.n] }),
        );
        break;
      case 'hero_break_fail':
        lines.push(t('突破失败，损失了一部分修为，机缘还在'));
        break;
      case 'hero_clear':
        if (nodes[ev.s]) lines.unshift(nodes[ev.s].name);
        break;
      case 'hero_step':
        lines.unshift(t('登上问心阶第 {{n}} 级', { n: ev.n }));
        break;
      case 'hero_trial':
        lines.unshift(
          t('周天试炼第 {{n}} 关「{{sign}}」过关', {
            n: ev.n,
            sign: signs[ev.s]?.name,
          }),
        );
        break;
      case 'hero_trial_week':
        lines.push(
          t('本周三关全过，开启周天宝箱（已有 {{n}} 周全过）', { n: ev.n }),
        );
        break;
      case 'hero_room':
        lines.push(
          ev.n === 1
            ? t('洞府开辟了{{name}}', { name: rooms[ev.s]?.name })
            : t('{{name}}扩建到 {{n}} 级', {
                name: rooms[ev.s]?.name,
                n: ev.n,
              }),
        );
        break;
      case 'hero_steps_open':
        lines.push(t('宗主令背面亮起一道新的纹路：山门后的问心阶开放了'));
        break;
      default:
    }
  }
  if (hasEssenceEvent) {
    gains.push(
      t('器魂 {{sign}}{{n}}', {
        sign: essenceTotal > 0 ? '+' : essenceTotal < 0 ? '-' : '',
        n: formatAmount(Math.abs(essenceTotal)),
      }),
    );
  }
  return { lines, gains };
}
