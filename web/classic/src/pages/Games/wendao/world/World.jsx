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
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import Button from '../doufa/DoufaButton';
import {
  ChevronRight,
  Compass,
  Flame,
  Lock,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { API as gameClient } from '../../../../helpers';
import { gameGet, gamePost, gamePostOnce } from '../../common/api';
import { playSound } from '../../common/sound';
import {
  CostChips,
  SectTextProvider,
  formatLeft,
  useSectText,
} from '../../sect/parts';
import PhoneSheet, { PhoneOverlay } from '../Sheet';
import { useWendaoConfirm } from '../confirm';
import SparBountyCard from '../doufa/SparBountyCard';
import { getWeaponNames } from '../doufa/text';
import { ActiveDuelNotice, ContractList } from '../duel/Contracts';
import {
  contractTriesLimit,
  readContractBook,
  readContractDaily,
} from '../duel/contracts_advisor';
import DuelRun from '../duel/DuelRun';
import { registerDuelShell } from '../duel/shellBridge';
import { REGION_IDS, getRegionText, getTierNames } from '../duel/text';
import { WendaoLayout, useWendaoPart } from '../shell';
import {
  WendaoPanelContext,
  useWendao,
  useWendaoNow,
  useWendaoState,
} from '../store';
import {
  GUIXU_SEA_NODES,
  GUIXU_SEA_SIDE,
  QINGLAN_LAMP_NODES,
  QINGLAN_LAMP_SIDE,
  REGIONAL_MYSTERY_SIDES,
  getGuixuSeaMeta,
  getQinglanLampMeta,
  getRegionalQuestsMeta,
} from '../journey/text';
import { QinglanMotif } from '../journey/QinglanArt';
import ArmsPanel from './ArmsPanel';
import CurioBoxCard from './CurioBoxCard';
import DailyDivinationCard from './DivinationCard';
import FolkloreGazetteCard from './FolkloreGazetteCard';
import LeylineGatherCard from './LeylineGatherCard';
import StarObservatoryCard from './StarObservatoryCard';
import SteleCipherCard from './SteleCipherCard';
import MeditationPanel from './MeditationPanel';
import HeartLampCard from './HeartLampCard';
import VeinBreathCard from './VeinBreathCard';
import QiSlideCard from './QiSlideCard';
import LanternHallCard from './LanternHallCard';
import TideBanner from './TideBanner';
import TravelAtlasPanel from './TravelAtlasPanel';
import TravelPanel, { TravelLootNotice, travelElapsed } from './TravelPanel';
import {
  atlasField,
  cultivation,
  quantity,
  travelCap,
  travelDiscovery,
  travelNumberOptions,
  validRegion,
} from './travel_snapshot';
import TreasurePavilion from './TreasurePavilion';
import { treasureAdvisorView } from './treasure_pavilion_advisor';
import WorldMapSvg from './WorldMapSvg';
import '../../sect/sect.css';
import '../doufa/doufa.css';
import '../duel/duel.css';
import '../journey/qinglan.css';

registerDuelShell({ PhoneOverlay, useWendao, useWendaoConfirm });

const API = '/api/game/wendao/duel';
const WORLD_VIEWS = new Set(['bounties', 'travel', 'meditation', 'arms']);

// An unreadable resource should not invalidate the other balances. Preserve
// undefined for omitted fields and null for a failed read.
function worldSnapshotField(source, name) {
  try {
    return source && Object.hasOwn(source, name) ? source[name] : undefined;
  } catch {
    return null;
  }
}

// 共享 gamePost 不转发 AbortSignal。抽屉关闭后中止等待，重新打开时以当日 GET 为准。
async function postMeditationPuzzle(url, body, config) {
  const { data } = await gameClient.post(url, body, {
    ...config,
    skipErrorHandler: true,
  });
  return data.success ? { data: data.data } : { error: data.message };
}

const TravelTime = ({ travel }) => {
  const { t } = useTranslation();
  const elapsed = useWendaoNow((now) => travelElapsed(travel, now));
  return elapsed >= travelCap(travel.active)
    ? t('游历中')
    : formatLeft(elapsed, t);
};

const WorldPage = () => {
  const { t, i18n } = useTranslation();
  const confirm = useWendaoConfirm();
  const text = useSectText();
  const { info } = useWendaoPart('world');
  const panel = useContext(WendaoPanelContext);
  const isActive = panel?.isActive ?? true;
  const {
    heroState,
    sectState,
    worldState,
    focus,
    clearFocus,
    go,
    notify,
    patchState,
    syncTravelHero,
    syncDuelState,
    syncSectState,
    refreshAgenda,
  } = useWendaoState() || {};

  const focused = focus?.part === 'world' ? focus : null;
  const [region, setRegion] = useState(
    focused?.region != null ? Number(focused.region) : null,
  );
  const [activeView, setActiveView] = useState(() =>
    focused?.view && WORLD_VIEWS.has(focused.view) ? focused.view : null,
  );
  const [duel, setDuel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tideError, setTideError] = useState('');
  const [divinationError, setDivinationError] = useState(null);
  const [curioError, setCurioError] = useState('');
  const [gazetteError, setGazetteError] = useState(null);
  const [treasureError, setTreasureError] = useState('');
  const [atlasError, setAtlasError] = useState('');
  const [loot, setLoot] = useState(null);
  const busyRef = useRef(false);
  const lastFocusSeqRef = useRef(0);
  const lastRealmRef = useRef(null);

  const hero = heroState?.hero || null;
  const divination = useMemo(
    () => worldSnapshotField(hero, 'divination'),
    [hero],
  );
  // All World consumers must see the same balance, including a missing one.
  const resources = useMemo(
    () => worldSnapshotField(heroState, 'res'),
    [heroState],
  );
  const res = useMemo(() => {
    if (!resources) return resources;
    return {
      stone: worldSnapshotField(resources, 'stone'),
      herb: worldSnapshotField(resources, 'herb'),
      ore: worldSnapshotField(resources, 'ore'),
      rep: worldSnapshotField(resources, 'rep'),
    };
  }, [resources]);
  const treasureAdvisorSnapshot = useMemo(
    () =>
      treasureAdvisorView({
        hero,
        rules: info?.journey,
        res,
        pills: heroState?.pills,
        maxStack: info?.sect?.max_item_stack,
      }),
    [hero, info?.journey, res, heroState?.pills, info?.sect?.max_item_stack],
  );
  const latestHero = useRef(null);
  useLayoutEffect(() => {
    latestHero.current = hero;
    return () => {
      latestHero.current = null;
    };
  }, [hero]);
  const book = useMemo(
    () => readContractBook(worldState?.duelBook),
    [worldState?.duelBook],
  );
  const daily = useMemo(
    () => readContractDaily(sectState?.sect),
    [sectState?.sect],
  );
  const maxTries = contractTriesLimit(info);
  const bounties = useMemo(
    () =>
      REGION_IDS.map((_, i) =>
        book?.bounties.filter((row) => row.region === i),
      ),
    [book],
  );
  const standing = worldState?.standing || null;
  const travel = worldState?.travel || null;
  const atlas = worldState?.atlas;
  const meditation = useMemo(
    () =>
      worldState?.meditation ??
      (hero?.meditation ? { active: hero.meditation } : null),
    [worldState?.meditation, hero?.meditation],
  );
  const riftActive = Boolean(worldState?.riftActive);

  // 统一 Store 按需补拉：不再自建 60 秒轮询与 1 秒时钟，复用 Store 心跳与共享 now。
  useEffect(() => {
    if (!heroState?.loaded && !heroState?.loading && !heroState?.error) {
      syncTravelHero?.();
    }
  }, [heroState?.loaded, heroState?.loading, heroState?.error, syncTravelHero]);

  // 新建主角可能还没有全量游历视图，重新打开抽屉也同步其他页面的收录和领印。
  useEffect(() => {
    if (isActive && activeView === 'travel') syncTravelHero?.();
  }, [activeView, isActive, syncTravelHero]);

  useEffect(() => {
    if (hero && !book && !worldState?.loading && !worldState?.error) {
      syncDuelState?.();
    }
  }, [hero, book, worldState?.loading, worldState?.error, syncDuelState]);

  // 直接进入世界时可能从未加载宗门。只有功课快照带服务端换榜时间。
  const boardOpen = isActive && activeView === 'bounties';
  const resetAt = daily?.reset_at;
  const needsCalendar = useWendaoNow(
    (now) =>
      boardOpen && (!resetAt || (Number.isSafeInteger(now) && now >= resetAt)),
  );
  const boardDay = book?.day;
  const dailyDay = daily?.day;
  useEffect(() => {
    if (!boardOpen || typeof boardDay !== 'string') return;
    if (needsCalendar || typeof dailyDay !== 'string' || dailyDay < boardDay) {
      syncSectState?.();
    } else if (dailyDay > boardDay) {
      syncDuelState?.();
    }
  }, [
    boardOpen,
    boardDay,
    dailyDay,
    needsCalendar,
    syncSectState,
    syncDuelState,
  ]);

  // 主角在其它标签突破境界后，保活的世界页自动同步最新地域开放与悬赏。
  useEffect(() => {
    if (!hero) return;
    if (
      lastRealmRef.current !== null &&
      lastRealmRef.current !== hero.realm &&
      book
    ) {
      syncDuelState?.();
    }
    lastRealmRef.current = hero.realm;
  }, [hero, book, syncDuelState]);

  // 切出保活的世界页时自动收起本页抽屉，避免返回世界页时意外弹出旧抽屉。
  useEffect(() => {
    if (!isActive) setActiveView(null);
  }, [isActive]);

  // 响应站内直达 focus：{ part: 'world', region?, view?: 'bounties'|'travel'|'meditation'|'arms' }
  useEffect(() => {
    if (!focused || (focused.anchor && !book)) return;
    if (focused.seq && focused.seq === lastFocusSeqRef.current) return;
    if (focused.seq) lastFocusSeqRef.current = focused.seq;
    if (focused.region !== undefined && focused.region !== null) {
      setRegion(Number(focused.region));
    }
    if (focused.view && WORLD_VIEWS.has(focused.view)) {
      setActiveView(focused.view);
    }
    // 带锚点的跳转由 KeepAliveStage 或 PhoneSheet 定位后清除。
    if (!focused.anchor && !focused.sheetAnchor) clearFocus?.();
  }, [focused, clearFocus, book]);

  const giveUp = async () => {
    if (busyRef.current || !book?.active?.token) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await gamePostOnce(
        `${API}/giveup`,
        { battle_token: book.active.token },
        t,
      );
      if (res.error) {
        await syncDuelState?.();
        setError(res.error);
        return;
      }
      patchState?.(res.data);
      refreshAgenda?.();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const equip = async (weapons, skill, onError) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setError('');
    try {
      const res = await gamePost(`${API}/arms`, { weapons, skill }, t);
      if (res.error) {
        await syncDuelState?.();
        onError(res.error);
        return false;
      }
      playSound('sparkle');
      patchState?.(res.data);
      refreshAgenda?.();
      return true;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const postHeroAction = useCallback(
    async (fields, setActionError) => {
      if (busyRef.current) return;
      const observing = fields.action === 'star_observatory';
      if (
        observing &&
        latestHero.current?.star_observatory?.day !== fields.expected_day
      )
        return;
      busyRef.current = true;
      setBusy(true);
      setActionError('');
      try {
        const { action, cell, expected_day, request_id } = fields;
        const res = observing
          ? await gamePostOnce(
              '/api/game/wendao/world/star-observatory',
              { cell, expected_day, request_id },
              t,
            )
          : await gamePostOnce('/api/game/wendao/hero/action', fields, t);
        if (observing) {
          // 其他标签或心跳可能已先拿到新盘。迟到的整份主角响应也不能覆盖新进度。
          const current = latestHero.current;
          const board = current?.star_observatory;
          if (board?.day !== expected_day) return;
          const incoming = res.data?.hero;
          const next = incoming?.star_observatory;
          if (
            incoming?.now < current.now ||
            next?.day < board.day ||
            (next?.day === board.day &&
              next.attempts?.length < board.attempts.length)
          ) {
            await syncTravelHero?.({ summary: true });
            return;
          }
        }
        if (res.error) {
          let message = res.error;
          if (res.network && action === 'open_curio_box') {
            message = t('wendao.curioBox.network');
          } else if (res.network && (action === 'stele_cipher' || observing)) {
            message = t('网络异常，请稍后重试');
          }
          setActionError(message);
          await syncTravelHero?.();
          return;
        }
        playSound('sparkle');
        patchState?.(res.data);
        if (action === 'resolve_tide_encounter') {
          refreshAgenda?.();
        } else if (res.data.replayed) {
          // 收据重放可能已跨日，按当前日期重新取地域预览。
          syncTravelHero?.();
        }
      } finally {
        busyRef.current = false;
        if (!observing || latestHero.current) setBusy(false);
      }
    },
    [patchState, refreshAgenda, syncTravelHero, t],
  );

  const openCurioBox = useCallback(
    (fields) => postHeroAction(fields, setCurioError),
    [postHeroAction],
  );

  const submitWorldHeroAction = useCallback(
    (action, fields) =>
      postHeroAction({ action, ...fields }, (message) => {
        if (message) notify?.(message, 'error');
      }),
    [notify, postHeroAction],
  );

  // 午夜前发出的请求可能在换笺后才失败，旧错误只属于提交时的那一期。
  const gazetteDay = hero?.gazette?.day;
  const onGazetteAction = useCallback(
    (fields) =>
      postHeroAction(fields, (message) =>
        setGazetteError(message ? { day: gazetteDay, message } : null),
      ),
    [postHeroAction, gazetteDay],
  );

  const onAtlasAction = useCallback(
    (fields) => postHeroAction(fields, setAtlasError),
    [postHeroAction],
  );

  const onDivinationAction = useCallback(
    (fields) =>
      postHeroAction(fields, (message) =>
        setDivinationError(
          message ? { day: fields.expected_day, message } : null,
        ),
      ),
    [postHeroAction],
  );

  const onTreasureAction = useCallback(
    (fields) => postHeroAction(fields, setTreasureError),
    [postHeroAction],
  );

  const onTideResolve = useCallback(
    (option) =>
      postHeroAction(
        {
          action: 'resolve_tide_encounter',
          option,
          day: hero?.tide?.day,
          encounter_key: hero?.tide?.encounter?.key,
        },
        setTideError,
      ),
    [hero?.tide?.day, hero?.tide?.encounter?.key, postHeroAction],
  );

  const regionIds = REGION_IDS.includes('guixu')
    ? REGION_IDS
    : [...REGION_IDS, 'guixu'];
  const openActivity = useCallback(
    (view, targetRegion) => {
      if (targetRegion != null) {
        setRegion(
          Math.max(0, Math.min(regionIds.length - 1, Number(targetRegion))),
        );
      }
      setError('');
      setActiveView(view);
    },
    [regionIds.length],
  );

  const idleAction = async (kind, fields) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    setLoot(null);
    try {
      const res = await gamePostOnce(
        `/api/game/wendao/${kind}/action`,
        fields,
        t,
      );
      if (res.error) {
        await Promise.all([syncTravelHero?.(), syncDuelState?.()]);
        setError(res.error);
        return;
      }
      patchState?.(res.data);
      const received = res.data.loot;
      if (received) {
        // 仅提示本次新增的一件。重放旧收据或跨页面补齐多件时不冒报。
        const curio = travelDiscovery(atlas, res.data.atlas, received.region);
        setLoot({ ...received, curio });
      }
      playSound(
        fields.action === 'start'
          ? 'start'
          : kind === 'travel'
            ? 'coin'
            : 'sparkle',
      );
      refreshAgenda?.();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const finished = (answer) => {
    setDuel(null);
    if (answer?.book) {
      patchState?.(answer);
    } else {
      syncDuelState?.();
    }
    refreshAgenda?.();
  };

  const initialHeroLoading = !heroState?.loaded && !heroState?.error;
  const initialDuelLoading = Boolean(hero) && !book && !worldState?.error;

  if (initialHeroLoading || initialDuelLoading) {
    return <WendaoLayout loading className='dg-page' />;
  }

  if (!heroState?.loaded && heroState?.error) {
    return (
      <WendaoLayout className='dg-page'>
        <div className='wd-boot-state'>
          <p role='alert'>{heroState.error}</p>
          <Button onClick={() => syncTravelHero?.()}>{t('重试')}</Button>
        </div>
      </WendaoLayout>
    );
  }

  if (!hero) {
    return (
      <WendaoLayout className='dg-page'>
        <div className='df-card'>
          <div className='df-title'>{t('世界')}</div>
          <p className='df-lead'>
            {t('先在「历练」里选定道途，再来看沧澜界的世界地图。')}
          </p>
          <div className='df-actions'>
            <Button theme='solid' onClick={() => go({ part: 'journey' })}>
              {t('去历练')}
            </Button>
          </div>
        </div>
      </WendaoLayout>
    );
  }

  if (!book) {
    return (
      <WendaoLayout className='dg-page'>
        <div className='wd-boot-state'>
          <p role='alert'>{worldState?.error || t('加载失败，请刷新重试')}</p>
          <Button onClick={() => syncDuelState?.()}>{t('重试')}</Button>
        </div>
      </WendaoLayout>
    );
  }

  const regions = {
    guixu: {
      name: t('归墟海'),
      desc: t('极东沧澜海尽头，潮落见倒悬灯塔与天外星宫'),
    },
    ...getRegionText(t),
  };
  const tiers = getTierNames(t);
  const weaponNames = getWeaponNames(t);

  // 默认停在主角够得着的最远一个地域。
  const here = validRegion(region)
    ? region
    : regionIds.reduce((last, _, i) => (book.open?.[i] === true ? i : last), 0);

  const id = regionIds[here];
  const open = Boolean(book.open?.[here]);
  const isGuixu = here === 5;
  const gxMeta = getGuixuSeaMeta(t);
  const sect = info?.regions?.[here]?.sect;
  const todays = bounties[here];
  const openBountyCount = todays.filter((c) => !c.done).length;
  const travelActive = travel?.active || null;
  // 历史快照可能省略打坐信封或其中的 now。只传日键，不让心跳重绘预演盘。
  const snapshotTime = new Date(
    Math.max(
      0,
      ...[meditation?.now, travel?.now, hero.now].filter(Number.isFinite),
    ) * 1000,
  );
  const utcDay =
    snapshotTime.getTime() > 0 && snapshotTime.getUTCFullYear() <= 9999
      ? snapshotTime.toISOString().slice(0, 10)
      : '';
  const meditationActive = meditation?.active || null;
  const destination = atlasField(travelActive, 'region');
  const travelRegion = validRegion(destination) ? destination : null;
  const travelRate =
    !travelActive && Array.isArray(travel?.rates) ? travel.rates[here] : null;
  const travelExp =
    cultivation(travelRate?.exp)?.toLocaleString(
      i18n.language,
      travelNumberOptions,
    ) ?? '—';
  const meditationRegion = meditationActive ? meditationActive.region : null;
  const activeWeapons = (book.arms?.loadout?.weapons || []).map(
    (w) => weaponNames[w] || w,
  );
  const veinBonus =
    meditationActive?.region === here
      ? meditationActive.bonus_pct
      : meditation?.bonuses?.[here];

  const journeyNodes = Array.isArray(info?.journey?.nodes)
    ? info.journey.nodes
    : [];
  const hasQinglanLamp = journeyNodes.some(
    (node) => node?.side === QINGLAN_LAMP_SIDE,
  );
  const qlMeta = getQinglanLampMeta(t);
  const nodeRecords = atlasField(hero, 'nodes');
  const heroNodes = nodeRecords || {};
  const heroOpen = Array.isArray(hero.open) ? hero.open : [];
  const qlDoneCount = QINGLAN_LAMP_NODES.filter(
    (nid) => (heroNodes[nid]?.clears || 0) > 0,
  ).length;
  const qlTownDone = (heroNodes.c1_town?.clears || 0) > 0;
  const qlPavilionDone = (heroNodes.ql_pavilion?.clears || 0) > 0;
  const qlCompleted = qlDoneCount === QINGLAN_LAMP_NODES.length;
  const qlPick = heroNodes.ql_well?.pick || '';
  let qlTargetNode = 'ql_well';
  let qlClueText = '';
  let qlButtonLabel = t('追查线索');
  if (!qlTownDone) {
    qlTargetNode = 'ql_well';
    qlClueText = qlMeta.preTownHint;
    qlButtonLabel = t('查看前置');
  } else if (qlCompleted) {
    qlTargetNode = 'ql_return';
    qlClueText =
      qlMeta.endings[qlPick]?.summary ||
      t('旧井的抉择记录缺失，可进入奇遇图查看。');
    qlButtonLabel = t('回看奇遇');
  } else if (!(heroNodes.ql_well?.clears > 0)) {
    qlTargetNode = 'ql_well';
    qlClueText = t('线索：前往落枫镇旧井打听亮灯的事。');
  } else if (!qlPavilionDone) {
    qlTargetNode = 'ql_pavilion';
    qlClueText = heroOpen.includes('ql_pavilion')
      ? t('线索：沿黑松林的旧路找一座破亭。')
      : t('线索：山魈堵住了黑松林旧路，先平定山魈作乱。');
  } else if (!(heroNodes.ql_cave?.clears > 0)) {
    qlTargetNode = 'ql_cave';
    qlClueText = t('线索：前往黑松亭指引的古修洞府，按碑文解开三纹石门。');
  } else {
    qlTargetNode = 'ql_return';
    qlClueText = heroOpen.includes('ql_return')
      ? t('线索：雾隐谷裂隙已平，回到落枫镇旧井转交守井人的短笺。')
      : t('线索：待雾隐谷的九幽裂隙平定后，再回落枫镇旧井。');
  }
  const qlMotifKind =
    qlCompleted && (qlPick === 'lamp' || qlPick === 'reflection')
      ? qlPick
      : 'well';

  const regionalMetas = getRegionalQuestsMeta(t);
  const regionalSideHere = REGIONAL_MYSTERY_SIDES.find(
    (side) => regionalMetas[side]?.region === here,
  );
  const regionalMetaHere =
    regionalSideHere &&
    journeyNodes.some((node) => node?.side === regionalSideHere)
      ? regionalMetas[regionalSideHere]
      : null;
  let regionalCard = null;
  if (regionalMetaHere) {
    const doneCount = regionalMetaHere.nodes.filter(
      (nid) => (heroNodes[nid]?.clears || 0) > 0,
    ).length;
    const prereqDone =
      (heroNodes[regionalMetaHere.prereqNode]?.clears || 0) > 0;
    const startDone = (heroNodes[regionalMetaHere.startNode]?.clears || 0) > 0;
    const puzzleDone =
      (heroNodes[regionalMetaHere.puzzleNode]?.clears || 0) > 0;
    const completed = doneCount === regionalMetaHere.nodes.length;
    const startPick = heroNodes[regionalMetaHere.startNode]?.pick || '';
    let targetNode = regionalMetaHere.startNode;
    let clueText = '';
    let buttonLabel = t('追查线索');
    if (!prereqDone) {
      targetNode = regionalMetaHere.startNode;
      clueText = regionalMetaHere.prereqHint;
      buttonLabel = t('查看前置');
    } else if (completed) {
      targetNode = regionalMetaHere.endNode;
      clueText =
        regionalMetaHere.endings[startPick]?.summary ||
        t('奇遇抉择记录缺失，可进入奇遇图查看。');
      buttonLabel = t('回看奇遇');
    } else if (!startDone) {
      targetNode = regionalMetaHere.startNode;
      clueText = regionalMetaHere.startClue;
    } else if (!puzzleDone) {
      targetNode = regionalMetaHere.puzzleNode;
      clueText = regionalMetaHere.puzzleClue;
    } else {
      targetNode = regionalMetaHere.endNode;
      clueText = heroOpen.includes(regionalMetaHere.endNode)
        ? regionalMetaHere.endOpenClue
        : regionalMetaHere.endLockedClue;
    }
    regionalCard = {
      meta: regionalMetaHere,
      doneCount,
      prereqDone,
      completed,
      startPick,
      targetNode,
      clueText,
      buttonLabel,
    };
  }

  const gxClearedCount = GUIXU_SEA_NODES.filter(
    (nid) => (heroNodes[nid]?.clears || 0) > 0,
  ).length;

  return (
    <WendaoLayout className='dg-page'>
      <TideBanner
        tide={hero.tide}
        res={res}
        busy={busy}
        error={tideError}
        onResolve={onTideResolve}
      />
      <DailyDivinationCard
        divination={divination}
        utcDay={utcDay}
        snapshotSec={snapshotTime.getTime() / 1000 || undefined}
        daily={daily}
        tideDay={hero.tide?.day}
        realm={hero.realm}
        stone={res?.stone}
        busy={busy || Boolean(hero.battle)}
        error={divinationError?.message}
        errorDay={divinationError?.day}
        onAction={onDivinationAction}
      />
      <FolkloreGazetteCard
        gazette={hero.gazette}
        busy={busy || Boolean(hero.battle)}
        error={gazetteError?.day === gazetteDay ? gazetteError?.message : ''}
        onAction={onGazetteAction}
        onRefresh={isActive ? syncTravelHero : undefined}
      />
      <LeylineGatherCard
        view={hero.leyline_gather}
        act={submitWorldHeroAction}
        busy={busy || Boolean(hero.battle)}
        onRefresh={isActive ? syncTravelHero : undefined}
      />
      <StarObservatoryCard
        view={hero.star_observatory}
        act={submitWorldHeroAction}
        busy={busy || Boolean(hero.battle)}
        onRefresh={isActive ? syncTravelHero : undefined}
      />
      <SteleCipherCard
        view={hero.stele_cipher}
        act={submitWorldHeroAction}
        busy={busy || Boolean(hero.battle)}
        onRefresh={isActive ? syncTravelHero : undefined}
      />
      <TreasurePavilion
        shop={hero.treasure_shop}
        stone={res?.stone ?? 0}
        busy={busy || Boolean(hero.battle)}
        error={treasureError}
        onAction={onTreasureAction}
        advisorSnapshot={treasureAdvisorSnapshot}
      />
      <CurioBoxCard
        box={hero.curio_box}
        stone={res?.stone ?? 0}
        busy={busy || Boolean(hero.battle)}
        error={curioError}
        onAction={openCurioBox}
      />
      <QiSlideCard
        busy={Boolean(busy || book.active || hero.battle)}
        onRefresh={syncTravelHero}
      />
      <LanternHallCard
        busy={Boolean(busy || book.active || hero.battle)}
        onRefresh={syncTravelHero}
      />

      <div className='wd-world-layout' data-testid='wendao-world-stage'>
        <div className='wd-world-primary'>
          <WorldMapSvg
            selected={here}
            open={book.open ?? undefined}
            bounties={book.bounties}
            travelRegion={travelRegion}
            meditationRegion={meditationRegion}
            regionInfo={info?.regions}
            realms={text.realms}
            sects={text.path.sects}
            onSelect={setRegion}
            onOpenActivity={openActivity}
          />

          <div
            className='dl-regions'
            role='tablist'
            aria-label={t('地域')}
            data-testid='world-region-pills'
          >
            {regionIds.map((key, i) => {
              const count = bounties[i].filter((c) => !c.done).length;
              const isTravelHere = travelRegion === i;
              const isMedHere = meditationRegion === i;
              return (
                <button
                  key={key}
                  type='button'
                  role='tab'
                  aria-selected={here === i}
                  className={`dl-region ${here === i ? 'is-active' : ''} ${book.open?.[i] ? '' : 'is-locked'}`}
                  onClick={() => setRegion(i)}
                >
                  <strong>{regions[key].name}</strong>
                  <small>
                    {isTravelHere ? (
                      t('游历中')
                    ) : isMedHere ? (
                      t('打坐中')
                    ) : book.open?.[i] ? (
                      t('{{n}} 悬赏', { n: count })
                    ) : (
                      <>
                        <Lock size={10} aria-hidden />{' '}
                        {text.realms[i] || (i === 5 ? t('炼虚') : '')}
                      </>
                    )}
                  </small>
                </button>
              );
            })}
          </div>
        </div>

        <div className='wd-world-detail'>
          <ActiveDuelNotice
            confirm={confirm}
            active={book.active}
            busy={busy}
            onGiveUp={giveUp}
          />

          {loot && activeView !== 'travel' && <TravelLootNotice loot={loot} />}

          <section className='df-card wd-region-card'>
            <div className='wd-region-head'>
              <div className='df-title'>{regions[id].name}</div>
              <div className='wd-region-badges'>
                {travelRegion === here && (
                  <span className='wd-map-badge is-travel'>{t('游历中')}</span>
                )}
                {meditationRegion === here && (
                  <span className='wd-map-badge is-med'>{t('打坐中')}</span>
                )}
                {!open && (
                  <span className='wd-map-badge is-locked'>
                    <Lock size={10} aria-hidden />
                    {text.realms[here] || (isGuixu ? t('炼虚') : '')}
                  </span>
                )}
              </div>
            </div>

            <p className='df-lead'>{regions[id].desc}</p>

            {!open && (
              <p className='df-muted'>
                {isGuixu
                  ? t('通过归墟海「退潮礁滩」或突破炼虚境后开放')
                  : t('要{{need}}，现在{{realm}}', {
                      need: text.realms[here],
                      realm: text.realms[standing?.realm ?? hero.realm ?? 0],
                    })}
              </p>
            )}

            {here === 0 && hasQinglanLamp && (
              <div
                className={`ql-world-card ${qlCompleted ? 'is-done' : !qlTownDone ? 'is-locked' : ''}`}
                data-testid='world-qinglan-rumor'
              >
                <div className='ql-world-head'>
                  <div className='ql-world-title'>
                    <span className='ql-world-tag'>{t('奇遇')}</span>
                    <span>{qlMeta.title}</span>
                    {qlCompleted && qlMeta.endings[qlPick]?.badge && (
                      <span className='wd-map-badge'>
                        {qlMeta.endings[qlPick].badge}
                      </span>
                    )}
                  </div>
                  <span className='ql-world-progress na-tabular-nums'>
                    {qlDoneCount} / {QINGLAN_LAMP_NODES.length}
                  </span>
                </div>
                <div className='ql-world-body'>
                  <div className='ql-world-motif'>
                    <QinglanMotif kind={qlMotifKind} />
                  </div>
                  <div className='ql-world-copy'>
                    {qlTownDone && !qlCompleted && <p>{qlMeta.rumor}</p>}
                    <span className='ql-world-clue'>{qlClueText}</span>
                  </div>
                </div>
                <div className='ql-world-foot'>
                  <span className='df-muted'>
                    {!qlTownDone
                      ? t('抵达落枫镇后开启')
                      : qlCompleted
                        ? t('已完成青岚山奇遇')
                        : t('不耗材料 · 可随时往返第一章')}
                  </span>
                  <Button
                    theme={qlTownDone && !qlCompleted ? 'solid' : 'light'}
                    data-testid='world-qinglan-enter'
                    onClick={() =>
                      go({
                        part: 'journey',
                        tab: 'map',
                        chapter: 0,
                        node: qlTargetNode,
                        layer: QINGLAN_LAMP_SIDE,
                        from: { part: 'world', region: here },
                      })
                    }
                  >
                    {qlButtonLabel}
                  </Button>
                </div>
              </div>
            )}

            {regionalCard && (
              <div
                className={`ql-world-card ${regionalCard.completed ? 'is-done' : !regionalCard.prereqDone ? 'is-locked' : ''}`}
                data-testid={`world-regional-rumor-${regionalCard.meta.side}`}
              >
                <div className='ql-world-head'>
                  <div className='ql-world-title'>
                    <span className='ql-world-tag'>{t('奇遇')}</span>
                    <span>{regionalCard.meta.title}</span>
                    {regionalCard.completed &&
                      regionalCard.meta.endings[regionalCard.startPick]
                        ?.badge && (
                        <span className='wd-map-badge'>
                          {
                            regionalCard.meta.endings[regionalCard.startPick]
                              .badge
                          }
                        </span>
                      )}
                  </div>
                  <span className='ql-world-progress na-tabular-nums'>
                    {regionalCard.doneCount} / {regionalCard.meta.nodes.length}
                  </span>
                </div>
                <div className='ql-world-body'>
                  <div className='ql-world-copy'>
                    {regionalCard.prereqDone && !regionalCard.completed && (
                      <p>{regionalCard.meta.rumor}</p>
                    )}
                    <span className='ql-world-clue'>
                      {regionalCard.clueText}
                    </span>
                  </div>
                </div>
                <div className='ql-world-foot'>
                  <span className='df-muted'>
                    {!regionalCard.prereqDone
                      ? regionalCard.meta.prereqHint
                      : regionalCard.completed
                        ? t('已完成{{region}}奇遇', {
                            region: regionalCard.meta.regionName,
                          })
                        : t('不耗材料 · 首通赠器魂 +{{n}}', {
                            n: regionalCard.meta.essenceBonus,
                          })}
                  </span>
                  <Button
                    theme={
                      regionalCard.prereqDone && !regionalCard.completed
                        ? 'solid'
                        : 'light'
                    }
                    data-testid={`world-regional-enter-${regionalCard.meta.side}`}
                    onClick={() =>
                      go({
                        part: 'journey',
                        tab: 'map',
                        chapter: regionalCard.meta.chapter,
                        node: regionalCard.targetNode,
                        layer: regionalCard.meta.side,
                        from: { part: 'world', region: here },
                      })
                    }
                  >
                    {regionalCard.buttonLabel}
                  </Button>
                </div>
              </div>
            )}

            <div className='wd-world-actions'>
              <button
                type='button'
                className={`wd-world-tile ${book.active || openBountyCount > 0 ? 'is-accent' : ''}`}
                data-testid='world-action-bounties'
                onClick={() => openActivity('bounties')}
              >
                <div className='wd-world-tile-top'>
                  <Flame size={15} aria-hidden />
                  <strong>{t('悬赏榜')}</strong>
                  <ChevronRight
                    size={14}
                    className='wd-tile-arrow'
                    aria-hidden
                  />
                </div>
                <span className='wd-world-tile-meta na-tabular-nums'>
                  {book.active
                    ? t('进行中')
                    : open
                      ? t('{{n}} 张悬赏', { n: openBountyCount })
                      : text.realms[here]}
                </span>
              </button>

              <button
                type='button'
                className={`wd-world-tile ${travelActive ? 'is-travel' : ''}`}
                data-testid='world-action-travel'
                onClick={() => openActivity('travel')}
              >
                <div className='wd-world-tile-top'>
                  <Compass size={15} aria-hidden />
                  <strong>{t('游历')}</strong>
                  <ChevronRight
                    size={14}
                    className='wd-tile-arrow'
                    aria-hidden
                  />
                </div>
                <span className='wd-world-tile-meta na-tabular-nums'>
                  {travelActive ? (
                    travelRegion === here ? (
                      <TravelTime travel={travel} />
                    ) : (
                      (regions[regionIds[travelRegion]]?.name ?? t('游历中'))
                    )
                  ) : travel?.available?.[here] === true ? (
                    isGuixu && quantity(travelRate?.essence) > 0 ? (
                      t('修为 +{{n}} · 器魂 +{{e}}', {
                        n: travelExp,
                        e: travelRate.essence,
                      })
                    ) : (
                      t('修为 +{{n}}', {
                        n: travelExp,
                      })
                    )
                  ) : (
                    text.realms[here] || (isGuixu ? t('炼虚') : '')
                  )}
                </span>
              </button>

              <button
                type='button'
                className={`wd-world-tile ${meditationActive ? 'is-med' : ''}`}
                data-testid='world-action-meditation'
                onClick={() => openActivity('meditation')}
              >
                <div className='wd-world-tile-top'>
                  <Sparkles size={15} aria-hidden />
                  <strong>{isGuixu ? t('归墟星脉打坐') : t('灵脉打坐')}</strong>
                  <ChevronRight
                    size={14}
                    className='wd-tile-arrow'
                    aria-hidden
                  />
                </div>
                <span className='wd-world-tile-meta na-tabular-nums'>
                  {meditationActive
                    ? meditationRegion === here
                      ? Number.isFinite(veinBonus)
                        ? `${t('打坐中')} +${veinBonus}%`
                        : t('打坐中')
                      : regions[regionIds[meditationRegion]]?.name
                    : veinBonus > 0
                      ? `+${veinBonus}%`
                      : text.realms[here] || (isGuixu ? t('炼虚') : '')}
                </span>
              </button>

              <button
                type='button'
                className='wd-world-tile'
                data-testid='world-action-arms'
                onClick={() => openActivity('arms')}
              >
                <div className='wd-world-tile-top'>
                  <Swords size={15} aria-hidden />
                  <strong>{t('斗法配置')}</strong>
                  <ChevronRight
                    size={14}
                    className='wd-tile-arrow'
                    aria-hidden
                  />
                </div>
                <span className='wd-world-tile-meta'>
                  {activeWeapons.join(' · ')}
                </span>
              </button>
            </div>

            <ul className='dl-features'>
              {standing?.identity === 'master' && (
                <li>
                  <span>
                    {here === 0
                      ? t('青岚山是本宗山门，下院建在其他地域')
                      : isGuixu
                        ? t('归墟海下院（需主殿 5 级并过退潮礁滩）')
                        : t('{{region}}下院', { region: regions[id].name })}
                  </span>
                  <Button
                    onClick={() =>
                      go({ part: 'sect', tab: 'outposts', region: here })
                    }
                  >
                    {t('前往下院')}
                  </Button>
                </li>
              )}
              {isGuixu ? (
                <li>
                  <span>
                    {t('{{title}}（{{done}}/{{total}}）', {
                      title: gxMeta.title,
                      done: gxClearedCount,
                      total: GUIXU_SEA_NODES.length,
                    })}
                  </span>
                  <Button
                    data-testid='world-guixu-enter'
                    onClick={() =>
                      go({
                        part: 'journey',
                        tab: 'map',
                        chapter: 4,
                        layer: GUIXU_SEA_SIDE,
                        from: { part: 'world', region: 5 },
                      })
                    }
                  >
                    {t('出海历练')}
                  </Button>
                </li>
              ) : (
                <li>
                  <span>{t('历练主线：第 {{n}} 章', { n: here + 1 })}</span>
                  <Button
                    onClick={() =>
                      go({ part: 'journey', tab: 'map', chapter: here })
                    }
                  >
                    {t('去历练')}
                  </Button>
                </li>
              )}
              {sect && (
                <li>
                  <span>
                    {t('山门：{{sect}}', { sect: text.path.sects[sect]?.name })}
                  </span>
                  <Button onClick={() => go({ part: 'sect', tab: 'overview' })}>
                    {t('去身份页')}
                  </Button>
                </li>
              )}
              {here === 0 && (
                <li>
                  <span>{t('九幽裂隙：九幽秘境的入口')}</span>
                  <Button onClick={() => go({ part: 'abyss' })}>
                    {t('去秘境')}
                  </Button>
                </li>
              )}
            </ul>

            {error && !activeView && <div className='df-error'>{error}</div>}
          </section>
        </div>
      </div>

      <PhoneSheet
        open={activeView === 'bounties'}
        title={`${regions[id].name} · ${t('悬赏榜')}`}
        sheetId='world-bounties'
        onClose={() => setActiveView(null)}
      >
        <div className='dl-sheet-panel' id='wd-world-bounties'>
          {activeView === 'bounties' && hero.spar_bounty && (
            <SparBountyCard
              view={hero.spar_bounty}
              act={submitWorldHeroAction}
              busy={busy || Boolean(hero.battle)}
              onRefresh={isActive ? syncTravelHero : undefined}
            />
          )}
          <p className='df-muted'>
            {t(
              '悬赏榜每天换一批，每张最多挑战 {{n}} 次；打赢给宗门资源，敌人随地域与难度变强。',
              { n: maxTries ?? '—' },
            )}
          </p>
          <ActiveDuelNotice
            confirm={confirm}
            active={book.active}
            busy={busy}
            onGiveUp={giveUp}
          />
          {todays.length === 0 ? (
            <p className='df-muted'>
              {open ? t('今天这里没有悬赏。') : t('这里还去不了。')}
            </p>
          ) : (
            <ContractList
              contracts={todays}
              kind='bounty'
              day={book.day}
              daily={daily}
              partial={book.bountiesPartial}
              open={book.open ?? undefined}
              active={book.active}
              blocked={Boolean(
                travelActive ||
                hero.travel ||
                meditationActive ||
                hero.meditation ||
                hero.battle,
              )}
              busy={busy}
              maxTries={maxTries}
              onStart={(c) => {
                setActiveView(null);
                setDuel({
                  kind: c.kind,
                  id: c.id,
                  day: book.day,
                  title: `${regions[id].name} · ${tiers[c.tier - 1] || t('悬赏')}`,
                });
              }}
            />
          )}
          {error && <div className='df-error'>{error}</div>}
        </div>
      </PhoneSheet>

      <PhoneSheet
        open={activeView === 'travel'}
        title={t('游历')}
        sheetId='world-travel'
        onClose={() => setActiveView(null)}
      >
        <div id='wd-world-travel'>
          <TravelPanel
            travel={travel}
            atlas={atlas}
            region={here}
            blocked={Boolean(book.active || hero.battle)}
            riftActive={riftActive}
            meditation={meditationActive}
            busy={busy}
            loot={loot}
            compact
            onStart={(target) =>
              idleAction('travel', { action: 'start', region: target })
            }
            onFinish={(token) =>
              idleAction('travel', { action: 'finish', token })
            }
          />
          <TravelAtlasPanel
            atlas={atlas}
            available={travel?.available}
            activeRegion={travelActive ? (travelRegion ?? -1) : null}
            nodes={nodeRecords}
            region={travelRegion ?? loot?.region ?? here}
            busy={busy || Boolean(hero.battle)}
            error={atlasError}
            onAction={onAtlasAction}
          />
          {error && <div className='df-error'>{error}</div>}
        </div>
      </PhoneSheet>

      <PhoneSheet
        open={activeView === 'meditation'}
        title={t('灵脉打坐')}
        sheetId='world-meditation'
        onClose={() => setActiveView(null)}
      >
        <div id='wd-world-meditation'>
          <MeditationPanel
            meditation={meditation}
            hero={hero}
            sect={sectState?.sect}
            region={here}
            travel={travel ?? hero.travel}
            blocked={Boolean(book.active || hero.battle)}
            riftActive={riftActive}
            busy={busy}
            compact
            onStart={(target) =>
              idleAction('meditation', { action: 'start', region: target })
            }
            onLeave={(token) =>
              idleAction('meditation', { action: 'leave', token })
            }
          />
          <HeartLampCard
            utcDay={utcDay}
            busy={Boolean(busy || book.active || hero.battle)}
            get={gameGet}
            post={postMeditationPuzzle}
            onRefresh={syncTravelHero}
          />
          <VeinBreathCard
            utcDay={utcDay}
            busy={Boolean(busy || book.active || hero.battle)}
            get={gameGet}
            post={postMeditationPuzzle}
            onRefresh={syncTravelHero}
          />
          {error && <div className='df-error'>{error}</div>}
        </div>
      </PhoneSheet>

      <PhoneSheet
        open={activeView === 'arms'}
        title={t('斗法配置')}
        sheetId='world-arms'
        fullHeight
        onClose={() => setActiveView(null)}
      >
        <div id='wd-world-arms'>
          <ArmsPanel
            book={book}
            arms={book.arms}
            busy={busy}
            compact
            onEquip={equip}
            onClose={() => setActiveView(null)}
          />
          {error && <div className='df-error'>{error}</div>}
        </div>
      </PhoneSheet>

      {duel && (
        <DuelRun
          kind={duel.kind}
          id={duel.id}
          day={duel.day}
          title={duel.title}
          onDone={finished}
          onCancel={() => setDuel(null)}
        />
      )}
    </WendaoLayout>
  );
};

// 世界地图：五个地域对应五章，单屏手机壳内交互舆图 + 地域切换条 + 单列地域详情卡 + 抽屉式悬赏/游历/灵脉打坐/斗法配置。
export default function World() {
  return (
    <SectTextProvider>
      <WorldPage />
    </SectTextProvider>
  );
}
