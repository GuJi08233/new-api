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

import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Award,
  ChevronDown,
  ChevronUp,
  Crown,
  Flame,
  Shield,
  Sliders,
  Sparkles,
  Target,
  UserCheck,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText, getEnemyNames } from '../../dungeon/text';
import { playSound } from '../../common/sound';
import { PhoneOverlay } from '../Sheet';
import { useWendaoState } from '../context';
import { beastSetup } from '../journey/build_workbench';
import BeastSynergyGuide from './BeastSynergyGuide';
import { createBeastReader, readBeastField } from './beast_synergy';
import ClassPicker from './ClassPicker';
import { FPS, content, trialSetup } from './engine';
import Fight from './Fight';
import { MASTERY_TRIAL_KEYS, masteryAdvisorView } from './mastery_advisor';
import MasteryTrialsPanel, {
  MASTERY_TRIALS,
  masteryTrialPassed,
} from './MasteryTrialsPanel';
import DamageBreakdown from './DamageBreakdown';
import DuelInsightCard from './DuelInsightCard';
import SparBountyCard from './SparBountyCard';
import SwordStanceCard from './SwordStanceCard';
import DoufaButton from './DoufaButton';
import {
  buildPracticeSetup,
  getPracticeTargets,
  PRACTICE_DURATION_TICKS,
} from './practice_targets';
import {
  activeModsList,
  getBeastNames,
  getBiomeNames,
  getDoufaEnemyNames,
  getSkillNames,
  getSkillText,
  getWeaponNames,
  getWeaponText,
} from './text';
import './doufa.css';
import '../duel/duel.css';
import {
  calcPracticeDpsDelta,
  choosePracticeBaseline,
  practiceHistoryReducer,
} from './practice_history';

export {
  appendPracticeRecord,
  calcPracticeDpsDelta,
  choosePracticeBaseline,
  clearPracticeHistory,
  MAX_PRACTICE_RECORDS,
  selectPracticeBaseline,
} from './practice_history';

const coarsePointer = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false);

