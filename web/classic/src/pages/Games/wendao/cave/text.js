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

// 洞府的文案：屋子的名字与说明。标识与 pkg/wendao/cave.go 一致；文案写成字面量 t() 调用，i18n 工具才能找到。

// 图鉴与顾问使用扁平键，禁止按点号逐级查找时读到原型上的同名字段。
export const meridianCodexText = (translate) => (key, options) =>
  translate(key, { ...options, keySeparator: false });

export const getCaveThemeMeta = (t) => ({
  qinglan: { name: t('青岚幽谷'), desc: t('青山云岚，灵雾绕谷') },
  chixia: { name: t('赤霞丹峰'), desc: t('晚霞映峰，丹炉生辉') },
  beiming: { name: t('北冥雪阁'), desc: t('寒月映雪，冰晶凝神') },
  wanyao: { name: t('万妖灵林'), desc: t('古竹翠林，流萤逐影') },
  guixu: { name: t('归墟星殿'), desc: t('星环悬空，万象归墟') },
});

export const getRoomText = (t) => ({
  quiet: {
    name: t('静室'),
    desc: t('闭关打坐的地方，主角闭关更快，与宗门聚灵阵的加成相加'),
  },
  spring: {
    name: t('灵泉'),
    desc: t('引地脉灵泉淬洗肉身，主角的最大生命更多'),
  },
  furnace: {
    name: t('丹室'),
    desc: t(
      '主角亲自开炉的地方，炼自己服的丹，等级越高丹方越多、品质越好；战斗用的丹符也能在这里炼',
    ),
  },
  forge: {
    name: t('器室'),
    desc: t('祭炼法宝的地方，法宝最多祭炼到器室的等级'),
  },
  den: {
    name: t('兽苑'),
    desc: t('养灵兽的地方，等级越高能养的灵兽越多，灵兽也能练得越高'),
  },
});

// pkg/wendao/elixir.go FurnaceSlots. Never allocate placeholders from an
// unbounded snapshot value. Older snapshots may omit the slot table.
export const MAX_FURNACES = 3;
export const MAX_ELIXIR_STACK = 99;
export function furnaceSlots(level, rules, reported) {
  if (!Number.isSafeInteger(level) || level < 1) return 0;
  const slots = reported ?? rules?.slots?.[level];
  if (slots == null) return level >= 9 ? MAX_FURNACES : level >= 5 ? 2 : 1;
  return Number.isSafeInteger(slots) && slots > 0 && slots <= MAX_FURNACES
    ? slots
    : 0;
}

// roomEffect 是一间屋子在 level 级的效果，写成一句短话；0 级是还没建。
export function roomEffect(t, info, room, level) {
  const cave = info?.cave ?? {};
  if (!Number.isSafeInteger(level) || level <= 0) return t('尚未开辟');
  const safeValue = (value, fallback) =>
    Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  const maxRefine =
    Number.isSafeInteger(info?.refine?.steps?.length) &&
    info.refine.steps.length > 0
      ? info.refine.steps.length
      : 10;
  const quietPct = safeValue(cave.quiet_pct, 6);
  const springHP = safeValue(cave.spring_hp, 3);
  const furnaceScore = safeValue(info?.elixir?.furnace_score, 4);
  const beastSlots =
    Number.isSafeInteger(info?.beast?.slots?.[level]) &&
    info.beast.slots[level] >= 0
      ? info.beast.slots[level]
      : 1 + Math.floor(level / 4);
  const stageLevels = Array.isArray(info?.beast?.stage_levels)
    ? info.beast.stage_levels
    : [];
  const beastStep = safeValue(info?.beast?.den_level_cap, 3) || 3;
  const beastCap = safeValue(stageLevels.at(-1), 30) || 30;
  switch (room) {
    case 'quiet':
      return t('闭关 +{{n}}%', { n: quietPct * level });
    case 'spring':
      return t('最大生命 +{{n}}', { n: springHP * level });
    case 'furnace':
      return t('丹炉 {{n}} 座 · 品质 +{{s}}', {
        n: furnaceSlots(level, info?.elixir),
        s: furnaceScore * level,
      });
    case 'forge':
      return t('法宝最多祭炼到 +{{n}}', {
        n: Math.min(level, maxRefine),
      });
    case 'den':
      return t('灵兽 {{n}} 只 · 等级上限 {{cap}}', {
        n: beastSlots,
        cap: Math.min(beastStep * level, beastCap),
      });
    default:
      return '';
  }
}

