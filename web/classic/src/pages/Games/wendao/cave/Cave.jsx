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

import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  Anvil,
  Check,
  Droplets,
  Flame,
  Lock,
  Mountain,
  PawPrint,
  Sparkles,
  Wind,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  CostChips,
  canAfford,
  formatAmount,
  useSectText,
} from '../../sect/parts';
import CaveArt from '../art/CaveArt';
import { useWendaoNow, useWendaoDeadline } from '../context';
import ArrayTuningCard from './ArrayTuningCard';
import BeastFormationCard from './BeastFormationCard';
import BeastHuntCard from './BeastHuntCard';
import BeastLureCard from './BeastLureCard';
import Beasts from './Beasts';
import CaveAdvisorPanel from './CaveAdvisorPanel';
import { caveAdvisorView, DEFAULT_CAVE_THEMES, MAX_ROOM } from './cave_advisor';
import CaveIncenseCard from './CaveIncenseCard';
import Forge from './Forge';
import { forgeView } from './forge_codex';
import Furnace from './Furnace';
import GearSetCodexPanel from './GearSetCodexPanel';
import { gearSetView } from './gear_set_codex';
import HeartMirrorCard from './HeartMirrorCard';
import JadeSortCard from './JadeSortCard';
import RuneSumCard from './RuneSumCard';
import YinYangFlipCard from './YinYangFlipCard';
import MeridianPanel from './MeridianPanel';
import MeridianResonancePanel from './MeridianResonancePanel';
import SpiritTree from './SpiritTree';
import FortuneTreeCard from './FortuneTreeCard';
import SpiritTreeDewCard from '../world/SpiritTreeDewCard';
import {
  MAX_FURNACES,
  furnaceClaims,
  getCaveThemeMeta,
  getRoomText,
  roomEffect,
} from './text';
import './cave.css';

const ROOM_ICONS = {
  quiet: Wind,
  spring: Droplets,
  furnace: Flame,
  forge: Anvil,
  den: PawPrint,
};

