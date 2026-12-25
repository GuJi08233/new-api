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

// 斗法的文案：标识与 pkg/doufa/content.json 一致。敌人的名字沿用九幽秘境的(dungeon/text.js 的 getEnemyNames)。
// 文案写成字面量 t() 调用，i18n 工具才能找到。
import { content } from './engine';

export const getWeaponNames = (t) => ({
  sword: t('长剑'),
  flying_sword: t('飞剑'),
  talisman: t('符箓'),
  spear: t('长枪'),
  thunder: t('雷印'),
  fan: t('清风扇'),
  bell: t('镇魂钟'),
  halberd: t('玄天戟'),
  whip: t('捆仙索'),
  chakram: t('日月双轮'),
  staff: t('降魔禅杖'),
});

export const getWeaponText = (t) => ({
  sword: t('近战挥砍身前一片，不耗灵力，还能打掉扇面里飞来的弹'),
  flying_sword: t('远程，穿透一个敌人，每发耗 {{n}} 点灵力', {
    n: content.weapons.flying_sword?.cost ?? 2,
  }),
  talisman: t('远程，一次三张散开，每次耗 {{n}} 点灵力', {
    n: content.weapons.talisman?.cost ?? 3,
  }),
  spear: t('近战直刺，够得远但扇面窄，不耗灵力'),
  thunder: t('远程，打中炸开、波及周围的敌人，每发耗 {{n}} 点灵力', {
    n: content.weapons.thunder?.cost ?? 6,
  }),
  fan: t('远程，扇出五道灵风击退并穿透敌人，每次耗 {{n}} 点灵力', {
    n: content.weapons.fan?.cost ?? 2,
  }),
  bell: t('近战震响周身一圈，重击并震退四方敌众、震散飞弹，不耗灵力'),
  halberd: t('近战长柄重劈，横扫范围极远且力沉势猛，不耗灵力'),
  whip: t('中远距灵索横扫，节奏迅捷、扇面宽广，能穿透鞭击众敌并荡开飞弹'),
  chakram: t('远程，齐射两枚穿刺回旋双轮，疾速破阵，每次耗 {{n}} 点灵力', {
    n: content.weapons.chakram?.cost ?? 2,
  }),
  staff: t('近战重杖横扫，宽幅气浪震飞敌众并击碎飞弹，不耗灵力'),
});

export const getSkillNames = (t) => ({
  quake: t('震地'),
  nova: t('焚天'),
  blades: t('剑阵'),
  frost_ring: t('玄冰环'),
  thunder_seal: t('九霄雷印'),
  lotus_ward: t('青莲护体'),
  meteor_fall: t('陨星坠'),
  shadow_step: t('踏影连斩'),
  sword_rain: t('万剑归宗'),
  void_nova: t('归墟星爆'),
});

export const getSkillText = (t) => ({
  quake: t('身边一圈伤害并击退，顺手打掉近处的飞弹'),
  nova: t('向四周放出一圈火球'),
  blades: t('几把飞剑绕身旋转，碰到的敌人受伤，飞弹被打掉'),
  frost_ring: t('寒气环扫周身并清掉飞弹，伤敌的同时令其迟缓'),
  thunder_seal: t('引天雷劈落至多四名近敌，落雷处激荡波及周遭'),
  lotus_ward: t('绽开青莲回气疗伤，添一层护心并震开近敌与飞弹'),
  meteor_fall: t('召三道星陨先后坠落，延迟蓄势后引发大范围炽烈重击'),
  shadow_step: t('化影疾穿敌阵，期间免伤并沿途连斩三记、劈碎近身飞弹'),
  sword_rain: t('召十道穿刺灵剑结阵齐发，朝前方敌群聚拢疾射'),
  void_nova: t('引爆归墟星潮震荡周身，重创并迟缓击退众敌，同时清空圈内敌弹'),
});

// 斗法新增首领与阵眼名称（与 dungeon/text.js 的 getEnemyNames 合并使用）。
export const getDoufaEnemyNames = (t) => ({
  array_warden: t('守阵古尊'),
  array_node: t('阵眼'),
  mirror_cultivator: t('道友虚影'),
  leviathan: t('沧溟古鲲'),
  training_dummy: t('心魔木桩'),
});