// forge.go refineEdgeStep 规定锋路每 5 级提升一次，旧规则缺值时沿用。
const refineEdgeStep = (rules) =>
  Number.isSafeInteger(rules.edge_step) && rules.edge_step > 0
    ? rules.edge_step
    : 5;

// 法宝的祭炼路数：命加生命，御加开战护体，锋每几级加一点力量。
export const getRefineKindText = (t, rules) => ({
  vital: { name: t('命'), desc: t('每级最大生命 +{{n}}', { n: rules.hp }) },
  guard: {
    name: t('御'),
    desc: t('每级开战护体 +{{n}}', { n: rules.block }),
  },
  edge: {
    name: t('锋'),
    desc: t('每 {{n}} 级开战力量 +1', { n: refineEdgeStep(rules) }),
  },
});

// refineEffect 是一件法宝祭炼到 level 级给的加成(戴着才生效)。
export function refineEffect(t, rules, kind, level) {
  if (level <= 0) return t('未祭炼');
  switch (kind) {
    case 'guard':
      return t('开战护体 +{{n}}', { n: rules.block * level });
    case 'edge': {
      const step = refineEdgeStep(rules);
      const n = Math.floor(level / step);
      const left = step - (level % step);
      if (level >= (rules.steps?.length ?? 10))
        return t('开战力量 +{{n}}', { n });
      return t('开战力量 +{{n}}（再祭炼 {{left}} 级 +1）', { n, left });
    }
    default:
      return t('最大生命 +{{n}}', { n: rules.hp * level });
  }
}

// Only these entries from elixir.go have a description and effect in the UI.
const ELIXIR_IDS = ['cuiti', 'jingang', 'longhu', 'wudao', 'jiuzhuan'];
const FIRE_KEYS = ['gentle', 'steady', 'fierce'];

export function furnaceRules(rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) {
    return { recipes: [], fires: [] };
  }
  const recipes = Array.isArray(rules?.recipes)
    ? rules.recipes
        .slice(0, ELIXIR_IDS.length)
        .filter((r) => ELIXIR_IDS.includes(r?.id))
    : [];
  const fires = Array.isArray(rules?.fires)
    ? rules.fires
        .slice(0, FIRE_KEYS.length)
        .filter((f) => FIRE_KEYS.includes(f?.key))
    : [];
  return { ...rules, recipes, fires };
}

// 丹室的丹：名字与说明(按下品、中品、上品的药力)。标识与 pkg/wendao/elixir.go 一致。
export const getElixirText = (t, hero, golden) => ({
  cuiti: {
    name: t('淬体丹'),
    desc: (e) =>
      t(
        '永久增加最大生命：下品 +{{a}}、中品 +{{b}}、上品 +{{c}}；现在的境界最多加到 {{cap}}',
        { a: e[0], b: e[1], c: e[2], cap: hero.temper_cap },
      ),
  },
  jingang: {
    name: t('金刚丹'),
    desc: (e, battles) =>
      t('接下来 {{n}} 场开战护体：下品 +{{a}}、中品 +{{b}}、上品 +{{c}}', {
        n: battles[0],
        a: e[0],
        b: e[1],
        c: e[2],
      }),
  },
  longhu: {
    name: t('龙虎丹'),
    desc: (e, battles) =>
      t('开战力量 +{{n}}，药力管几场：下品 {{a}}、中品 {{b}}、上品 {{c}}', {
        n: e[0],
        a: battles[0],
        b: battles[1],
        c: battles[2],
      }),
  },
  wudao: {
    name: t('悟道丹'),
    desc: (e) =>
      t(
        '马上得到闭关修为：下品 {{a}}、中品 {{b}}、上品 {{c}} 小时；与聚气丹共用冷却',
        { a: e[0], b: e[1], c: e[2] },
      ),
  },
  jiuzhuan: {
    name: t('九转金丹'),
    desc: () =>
      t('永久开战力量 +1，一共只能服 {{n}} 颗；不分品级，没炸炉就是上品', {
        n: golden,
      }),
  },
});