// 洞府的屋子：等级、现在的效果、下一级的效果与花费。等级受主角境界限制(room_cap)，到顶或境界不够时提示原因。
const Rooms = React.memo(function Rooms({ info, hero, res, busy, act }) {
  const { t } = useTranslation();
  const rooms = getRoomText(t);
  const cave = info?.cave;
  const configuredRooms =
    cave?.rooms == null
      ? Object.keys(ROOM_ICONS)
      : Array.isArray(cave.rooms)
        ? cave.rooms
        : [];
  const maxLevel =
    Number.isSafeInteger(cave?.max_level) && cave.max_level > 0
      ? Math.min(MAX_ROOM, cave.max_level)
      : MAX_ROOM;
  const realm =
    Number.isSafeInteger(hero?.realm) && hero.realm >= 0
      ? Math.min(6, hero.realm)
      : 0;
  const fallbackCap = Math.min(maxLevel, 2 * (realm + 1));
  const reportedCap =
    Number.isSafeInteger(hero?.room_cap) && hero.room_cap > 0
      ? Math.min(maxLevel, hero.room_cap)
      : fallbackCap;
  return (
    <div className='cv-rooms'>
      {configuredRooms.map((room, index) => {
        if (typeof room !== 'string' || !Object.hasOwn(ROOM_ICONS, room))
          return null;
        if (configuredRooms.indexOf(room) !== index) return null;
        const Icon = ROOM_ICONS[room];
        const rawLevel = hero?.cave?.[room];
        const level =
          Number.isSafeInteger(rawLevel) && rawLevel > 0
            ? Math.min(maxLevel, rawLevel)
            : 0;
        const next = level + 1;
        const maxed = level >= maxLevel;
        const capped = !maxed && next > reportedCap;
        const cost = cave?.costs?.[room]?.[level];
        const hasCost =
          cost && typeof cost === 'object' && !Array.isArray(cost);
        return (
          <div key={room} className={`cv-room ${level ? '' : 'is-empty'}`}>
            <div className='cv-room-head'>
              <Icon size={18} />
              <strong>{rooms[room].name}</strong>
              <span className='cv-level'>
                {level ? t('{{n}} 级', { n: level }) : t('未开辟')}
              </span>
            </div>
            <p className='cv-room-desc'>{rooms[room].desc}</p>
            <p className='cv-room-effect'>
              {roomEffect(t, info, room, level)}
              {!maxed && (
                <span className='cv-next'>
                  {' → '}
                  {roomEffect(t, info, room, next)}
                </span>
              )}
            </p>
            {maxed ? (
              <span className='jn-muted'>{t('已到最高等级')}</span>
            ) : capped ? (
              <span className='jn-muted'>
                {t('境界不足：现在最多建到 {{n}} 级', { n: reportedCap })}
              </span>
            ) : (
              <div className='cv-room-foot'>
                <CostChips cost={hasCost ? cost : null} have={res} />
                <Button
                  size='small'
                  theme='solid'
                  disabled={busy || !hasCost || !canAfford(cost, res)}
                  onClick={() =>
                    act(info?.cave_quotes ? 'build_room' : 'room', {
                      item: room,
                      expected_level: level,
                    })
                  }
                >
                  {level ? t('扩建') : t('开辟')}
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});

const VALID_VIEWS = new Set([
  'rooms',
  'furnace',
  'forge',
  'beasts',
  'meridian',
]);

// 洞天画境：5 套水墨洞府主题切换条。每解锁 1 套非默认主题，灵脉聚宝盆产率永久 +3%（最高 +12%），零游戏币。
const CaveSanctumBar = React.memo(function CaveSanctumBar({
  info,
  hero,
  res,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const sectText = useSectText();
  const themeMeta = getCaveThemeMeta(t);
  const rules = info?.cave_themes;
  const configuredSpecs = Array.isArray(rules?.themes)
    ? rules.themes.filter(
        (spec) =>
          spec && typeof spec === 'object' && typeof spec.key === 'string',
      )
    : [];
  const specs = configuredSpecs.length ? configuredSpecs : DEFAULT_CAVE_THEMES;
  const bonusPerTheme =
    Number.isSafeInteger(rules?.bonus_per_theme) && rules.bonus_per_theme > 0
      ? Math.min(12, rules.bonus_per_theme)
      : 3;
  const activeKey =
    hero.cave_theme || hero.cave_sanctum?.active || rules?.default || 'qinglan';
  const unlockedList =
    Array.isArray(hero.cave_themes) && hero.cave_themes.length
      ? hero.cave_themes
      : Array.isArray(hero.cave_sanctum?.unlocked) &&
          hero.cave_sanctum.unlocked.length
        ? hero.cave_sanctum.unlocked
        : ['qinglan'];
  const unlockedSet = new Set(['qinglan', ...unlockedList]);
  const extraUnlocked = specs.filter(
    (spec) => !spec.default && unlockedSet.has(spec.key),
  ).length;
  const bonusPct =
    hero.cave_sanctum?.basin_bonus_pct ?? extraUnlocked * bonusPerTheme;
  const activeName = themeMeta[activeKey]?.name || activeKey;

  return (
    <section
      className={`cv-sanctum is-theme-${activeKey}`}
      data-testid='cave-sanctum-bar'
      aria-label={t('洞天画境')}
    >
      <div className='cv-sanctum-head'>
        <span className='cv-sanctum-title'>
          <Mountain size={15} aria-hidden />
          <strong>{t('洞天画境')}</strong>
          <span className='cv-sanctum-active' data-testid='cave-sanctum-active'>
            {activeName}
          </span>
        </span>
        <span
          className='cv-sanctum-bonus na-tabular-nums'
          data-testid='cave-sanctum-bonus'
        >
          {t('聚宝盆 +{{n}}%', { n: bonusPct })}
        </span>
      </div>

      <div className='cv-sanctum-grid'>
        {specs.map((spec) => {
          const meta = Object.hasOwn(themeMeta, spec.key)
            ? themeMeta[spec.key]
            : { name: spec.key, desc: '' };
          const isUnlocked = spec.default || unlockedSet.has(spec.key);
          const isActive = activeKey === spec.key;
          const realmLocked = (hero.realm || 0) < (spec.min_realm || 0);
          const shortEssence =
            (spec.essence || 0) > 0 && (hero.essence || 0) < spec.essence;
          const shortRes = !canAfford(spec.cost || {}, res);
          const realmLabel =
            sectText.realms?.[spec.min_realm] ||
            t('境界 {{n}}', { n: spec.min_realm });

          return (
            <div
              key={spec.key}
              className={`cv-theme-card is-${spec.key}${isActive ? ' is-active' : ''}${isUnlocked ? ' is-unlocked' : ' is-locked'}`}
              data-testid={`cave-theme-${spec.key}`}
            >
              <div className='cv-theme-top'>
                <span
                  className={`cv-theme-swatch is-${spec.key}`}
                  aria-hidden
                />
                <strong>{meta.name}</strong>
                {isActive && (
                  <span className='cv-theme-badge is-active'>
                    <Check size={11} aria-hidden />
                    {t('当前')}
                  </span>
                )}
              </div>
              <p className='cv-theme-desc'>{meta.desc}</p>
              {isUnlocked ? (
                <div className='cv-theme-foot'>
                  <span className='cv-theme-tag'>
                    {spec.default
                      ? t('默认洞天')
                      : t('灵韵 +{{n}}%', { n: bonusPerTheme })}
                  </span>
                  {!isActive && (
                    <Button
                      size='small'
                      theme='light'
                      data-testid={`cave-theme-apply-${spec.key}`}
                      disabled={busy}
                      onClick={() => act('set_cave_theme', { item: spec.key })}
                    >
                      {t('启用')}
                    </Button>
                  )}
                </div>
              ) : (
                <div className='cv-theme-foot is-unlock'>
                  <div className='cv-theme-req'>
                    {realmLocked && (
                      <span className='cv-theme-lock'>
                        <Lock size={11} aria-hidden />
                        {t('需{{realm}}', { realm: realmLabel })}
                      </span>
                    )}
                    <CostChips cost={spec.cost || {}} have={res} />
                    {spec.essence > 0 && (
                      <span
                        className={`mr-ess-chip na-tabular-nums${shortEssence ? ' is-short' : ''}`}
                      >
                        {t('器魂 × {{n}}', { n: spec.essence })}
                      </span>
                    )}
                  </div>
                  <Button
                    size='small'
                    theme='solid'
                    data-testid={`cave-theme-unlock-${spec.key}`}
                    disabled={busy || realmLocked || shortRes || shortEssence}
                    onClick={() => act('unlock_cave_theme', { item: spec.key })}
                  >
                    {t('解锁')}
                  </Button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
});

// 灵脉聚宝盆：洞府屋子总等级达到 4 级后自动凝聚灵石、灵草、玄铁与器魂（上限 24 小时），不发游戏币。
const SpiritBasinCard = ({ basin, now: nowProp, busy, act }) => {
  const { t } = useTranslation();
  const now = useWendaoNow((time) => {
    if (nowProp != null) return nowProp;
    if (!basin?.unlocked || !basin.basin_at) return 0;
    return Math.min(time, basin.basin_at + (basin.cap_seconds || 86400));
  });
  if (!basin) return null;

  const capSeconds = basin.cap_seconds || 86400;
  const minSeconds = basin.min_seconds || 600;
  const needLevels = basin.need_levels || 4;
  const totalLevels = basin.total_levels || 0;

  if (!basin.unlocked) {
    return (
      <section
        className='cv-basin is-locked'
        data-testid='cave-basin-card'
        aria-label={t('灵脉聚宝盆')}
      >
        <div className='cv-basin-head'>
          <span className='cv-basin-title'>
            <Sparkles size={15} aria-hidden />
            <strong>{t('灵脉聚宝盆')}</strong>
          </span>
          <span
            className='cv-basin-pct na-tabular-nums'
            data-testid='cave-basin-lock'
          >
            {t('洞府 {{have}} / {{need}} 级', {
              have: totalLevels,
              need: needLevels,
            })}
          </span>
        </div>
        <p className='cv-basin-hint'>
          {t('洞府屋子总等级达到 {{n}} 级后开启，可自动凝聚最多 24 小时灵蕴', {
            n: needLevels,
          })}
        </p>
      </section>
    );
  }

  const rates = basin.rates || {};
  const liveTick = basin.basin_at > 0 && now >= basin.basin_at;
  const elapsed = liveTick
    ? Math.min(capSeconds, Math.max(0, now - basin.basin_at))
    : Math.min(capSeconds, Math.max(0, basin.elapsed || 0));
  const fillPct = liveTick
    ? Math.min(100, Math.floor((elapsed * 100) / capSeconds))
    : Math.min(100, Math.max(0, basin.fill_pct || 0));
  const full = elapsed >= capSeconds || Boolean(basin.full);
  const pending = liveTick
    ? {
        stone: Math.floor(((rates.stone || 0) * elapsed) / 3600),
        herb: Math.floor(((rates.herb || 0) * elapsed) / 3600),
        ore: Math.floor(((rates.ore || 0) * elapsed) / 3600),
        essence: Math.floor(((rates.essence || 0) * elapsed) / 3600),
      }
    : basin.pending || {};
  const hasYield =
    (pending.stone || 0) > 0 ||
    (pending.herb || 0) > 0 ||
    (pending.ore || 0) > 0 ||
    (pending.essence || 0) > 0;
  const canCollect = liveTick
    ? elapsed >= minSeconds && hasYield
    : Boolean(basin.can_collect);
  const waitMins = Math.max(1, Math.ceil((minSeconds - elapsed) / 60));

  return (
    <section
      className={`cv-basin ${full ? 'is-full' : ''}`}
      data-testid='cave-basin-card'
      aria-label={t('灵脉聚宝盆')}
    >
      <div className='cv-basin-head'>
        <span className='cv-basin-title'>
          <Sparkles size={15} aria-hidden />
          <strong>{t('灵脉聚宝盆')}</strong>
          {basin.theme_bonus_pct > 0 && (
            <span
              className='cv-basin-theme-bonus na-tabular-nums'
              data-testid='cave-basin-theme-bonus'
            >
              {t('洞天灵韵 +{{n}}%', { n: basin.theme_bonus_pct })}
            </span>
          )}
        </span>
        <span
          className='cv-basin-pct na-tabular-nums'
          data-testid='cave-basin-pct'
        >
          {full ? t('已满 100%') : t('已凝聚 {{pct}}%', { pct: fillPct })}
        </span>
      </div>

      <div
        className='cv-basin-track'
        role='progressbar'
        aria-label={t('灵脉聚宝盆凝聚进度')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={fillPct}
        data-testid='cave-basin-bar'
      >
        <div className='cv-basin-fill' style={{ width: `${fillPct}%` }} />
      </div>

      <div className='cv-basin-body'>
        <div className='cv-basin-yields' data-testid='cave-basin-pending'>
          <span className='cv-basin-chip na-tabular-nums'>
            {t('灵石 +{{n}}', { n: formatAmount(pending.stone || 0) })}
          </span>
          <span className='cv-basin-chip na-tabular-nums'>
            {t('灵草 +{{n}}', { n: formatAmount(pending.herb || 0) })}
          </span>
          <span className='cv-basin-chip na-tabular-nums'>
            {t('玄铁 +{{n}}', { n: formatAmount(pending.ore || 0) })}
          </span>
          <span className='cv-basin-chip is-essence na-tabular-nums'>
            {t('器魂 +{{n}}', { n: formatAmount(pending.essence || 0) })}
          </span>
        </div>

        <Button
          size='small'
          theme='solid'
          data-testid='cave-basin-collect'
          disabled={busy || !canCollect}
          onClick={() => act('collect_basin')}
        >
          {t('收取灵蕴')}
        </Button>
      </div>

      <div className='cv-basin-foot'>
        <span className='cv-basin-rates na-tabular-nums'>
          {t(
            '每时：灵石 {{stone}} · 灵草 {{herb}} · 玄铁 {{ore}} · 器魂 {{essence}}',
            {
              stone: formatAmount(rates.stone || 0),
              herb: formatAmount(rates.herb || 0),
              ore: formatAmount(rates.ore || 0),
              essence: formatAmount(rates.essence || 0),
            },
          )}
        </span>
        {!canCollect && (
          <span className='cv-basin-hint' data-testid='cave-basin-wait'>
            {t('再凝聚 {{n}} 分钟可收取', { n: waitMins })}
          </span>
        )}
      </div>
    </section>
  );
};

const CaveHeader = React.memo(function CaveHeader({
  graft,
  sealApi,
  hero,
  info,
  res,
  now: nowProp,
  busy,
  act,
}) {
  const activeTheme = hero.cave_theme || hero.cave_sanctum?.active || 'qinglan';
  const advisorView = useMemo(
    () => caveAdvisorView({ info, hero, res }),
    [info, hero, res],
  );
  return (
    <>
      <div
        className={`cv-hero-art is-theme-${activeTheme}`}
        data-cave-theme={activeTheme}
      >
        <CaveArt levels={hero.cave ?? undefined} theme={activeTheme} />
      </div>
      <CaveAdvisorPanel {...advisorView} />
      {hero.array_tuning && (
        <ArrayTuningCard
          tuning={hero.array_tuning}
          busy={busy || !!hero.battle}
          act={act}
        />
      )}
      {hero.heart_mirror && (
        <HeartMirrorCard
          mirror={hero.heart_mirror}
          busy={busy || !!hero.battle}
          act={act}
        />
      )}
      <RuneSumCard
        get={sealApi?.get}
        post={sealApi?.post}
        onRefresh={graft?.onRefresh}
        busy={busy || Boolean(hero.battle)}
      />
      <YinYangFlipCard
        get={sealApi?.get}
        post={sealApi?.post}
        onRefresh={graft?.onRefresh}
        busy={busy || Boolean(hero.battle)}
      />
      {hero.fortune_tree && (
        <FortuneTreeCard
          key={hero.fortune_tree.day}
          tree={hero.fortune_tree}
          busy={busy}
          act={act}
        />
      )}
      {hero.spirit_tree && (
        <SpiritTree
          graft={graft}
          inBattle={Boolean(hero.battle)}
          tree={hero.spirit_tree}
          now={nowProp}
          fallbackNow={hero.now}
          realm={hero.realm}
          fortuneTree={hero.fortune_tree}
          dew={hero.spirit_tree_dew}
          busy={busy}
          act={act}
        />
      )}
      {(hero.spirit_tree_dew || hero.spirit_tree?.dew) && (
        <SpiritTreeDewCard
          dew={hero.spirit_tree_dew || hero.spirit_tree.dew}
          busy={busy}
          act={act}
        />
      )}
      <CaveIncenseCard
        incense={hero.incense}
        res={res}
        busy={busy || Boolean(hero.battle)}
        act={act}
      />
      <CaveSanctumBar info={info} hero={hero} res={res} busy={busy} act={act} />
      <SpiritBasinCard basin={hero.basin} now={nowProp} busy={busy} act={act} />
    </>
  );
});

// 洞府：宗主本人修行的地方。顶上一幅洞府图与灵脉聚宝盆，开辟了的屋子点亮；下面分屋子、丹室、器室、灵兽、经脉五栏切换。focus 是从顶上的
// 待办或落败复盘点过来时要打开的那一块。
const Cave = ({
  graft,
  sealApi,
  info,
  hero,
  res,
  pills,
  rare,
  now: nowProp,
  busy,
  act,
  focus,
}) => {
  const { t } = useTranslation();
  const [view, setView] = useState(() =>
    VALID_VIEWS.has(focus?.view) ? focus.view : 'rooms',
  );
  useEffect(() => {
    if (VALID_VIEWS.has(focus?.view)) setView(focus.view);
  }, [focus?.view, focus?.seq]);

  // 非倒计时视图只需在丹药可收、添火窗口或引兽冷却变化时更新角标。
  const deadlines = useMemo(() => {
    const times = [hero.lure_ready || 0];
    if (!Array.isArray(hero.furnaces)) return times;
    for (const brew of hero.furnaces.slice(0, MAX_FURNACES)) {
      if (!brew) continue;
      times.push(brew.end, brew.stoke_from, brew.stoke_to + 1);
    }
    return times;
  }, [hero.furnaces, hero.lure_ready]);
  const now = useWendaoDeadline(deadlines, nowProp);
  const claims = useMemo(
    () => furnaceClaims(hero, info?.elixir, now),
    [hero, info?.elixir, now],
  );
  const furnaceAlertCount =
    claims.readyCount + claims.brews.filter(({ canStoke }) => canStoke).length;
  const maxBond = info?.beast?.max_bond ?? 100;
  const playableBeasts = (hero.beasts || []).filter(
    (beast) => !beast.hatch && !beast.played_today && beast.bond < maxBond,
  ).length;
  const canLure =
    (hero.cave?.den || 0) > 0 &&
    (hero.beasts?.length || 0) < (hero.beast_slots || 0) &&
    (hero.lure_ready || 0) <= now;
  const beastAlertCount = playableBeasts + (canLure ? 1 : 0);
  // The set guide and the forge must see the same inventory and hero quotes.
  const forge = useMemo(
    () =>
      view === 'forge'
        ? forgeView({ hero, rules: info.equip, res, rare })
        : null,
    [view, hero, info.equip, res, rare],
  );

  const views = [
    { key: 'rooms', label: t('屋子'), badge: 0 },
    { key: 'furnace', label: t('丹室'), badge: furnaceAlertCount },
    { key: 'forge', label: t('器室'), badge: 0 },
    { key: 'beasts', label: t('灵兽'), badge: beastAlertCount },
    { key: 'meridian', label: t('经脉'), badge: 0 },
  ];

  return (
    <div className='cv-cave'>
      <CaveHeader
        graft={graft}
        sealApi={sealApi}
        hero={hero}
        info={info}
        res={res}
        now={nowProp}
        busy={busy}
        act={act}
      />
      <div className='cv-views' role='tablist' aria-label={t('洞府')}>
        {views.map(({ key, label, badge }) => (
          <button
            type='button'
            role='tab'
            key={key}
            aria-selected={view === key}
            data-testid={`cave-view-${key}`}
            className={`cv-view ${view === key ? 'is-active' : ''}`}
            onClick={() => setView(key)}
          >
            <span>{label}</span>
            {badge > 0 && (
              <span className='cv-view-badge na-tabular-nums'>{badge}</span>
            )}
          </button>
        ))}
      </div>
      {view === 'rooms' && (
        <>
          <JadeSortCard
            busy={Boolean(busy || hero.battle)}
            onRefresh={graft?.onRefresh}
          />
          <p className='jn-muted'>
            {t(
              '洞府的屋子花宗门库房的资源扩建，境界越高能建得越高；洞府给的加成只在历练里生效，带不进九幽秘境',
            )}
          </p>
          <Rooms info={info} hero={hero} res={res} busy={busy} act={act} />
        </>
      )}
      {view === 'furnace' && (
        <Furnace
          onRefresh={graft?.onRefresh}
          info={info}
          hero={hero}
          claims={claims}
          res={res}
          rare={rare}
          now={nowProp}
          busy={busy}
          act={act}
        />
      )}
      {view === 'beasts' && hero.beast_formation && (
        <BeastFormationCard
          view={hero.beast_formation}
          now={nowProp}
          busy={busy || Boolean(hero.battle)}
          act={act}
        />
      )}
      {view === 'beasts' && hero.beast_hunt && (
        <BeastHuntCard
          hunt={hero.beast_hunt}
          now={nowProp}
          busy={busy || Boolean(hero.battle)}
          act={act}
        />
      )}
      {view === 'beasts' &&
        typeof graft?.get === 'function' &&
        typeof graft.post === 'function' && (
          <BeastLureCard
            get={graft.get}
            post={graft.post}
            onRefresh={graft.onRefresh}
            busy={Boolean(busy || hero.battle)}
            solves={hero.beast_lure_marks?.solves}
          />
        )}
      {view === 'beasts' && (
        <Beasts
          info={info}
          hero={hero}
          res={res}
          pills={pills}
          rare={rare}
          now={nowProp}
          busy={busy}
          act={act}
        />
      )}
      {view === 'forge' && info.equip && (
        <GearSetCodexPanel
          {...gearSetView({ hero, rules: info.equip, res, forge })}
        />
      )}
      {view === 'forge' && (
        <Forge
          view={forge}
          info={info}
          hero={hero}
          res={res}
          rare={rare}
          busy={busy}
          act={act}
        />
      )}
      {view === 'meridian' && (
        <>
          <MeridianPanel
            info={info}
            hero={hero}
            res={res}
            pills={pills}
            busy={busy}
            act={act}
          />
          <MeridianResonancePanel hero={hero} />
        </>
      )}
    </div>
  );
};

export default Cave;