// 出战灵兽名称与本命主动技文案（标识与 pkg/doufa BeastSetup.Kind 一致）。
export const getBeastNames = (t) => ({
  baihu: t('白虎'),
  lu: t('青鹿'),
  gui: t('玄龟'),
  que: t('赤雀'),
  yuan: t('石猿'),
  hu: t('九尾灵狐'),
});

export const getBeastSkillNames = (t) => ({
  baihu: t('金刃疾袭'),
  lu: t('生息甘露'),
  gui: t('玄冥灵盾'),
  que: t('离火羽雨'),
  yuan: t('撼地重震'),
  hu: t('九尾幻炎'),
});

// 斗法场地名称，标识与 pkg/doufa/content.json 的 rooms 一致。
export const getBiomeNames = (t) => ({
  glade: t('青林空地'),
  cavern: t('赤炎溶洞'),
  ruins: t('古修遗迹'),
  bamboo: t('翠竹幽林'),
  altar: t('古道祭坛'),
  frost: t('寒渊冰狱'),
});

// 秘境每一重的境域名，标识与 pkg/doufa 的 floorPools 一致。
export const getFloorPoolNames = (t) => ({
  mist: t('迷雾林'),
  flame: t('赤炎窟'),
  nether: t('幽冥渊'),
  wanyao: t('万妖谷'),
  jiuyou: t('九幽殿'),
});

// 秘境斗法里每一步能进的房间。
export const getRoomText = (t) => ({
  fight: { name: t('战斗'), desc: t('两三波敌人，打完有时给一样祝福') },
  elite: { name: t('精英'), desc: t('敌人更多，最后一波有精英，打完必给祝福') },
  treasure: { name: t('宝库'), desc: t('二选一，换一件法宝') },
  rest: { name: t('静修'), desc: t('回复三成五的生命') },
  shrine: { name: t('祠堂'), desc: t('三选一的祝福，不用打') },
  altar: { name: t('神秘祭坛'), desc: t('古老祭坛奇遇，三项抉择无需战斗') },
  boss: { name: t('首领'), desc: t('这一重的首领，打倒后回血进下一重') },
});

// 劫数挑战等级(0..3)：提高敌人血量与伤害，按比例加成道韵与宗门带回材料，不影响游戏币规则。
export const getTribulationLevels = (t) => [
  { level: 0, name: t('常境'), hpPct: 0, dmgPct: 0, crystalPct: 0 },
  { level: 1, name: t('一劫'), hpPct: 15, dmgPct: 12, crystalPct: 20 },
  { level: 2, name: t('二劫'), hpPct: 30, dmgPct: 24, crystalPct: 40 },
  { level: 3, name: t('三劫'), hpPct: 45, dmgPct: 36, crystalPct: 60 },
];

// 神秘祭坛三项奇遇文案。
export const getAltarText = (t) => ({
  blood_pact: {
    name: t('血祭秘法'),
    desc: t('献祭 20% 当前生命，随机获得 1 项未拥有祝福'),
  },
  spirit_spring: {
    name: t('幽泉涤魂'),
    desc: t('回复 25% 生命上限与 50% 灵力上限'),
  },
  soul_forge: {
    name: t('魂火淬器'),
    desc: t('获得 +1 次退路（至多额外 +2）与 +15 灵珠'),
  },
});

// 道韵天赋：数值取自 content.json，与服务端算的加成一致。名字沿用旧版秘境的「筑体」「调息」「福缘」。
export const getTalentText = (t) => {
  const talents = Object.fromEntries(content.talents.map((x) => [x.id, x]));
  return {
    vitality: {
      name: t('筑体'),
      desc: t('每级生命上限 +{{n}}', { n: talents.vitality?.mods?.vigor ?? 8 }),
    },
    might: {
      name: t('锋芒'),
      desc: t('每级伤害 +{{n}}%', { n: talents.might?.mods?.damage ?? 4 }),
    },
    fleet: {
      name: t('轻身'),
      desc: t('每级移速 +{{n}}%', { n: talents.fleet?.mods?.speed ?? 3 }),
    },
    spirit: {
      name: t('聚气'),
      desc: t('每级灵力回复 +{{n}}%', { n: talents.spirit?.mods?.regen ?? 15 }),
    },
    anchor: { name: t('定魂'), desc: t('每级多一次退路') },
    medic: {
      name: t('调息'),
      desc: t('静修多回复 {{n}}% 生命上限', { n: talents.medic?.rest ?? 10 }),
    },
    fortune: { name: t('福缘'), desc: t('开局获得一样随机祝福') },
    tempo: {
      name: t('疾行'),
      desc: t('每级法宝与身法冷却各 -{{n}}%', {
        n: talents.tempo?.mods?.haste ?? 5,
      }),
    },
    focus_mind: {
      name: t('灵悟'),
      desc: t('每级法术冷却 -{{n}}%', {
        n: talents.focus_mind?.mods?.focus ?? 6,
      }),
    },
    iron_will: {
      name: t('道心'),
      desc: t('每间房额外获得 {{n}} 层护心', {
        n: talents.iron_will?.mods?.ward ?? 1,
      }),
    },
  };
};