export const getGradeNames = (t) => [t('下品'), t('中品'), t('上品')];

export const getFireText = (t) => ({
  gentle: { name: t('文火'), desc: t('慢一半，品质更好') },
  steady: { name: t('中火'), desc: t('照常') },
  fierce: { name: t('武火'), desc: t('快一半，品质差些，可能炸炉') },
});

// gradeOdds 是品质分 score(不含随机数)出下品、中品、上品的几率(%)：出炉时加一个 0-99 的随机数。
export function gradeOdds(score, rules) {
  const atLeast = (need) =>
    Number.isFinite(score) && Number.isFinite(need)
      ? Math.min(Math.max(score + 100 - need, 0), 100)
      : 0;
  const high = atLeast(rules?.grade_high);
  const mid = Math.max(0, atLeast(rules?.grade_mid) - high);
  return [100 - high - mid, mid, high];
}

// 单收只看当前库存。批收时同一丹方共用余量，随机品级可能让后面的炉子放不下。
export function furnaceClaims(hero, rules, now) {
  const maxStack = rules?.max_stack ?? MAX_ELIXIR_STACK;
  const planned = new Map();
  let readyCount = 0;
  let uncertain = false;
  const furnaces = Array.isArray(hero?.furnaces)
    ? hero.furnaces.slice(0, MAX_FURNACES)
    : [];
  if (!furnaces.length) return { brews: [], readyCount, uncertain };
  const { recipes, fires } = furnaceRules(rules);
  const brews = furnaces.map((brew) => {
    // Keep the server index for collect/stoke even if an earlier entry is missing.
    if (!brew) return { brew, canStoke: false, blocked: [] };
    const recipe = recipes.find((r) => r.id === brew.recipe);
    const canStoke =
      !!recipe &&
      !brew.stoked &&
      now >= brew.stoke_from &&
      now <= brew.stoke_to;
    const claim = { brew, recipe, canStoke, blocked: [] };
    // 已开炉的分数含当日灵潮和开炉快照。旧数据缺分时，概率展示和丹囊容量判断共用同一估算。
    if (recipe?.graded && brew.score == null) {
      const fire = fires.find((f) => f.key === brew.fire);
      const mastery = Math.max(0, hero.mastery?.[brew.recipe] || 0);
      const score =
        (rules.furnace_score ?? 0) * (hero.cave?.furnace || 0) +
        (fire?.score ?? 0) +
        (rules.mastery_score ?? 0) * Math.min(mastery, rules.mastery_max ?? 0) +
        (brew.stoked ? (rules.stoke_bonus ?? 0) : 0) +
        (brew.array_score ?? 0) +
        (brew.manual_quality ?? 0);
      claim.brew = { ...brew, score };
    }
    if (now < brew.end || !recipe) return claim;

    const bag = hero.elixirs?.[recipe.id];
    const stock = [0, 1, 2].map((i) => bag?.[i] ?? 0);
    const odds = recipe.graded
      ? gradeOdds(claim.brew.score, rules)
      : [0, 0, 100];
    claim.blocked = [0, 1, 2].filter(
      (grade) => odds[grade] > 0 && stock[grade] + recipe.yield > maxStack,
    );
    if (claim.blocked.length) return { ...claim, stock, maxStack };

    const total = (planned.get(recipe.id) || 0) + recipe.yield;
    if (!recipe.graded && stock[2] + total > maxStack) return claim;
    if (
      recipe.graded &&
      total > recipe.yield &&
      stock.some((n) => n + total > maxStack)
    ) {
      uncertain = true;
    }
    planned.set(recipe.id, total);
    readyCount++;
    return claim;
  });
  return { brews, readyCount, uncertain };
}

// 灵兽：种类的名字与招式说明(n 是这只灵兽现在的效果)，阶数，饵料与喂养。标识与 pkg/wendao/beast.go 一致。
export const getBeastText = (t) => ({
  baihu: { name: t('白虎'), element: 0 },
  lu: { name: t('青鹿'), element: 1 },
  gui: { name: t('玄龟'), element: 2 },
  que: { name: t('赤雀'), element: 3 },
  yuan: { name: t('石猿'), element: 4 },
  hu: { name: t('九尾灵狐'), element: -1 },
});