const formatTime = (ticks) => {
  const seconds = Math.floor(ticks / FPS);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const formatSeconds = (ticks) => `${(Math.max(0, ticks) / FPS).toFixed(1)}s`;

const calcDps = (dealt, ticks) => (ticks > 0 ? dealt / (ticks / FPS) : 0);

const formatDps = (dps) =>
  dps >= 100 ? String(Math.round(dps)) : dps.toFixed(1);

const newSeed = () =>
  (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0 || 1;

const TARGET_ICONS = { dummy: Target, armored: Shield, swarm: Users };

function practiceOutcome(t, result) {
  if (result.stoppedEarly) return t('手动收招');
  if (result.hp <= 0) return t('力竭倒下');
  if (result.won) return t('wendao.practiceTarget.defeated');
  return t('30秒测伤完成');
}

const SCALE_OPTIONS = [100, 150, 200];
const VALID_BEAST_KINDS = new Set(['baihu', 'lu', 'gui', 'que', 'yuan', 'hu']);
const CLASS_IDS = Object.keys(content.classes);

const ALL_SKILLS = [
  ...Object.values(content.classes).map((spec) => spec.skill.kind),
  ...Object.keys(content.skills || {}),
];

const ALL_ROOMS = Object.keys(content.rooms);

const clampInt = (v, lo, hi) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : lo;

const addModFields = (target, src) => {
  if (!src) return;
  for (const key of Object.keys(target)) {
    if (Number.isFinite(src[key])) target[key] += src[key];
  }
};

// 从主角当前视图提取本地试剑用的构筑加成与出战灵兽（零写库、不耗币，严格限制在 doufa 合法范围内）。
function buildHeroPracticeProfile(hero, rules, synergy) {
  if (!hero) return null;
  const { read, items } = synergy.reader;
  const { beasts, beast_bonds, beast_out, beast_patrols, beast_resonance } =
    synergy.hero;
  const raw = {
    damage: 0,
    speed: 0,
    haste: 0,
    pierce: 0,
    regen: 0,
    vigor: 0,
    dodge: 0,
    focus: 0,
    reach: 0,
    ward: 0,
  };
  if (hero.fight_mods) {
    addModFields(raw, hero.fight_mods);
  } else {
    addModFields(raw, hero.equip_summary?.total_mods);
    addModFields(raw, hero.meridian_summary?.mods);
    addModFields(raw, read(beast_bonds, 'mods'));
  }
  addModFields(raw, hero.beast_mods);
  const mods = {
    damage: clampInt(raw.damage, 0, 300),
    speed: clampInt(raw.speed, 0, 300),
    haste: clampInt(raw.haste, 0, 80),
    pierce: clampInt(raw.pierce, 0, 5),
    regen: clampInt(raw.regen, 0, 300),
    vigor: clampInt(raw.vigor, 0, 500),
    dodge: clampInt(raw.dodge, 0, 80),
    focus: clampInt(raw.focus, 0, 80),
    reach: clampInt(raw.reach, 0, 300),
    ward: clampInt(raw.ward, 0, 5),
  };

  let beast = null;
  if (
    Number.isSafeInteger(beast_out) &&
    beast_out > 0 &&
    !items(beast_patrols).some((p) => read(p, 'beast_id') === beast_out)
  ) {
    const active = items(beasts).find((b) => read(b, 'id') === beast_out);
    const kind = read(active, 'kind');
    const hatch = read(active, 'hatch');
    if (VALID_BEAST_KINDS.has(kind) && (hatch === undefined || hatch === 0)) {
      beast = beastSetup(
        {
          kind,
          stage: read(active, 'stage'),
          power: read(active, 'power'),
          awaken: read(active, 'awaken'),
        },
        {
          beast_bonds: { power_pct: read(beast_bonds, 'power_pct') },
          meridian_summary: hero.meridian_summary,
          sheet: hero.sheet,
        },
        rules,
        (read(active, 'resonance') ?? beast_resonance) === true,
      );
    }
  }

  const cls = CLASS_IDS.includes(hero.class) ? hero.class : null;
  const weapons = hero.arms?.loadout?.weapons;
  const loadoutWeapons = Array.isArray(weapons)
    ? weapons
        .filter(
          (id) => typeof id === 'string' && Object.hasOwn(content.weapons, id),
        )
        .slice(0, 2)
    : [];
  const loadoutSkill =
    hero.arms?.loadout?.skill && ALL_SKILLS.includes(hero.arms.loadout.skill)
      ? hero.arms.loadout.skill
      : null;

  return { mods, beast, cls, weapons: loadoutWeapons, skill: loadoutSkill };
}

const getPracticeEncounters = (t, enemyNames) => [
  {
    id: 'standard',
    name: t('标准四波试剑'),
    tag: t('四波连战'),
    desc: t('三波小怪热身，末波迎战泥沼妖王'),
    room: content.trial.room,
    waves: content.trial.waves,
  },
  {
    id: 'leviathan',
    name: enemyNames.leviathan || t('沧溟古鲲'),
    tag: t('沧溟霸主'),
    featured: true,
    desc: t(
      '阔扇海潮齐射、双环星涡与蓄力突涌；半血入狂潮，节奏加速并唤虚空行者护驾',
    ),
    room: 'frost',
    waves: [[{ foe: 'leviathan', n: 1 }]],
  },
  {
    id: 'array_warden',
    name: enemyNames.array_warden || t('守阵古尊'),
    tag: t('双阶宗师'),
    featured: true,
    desc: t('一阶蓄力冲锋与灵环；半血后唤出双阵眼护体，击破阵眼或抓回气破绽'),
    room: 'altar',
    waves: [[{ foe: 'array_warden', n: 1 }]],
  },
  {
    id: 'slime_king',
    name: enemyNames.slime_king || t('泥沼妖王'),
    tag: t('首领单挑'),
    desc: t('喷射、环弹、召唤与冲锋齐备的入门首领'),
    room: 'glade',
    waves: [[{ foe: 'slime_king', n: 1 }]],
  },
  {
    id: 'flame_lord',
    name: enemyNames.flame_lord || t('赤炎魔君'),
    tag: t('首领单挑'),
    desc: t('高频炽焰扇射与密集火环，考验身法节奏'),
    room: 'cavern',
    waves: [[{ foe: 'flame_lord', n: 1 }]],
  },
  {
    id: 'abyss_drake',
    name: enemyNames.abyss_drake || t('幽冥蛟'),
    tag: t('首领单挑'),
    desc: t('高速俯冲突袭配以幽影合围'),
    room: 'ruins',
    waves: [[{ foe: 'abyss_drake', n: 1 }]],
  },
  {
    id: 'fox_emperor',
    name: enemyNames.fox_emperor || t('玄狐妖皇'),
    tag: t('首领单挑'),
    desc: t('灵动走位与广角妖弹交织'),
    room: 'bamboo',
    waves: [[{ foe: 'fox_emperor', n: 1 }]],
  },
  {
    id: 'taixu',
    name: enemyNames.taixu || t('太虚真人·入魔'),
    tag: t('首领单挑'),
    desc: t('疾速四连灵弹与紧密环阵'),
    room: 'frost',
    waves: [[{ foe: 'taixu', n: 1 }]],
  },
  {
    id: 'patriarch',
    name: enemyNames.patriarch || t('幽冥老祖·本体'),
    tag: t('首领单挑'),
    desc: t('九幽绝顶强敌，多轮大扇弹幕与厚重血量'),
    room: 'altar',
    waves: [[{ foe: 'patriarch', n: 1 }]],
  },
];

const resolveInitialClass = (explicitClass, heroClass) => {
  if (CLASS_IDS.includes(explicitClass)) return explicitClass;
  if (CLASS_IDS.includes(heroClass)) return heroClass;
  return 'warrior';
};

// 试剑台：斗法(即时战斗)的练手处。
// 标准模式可自由搭配全部法宝、法术、场地与宗师首领试炼（含本地会话最佳战绩，不写后端不发币）；
// trialMode 供创角前试剑复用，只开放所选流派的起手配置并在同一全屏层内切换，不叠层、不发奖励、不写存档。
export default function DoufaPractice({
  hero,
  act,
  busy = false,
  compact = false,
  initialClass,
  initialBuild,
  trialMode = false,
  notice = '',
  onBackToPick,
  onBackToStage,
  onPhaseChange,
}) {
  const { t } = useTranslation();
  const shell = useWendaoState();
  const resolvedHero = hero ?? shell?.heroState?.hero;
  // The travel heartbeat replaces hero even when only now/exp changed.
  const beasts = readBeastField(resolvedHero, 'beasts');
  const beastSlots = readBeastField(resolvedHero, 'beast_slots');
  const beastDex = readBeastField(resolvedHero, 'beast_dex');
  const beastBonds = readBeastField(resolvedHero, 'beast_bonds');
  const beastOut = readBeastField(resolvedHero, 'beast_out');
  const beastPatrols = readBeastField(resolvedHero, 'beast_patrols');
  const beastResonance = readBeastField(resolvedHero, 'beast_resonance');
  const synergy = useMemo(
    () => ({
      reader: createBeastReader(),
      hero: {
        class: resolvedHero?.class,
        realm: resolvedHero?.realm,
        tower: resolvedHero?.tower,
        beasts,
        beast_out: beastOut,
        beast_resonance: beastResonance,
        beast_patrols: beastPatrols,
        beast_slots: beastSlots,
        beast_dex: beastDex,
        beast_bonds: beastBonds,
        equip_summary: resolvedHero?.equip_summary,
        active_set_element: resolvedHero?.active_set_element,
        equip: resolvedHero?.equip,
        gear_bag: resolvedHero?.gear_bag,
      },
    }),
    [
      resolvedHero?.class,
      resolvedHero?.realm,
      resolvedHero?.tower,
      beasts,
      beastOut,
      beastResonance,
      beastPatrols,
      beastSlots,
      beastDex,
      beastBonds,
      resolvedHero?.equip_summary,
      resolvedHero?.active_set_element,
      resolvedHero?.equip,
      resolvedHero?.gear_bag,
    ],
  );
  const startingClass = resolveInitialClass(initialClass, resolvedHero?.class);
  const [cls, setCls] = useState(startingClass);
  const [weapons, setWeapons] = useState(() =>
    initialBuild?.weapons?.length
      ? initialBuild.weapons
      : content.classes[startingClass].weapons.slice(),
  );
  const [skill, setSkill] = useState(
    () => initialBuild?.skill || content.classes[startingClass].skill.kind,
  );
  const [room, setRoom] = useState(() =>
    trialMode && !initialBuild ? content.trial.room : 'altar',
  );
  const [encounterId, setEncounterId] = useState(
    trialMode && !initialBuild ? 'standard' : 'training_dummy',
  );
  const [useHeroBuild, setUseHeroBuild] = useState(Boolean(initialBuild));
  const [selectedHpScale, setHpScale] = useState(100);
  const [selectedDmgScale, setDmgScale] = useState(100);
  const [phase, setPhase] = useState(trialMode ? 'brief' : 'pick');
  const [seed, setSeed] = useState(0);
  const [result, setResult] = useState(null);
  const { mastery, essence } = useMemo(() => {
    if (trialMode) return {};
    try {
      return {
        mastery: resolvedHero?.mastery_trials,
        essence: resolvedHero?.essence,
      };
    } catch {
      return {};
    }
  }, [resolvedHero, trialMode]);
  // Keep the same copy while switching between picker, fight and results.
  const res = shell?.heroState?.res ?? undefined;
  const masterySnapshot = useMemo(
    () =>
      mastery ? masteryAdvisorView({ view: mastery, essence, res }) : null,
    [mastery, essence, res],
  );
  const [masteryIndex, setMasteryIndex] = useState(null);
  const [qualifiedMask, setQualifiedMask] = useState(0);
  const masteryKey = MASTERY_TRIAL_KEYS[masteryIndex];
  const [records, setRecords] = useState({});
  const [comparisons, dispatchComparison] = useReducer(
    practiceHistoryReducer,
    {},
  );
  const practiceRunId = useRef(0);
  const [lastRecordMeta, setLastRecordMeta] = useState(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [touch] = useState(coarsePointer);
  const {
    classText,
    weaponNames,
    weaponText,
    skillNames,
    skillText,
    biomeNames,
    beastNames,
    targets,
    encounters,
  } = useMemo(() => {
    const classText = getClassText(t);
    const enemyNames = { ...getEnemyNames(t), ...getDoufaEnemyNames(t) };
    const weaponNames = getWeaponNames(t);
    const weaponText = getWeaponText(t);
    const skillNames = getSkillNames(t);
    const skillText = getSkillText(t);
    const biomeNames = getBiomeNames(t);
    const beastNames = getBeastNames(t);
    return {
      classText,
      weaponNames,
      weaponText,
      skillNames,
      skillText,
      biomeNames,
      beastNames,
      targets: getPracticeTargets(t),
      encounters: getPracticeEncounters(t, enemyNames),
    };
  }, [t]);
  const heroProfile = useMemo(
    () =>
      initialBuild ??
      buildHeroPracticeProfile(resolvedHero, shell?.info?.journey, synergy),
    [initialBuild, resolvedHero, shell?.info?.journey, synergy],
  );
  const heroModLabels = heroProfile
    ? [
        ...(heroProfile.mods.vigor > 0
          ? [t('生命 +{{n}}', { n: heroProfile.mods.vigor })]
          : []),
        ...activeModsList(heroProfile.mods, t),
      ]
    : [];
  const activeEncounter =
    targets.find((item) => item.id === encounterId) ||
    encounters.find((item) => item.id === encounterId) ||
    targets[0];
  const { target } = activeEncounter;
  const hpScale = target ? 100 : selectedHpScale;
  const dmgScale = target ? 100 : selectedDmgScale;
  const hasScale = hpScale !== 100 || dmgScale !== 100;
  const sessionRecord = records[activeEncounter.id] || null;

  // 创角前切换流派进入试剑时，严格跟随传入的流派与起手配置，不回落默认体修。
  useEffect(() => {
    if (!CLASS_IDS.includes(initialClass)) return;
    const spec = content.classes[initialClass];
    setCls(initialClass);
    setWeapons(spec.weapons.slice());
    setSkill(spec.skill.kind);
    if (trialMode) {
      setRoom(content.trial.room);
      setResult(null);
      setPhase('brief');
      setLegendOpen(false);
    }
  }, [initialClass, trialMode]);

  useEffect(() => {
    onPhaseChange?.(phase);
  }, [phase, onPhaseChange]);

  const pickClass = (next) => {
    setCls(next);
    const spec = content.classes[next];
    if (spec) {
      setWeapons(spec.weapons.slice());
      setSkill(spec.skill.kind);
    }
  };

  const pickEncounter = useCallback(
    (next) => {
      setEncounterId(next.id);
      if (next.target && !target) setRoom('altar');
      if (next.room && content.rooms[next.room]) {
        setRoom(next.room);
      }
    },
    [target],
  );

  const toggleWeapon = (id) =>
    setWeapons((current) => {
      if (current.includes(id)) {
        return current.length > 1 ? current.filter((w) => w !== id) : current;
      }
      return current.length < 2 ? [...current, id] : [current[0], id];
    });

  const toggleHeroBuild = () => {
    if (!heroProfile) return;
    const next = !useHeroBuild;
    setUseHeroBuild(next);
    if (next) {
      if (heroProfile.cls) setCls(heroProfile.cls);
      if (heroProfile.weapons.length > 0) setWeapons(heroProfile.weapons);
      if (heroProfile.skill) setSkill(heroProfile.skill);
    }
  };

  const start = useCallback(() => {
    setSeed(newSeed());
    setResult(null);
    setLastRecordMeta(null);
    setLegendOpen(false);
    setPhase('fight');
    playSound('start');
  }, []);

  const startMastery = useCallback(
    (index) => {
      const trial = MASTERY_TRIALS[MASTERY_TRIAL_KEYS[index]];
      pickEncounter(targets.find((item) => item.target === trial.target));
      setMasteryIndex(index);
      start();
    },
    [pickEncounter, start, targets],
  );
  const claimMastery = useCallback(
    (index) => act('claim_mastery_trial', { index }),
    [act],
  );

  const handlePracticeFinish = (next) => {
    setResult(next);
    if (masteryTrialPassed(masteryKey, target, next)) {
      setQualifiedMask((mask) => mask | (1 << masteryIndex));
    }
    if (target) {
      const { dealt = 0, tick = 0, peakCombo = 0 } = next;
      const fell = next.hp <= 0;
      const completed =
        !next.stoppedEarly &&
        !fell &&
        (next.won || (next.timedOut && tick === PRACTICE_DURATION_TICKS));
      const historyRecord = {
        id: ++practiceRunId.current,
        cls,
        weapons: weapons.slice(),
        skill,
        useHeroBuild,
        beastKind: useHeroBuild ? heroProfile?.beast?.kind || null : null,
        complete: Boolean(completed),
        stoppedEarly: Boolean(next.stoppedEarly),
        dps: calcDps(dealt, tick),
        dealt,
        peakCombo,
        tick,
        hp: next.hp,
        won: next.won,
        hits: next.hits || 0,
        maxHit: next.maxHit || 0,
        kills: next.kills || 0,
        taken: next.taken || 0,
        weaponDmg: next.weaponDmg || 0,
        skillDmg: next.skillDmg || 0,
        beastDmg: next.beastDmg || 0,
      };
      dispatchComparison({ type: 'append', target, record: historyRecord });
      if (completed && dealt > 0) {
        const { dps } = historyRecord;
        const prev = records[activeEncounter.id];
        const newBestDps = !prev || dps > prev.bestDps;
        setLastRecordMeta({ newBestDps });
        setRecords((current) => {
          const old = current[activeEncounter.id];
          return {
            ...current,
            [activeEncounter.id]: {
              bestDps: old ? Math.max(old.bestDps, dps) : dps,
              bestDealt: old ? Math.max(old.bestDealt, dealt) : dealt,
              bestCombo: old ? Math.max(old.bestCombo, peakCombo) : peakCombo,
              runs: (old?.runs || 0) + 1,
            },
          };
        });
      } else {
        setLastRecordMeta({ newBestDps: false });
      }
    } else if (next?.won) {
      const prev = records[activeEncounter.id];
      const hitless = next.taken === 0;
      const newBestTime = !prev || next.tick < prev.bestTick;
      const newBestTaken = !prev || next.taken < prev.bestTaken;
      setLastRecordMeta({ newBestTime, newBestTaken, hitless });
      setRecords((current) => {
        const old = current[activeEncounter.id];
        return {
          ...current,
          [activeEncounter.id]: {
            bestTick: old ? Math.min(old.bestTick, next.tick) : next.tick,
            bestTaken: old ? Math.min(old.bestTaken, next.taken) : next.taken,
            hitless: Boolean(old?.hitless || hitless),
            clears: (old?.clears || 0) + 1,
          },
        };
      });
    } else {
      setLastRecordMeta(null);
    }
    setPhase('result');
  };

  const defaultSpec = content.classes[cls];
  const isCustom =
    skill !== defaultSpec.skill.kind ||
    weapons.join() !== defaultSpec.weapons.join() ||
    room !== 'altar' ||
    target !== 'dummy' ||
    useHeroBuild ||
    hasScale;

  const resultTitle = result
    ? target
      ? t('wendao.practiceTarget.recap', { name: activeEncounter.name })
      : result.won
        ? t('试剑告捷')
        : result.hp <= 0
          ? t('力竭倒下')
          : t('时辰已到')
    : '';

  const controlHint = touch
    ? t(
        '触屏：左边按住拖动移动，右边的键攻击(自动瞄准)、法术、身法与换法宝。横过来打更宽敞。',
      )
    : t(
        '键盘：WASD 或方向键移动，鼠标瞄准、左键攻击(不用鼠标时按 J 攻击，自动瞄准最近的敌人)，右键或 K 放法术，空格或 Shift 身法(冲刺时不受伤)，Q 换法宝，Esc 暂停。',
      );

  const legendSummary = touch
    ? t('左半屏拖动移动 · 右下攻击(自动瞄准)、法术、身法、换法宝')
    : t(
        'WASD/方向键移动 · 鼠标/J攻击 · 右键/K法术 · 空格/Shift身法 · Q换法宝 · Esc暂停',
      );

  if (trialMode) {
    const setup = trialSetup(
      cls,
      defaultSpec.weapons,
      defaultSpec.skill.kind,
      content.trial.room,
    );
    const trialBanner = (
      <div className='df-trial-banner' data-testid='doufa-trial-banner'>
        <span className='df-trial-banner-text'>
          <Shield size={13} aria-hidden />
          <span>{t('试剑中 · 不消耗道具，不发奖励')}</span>
        </span>
        {phase === 'fight' && (
          <button
            type='button'
            className='df-trial-legend-toggle'
            aria-expanded={legendOpen}
            data-testid='doufa-trial-legend-toggle'
            onClick={() => setLegendOpen((open) => !open)}
          >
            <span>{t('操作说明')}</span>
            {legendOpen ? (
              <ChevronUp size={13} aria-hidden />
            ) : (
              <ChevronDown size={13} aria-hidden />
            )}
          </button>
        )}
      </div>
    );

    if (phase === 'fight') {
      return (
        <div
          className='df-trial-stage is-fighting'
          data-testid='doufa-trial-stage'
        >
          {trialBanner}
          {legendOpen && (
            <div className='df-trial-legend' data-testid='doufa-trial-legend'>
              {legendSummary}
            </div>
          )}
          <div className='df-trial-arena'>
            <Fight
              key={seed}
              seed={seed}
              setup={setup}
              title={classText[cls]?.name || cls}
              subtitle={biomeNames[content.trial.room] || content.trial.room}
              exitLabel={t('回去选道途')}
              onFinish={(next) => {
                setResult(next);
                setPhase('result');
              }}
              onExit={() => onBackToPick?.()}
            />
          </div>
        </div>
      );
    }

    if (phase === 'result' && result) {
      return (
        <div
          className='df-trial-stage is-result'
          data-testid='doufa-trial-stage'
        >
          {trialBanner}
          <div className='df-overlay-stage'>
            <div className={`df-card df-result ${result.won ? 'is-won' : ''}`}>
              <div className='df-title'>{resultTitle}</div>
              <ul className='df-stats na-tabular-nums'>
                <li>{t('用时 {{time}}', { time: formatTime(result.tick) })}</li>
                <li>{t('击败 {{n}}', { n: result.kills })}</li>
                <li>{t('受伤 {{n}}', { n: result.taken })}</li>
                <li>{t('拾得灵石 {{n}}', { n: result.stones })}</li>
              </ul>
              <p className='df-muted'>{t('试剑中 · 不消耗道具，不发奖励')}</p>
              <div className='df-actions'>
                <DoufaButton
                  theme='solid'
                  data-testid='doufa-trial-back-pick'
                  onClick={() => onBackToPick?.()}
                >
                  {t('回去选道途')}
                </DoufaButton>
                <DoufaButton onClick={start}>{t('再来一次')}</DoufaButton>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className='df-trial-stage is-brief' data-testid='doufa-trial-stage'>
        <div className='jn-create-bar'>
          <button
            type='button'
            className='jn-overlay-back'
            data-testid='doufa-trial-back-pick'
            onClick={() => onBackToPick?.()}
          >
            <ArrowLeft size={15} aria-hidden />
            <span>{t('回去选道途')}</span>
          </button>
          <h3 className='jn-create-title'>
            {t('试剑 · {{cls}}', { cls: classText[cls]?.name || cls })}
          </h3>
        </div>
        {trialBanner}
        <div className='df-overlay-stage'>
          <div className='df-card df-trial-brief'>
            <div className='df-title'>
              {t('{{cls}}起手配置', { cls: classText[cls]?.name || cls })}
            </div>
            <p className='df-lead'>
              {t(
                '生命 {{hp}} · 灵力 {{mp}} · 法术：{{skill}} · 法宝：{{weapons}}',
                {
                  hp: defaultSpec.hp,
                  mp: defaultSpec.mp,
                  skill:
                    skillNames[defaultSpec.skill.kind] ||
                    defaultSpec.skill.kind,
                  weapons: defaultSpec.weapons
                    .map((id) => weaponNames[id] || id)
                    .join('、'),
                },
              )}
            </p>
            <div className='df-trial-controls' data-testid='doufa-trial-hint'>
              <strong>{t('操作提示')}</strong>
              <p>{controlHint}</p>
            </div>
            <div className='df-actions'>
              <DoufaButton
                theme='solid'
                block
                data-testid='doufa-trial-start'
                onClick={start}
              >
                {t('开始试剑')}
              </DoufaButton>
              <DoufaButton block data-testid='doufa-trial-skip' onClick={start}>
                {t('跳过提示，直接开打')}
              </DoufaButton>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const overlayOpen =
    phase === 'fight' || (phase === 'result' && Boolean(result));

  const backToPick = () => {
    setMasteryIndex(null);
    setPhase('pick');
  };

  const masteryPanel = masterySnapshot && act && (
    <MasteryTrialsPanel
      snapshot={masterySnapshot}
      qualifiedMask={qualifiedMask}
      busy={busy}
      onStart={startMastery}
      onClaim={claimMastery}
      result={phase === 'result' ? result : null}
      index={masteryIndex}
      target={target}
    />
  );

  const practiceSetup = buildPracticeSetup({
    encounter: activeEncounter,
    cls,
    weapons,
    skill,
    room,
    heroProfile: useHeroBuild ? heroProfile : null,
    hpScale,
    dmgScale,
  });

  const affixSummaryParts = [];
  if (useHeroBuild && heroProfile) affixSummaryParts.push(t('主角构筑'));
  if (hasScale) {
    affixSummaryParts.push(
      t('气血 {{hp}}% · 威势 {{dmg}}%', { hp: hpScale, dmg: dmgScale }),
    );
  }
  const fightSubtitle = [biomeNames[room] || room, ...affixSummaryParts].join(
    ' · ',
  );

  const renderDamageRecap = (res) => {
    if (!res) return null;
    const { dealt, hits, kills, maxHit } = res;
    const peakCombo = res.peakCombo || 0;
    const dps = calcDps(dealt || 0, res.tick || 0);
    return (
      <div className='df-dmg-recap' data-testid='doufa-damage-recap'>
        <div className='df-dmg-recap-head'>
          <span>{t('战斗伤害复盘')}</span>
          <small className='na-tabular-nums'>
            {t('耗时 {{sec}}', { sec: formatSeconds(res.tick || 0) })}
          </small>
        </div>
        <div className='df-dmg-kpis na-tabular-nums'>
          <div className='df-dmg-kpi'>
            <small>{t('总伤害')}</small>
            <strong>{dealt || 0}</strong>
          </div>
          <div className='df-dmg-kpi is-accent'>
            <small>{t('秒伤 DPS')}</small>
            <strong>{formatDps(dps)}</strong>
          </div>
          <div className='df-dmg-kpi'>
            <small>{t('最高连击')}</small>
            <strong>
              <Flame size={12} aria-hidden />
              {peakCombo}
            </strong>
          </div>
          <div className='df-dmg-kpi'>
            <small>{t('总命中')}</small>
            <strong>{hits || 0}</strong>
          </div>
          <div className='df-dmg-kpi'>
            <small>{t('wendao.practiceTarget.maxHit')}</small>
            <strong>{maxHit || 0}</strong>
          </div>
          {target === 'swarm' && (
            <div className='df-dmg-kpi'>
              <small>{t('wendao.practiceTarget.kills')}</small>
              <strong>{kills || 0}</strong>
            </div>
          )}
          {target === 'armored' && (
            <div className='df-dmg-kpi'>
              <small>{t('wendao.practiceTarget.taken')}</small>
              <strong>{res.taken || 0}</strong>
            </div>
          )}
        </div>
        <DamageBreakdown
          weaponDmg={res.weaponDmg}
          skillDmg={res.skillDmg}
          beastDmg={res.beastDmg}
          dealt={dealt}
          hits={hits}
          kills={kills}
          maxHit={maxHit}
          skillKind={skill}
        />
      </div>
    );
  };

  const renderPracticeHistory = () => {
    if (!target) return null;
    const comparison = comparisons[target];
    const practiceHistory = comparison?.records || [];
    const baselineId = choosePracticeBaseline(
      practiceHistory,
      comparison?.pinnedId,
    );
    const baseline = practiceHistory.find((record) => record.id === baselineId);
    return (
      <section
        className='df-practice-history'
        data-testid='doufa-practice-history'
      >
        <div className='df-practice-history-head'>
          <span>
            {activeEncounter.name} · {t('近期测伤对比')}
          </span>
          {practiceHistory.length > 0 && (
            <button
              type='button'
              className='df-practice-history-clear'
              data-testid='doufa-clear-history'
              onClick={() => dispatchComparison({ type: 'clear', target })}
            >
              {t('清空记录')}
            </button>
          )}
        </div>
        {practiceHistory.length === 0 ? (
          <p className='df-practice-history-empty'>{t('暂无测伤记录')}</p>
        ) : (
          <div className='df-practice-history-list'>
            {practiceHistory.map((record) => {
              const delta = calcPracticeDpsDelta(record.dps, baseline?.dps);
              const deltaText =
                record.id === baseline?.id
                  ? t('基准')
                  : delta === null
                    ? t('基准为 0，无法计算变化')
                    : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
              const className = classText[record.cls]?.name || record.cls;
              const loadout = record.weapons
                .map((id) => weaponNames[id] || id)
                .join('、');
              const spell = skillNames[record.skill] || record.skill;
              return (
                <button
                  key={record.id}
                  type='button'
                  className={`df-practice-history-row ${record.id === baseline?.id ? 'is-baseline' : ''}`}
                  data-testid={`doufa-history-${record.id}`}
                  aria-pressed={record.id === baseline?.id}
                  onClick={() =>
                    dispatchComparison({ type: 'pin', target, id: record.id })
                  }
                >
                  <span className='df-practice-history-main'>
                    <strong>{t('编号 {{id}}', { id: record.id })}</strong>
                    <span>
                      {className} · {loadout} · {spell}
                      {` · ${
                        record.useHeroBuild ? t('主角构筑') : t('默认构筑')
                      }`}
                    </span>
                  </span>
                  <strong className='df-practice-history-delta'>
                    {deltaText}
                  </strong>
                  <small className='df-practice-history-meta na-tabular-nums'>
                    {practiceOutcome(t, record)} ·{' '}
                    {t('DPS {{dps}}', { dps: formatDps(record.dps) })} ·{' '}
                    {t('总伤 {{dealt}}', { dealt: record.dealt })} ·{' '}
                    {t('连击 {{combo}}', { combo: record.peakCombo })} ·{' '}
                    {t('耗时 {{sec}}', { sec: formatSeconds(record.tick) })}
                  </small>
                  <small className='df-practice-history-meta na-tabular-nums'>
                    {t('总命中')} {record.hits} ·{' '}
                    {t('wendao.practiceTarget.maxHit')} {record.maxHit}
                    {target === 'swarm' &&
                      ` · ${t('击败 {{n}}', { n: record.kills })}`}
                    {target === 'armored' &&
                      ` · ${t('受伤 {{n}}', { n: record.taken })}`}
                  </small>
                  <DamageBreakdown
                    compact
                    weaponDmg={record.weaponDmg}
                    skillDmg={record.skillDmg}
                    beastDmg={record.beastDmg}
                  />
                </button>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  return (
    <div className={`df-panel ${compact ? 'is-compact' : ''}`.trim()}>
      <div className={compact ? 'df-sheet-section' : 'df-card'}>
        {!compact && (
          <div className='df-title'>{t('wendao.practiceTarget.title')}</div>
        )}
        {notice && (
          <div className='df-trial-banner' data-testid='doufa-practice-notice'>
            <span className='df-trial-banner-text'>
              <Shield size={13} aria-hidden />
              <span>{notice}</span>
            </span>
            {onBackToStage && (
              <button
                type='button'
                className='df-trial-legend-toggle'
                data-testid='doufa-practice-return-stage'
                onClick={onBackToStage}
              >
                {t('回到本关')}
              </button>
            )}
          </div>
        )}
        {!trialMode &&
          phase === 'pick' &&
          resolvedHero?.duel_insight &&
          act && (
            <DuelInsightCard
              view={resolvedHero.duel_insight}
              act={act}
              busy={busy}
              onRefresh={shell?.syncTravelHero}
            />
          )}
        {!trialMode && phase === 'pick' && resolvedHero && (
          <SwordStanceCard busy={busy} onRefresh={shell?.syncTravelHero} />
        )}
        {!trialMode && phase === 'pick' && resolvedHero?.spar_bounty && act && (
          <SparBountyCard
            view={resolvedHero.spar_bounty}
            act={act}
            busy={busy}
            onRefresh={shell?.syncTravelHero}
          />
        )}
        {phase === 'pick' && masteryPanel}
        <p className='df-lead'>
          {masteryPanel
            ? t('wendao.masteryTrials.practice')
            : t(
                '自由搭配任意流派、双法宝、法术与场地，既可演练标准四波，也可直面沧溟霸主「沧溟古鲲」、双阶宗师「守阵古尊」或历代经典首领。本场战绩仅作切磋留痕，不消耗道具、不发奖励。',
              )}
        </p>

        <div className='dl-heading'>{t('30秒测伤')}</div>
        <div
          className='dl-picks df-target-picks'
          data-testid='doufa-target-picks'
        >
          {targets.map((item) => {
            const Icon = TARGET_ICONS[item.target];
            const active = item.target === target;
            const best = records[item.id];
            return (
              <button
                key={item.id}
                type='button'
                aria-pressed={active}
                data-testid={`doufa-encounter-${item.id}`}
                className={`dl-pick df-target ${active ? 'is-on' : ''}`}
                onClick={() => pickEncounter(item)}
              >
                <Icon size={16} aria-hidden />
                <strong>{item.name}</strong>
                {best && (
                  <em className='df-encounter-rec na-tabular-nums'>
                    {t('DPS {{dps}}', { dps: formatDps(best.bestDps) })}
                  </em>
                )}
              </button>
            );
          })}
        </div>
        {target && <p className='df-muted'>{activeEncounter.desc}</p>}
        {phase === 'pick' && renderPracticeHistory()}

        <div className='dl-heading'>{t('演武目标')}</div>
        <div
          className='dl-picks df-encounter-picks'
          data-testid='doufa-encounter-picks'
        >
          {encounters.map((enc) => {
            const active = enc.id === activeEncounter.id;
            const rec = records[enc.id];
            return (
              <button
                key={enc.id}
                type='button'
                aria-pressed={active}
                data-testid={`doufa-encounter-${enc.id}`}
                className={`dl-pick df-encounter-card ${active ? 'is-on' : ''} ${enc.featured ? 'is-featured' : ''}`}
                onClick={() => pickEncounter(enc)}
              >
                <strong>
                  <span className='df-encounter-name'>
                    {enc.featured && <Crown size={13} aria-hidden />}
                    {enc.name}
                  </span>
                  <small className='df-encounter-tag'>{enc.tag}</small>
                </strong>
                <span>{enc.desc}</span>
                {rec && (
                  <em className='df-encounter-rec na-tabular-nums'>
                    {`${t('最佳 {{time}} · 最低受伤 {{dmg}}', {
                      time: formatTime(rec.bestTick),
                      dmg: rec.bestTaken,
                    })}${rec.hitless ? ` · ${t('无伤')}` : ''}`}
                  </em>
                )}
              </button>
            );
          })}
        </div>

        {sessionRecord && (
          <div className='df-session-best' data-testid='doufa-session-best'>
            <Award size={14} aria-hidden />
            <span className='na-tabular-nums'>
              {target
                ? t(
                    '本次会话最佳（{{name}}）：秒伤 {{dps}} · 总伤 {{dealt}} · 最高连击 {{combo}}',
                    {
                      name: activeEncounter.name,
                      dps: formatDps(sessionRecord.bestDps),
                      dealt: sessionRecord.bestDealt,
                      combo: sessionRecord.bestCombo,
                    },
                  )
                : t('本次会话最佳（{{name}}）：用时 {{time}} · 受伤 {{dmg}}', {
                    name: activeEncounter.name,
                    time: formatTime(sessionRecord.bestTick),
                    dmg: sessionRecord.bestTaken,
                  })}
            </span>
            {!target && sessionRecord.hitless && (
              <span className='df-hitless-badge'>
                <Sparkles size={11} aria-hidden />
                {t('无伤破阵')}
              </span>
            )}
          </div>
        )}

        <div className='dl-heading'>{t('自定义试炼词缀与构筑')}</div>
        <div className='df-affix-panel' data-testid='doufa-affixes'>
          {heroProfile && (
            <div className='df-hero-build-box'>
              <button
                type='button'
                aria-pressed={useHeroBuild}
                data-testid='doufa-hero-build-toggle'
                className={`df-hero-build-toggle ${useHeroBuild ? 'is-on' : ''}`}
                onClick={toggleHeroBuild}
              >
                <span className='df-hero-build-title'>
                  <UserCheck size={14} aria-hidden />
                  <strong>
                    {initialBuild
                      ? t('wendao.workbench.trialBuild')
                      : t('代入当前主角构筑')}
                  </strong>
                </span>
                <span className='df-hero-build-state'>
                  {useHeroBuild ? t('已启用') : t('未启用')}
                </span>
              </button>
              <p className='df-affix-note'>
                {initialBuild
                  ? t('wendao.workbench.trialNote')
                  : useHeroBuild
                    ? t(
                        '已载入主角当前法器套装、奇经八脉、出战灵兽与流派配置，仅用于本地测伤切磋（不写存档、不耗灵石）。',
                      )
                    : t(
                        '开启后将代入主角当前装备、奇经八脉、灵兽羁绊与出战灵兽，验证真实 BD 输出。',
                      )}
              </p>
              {useHeroBuild && (
                <div
                  className='df-hero-build-tags'
                  data-testid='doufa-hero-build-summary'
                >
                  {heroProfile.beast && (
                    <span className='df-affix-chip is-beast'>
                      <Sparkles size={11} aria-hidden />
                      {beastNames[heroProfile.beast.kind] ||
                        heroProfile.beast.kind}
                      {heroProfile.beast.resonance ? ` · ${t('共鸣')}` : ''}
                    </span>
                  )}
                  {heroModLabels.length > 0 ? (
                    heroModLabels.map((label) => (
                      <span key={label} className='df-affix-chip'>
                        {label}
                      </span>
                    ))
                  ) : (
                    <span className='df-affix-chip'>{t('基础境界属性')}</span>
                  )}
                </div>
              )}
            </div>
          )}

          {phase === 'pick' && resolvedHero && (
            <BeastSynergyGuide {...synergy} />
          )}
          <div className='df-scale-grid'>
            <div className='df-scale-row'>
              <span className='df-scale-label'>
                <Sliders size={12} aria-hidden />
                {t('敌方气血倍率')}
              </span>
              <div className='df-scale-group'>
                {SCALE_OPTIONS.map((pct) => (
                  <button
                    key={`hp-${pct}`}
                    type='button'
                    disabled={Boolean(target)}
                    aria-pressed={hpScale === pct}
                    data-testid={`doufa-scale-hp-${pct}`}
                    className={`df-scale-btn na-tabular-nums ${hpScale === pct ? 'is-on' : ''}`}
                    onClick={() => setHpScale(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
            <div className='df-scale-row'>
              <span className='df-scale-label'>
                <Sliders size={12} aria-hidden />
                {t('敌方威势倍率')}
              </span>
              <div className='df-scale-group'>
                {SCALE_OPTIONS.map((pct) => (
                  <button
                    key={`dmg-${pct}`}
                    type='button'
                    disabled={Boolean(target)}
                    aria-pressed={dmgScale === pct}
                    data-testid={`doufa-scale-dmg-${pct}`}
                    className={`df-scale-btn na-tabular-nums ${dmgScale === pct ? 'is-on' : ''}`}
                    onClick={() => setDmgScale(pct)}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <ClassPicker value={cls} onChange={pickClass} />
        <div className='dl-heading'>{t('试用法宝')}</div>
        <p className='df-muted'>{t('选一到两件，先选的先拿在手上。')}</p>
        <div className='dl-picks'>
          {content.weapon_pool.map((id) => {
            const slot = weapons.indexOf(id);
            return (
              <button
                key={id}
                type='button'
                aria-pressed={slot >= 0}
                className={`dl-pick ${slot >= 0 ? 'is-on' : ''}`}
                onClick={() => toggleWeapon(id)}
              >
                <strong>
                  <span>{weaponNames[id] || id}</span>
                  {slot >= 0 && <small>{slot + 1}</small>}
                </strong>
                <span>{weaponText[id]}</span>
              </button>
            );
          })}
        </div>
        <div className='dl-heading'>{t('试用法术')}</div>
        <div className='dl-picks'>
          {ALL_SKILLS.map((id) => (
            <button
              key={id}
              type='button'
              aria-pressed={skill === id}
              className={`dl-pick ${skill === id ? 'is-on' : ''}`}
              onClick={() => setSkill(id)}
            >
              <strong>
                <span>{skillNames[id] || id}</span>
              </strong>
              <span>{skillText[id]}</span>
            </button>
          ))}
        </div>
        <div className='dl-heading'>{t('试剑场地')}</div>
        <div className='dl-picks is-compact'>
          {ALL_ROOMS.map((id) => (
            <button
              key={id}
              type='button'
              aria-pressed={room === id}
              className={`dl-pick ${room === id ? 'is-on' : ''}`}
              onClick={() => setRoom(id)}
            >
              <strong>
                <span>{biomeNames[id] || id}</span>
              </strong>
            </button>
          ))}
        </div>
        <p className='df-muted'>{controlHint}</p>
        <div className='df-actions df-actions-sticky'>
          <DoufaButton theme='solid' block onClick={start}>
            {t('开始试剑 · {{target}}', { target: activeEncounter.name })}
          </DoufaButton>
          {onBackToStage && (
            <DoufaButton block onClick={onBackToStage}>
              {t('回到本关')}
            </DoufaButton>
          )}
          {isCustom && (
            <DoufaButton
              block
              onClick={() => {
                pickClass(cls);
                setEncounterId('training_dummy');
                setRoom('altar');
                setUseHeroBuild(false);
                setHpScale(100);
                setDmgScale(100);
              }}
            >
              {t('还原流派默认')}
            </DoufaButton>
          )}
        </div>
      </div>

      <PhoneOverlay
        open={overlayOpen}
        lockCombat={phase === 'fight'}
        zIndex={120}
        onBack={phase === 'result' ? backToPick : null}
        className='df-combat-overlay'
      >
        {phase === 'fight' ? (
          <div
            className={`df-trial-stage is-fighting${masteryKey ? ' is-mastery' : ''}`}
          >
            {notice && (
              <div className='df-trial-banner'>
                <span className='df-trial-banner-text'>
                  <Shield size={13} aria-hidden />
                  <span>{notice}</span>
                </span>
              </div>
            )}
            <div className='df-trial-arena'>
              <Fight
                key={seed}
                seed={seed}
                setup={practiceSetup}
                durationTicks={target ? PRACTICE_DURATION_TICKS : 0}
                title={
                  masteryKey
                    ? t(`wendao.masteryTrials.${masteryKey}`)
                    : activeEncounter.name
                }
                subtitle={
                  masteryKey
                    ? t(
                        `wendao.masteryTrials.goal.${masteryKey}`,
                        MASTERY_TRIALS[masteryKey].goal,
                      )
                    : fightSubtitle
                }
                showHitsTaken={masteryKey === 'footwork'}
                onFinish={handlePracticeFinish}
                onExit={backToPick}
              />
            </div>
          </div>
        ) : (
          result && (
            <div className='df-overlay-stage'>
              <div
                className={`df-card df-result ${result.won || (target && result.hp > 0) ? 'is-won' : ''}`}
              >
                <div className='df-result-head'>
                  <div className='df-title'>{resultTitle}</div>
                  {target ? (
                    <span className='df-record-new'>
                      {practiceOutcome(t, result)}
                    </span>
                  ) : (
                    result.won &&
                    lastRecordMeta?.hitless && (
                      <span
                        className='df-hitless-badge'
                        data-testid='doufa-hitless-badge'
                      >
                        <Sparkles size={12} aria-hidden />
                        {t('无伤破阵')}
                      </span>
                    )
                  )}
                </div>
                <p className='df-muted'>
                  {t('演武目标：{{name}} · {{biome}}', {
                    name: activeEncounter.name,
                    biome: fightSubtitle,
                  })}
                </p>
                {masteryKey && masteryPanel}
                {renderDamageRecap(result)}
                {target && !masteryKey && renderPracticeHistory()}
                {!target && (
                  <ul className='df-stats na-tabular-nums'>
                    <li>
                      {t('用时 {{time}}', { time: formatTime(result.tick) })}
                    </li>
                    <li>{t('击败 {{n}}', { n: result.kills })}</li>
                    <li>{t('受伤 {{n}}', { n: result.taken })}</li>
                    <li>{t('拾得灵石 {{n}}', { n: result.stones })}</li>
                  </ul>
                )}
                {target && sessionRecord && (
                  <div
                    className='df-session-best is-result'
                    data-testid='doufa-result-record'
                  >
                    <Award size={14} aria-hidden />
                    <span className='na-tabular-nums'>
                      {t(
                        '会话最佳：秒伤 {{dps}} · 总伤 {{dealt}} · 最高连击 {{combo}}',
                        {
                          dps: formatDps(sessionRecord.bestDps),
                          dealt: sessionRecord.bestDealt,
                          combo: sessionRecord.bestCombo,
                        },
                      )}
                    </span>
                    {lastRecordMeta?.newBestDps && (
                      <span className='df-record-new'>{t('刷新最佳秒伤')}</span>
                    )}
                  </div>
                )}
                {!target && result.won && sessionRecord && (
                  <div
                    className='df-session-best is-result'
                    data-testid='doufa-result-record'
                  >
                    <Award size={14} aria-hidden />
                    <span className='na-tabular-nums'>
                      {t('会话最佳：{{time}} · 最低受伤 {{dmg}}', {
                        time: formatTime(sessionRecord.bestTick),
                        dmg: sessionRecord.bestTaken,
                      })}
                    </span>
                    {lastRecordMeta?.newBestTime && (
                      <span className='df-record-new'>{t('刷新最快')}</span>
                    )}
                    {sessionRecord.hitless && !lastRecordMeta?.hitless && (
                      <span className='df-hitless-badge'>{t('曾无伤')}</span>
                    )}
                  </div>
                )}
                {!masteryKey && (
                  <p className='df-muted'>
                    {notice || t('试剑台只是练手，拾得的灵石不入库。')}
                  </p>
                )}
                <div className='df-actions'>
                  <DoufaButton theme='solid' onClick={start}>
                    {t('再来一次')}
                  </DoufaButton>
                  <DoufaButton onClick={backToPick}>
                    {masteryKey
                      ? t('wendao.masteryTrials.back')
                      : t('换个搭配')}
                  </DoufaButton>
                  {onBackToStage && (
                    <DoufaButton onClick={onBackToStage}>
                      {t('回到本关')}
                    </DoufaButton>
                  )}
                </div>
              </div>
            </div>
          )
        )}
      </PhoneOverlay>
    </div>
  );
}