// 营地出征页展示已点出的道韵天赋合计，数值直接来自服务端的 catalog.talents。
export function activeTalentEffects(talents, owned, t) {
  if (!talents?.length || !owned) return [];
  const lines = [];
  for (const talent of talents) {
    const level = Math.min(owned[talent.id] || 0, talent.costs?.length || 0);
    if (level <= 0) continue;
    const mods = talent.mods || {};
    if (mods.vigor) lines.push(t('生命 +{{n}}', { n: mods.vigor * level }));
    if (mods.damage) lines.push(t('伤害 +{{n}}%', { n: mods.damage * level }));
    if (mods.speed) lines.push(t('移速 +{{n}}%', { n: mods.speed * level }));
    if (mods.haste)
      lines.push(t('法宝冷却 -{{n}}%', { n: mods.haste * level }));
    if (mods.dodge)
      lines.push(t('身法冷却 -{{n}}%', { n: mods.dodge * level }));
    if (mods.focus)
      lines.push(t('法术冷却 -{{n}}%', { n: mods.focus * level }));
    if (mods.regen) lines.push(t('回灵 +{{n}}%', { n: mods.regen * level }));
    if (mods.ward) lines.push(t('护心 ×{{n}}', { n: mods.ward * level }));
    if (talent.retreats)
      lines.push(t('退路 +{{n}}', { n: talent.retreats * level }));
    if (talent.rest) lines.push(t('静修 +{{n}}%', { n: talent.rest * level }));
    if (talent.blessings)
      lines.push(t('开局祝福 +{{n}}', { n: talent.blessings * level }));
  }
  return lines;
}

// 秘境进行中把服务端算好的总加成(天赋 + 祝福)按非零项列出，不重复前端公式；生命上限已在生命条上展示。
export function activeModsList(mods, t) {
  if (!mods) return [];
  const items = [];
  if (mods.damage) items.push(t('伤害 +{{n}}%', { n: mods.damage }));
  if (mods.speed) items.push(t('移速 +{{n}}%', { n: mods.speed }));
  if (mods.haste) items.push(t('法宝冷却 -{{n}}%', { n: mods.haste }));
  if (mods.pierce) items.push(t('穿透 +{{n}}', { n: mods.pierce }));
  if (mods.regen) items.push(t('回灵 +{{n}}%', { n: mods.regen }));
  if (mods.dodge) items.push(t('身法冷却 -{{n}}%', { n: mods.dodge }));
  if (mods.focus) items.push(t('法术冷却 -{{n}}%', { n: mods.focus }));
  if (mods.reach) items.push(t('近战范围 +{{n}}%', { n: mods.reach }));
  if (mods.ward) items.push(t('护心 ×{{n}}', { n: mods.ward }));
  return items;
}

export function riftEffectText(effects, t) {
  const parts = activeModsList(effects, t);
  if (effects.room_heal_pct) {
    parts.push(t('wendao.riftSynergy.heal', { n: effects.room_heal_pct }));
  }
  return parts.join(' · ');
}

// 静修房文案：按服务端算好的回复比例与实际回血量显示，包含调息天赋。
export function restRoomDesc(session, fallback, t) {
  if (!session || typeof session.rest_heal_pct !== 'number') return fallback;
  if (session.rest_heal_hp > 0) {
    return t('回复 {{pct}}% 生命（+{{hp}}）', {
      pct: session.rest_heal_pct,
      hp: session.rest_heal_hp,
    });
  }
  return t('回复 {{pct}}% 生命（生命已满）', { pct: session.rest_heal_pct });
}