// beastMove 是灵兽给历练斗法的开局加成，与 pkg/wendao 的斗法配置对应。
export function beastMove(t, kind, power) {
  switch (kind) {
    case 'lu':
    case 'gui':
      return t('本场斗法生命上限 +{{n}}', { n: power });
    case 'baihu':
    case 'que':
    case 'yuan':
    case 'hu':
      return t('本场斗法伤害 +{{n}}%', { n: 2 + Math.floor(power / 4) });
    default:
      return '';
  }
}

// 灵兽战场主动技能说明，与 pkg/doufa/fight.go 和 doufa/engine.js 保持一致。
export const getBeastSkillText = (t) => ({
  baihu: {
    name: t('金刃疾袭'),
    desc: t('向近敌斩出高速穿透金刃（穿透 2 敌）'),
  },
  lu: {
    name: t('生息甘露'),
    desc: t('为主角回复生命；满血时改放木灵飞弹'),
  },
  gui: {
    name: t('玄冥灵盾'),
    desc: t('添 1 层护心并释放灵波震退近敌、清除飞弹'),
  },
  que: {
    name: t('离火羽雨'),
    desc: t('朝近敌扇形齐射三道离火羽弹'),
  },
  yuan: {
    name: t('撼地重震'),
    desc: t('跃击重砸敌群，造成范围重伤与强力击退'),
  },
  hu: {
    name: t('九尾幻炎'),
    desc: t('放出两道穿透幻炎球并令命中之敌迟缓'),
  },
});

export function beastSkillCooldownSec(stage = 0, resonance = false, skillCd) {
  const ticks =
    typeof skillCd === 'number' && skillCd > 0
      ? skillCd
      : 300 -
        Math.min(Math.max(Number(stage) || 0, 0), 2) * 30 -
        (resonance ? 30 : 0);
  return (ticks / 60).toFixed(1);
}

export const getBeastStageNames = (t) => [t('幼兽'), t('成兽'), t('圣兽')];

export const getBaitText = (t) => ({
  plain: { name: t('寻常饵料'), desc: t('五行灵兽机会均等') },
  fruit: { name: t('朱果饵'), desc: t('资质更好，偶尔引来九尾灵狐') },
  lotus: { name: t('七彩莲饵'), desc: t('资质最好，常引来九尾灵狐') },
});

export const getFeedText = (t) => ({
  herb: t('喂灵草'),
  qi: t('喂聚气丹'),
  peiyuan: t('喂培元丹'),
});

// 本命法器：四槽位、五品质、五行套装、灵药催化剂与词条文案。标识与 pkg/wendao/equip.go 一致。
export const getEquipSlotText = (t) => ({
  weapon_charm: { name: t('兵印'), desc: t('主增伤害，攻伐之器') },
  robe: { name: t('道袍'), desc: t('主增生命，护身法衣') },
  pendant: { name: t('玉佩'), desc: t('主增回灵，温养丹田') },
  boots: { name: t('步履'), desc: t('主增移速，缩地成寸') },
});

export const getEquipQualityText = (t) => [
  t('凡品'),
  t('良品'),
  t('上品'),
  t('灵宝'),
  t('仙器'),
];

export const getEquipElementText = (t) => [
  t('金'),
  t('木'),
  t('水'),
  t('火'),
  t('土'),
];

export const getEquipSetNames = (t) => [
  t('庚金剑意'),
  t('青木长生'),
  t('玄水灵潮'),
  t('离火焚天'),
  t('厚土镇岳'),
];

export const getEquipCatalystText = (t) => ({
  '': { name: t('不加灵药'), desc: t('按器室基础概率锻造') },
  zhuguo: { name: t('朱果'), desc: t('小幅提升良品至灵宝概率') },
  lingzhi: { name: t('九叶灵芝'), desc: t('显著提升上品至仙器概率') },
  lotus: { name: t('七彩莲'), desc: t('大幅提升灵宝与仙器概率') },
});