// 祝福：数值取自 content.json，与服务端算的加成一致。
export const getBlessingText = (t) => {
  const mods = Object.fromEntries(content.blessings.map((b) => [b.id, b.mods]));
  return {
    edge: {
      name: t('锋锐'),
      desc: t('伤害 +{{n}}%', { n: mods.edge?.damage ?? 20 }),
    },
    swift: {
      name: t('迅捷'),
      desc: t('移速 +{{n}}%', { n: mods.swift?.speed ?? 12 }),
    },
    haste: {
      name: t('连珠'),
      desc: t('法宝冷却 -{{n}}%', { n: mods.haste?.haste ?? 18 }),
    },
    pierce: {
      name: t('穿云'),
      desc: t('飞弹多穿透 {{n}} 个敌人', { n: mods.pierce?.pierce ?? 1 }),
    },
    spring: {
      name: t('回元'),
      desc: t('灵力回复 +{{n}}%', { n: mods.spring?.regen ?? 60 }),
    },
    vigor: {
      name: t('铁骨'),
      desc: t('生命上限 +{{n}}', { n: mods.vigor?.vigor ?? 25 }),
    },
    dash: {
      name: t('疾风'),
      desc: t('身法冷却 -{{n}}%', { n: mods.dash?.dodge ?? 35 }),
    },
    focus: {
      name: t('凝神'),
      desc: t('法术冷却 -{{n}}%', { n: mods.focus?.focus ?? 30 }),
    },
    reach: {
      name: t('长锋'),
      desc: t('近战范围 +{{n}}%', { n: mods.reach?.reach ?? 25 }),
    },
    ward: { name: t('护心'), desc: t('每间房挡掉第一次伤害') },
    fury: {
      name: t('狂澜'),
      desc: t('伤害 +{{dmg}}%，法宝冷却 -{{haste}}%', {
        dmg: mods.fury?.damage ?? 15,
        haste: mods.fury?.haste ?? 10,
      }),
    },
    gale: {
      name: t('御风'),
      desc: t('移速 +{{speed}}%，身法冷却 -{{dodge}}%', {
        speed: mods.gale?.speed ?? 10,
        dodge: mods.gale?.dodge ?? 12,
      }),
    },
    aegis: {
      name: t('玄盾'),
      desc: t('生命上限 +{{vigor}}，每间房多挡 {{ward}} 次伤害', {
        vigor: mods.aegis?.vigor ?? 30,
        ward: mods.aegis?.ward ?? 1,
      }),
    },
    lotus: {
      name: t('灵莲'),
      desc: t('灵力回复 +{{regen}}%，法术冷却 -{{focus}}%', {
        regen: mods.lotus?.regen ?? 40,
        focus: mods.lotus?.focus ?? 12,
      }),
    },
    lance: {
      name: t('破军'),
      desc: t('飞弹穿透 +{{pierce}}，近战范围 +{{reach}}%', {
        pierce: mods.lance?.pierce ?? 1,
        reach: mods.lance?.reach ?? 20,
      }),
    },
    balance: {
      name: t('太和'),
      desc: t('伤害 +{{dmg}}%，生命上限 +{{vigor}}，移速 +{{speed}}%', {
        dmg: mods.balance?.damage ?? 10,
        vigor: mods.balance?.vigor ?? 20,
        speed: mods.balance?.speed ?? 6,
      }),
    },
    star_pierce: {
      name: t('星矢穿云'),
      desc: t('飞弹穿透 +{{pierce}}，伤害 +{{dmg}}%', {
        pierce: mods.star_pierce?.pierce ?? 2,
        dmg: mods.star_pierce?.damage ?? 10,
      }),
    },
    gale_step: {
      name: t('御风逐影'),
      desc: t('移速 +{{speed}}%，身法冷却 -{{dodge}}%', {
        speed: mods.gale_step?.speed ?? 15,
        dodge: mods.gale_step?.dodge ?? 15,
      }),
    },
    jade_barrier: {
      name: t('玄玉护体'),
      desc: t('生命上限 +{{vigor}}，每间房多挡 {{ward}} 次伤害', {
        vigor: mods.jade_barrier?.vigor ?? 35,
        ward: mods.jade_barrier?.ward ?? 2,
      }),
    },
    void_focus: {
      name: t('太虚凝神'),
      desc: t('法术冷却 -{{focus}}%，灵力回复 +{{regen}}%', {
        focus: mods.void_focus?.focus ?? 20,
        regen: mods.void_focus?.regen ?? 25,
      }),
    },
  };
};