export const EQUIP_SLOTS = ['weapon_charm', 'robe', 'pendant', 'boots'];
export const EQUIP_SET_RULES = [
  { two: { damage: 8, pierce: 1 }, four: { damage: 16, pierce: 1, reach: 15 } },
  { two: { vigor: 25, regen: 20 }, four: { vigor: 50, regen: 40, ward: 1 } },
  { two: { focus: 8, regen: 25 }, four: { focus: 14, regen: 45, dodge: 8 } },
  { two: { damage: 10, haste: 8 }, four: { damage: 18, haste: 14, speed: 8 } },
  { two: { vigor: 30, ward: 1 }, four: { vigor: 60, ward: 1, dodge: 10 } },
];
export const GEAR_AFFIX_COUNTS = [1, 2, 2, 3, 3];
export const MAX_GEAR_ENHANCE = 5;

// forge.go clampMods 与 equip.go GearEnchants。灵纹固定加成不参与注灵。
export const GEAR_MOD_CAPS = {
  damage: 300,
  speed: 300,
  haste: 80,
  pierce: 5,
  regen: 300,
  vigor: 500,
  dodge: 80,
  focus: 80,
  reach: 300,
  ward: 5,
};
const ENCHANTS = {
  edge: { damage: 6 },
  swift: { speed: 6 },
  spirit: { regen: 10 },
  guard: { vigor: 18 },
  haste: { haste: 5 },
  focus: { focus: 5 },
};

const REFORGE_ESSENCE = [10, 20, 35, 60, 100];
const REFORGE_STONE = [60, 120, 220, 380, 600];
const ENHANCE_BASE_ESSENCE = [12, 22, 36, 55, 85];
const ENHANCE_BASE_STONE = [80, 140, 240, 380, 560];
const ENHANCE_BASE_ORE = [40, 70, 120, 190, 280];
const ENHANCE_STEP_PCT = [100, 140, 190, 250, 320];

// Snapshot fields must be own properties. Strict readers pass a sentinel to
// distinguish an unreadable field from an omitted optional value.
export function ownGearField(source, key, invalid) {
  if (source === undefined) return undefined;
  try {
    if (
      !source ||
      typeof source !== 'object' ||
      Array.isArray(source) !== (key === 'length' || typeof key === 'number')
    )
      return invalid;
    return Object.hasOwn(source, key) ? source[key] : undefined;
  } catch {
    return invalid;
  }
}

// Cache even failed reads. Two affixes or rule entries can share an object.
export function gearSnapshotReader(invalid) {
  const seen = new WeakMap();
  return (source, key) => {
    if (!source || typeof source !== 'object')
      return ownGearField(source, key, invalid);
    let fields = seen.get(source);
    if (!fields) {
      fields = new Map();
      seen.set(source, fields);
    }
    if (!fields.has(key)) fields.set(key, ownGearField(source, key, invalid));
    return fields.get(key);
  };
}

export function gearRows(source, limit, read = ownGearField) {
  const length = read(source, 'length');
  if (!Number.isSafeInteger(length) || length < 0 || length > limit)
    return null;
  return Array.from({ length }, (_, i) => read(source, i));
}

// 对齐 Hero.gearByID。行囊包含穿戴中的法器，重复编号只认第一件。
export function indexGearBag(bag, read = ownGearField) {
  const byId = new Map();
  for (const gear of gearRows(bag, 40, read) ?? []) {
    const id = read(gear, 'id');
    if (Number.isSafeInteger(id) && id > 0 && !byId.has(id)) {
      byId.set(id, gear);
    }
  }
  return byId;
}

// 比较器与旧存档兼容整数字符串。对象、非整数和越界数值不参与计算。
export function gearInteger(value, fallback = 0) {
  const n = typeof value === 'string' ? Number(value) : value;
  return Number.isSafeInteger(n) ? n : fallback;
}

export function scaleGearVal(val, enhance = 0) {
  const value = gearInteger(val);
  if (value <= 0) return 0;
  const e = Math.min(Math.max(gearInteger(enhance), 0), MAX_GEAR_ENHANCE);
  if (e === 0) return value;
  return Math.floor((value * (100 + 12 * e) + 50) / 100);
}

const positiveAmount = (value) => Number.isSafeInteger(value) && value > 0;

export function enhanceGearCost(equipRules, quality, currentEnhance = 0) {
  const q = Math.min(Math.max(gearInteger(quality), 0), 4);
  const step = Math.min(
    Math.max(gearInteger(currentEnhance), 0),
    MAX_GEAR_ENHANCE - 1,
  );
  const quote = equipRules?.enhance_costs?.[q]?.[step];
  // 一条报价必须同时含有三种耗材，否则整条退回后端公式。
  if (
    positiveAmount(quote?.essence) &&
    positiveAmount(quote.cost?.stone) &&
    positiveAmount(quote.cost?.ore)
  ) {
    return { essence: quote.essence, cost: quote.cost };
  }
  const pct = ENHANCE_STEP_PCT[step];
  return {
    essence: Math.floor((ENHANCE_BASE_ESSENCE[q] * pct + 50) / 100),
    cost: {
      stone: Math.floor((ENHANCE_BASE_STONE[q] * pct + 50) / 100),
      ore: Math.floor((ENHANCE_BASE_ORE[q] * pct + 50) / 100),
    },
  };
}

function reforgeAmount(value, fallback, surcharge, pct, locked) {
  const base = positiveAmount(value) ? value : fallback;
  if (!locked) return base;
  const scaled =
    base * (100 + (positiveAmount(surcharge) ? surcharge : pct)) + 50;
  if (!Number.isSafeInteger(scaled)) {
    return Math.floor((fallback * (100 + pct) + 50) / 100);
  }
  return Math.floor(scaled / 100);
}

export function reforgeGearCost(equipRules, quality, locked = false) {
  const q = Math.min(Math.max(gearInteger(quality), 0), 4);
  return {
    essence: reforgeAmount(
      equipRules?.reforge_essence?.[q],
      REFORGE_ESSENCE[q],
      equipRules?.reforge_lock_ess_pct,
      60,
      locked,
    ),
    stone: reforgeAmount(
      equipRules?.reforge_stone?.[q],
      REFORGE_STONE[q],
      equipRules?.reforge_lock_stone_pct,
      50,
      locked,
    ),
  };
}

export function gearAffixWeight(stat) {
  switch (stat) {
    case 'damage':
    case 'haste':
    case 'focus':
      return 4;
    case 'vigor':
      return 1;
    case 'speed':
    case 'dodge':
      return 3;
    case 'regen':
    case 'reach':
      return 2;
    case 'pierce':
      return 25;
    case 'ward':
      return 30;
    default:
      return 2;
  }
}

// GearView.score 已经含有灵纹。没有服务端评分时，按 Gear.Score 逐条取整，
// 不对评分套用斗法属性上限。
export function computeGearScore(gear, rules) {
  if (!gear) return 0;
  const supplied = gearInteger(gear.score);
  if (supplied > 0) return supplied;
  const q = Math.min(Math.max(gearInteger(gear.quality), 0), 4);
  const e = Math.min(Math.max(gearInteger(gear.enhance), 0), MAX_GEAR_ENHANCE);
  let score = (q + 1) * 20 + e * (15 + q * 5);
  score += scaleGearVal(gear.base?.val, e) * gearAffixWeight(gear.base?.stat);
  for (const af of Array.isArray(gear.affixes) ? gear.affixes : []) {
    score += scaleGearVal(af?.val, e) * gearAffixWeight(af?.stat);
  }
  if (
    typeof gear.enchant === 'string' &&
    Object.hasOwn(ENCHANTS, gear.enchant)
  ) {
    const bonus = gearInteger(rules?.enchant_score, 18);
    score += bonus >= 0 ? bonus : 18;
  }
  return score;
}

export function formatGearAffix(t, affix, enhance = 0) {
  if (!affix || !affix.val) return '';
  const n = scaleGearVal(affix.val, enhance);
  switch (affix.stat) {
    case 'damage':
      return t('伤害 +{{n}}%', { n });
    case 'vigor':
      return t('生命 +{{n}}', { n });
    case 'speed':
      return t('移速 +{{n}}%', { n });
    case 'haste':
      return t('法宝冷却 -{{n}}%', { n });
    case 'regen':
      return t('回灵 +{{n}}%', { n });
    case 'dodge':
      return t('身法冷却 -{{n}}%', { n });
    case 'focus':
      return t('法术冷却 -{{n}}%', { n });
    case 'reach':
      return t('近战范围 +{{n}}%', { n });
    case 'pierce':
      return t('穿透 +{{n}}', { n });
    case 'ward':
      return t('护心 ×{{n}}', { n });
    default:
      return `${affix.stat} +${n}`;
  }
}

export function formatGearModDelta(t, stat, delta) {
  if (!delta) return '';
  const sign = delta > 0 ? '+' : '-';
  const n = Math.abs(delta);
  switch (stat) {
    case 'damage':
      return t('伤害 {{sign}}{{n}}%', { sign, n });
    case 'vigor':
      return t('生命 {{sign}}{{n}}', { sign, n });
    case 'speed':
      return t('移速 {{sign}}{{n}}%', { sign, n });
    case 'haste':
      return t('法宝冷却 {{sign}}{{n}}%', {
        sign: delta > 0 ? '-' : '+',
        n,
      });
    case 'regen':
      return t('回灵 {{sign}}{{n}}%', { sign, n });
    case 'dodge':
      return t('身法冷却 {{sign}}{{n}}%', {
        sign: delta > 0 ? '-' : '+',
        n,
      });
    case 'focus':
      return t('法术冷却 {{sign}}{{n}}%', {
        sign: delta > 0 ? '-' : '+',
        n,
      });
    case 'reach':
      return t('近战范围 {{sign}}{{n}}%', { sign, n });
    case 'pierce':
      return t('穿透 {{sign}}{{n}}', { sign, n });
    case 'ward':
      return t('护心 {{sign}}{{n}}', { sign, n });
    default:
      return `${stat} ${sign}${n}`;
  }
}

export function gearDisplayName(t, gear) {
  if (!gear) return '';
  const slots = getEquipSlotText(t);
  const qualities = getEquipQualityText(t);
  const elements = getEquipElementText(t);
  return t('{{element}}行·{{quality}}{{slot}}', {
    element: elements[gear.element] || elements[0],
    quality: qualities[gear.quality] || qualities[0],
    slot: slots[gear.slot]?.name || gear.slot,
  });
}

// Gear.Mods 先分别缩放主副词条，再加未缩放的灵纹，最后限制斗法属性。
export function gearModsMap(gear, rules, read = gearSnapshotReader()) {
  const mods = Object.create(null);
  if (!gear) return mods;
  const enhance = read(gear, 'enhance');
  const affixes = gearRows(
    read(gear, 'affixes'),
    Math.max(...GEAR_AFFIX_COUNTS),
    read,
  );
  for (const affix of [read(gear, 'base'), ...(affixes ?? [])]) {
    const stat = read(affix, 'stat');
    if (typeof stat !== 'string' || !Object.hasOwn(GEAR_MOD_CAPS, stat))
      continue;
    mods[stat] = Math.min(
      GEAR_MOD_CAPS[stat],
      (mods[stat] ?? 0) + scaleGearVal(read(affix, 'val'), enhance),
    );
  }
  const key = read(gear, 'enchant');
  if (typeof key !== 'string' || !Object.hasOwn(ENCHANTS, key)) return mods;
  const enchants = gearRows(
    read(rules, 'enchants'),
    Object.keys(ENCHANTS).length,
    read,
  );
  const enchant = enchants?.find((item) => read(item, 'key') === key);
  const bonus = read(enchant, 'mods') ?? ENCHANTS[key];
  for (const stat of Object.keys(GEAR_MOD_CAPS)) {
    const value = read(bonus, stat);
    if (value === undefined) continue;
    mods[stat] = Math.min(
      GEAR_MOD_CAPS[stat],
      (mods[stat] ?? 0) + Math.max(0, gearInteger(value)),
    );
  }
  return mods;
}

export function gearModDiff(t, candidate, current) {
  if (!candidate) return [];
  const next = gearModsMap(candidate);
  const prev = gearModsMap(current);
  const keys = Array.from(
    new Set([...Object.keys(next), ...Object.keys(prev)]),
  );
  const diffs = [];
  for (const stat of keys) {
    const delta = (next[stat] || 0) - (prev[stat] || 0);
    if (delta !== 0) {
      diffs.push({
        stat,
        delta,
        positive: delta > 0,
        text: formatGearModDelta(t, stat, delta),
      });
    }
  }
  return diffs;
}
