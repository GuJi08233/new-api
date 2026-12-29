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
  useRef,
  useState,
} from 'react';
import { Button, TabPane, Tabs } from '@douyinfe/semi-ui';
import {
  Backpack,
  BookOpen,
  Crown,
  Droplets,
  Flame,
  Gem,
  Hammer,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import GameShop from '../../common/GameShop';
import { useVisiblePolling } from '../../common/useVisiblePolling';
import TravelNotice from '../world/TravelNotice';
import { StageMessage } from '../../common/SideBox';
import {
  gameGet,
  gamePost,
  requestReceiptFor,
  settleRequestReceipt,
  withTurnstile,
} from '../../common/api';
import { playSkillFeedback, skillResultMessage } from '../../common/skill';
import { playSound } from '../../common/sound';
import { PlayTurnstile, usePlayTurnstile } from '../../common/usePlayTurnstile';
import { ITEM_ICONS } from '../../dungeon/parts';
import { getClassText, getItemText } from '../../dungeon/text';
import { PhoneOverlay, PhoneSheet } from '../Sheet';
import { useWendaoConfirm } from '../confirm';
import { WendaoPanelContext, useWendao } from '../store';
import ClassPicker from './ClassPicker';
import { content, encodeInputs } from './engine';
import Fight from './Fight';
import RiftCodexPanel from './RiftCodexPanel';
import {
  RiftBlessingBadge,
  RiftBuildReport,
  RiftSynergyBar,
} from './RiftSynergyBar';
import {
  activeModsList,
  activeTalentEffects,
  getAltarText,
  getBlessingText,
  getFloorPoolNames,
  getRoomText,
  getSkillNames,
  getTalentText,
  getTribulationLevels,
  getWeaponNames,
  getWeaponText,
  restRoomDesc,
} from './text';
import './doufa.css';

const FLOOR_STEPS = 7;
const API = '/api/game/wendao/rift';
// 没有得到答复时隔这么久(毫秒)用同一个请求重发一次：版本号保证同一步不会走两遍。
const RETRY_DELAY = 800;

// 请求没有得到答复(断网、服务端暂时出错)时原样重发一次。上一次其实已经走完的，服务端认版本号：最后一步拿到同一次结算，
// 其余的被挡回来，页面重新读取就是现在的样子。
async function postRetrying(url, body, t) {
  const first = await gamePost(url, body, t);
  if (!first.network) return first;
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
  return gamePost(url, body, t);
}

// 标题旁的道韵数。
const Crystals = ({ n }) => (
  <span className='df-crystals na-tabular-nums'>
    <Gem size={14} aria-hidden />
    {n}
  </span>
);

// 一轮结束的流派结算卡：推进重数、经历境域、构筑搭配、道韵与游戏币收获，以及一键再探九幽。
const Result = ({
  finished,
  poolsCleared,
  symbol,
  busy,
  canRestart,
  onRestart,
  onOpenTalents,
}) => {
  const { t } = useTranslation();
  const { run, result } = finished;
  const detail = result.detail || {};
  const message = skillResultMessage(result, t, symbol);
  const loot = detail.loot;
  const won = finished.floors > 0 && !detail.abandoned;
  const classText = getClassText(t);
  const weaponNames = getWeaponNames(t);
  const skillNames = getSkillNames(t);
  const floorPools = getFloorPoolNames(t);
  const tribulationLevels = getTribulationLevels(t);
  const runClass = run.class || run.cls;
  const runSkill = run.skill || content.classes[runClass]?.skill?.kind;
  const runTrib =
    detail.tribulation ?? finished.tribulation ?? run.tribulation ?? 0;
  const clearedPools = (poolsCleared || []).filter((p) => floorPools[p]);

  return (
    <div className={`df-card df-recap ${won ? 'is-won' : 'is-lost'}`}>
      <div className='df-recap-head'>
        <h3>
          {detail.abandoned
            ? t('本轮已放弃')
            : won
              ? t('九幽凯旋')
              : t('倒在了秘境里')}
        </h3>
        <div className='df-tags'>
          {runClass && classText[runClass]?.name && (
            <span className='df-tag'>{classText[runClass].name}</span>
          )}
          {runTrib > 0 && tribulationLevels[runTrib]?.name && (
            <span className='df-tag is-tribulation'>
              {tribulationLevels[runTrib].name}
            </span>
          )}
          <span className='df-tag'>
            {t('第 {{floor}} 重 · 第 {{step}} 步', {
              floor: run.floor,
              step: Math.max(run.step, 0) + 1,
            })}
          </span>
        </div>
      </div>

      <div className='df-recap-metrics'>
        <div className='df-recap-metric'>
          <span>{t('打通重数')}</span>
          <strong className='na-tabular-nums'>
            {t('{{n}} 重', { n: finished.floors })}
          </strong>
        </div>
        <div className='df-recap-metric'>
          <span>{t('打通房间')}</span>
          <strong className='na-tabular-nums'>{run.cleared}</strong>
        </div>
        <div className='df-recap-metric'>
          <span>{t('击败敌众')}</span>
          <strong className='na-tabular-nums'>{run.kills}</strong>
        </div>
        <div className='df-recap-metric'>
          <span>{t('获得道韵')}</span>
          <strong className='na-tabular-nums'>+{detail.crystals ?? 0}</strong>
        </div>
      </div>

      <div className='df-recap-build'>
        {run.weapons?.length > 0 && (
          <div className='df-tags'>
            <span className='df-tag-label'>{t('法宝')}</span>
            {run.weapons.map((w) => (
              <span key={w} className='df-tag'>
                {weaponNames[w] || w}
              </span>
            ))}
            {runSkill && (
              <>
                <span className='df-tag-label'>{t('法术')}</span>
                <span className='df-tag'>
                  {skillNames[runSkill] || runSkill}
                </span>
              </>
            )}
          </div>
        )}
        {clearedPools.length > 0 && (
          <div className='df-tags'>
            <span className='df-tag-label'>{t('历经境域')}</span>
            {clearedPools.map((pool, idx) => (
              <span key={`${pool}-${idx}`} className='df-tag'>
                {floorPools[pool]}
              </span>
            ))}
          </div>
        )}
      </div>

      <RiftBuildReport finished={finished} />

      <div className='df-recap-rewards'>
        {loot && (
          <p className='df-muted'>
            {Object.values(loot).some((n) => n > 0)
              ? t('带回宗门：灵石 {{stone}} · 灵草 {{herb}} · 玄铁 {{ore}}', {
                  stone: loot.stone || 0,
                  herb: loot.herb || 0,
                  ore: loot.ore || 0,
                })
              : t('今天带回宗门的材料已经够了，明天再来')}
          </p>
        )}
        <StageMessage kind={message.kind} note={message.note}>
          {message.text}
        </StageMessage>
      </div>

      <div className='df-recap-actions'>
        <Button
          theme='solid'
          icon={<RotateCcw size={14} />}
          loading={busy}
          disabled={!canRestart}
          onClick={onRestart}
        >
          {t('再探九幽')}
        </Button>
        <Button
          type='tertiary'
          icon={<Sparkles size={14} />}
          onClick={onOpenTalents}
        >
          {t('天赋')}
        </Button>
      </div>
    </div>
  );
};

// 营地的天赋页：用道韵升级天赋，天赋在开局时带进一轮。
const Talents = ({ info, talents, busy, onBuy }) => {
  const { t } = useTranslation();
  const texts = getTalentText(t);
  const meta = info.meta;
  return (
    <div className='df-panel'>
      <div className='df-card'>
        <div className='df-title'>
          {t('天赋')}
          <Crystals n={meta.crystals} />
        </div>
        <p className='df-lead'>
          {t(
            '每轮结束按打通的房间和重数得到道韵。天赋在开局时带进一轮，已经开始的这一轮不受影响。',
          )}
        </p>
        <div className='df-talents'>
          {talents.map((talent) => {
            const level = meta.talents?.[talent.id] || 0;
            const maxed = level >= talent.costs.length;
            const cost = talent.costs[level];
            return (
              <div
                key={talent.id}
                className={`df-talent ${level > 0 ? 'is-owned' : ''}`}
              >
                <strong>
                  {texts[talent.id]?.name || talent.id}
                  <small>
                    {level}/{talent.costs.length}
                  </small>
                </strong>
                <span>{texts[talent.id]?.desc}</span>
                <Button
                  size='small'
                  disabled={busy || maxed || meta.crystals < cost}
                  onClick={() => onBuy(talent.id)}
                >
                  {maxed ? t('已满级') : t('{{n}} 道韵', { n: cost })}
                </Button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

// RiftPanel 是九幽秘境：营地里选流派、升天赋、买道具，入秘境后每一步挑一间房；战斗房在手机全屏浮层里打完把操作记录
// 交给服务端重放核对，祝福、法宝与道具都在屏内完成。状态实时回写统一 Store，保持顶栏与动态条同步。
export default function RiftPanel({
  info,
  patch,
  reload,
  refreshAgenda,
  renderHistory,
  renderAdvisor,
}) {
  const { t } = useTranslation();
  const shell = useWendao();
  const panel = useContext(WendaoPanelContext);
  const isActive = panel?.isActive ?? true;
  const confirm = useWendaoConfirm();
  const patchState = shell?.patchState;
  const openSheet = shell?.openSheet;
  const worldTravel = shell?.worldState?.travel;
  const worldMeditation = shell?.worldState?.meditation;

  const [state, setState] = useState(null);
  const requestSeq = useRef(0);
  const [cls, setCls] = useState('warrior');
  const [tribulation, setTribulation] = useState(0);
  const [tab, setTab] = useState('go');
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const busy = saving || !!pendingAction;
  const [error, setError] = useState('');
  const [bagOpen, setBagOpen] = useState(false);
  // 刚发出的房间(带种子与开局)：只有进房、用退路重来的回应里有，读取状态时拿不到。
  const [fightRoom, setFightRoomState] = useState(null);
  const fightRoomRef = useRef(null);
  const setFightRoom = useCallback((next) => {
    const value =
      typeof next === 'function' ? next(fightRoomRef.current) : next;
    fightRoomRef.current = value;
    setFightRoomState(value);
  }, []);
  const pendingRoomRef = useRef(null);
  const [roomRetry, setRoomRetry] = useState(0);
  const talentReceiptRef = useRef(null);
  const shopReceiptRef = useRef(null);
  const roomAction = useRef(null);
  const [finished, setFinished] = useState(null);
  const [poolsSeen, setPoolsSeen] = useState([]);
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const rooms = getRoomText(t);
  const floorPools = getFloorPoolNames(t);
  const blessings = getBlessingText(t);
  const altarText = getAltarText(t);
  // Older camp snapshots may omit the static catalog. Use the doufa
  // defaults for display without changing the session or the start payload.
  const catalog = info.catalog;
  const talents = Array.isArray(catalog?.talents) ? catalog.talents : [];
  const baseRetreats = catalog?.retreats ?? 2;
  const itemsPerRun = catalog?.items_per_run ?? 3;
  const maxTribulation =
    Number.isInteger(catalog?.max_tribulation) && catalog.max_tribulation >= 0
      ? catalog.max_tribulation
      : 3;
  const tribulationLevels = getTribulationLevels(t).filter(
    (lv) => lv.level <= maxTribulation,
  );
  const selectedTrib =
    tribulationLevels.find((lv) => lv.level === tribulation) ||
    tribulationLevels[0];
  const weaponNames = getWeaponNames(t);
  const weaponText = getWeaponText(t);
  const itemTexts = getItemText(t);
  const activeTalents = activeTalentEffects(talents, info.meta?.talents, t);

  const recordFloorPool = useCallback((pool) => {
    if (!pool) return;
    setPoolsSeen((prev) =>
      prev[prev.length - 1] === pool ? prev : [...prev, pool],
    );
  }, []);

  const load = useCallback(
    async (options = {}) => {
      const mine = ++requestSeq.current;
      const res = await gameGet(`${API}/state`, t);
      if (mine !== requestSeq.current) return;
      if (res.error) {
        setError(res.error);
        return;
      }
      const delivered = fightRoomRef.current;
      const serverSession = res.data?.session;
      const sameRoomVersion =
        delivered &&
        serverSession &&
        delivered.session_id === serverSession.session_id &&
        delivered.version === serverSession.version;
      if (delivered && !sameRoomVersion) {
        setFightRoom(null);
        pendingRoomRef.current = null;
        setRoomRetry(0);
      }
      if (
        !options.preserveError &&
        !(sameRoomVersion && pendingRoomRef.current)
      ) {
        setError('');
      }
      setState(res.data);
      patchState?.({
        session: res.data?.session ?? null,
        best: res.data?.best ?? 0,
        travel: res.data?.travel,
        meditation: res.data?.meditation,
        rift_active: Boolean(
          res.data?.session && res.data.session.status === 'playing',
        ),
      });
      if (res.data?.session?.floor_pool) {
        recordFloorPool(res.data.session.floor_pool);
      }
    },
    [patchState, recordFloorPool, setFightRoom, t],
  );

  useEffect(() => {
    load();
    return () => {
      requestSeq.current += 1;
    };
  }, [load]);

  // 切离秘境保活面板时关闭行囊抽屉；切回时刷新待同步状态。
  const prevActiveRef = useRef(isActive);
  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = isActive;
    if (!isActive) {
      setBagOpen(false);
    } else if (!wasActive && state && !state.session && !busy) {
      load();
    }
  }, [busy, isActive, load, state]);

  const session = state?.session;
  const run = session?.run;
  // 确认框可能跨越换房，打开时和确认时都要核对房间；实际提交才占用本房。
  const room = fightRoom || run?.room;
  useEffect(() => {
    roomAction.current = {
      room,
      binding: room
        ? {
            session_id: fightRoom?.session_id ?? session?.session_id,
            version: fightRoom?.version ?? session?.version,
          }
        : null,
      pending: false,
    };
    return () => {
      roomAction.current = null;
    };
  }, [fightRoom, room, session]);
  const canActOnRoom = () =>
    room && roomAction.current?.room === room && !roomAction.current.pending;
  const meta = info.meta;
  useVisiblePolling(load, 60 * 1000, isActive && !!state && !session && !busy);

  // 一轮结束：记下结果、放音效，并让奖励进度、余额、道韵与待办跟着更新。
  const finish = (next) => {
    setFinished(next.run && !next.outdated ? next : null);
    setFightRoom(null);
    pendingRoomRef.current = null;
    setRoomRetry(0);
    setBagOpen(false);
    const nextBest = Math.max(state?.best || 0, next.floors || 0);
    setState((prev) => ({
      ...prev,
      session: null,
      // 结算后先用 reload 刷新的总览，下一次营地轮询再接管战报。
      history: undefined,
      best: Math.max(prev?.best || 0, next.floors),
    }));
    patchState?.({
      session: null,
      best: nextBest,
      balance: next.result?.balance,
      rift_active: false,
    });
    playSkillFeedback(next.result, next.floors > 0);
    patch({
      balance: next.result.balance,
      progress: next.result.progress,
      best_score: next.result.best_score,
    });
    reload(true);
    refreshAgenda();
  };

  const act = async (body, binding) => {
    const mine = ++requestSeq.current;
    setPendingAction(body);
    setError('');
    const requestSession = binding || session;
    const res = await postRetrying(
      `${API}/act`,
      {
        session_id: requestSession.session_id,
        version: requestSession.version,
        ...body,
      },
      t,
    );
    setPendingAction((prev) => (prev === body ? null : prev));
    if (mine !== requestSeq.current) return null;
    if (res.error) {
      setError(res.error);
      await load({ preserveError: true });
      if (body.action === 'item') reload?.(true);
      return null;
    }
    pendingRoomRef.current = null;
    setRoomRetry(0);
    const next = res.data.session;
    if (next.floor_pool) recordFloorPool(next.floor_pool);
    if (next.status === 'finished') {
      finish(next);
      return next;
    }
    setState((prev) => ({ ...prev, session: next }));
    patchState?.({ session: next, rift_active: true });
    const room = next.run?.room;
    setFightRoom(
      room && !room.hidden
        ? { ...room, session_id: next.session_id, version: next.version }
        : null,
    );
    if (next.meta) patch({ meta: next.meta });
    return next;
  };

  const start = async () => {
    requestSeq.current += 1;
    setSaving(true);
    setError('');
    const res = await gamePost(
      withTurnstile(`${API}/start`, turnstile.take()),
      { class: cls, tribulation },
      t,
    );
    setSaving(false);
    if (res.error) {
      setError(res.error);
      await load();
      return;
    }
    requestSeq.current += 1;
    setFinished(null);
    setFightRoom(null);
    pendingRoomRef.current = null;
    setRoomRetry(0);
    setBagOpen(false);
    setPoolsSeen(
      res.data.session?.floor_pool ? [res.data.session.floor_pool] : [],
    );
    setState((prev) => ({ ...prev, session: res.data.session }));
    patchState?.({ session: res.data.session, rift_active: true });
    playSound('start');
  };

  const buyTalent = async (id) => {
    setSaving(true);
    setError('');
    const expectedLevel = meta.talents?.[id] || 0;
    const requestId = requestReceiptFor(
      talentReceiptRef,
      `${id}:${expectedLevel}`,
    );
    const res = await gamePost(
      `${API}/talent`,
      {
        id,
        request_id: requestId,
        expected_level: expectedLevel,
      },
      t,
    );
    settleRequestReceipt(talentReceiptRef, res);
    setSaving(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    playSound('sparkle');
    patch({ meta: res.data.meta });
  };

  const buyItem = async (item, count) => {
    setSaving(true);
    setError('');
    const requestId = requestReceiptFor(shopReceiptRef, `${item}:${count}`);
    const res = await gamePost(
      `${API}/shop/buy`,
      { item, count, request_id: requestId },
      t,
    );
    settleRequestReceipt(shopReceiptRef, res);
    setSaving(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    playSound('coin');
    patch({ meta: res.data.meta, balance: res.data.balance });
    patchState?.({ balance: res.data.balance });
  };

  const enter = (choice) => act({ action: 'enter', choice });

  const actOnRoom = async (body) => {
    if (!canActOnRoom()) return;
    const action = roomAction.current;
    action.pending = true;
    try {
      return await act(body, action.binding);
    } finally {
      action.pending = false;
    }
  };

  const submitRoom = async (result) => {
    if (!fightRoom || !canActOnRoom()) return;
    const inputs = encodeInputs(result.inputs);
    pendingRoomRef.current = {
      session_id: fightRoom.session_id,
      version: fightRoom.version,
      inputs,
    };
    const next = await actOnRoom({
      action: 'clear',
      inputs,
    });
    if (!next && fightRoomRef.current) setRoomRetry((value) => value + 1);
    else if (next && next.run && !next.run.over && !next.run.room)
      playSound('coin');
  };

  const retryPendingRoom = () => {
    const pending = pendingRoomRef.current;
    if (!pending || !fightRoomRef.current || !canActOnRoom()) return;
    actOnRoom({ action: 'clear', inputs: pending.inputs });
  };

  // 撤退或重进已发出的战斗房：都要消耗 1 次退路，用尽后再中断将直接结束本轮并按当前重数结算。
  const retreat = () => {
    if (!canActOnRoom()) return;
    if (document.fullscreenElement) document.exitFullscreen?.();
    const reentering = !fightRoom && !!run?.room;
    const wardRevive = run.retreats === 0 && run.ward;
    confirm({
      title:
        run.retreats > 0
          ? reentering
            ? t('重新进入本房')
            : t('撤退')
          : wardRevive
            ? t('消耗护命符半血重开')
            : t('结束本轮'),
      content:
        run.retreats > 0
          ? reentering
            ? t(
                '重进已发出的战斗房会消耗 1 次退路（当前还剩 {{n}} 次，用尽后再中断将直接结束本轮并按当前重数结算），本房将换新种子重新开始。',
                { n: run.retreats },
              )
            : t(
                '撤退会消耗 1 次退路（当前还剩 {{n}} 次，用尽后再中断将直接结束本轮），这一间将换新种子重新开始。',
                { n: run.retreats },
              )
          : wardRevive
            ? t(
                '已无退路，确认后将消耗护命符，以半条生命在本房重开；也可以选择放弃本轮按当前重数结算。',
              )
            : t('当前已无剩余退路，确认后将直接结束本轮并按已打通的重数结算。'),
      okType: run.retreats > 0 || wardRevive ? 'primary' : 'danger',
      onOk: () => actOnRoom({ action: 'retreat' }),
    });
  };

  const abandon = () =>
    confirm({
      title: t('放弃这一轮'),
      content: t('确定放弃这一轮？会按现在走到的深度结算。'),
      okType: 'danger',
      onOk: () => act({ action: 'abandon' }),
    });

  if (!state) {
    return (
      <div className='df-panel'>
        {error ? (
          <div className='df-card'>
            <div className='df-error'>{error}</div>
            <div className='df-actions'>
              <Button size='small' onClick={load}>
                {t('重试')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // 旧局可能只有会话标识和版本，放弃不依赖战斗数据。
  if (
    session &&
    (session.outdated ||
      !run ||
      !Array.isArray(run.weapons) ||
      !Array.isArray(run.blessings) ||
      !Number.isFinite(run.hp) ||
      !Number.isFinite(session.max_hp) ||
      session.max_hp <= 0)
  ) {
    return (
      <div className='df-panel'>
        <div className='df-card'>
          <div className='df-error'>
            {session.outdated
              ? t('这一局是按旧版规则开始的，不能继续，请放弃后结算')
              : t('对局数据不完整，请重新读取')}
          </div>
          {error && <div className='df-error'>{error}</div>}
          <div className='df-actions'>
            <Button size='small' disabled={busy} onClick={load}>
              {t('重新读取对局')}
            </Button>
            {session.outdated && (
              <Button
                size='small'
                type='danger'
                disabled={busy}
                onClick={abandon}
              >
                {t('放弃这一轮')}
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const totalSteps =
    Number.isInteger(catalog?.floor_steps) && catalog.floor_steps > 0
      ? Math.min(catalog.floor_steps, FLOOR_STEPS)
      : FLOOR_STEPS;
  const activeTravel = state.travel ?? worldTravel;
  const activeMeditation = state.meditation ?? worldMeditation;
  const hasTravelBlock = Boolean(
    activeTravel?.active ||
    (activeTravel && !('active' in activeTravel) && activeTravel.started),
  );
  const hasMeditationBlock = Boolean(
    activeMeditation?.active ||
    (activeMeditation &&
      !('active' in activeMeditation) &&
      activeMeditation.started),
  );

  if (fightRoom && run) {
    const checking = pendingAction?.action === 'clear';
    const wardRevive = run.retreats === 0 && run.ward;
    const stepNum = Math.min(Math.max(run.step, 0), totalSteps - 1) + 1;
    const roomTitle = rooms[fightRoom.kind]?.name || t('九幽秘境');
    const roomSub = t('第 {{floor}} 重 · 第 {{step}}/{{total}} 步', {
      floor: run.floor,
      step: stepNum,
      total: totalSteps,
    });
    return (
      <PhoneOverlay open lockCombat zIndex={120}>
        <div className='df-rift-fight-shell'>
          <Fight
            key={`${fightRoom.seed}:${fightRoom.session_id}:${fightRoom.version}:${roomRetry}`}
            seed={fightRoom.seed}
            setup={fightRoom.setup}
            title={roomTitle}
            subtitle={roomSub}
            blessings={run.blessings}
            synergyBar={<RiftSynergyBar synergies={session.synergies} />}
            onEnd={submitRoom}
            onExit={retreat}
            exitLabel={wardRevive ? t('消耗护命符半血重开') : t('撤退')}
          />
          {(checking || error) && (
            <div className='df-rift-fight-banner' role='status'>
              {checking && <span>{t('正在核对这一间房…')}</span>}
              {error && <span className='df-error'>{error}</span>}
              {error && pendingRoomRef.current && (
                <Button size='small' onClick={retryPendingRoom}>
                  {t('重试')}
                </Button>
              )}
            </div>
          )}
          {wardRevive && (
            <div className='df-actions'>
              <Button
                size='small'
                type='danger'
                disabled={busy}
                onClick={abandon}
              >
                {t('放弃本轮')}
              </Button>
            </div>
          )}
        </div>
      </PhoneOverlay>
    );
  }

  const canStart =
    !busy && turnstile.ready && !hasTravelBlock && !hasMeditationBlock;

  if (!session) {
    return (
      <div className='df-panel' data-testid='rift-camp'>
        {finished && (
          <Result
            finished={finished}
            poolsCleared={poolsSeen}
            symbol={info.symbol}
            busy={busy}
            canRestart={canStart}
            onRestart={start}
            onOpenTalents={() => setTab('talents')}
          />
        )}
        <div className='df-camp-bar'>
          <div className='df-camp-meta'>
            <Crystals n={meta.crystals} />
            {state.best > 0 && (
              <span className='df-muted'>
                {t('最多打通 {{n}} 重', { n: state.best })}
              </span>
            )}
            {meta.best_tribulation > 0 && (
              <span className='df-tag is-tribulation'>
                {t('最高渡劫：{{name}}', {
                  name:
                    tribulationLevels[meta.best_tribulation]?.name ||
                    meta.best_tribulation,
                })}
              </span>
            )}
          </div>
          {openSheet && (
            <Button
              size='small'
              type='tertiary'
              icon={<BookOpen size={14} />}
              onClick={() => openSheet('rules')}
            >
              {t('玩法说明')}
            </Button>
          )}
        </div>
        <Tabs type='line' activeKey={tab} onChange={setTab}>
          <TabPane itemKey='go' tab={t('出征')}>
            <div className='df-panel'>
              {renderAdvisor?.({ tribulation })}
              {renderHistory?.(state.history ?? info.history)}
              <RiftCodexPanel
                classId={cls}
                tribulation={tribulation}
                tiers={info.rule?.tiers}
                history={state.history ?? info.history}
              />
              <div className='df-card'>
                <div className='df-title'>{t('九幽秘境')}</div>
                <p className='df-lead'>
                  {t(
                    '一重七步，每步从几间房里挑一间：战斗、精英、宝库、静修、祠堂或神秘祭坛，最后一步是首领。祝福只在这一轮里有效。每间房打完由服务器重放核对，按打通的重数领游戏币。',
                  )}
                </p>
                <p className='df-lead'>
                  {t(
                    '一间战斗房发出以后只能打完它。中途退出、刷新页面或换设备再进来，要用掉一次退路，这一间换个种子重新开始；退路用完再退出就算倒下。每轮有 {{n}} 次退路。',
                    { n: baseRetreats },
                  )}
                </p>
                <TravelNotice
                  travel={activeTravel}
                  meditation={activeMeditation}
                />
                {activeTalents.length > 0 && (
                  <div className='df-talent-summary'>
                    <Gem size={13} />
                    <span>
                      {t('已激活天赋：{{list}}', {
                        list: activeTalents.join(' · '),
                      })}
                    </span>
                  </div>
                )}
                <ClassPicker value={cls} onChange={setCls} />
                <div
                  className='df-tribulation'
                  data-testid='rift-tribulation-picker'
                >
                  <div className='df-tribulation-head'>
                    <span className='df-tribulation-label'>
                      <Flame size={14} aria-hidden />
                      {t('劫数挑战')}
                    </span>
                    <span className='df-tribulation-badge'>
                      {selectedTrib.crystalPct > 0
                        ? t('道韵 +{{n}}%', { n: selectedTrib.crystalPct })
                        : t('标准难度')}
                    </span>
                  </div>
                  <div
                    className='df-tribulation-pills'
                    role='radiogroup'
                    aria-label={t('劫数挑战')}
                  >
                    {tribulationLevels.map((lv) => {
                      const active = tribulation === lv.level;
                      return (
                        <button
                          key={lv.level}
                          type='button'
                          role='radio'
                          aria-checked={active}
                          data-testid={`rift-tribulation-${lv.level}`}
                          className={`df-tribulation-pill ${active ? 'is-active' : ''}`}
                          disabled={busy}
                          onClick={() => setTribulation(lv.level)}
                        >
                          <span>{lv.name}</span>
                          {lv.crystalPct > 0 && (
                            <small>+{lv.crystalPct}%</small>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className='df-tribulation-note'>
                    {selectedTrib.level === 0
                      ? t(
                          '常境：敌人强度不变，按常规结算道韵；游戏币领奖规则不变。',
                        )
                      : t(
                          '{{name}}：敌人生命 +{{hp}}%、伤害 +{{dmg}}%，结算道韵与宗门带回材料 +{{bonus}}%（游戏币领奖规则不变）。',
                          {
                            name: selectedTrib.name,
                            hp: selectedTrib.hpPct,
                            dmg: selectedTrib.dmgPct,
                            bonus: selectedTrib.crystalPct,
                          },
                        )}
                  </p>
                </div>
                {error && <div className='df-error'>{error}</div>}
                <div className='df-actions'>
                  <Button
                    theme='solid'
                    loading={busy}
                    disabled={!canStart}
                    onClick={start}
                  >
                    {t('入秘境')}
                  </Button>
                </div>
                <PlayTurnstile turnstile={turnstile} />
              </div>
            </div>
          </TabPane>
          <TabPane itemKey='talents' tab={t('天赋')}>
            <Talents
              info={info}
              talents={talents}
              busy={busy}
              onBuy={buyTalent}
            />
            {error && <div className='df-error'>{error}</div>}
          </TabPane>
          <TabPane itemKey='shop' tab={t('道具商店')}>
            <GameShop
              shop={info.shop}
              texts={itemTexts}
              icons={ITEM_ICONS}
              owned={meta.items}
              maxStack={catalog?.max_item_stack ?? 99}
              symbol={info.symbol}
              busy={busy}
              note={t(
                '道具在两间房之间用，用掉一件少一件；每轮最多用 {{n}} 件',
                {
                  n: itemsPerRun,
                },
              )}
              onBuy={buyItem}
            />
            {error && <div className='df-error'>{error}</div>}
          </TabPane>
        </Tabs>
      </div>
    );
  }

  // 背包里有的道具，按商店里的顺序；只能在两间房之间用。
  const bag = (info.shop?.items || [])
    .map((item) => item.id)
    .filter((id) => meta.items?.[id] > 0);
  const between = !run.room && !run.offer && !run.over;
  const offerItems = Array.isArray(run.offer?.items) ? run.offer.items : [];
  const currentStep = Math.min(Math.max(run.step, 0), totalSteps - 1);
  const floorName = floorPools[session.floor_pool];
  const runMods = activeModsList(session.mods, t);
  const runTrib = session.tribulation ?? run.tribulation ?? 0;
  const maxHp = session.max_hp;
  const maxMp =
    session.max_mp || content.classes[run.cls || run.class]?.mp || 100;
  const altarBloodCost =
    session.altar_blood_cost ??
    Math.max(1, Math.floor(((run.hp || 0) * 20) / 100));
  const allBlessingsOwned =
    run.blessings.length >= (content.blessings?.length || 0);
  const canAltarBloodPact = allBlessingsOwned || (run.hp || 0) > altarBloodCost;
  const altarFallbackHeal = Math.max(
    0,
    Math.min(maxHp, (run.hp || 0) + Math.floor((maxHp * 15) / 100)) -
      (run.hp || 0),
  );
  const altarSpringHpGain = Math.max(
    0,
    Math.min(maxHp, (run.hp || 0) + Math.floor((maxHp * 25) / 100)) -
      (run.hp || 0),
  );
  const altarSpringMpGain = Math.max(
    0,
    Math.min(maxMp, (run.mp || 0) + Math.floor((maxMp * 50) / 100)) -
      (run.mp || 0),
  );
  const maxRetreats = session.max_retreats ?? baseRetreats + 2;
  const altarRetreatGain = (run.retreats || 0) < maxRetreats ? 1 : 0;

  const useBagItem = async (id) => {
    setBagOpen(false);
    await act({ action: 'item', item: id });
  };

  return (
    <div className='df-panel' data-testid='rift-run'>
      <div className='df-card df-run'>
        <div className='df-run-head'>
          <span className='df-title'>
            {floorName
              ? t('第 {{floor}} 重 · {{realm}} · 第 {{step}}/{{total}} 步', {
                  floor: run.floor,
                  realm: floorName,
                  step: currentStep + 1,
                  total: totalSteps,
                })
              : t('第 {{floor}} 重 · 第 {{step}}/{{total}} 步', {
                  floor: run.floor,
                  step: currentStep + 1,
                  total: totalSteps,
                })}
          </span>
          <span className='df-run-tools'>
            {openSheet && (
              <Button
                size='small'
                type='tertiary'
                icon={<BookOpen size={14} />}
                aria-label={t('玩法说明')}
                onClick={() => openSheet('rules')}
              />
            )}
            <Button
              size='small'
              icon={<Backpack size={14} />}
              data-testid='rift-bag-btn'
              onClick={() => setBagOpen(true)}
            >
              {t('道具')}
            </Button>
            <Button
              size='small'
              type='tertiary'
              disabled={busy}
              onClick={abandon}
            >
              {t('放弃这一轮')}
            </Button>
          </span>
        </div>
        <div className='df-bars'>
          <div className='df-bar'>
            <span
              className='df-bar-fill is-hp'
              style={{
                width: `${Math.max(0, Math.min(100, (100 * run.hp) / maxHp))}%`,
              }}
            />
            <span className='df-bar-text'>
              {t('生命 {{hp}}/{{max}}', { hp: run.hp, max: maxHp })}
            </span>
          </div>
          <span className='df-chip'>{t('灵力 {{n}}', { n: run.mp })}</span>
          <span className='df-chip'>{t('灵石 {{n}}', { n: run.stones })}</span>
          <span className='df-chip'>{t('击败 {{n}}', { n: run.kills })}</span>
          <span className='df-chip'>
            {t('退路 {{n}}', { n: run.retreats })}
          </span>
          <span className='df-chip is-crystals'>
            <Gem size={12} />
            {t('道韵 +{{n}}', { n: session.crystals ?? 0 })}
          </span>
          {runTrib > 0 && tribulationLevels[runTrib]?.name && (
            <span
              className='df-chip is-tribulation'
              data-testid='rift-run-tribulation'
            >
              <Flame size={12} aria-hidden />
              {tribulationLevels[runTrib].name}
            </span>
          )}
        </div>
        <div className='df-steps' aria-label={t('本重进度')}>
          {Array.from({ length: totalSteps }, (_, idx) => {
            const isBoss = idx === totalSteps - 1;
            const stateClass =
              idx < currentStep
                ? 'is-done'
                : idx === currentStep
                  ? 'is-now'
                  : '';
            return (
              <span
                key={idx}
                className={`df-step ${stateClass} ${isBoss ? 'is-boss' : ''}`}
                title={
                  isBoss
                    ? t('第 {{n}} 步 · 首领', { n: idx + 1 })
                    : t('第 {{n}} 步', { n: idx + 1 })
                }
              >
                {isBoss ? <Crown size={11} /> : idx + 1}
              </span>
            );
          })}
        </div>
        <div className='df-tags'>
          <span className='df-tag-label'>{t('法宝')}</span>
          {run.weapons.map((w) => (
            <span key={w} className='df-tag'>
              {weaponNames[w] || w}
            </span>
          ))}
          <span className='df-tag-label'>{t('祝福')}</span>
          {run.blessings.length === 0 && !run.ward && (
            <span className='df-muted-inline'>—</span>
          )}
          {run.blessings.map((b) => (
            <span key={b} className='df-tag' title={blessings[b]?.desc}>
              {blessings[b]?.name || b}
            </span>
          ))}
          {run.ward && (
            <span className='df-tag is-ward' title={itemTexts.ward?.desc}>
              {itemTexts.ward?.name}
            </span>
          )}
        </div>
        <RiftSynergyBar synergies={session.synergies} />
        {runMods.length > 0 && (
          <div className='df-mods'>
            <span className='df-tag-label'>{t('当前加成')}</span>
            <span>{runMods.join(' · ')}</span>
          </div>
        )}
      </div>

      {renderAdvisor?.({ session })}

      {run.offer ? (
        run.offer.kind === 'altar' ? (
          <div className='df-card df-altar-card' data-testid='rift-altar-offer'>
            <div className='df-title df-altar-title'>
              <Flame size={15} aria-hidden />
              {t('神秘祭坛')}
            </div>
            <p className='df-muted'>
              {offerItems.length === 0
                ? t('暂无可选奖励')
                : t('幽暗古坛浮现三道灵印，择一而应，或悄然离去。')}
            </p>
            <div className='df-choices df-altar-choices'>
              {offerItems.map((item, i) => {
                const infoItem = altarText[item];
                const isBlood = item === 'blood_pact';
                const isSpring = item === 'spirit_spring';
                const isForge = item === 'soul_forge';
                const disabled = busy || (isBlood && !canAltarBloodPact);
                let preview = '';
                if (isBlood) {
                  preview = allBlessingsOwned
                    ? t('祝福已全：改为回复 +{{hp}} 生命', {
                        hp: altarFallbackHeal,
                      })
                    : !canAltarBloodPact
                      ? t('当前生命不足（需高于 {{cost}}）', {
                          cost: altarBloodCost,
                        })
                      : t('消耗 {{cost}} 生命 · 随机 +1 祝福', {
                          cost: altarBloodCost,
                        });
                } else if (isSpring) {
                  preview = t('回复 +{{hp}} 生命 · +{{mp}} 灵力', {
                    hp: altarSpringHpGain,
                    mp: altarSpringMpGain,
                  });
                } else if (isForge) {
                  preview =
                    altarRetreatGain > 0
                      ? t('退路 +1（{{cur}}→{{next}}）· 灵珠 +15', {
                          cur: run.retreats,
                          next: run.retreats + 1,
                        })
                      : t('退路已达上限（{{max}}）· 灵珠 +15', {
                          max: maxRetreats,
                        });
                }
                const Icon = isBlood ? Flame : isSpring ? Droplets : Hammer;
                return (
                  <button
                    key={item}
                    type='button'
                    data-testid={`altar-choice-${item}`}
                    className={`df-choice df-altar-choice is-${item}`}
                    disabled={disabled}
                    onClick={() => act({ action: 'pick', choice: i })}
                  >
                    <span className='df-choice-name df-altar-head'>
                      <Icon size={14} aria-hidden />
                      {infoItem?.name || item}
                    </span>
                    <span className='df-choice-desc'>{infoItem?.desc}</span>
                    {preview && (
                      <span className='df-altar-preview'>{preview}</span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className='df-actions'>
              <Button
                type='tertiary'
                disabled={busy}
                onClick={() => act({ action: 'pick', choice: -1 })}
              >
                {t('悄然离去')}
              </Button>
            </div>
          </div>
        ) : (
          <div className='df-card'>
            <div className='df-title'>
              {offerItems.length === 0
                ? t('暂无可选奖励')
                : run.offer.kind === 'blessing'
                  ? t('挑一样祝福')
                  : t('挑一件法宝')}
            </div>
            <div className='df-choices'>
              {offerItems.map((item, i) =>
                run.offer.kind === 'blessing' ? (
                  <button
                    key={item}
                    type='button'
                    className='df-choice'
                    disabled={busy}
                    onClick={() => act({ action: 'pick', choice: i })}
                  >
                    <span className='df-choice-name'>
                      {blessings[item]?.name || item}
                    </span>
                    <RiftBlessingBadge
                      boon={item}
                      synergies={session.synergies}
                    />
                    <span className='df-choice-desc'>
                      {blessings[item]?.desc}
                    </span>
                  </button>
                ) : (
                  <div key={item} className='df-choice is-static'>
                    <span className='df-choice-name'>
                      {weaponNames[item] || item}
                    </span>
                    <span className='df-choice-desc'>{weaponText[item]}</span>
                    <span className='df-choice-actions'>
                      {run.weapons.length < 2 ? (
                        <Button
                          size='small'
                          disabled={busy}
                          onClick={() =>
                            act({ action: 'pick', choice: i, slot: 0 })
                          }
                        >
                          {t('收下')}
                        </Button>
                      ) : (
                        run.weapons.map((w, slot) => (
                          <Button
                            key={w}
                            size='small'
                            disabled={busy}
                            onClick={() =>
                              act({ action: 'pick', choice: i, slot })
                            }
                          >
                            {t('换下{{name}}', { name: weaponNames[w] || w })}
                          </Button>
                        ))
                      )}
                    </span>
                  </div>
                ),
              )}
            </div>
            <div className='df-actions'>
              <Button
                type='tertiary'
                disabled={busy}
                onClick={() => act({ action: 'pick', choice: -1 })}
              >
                {t('都不要')}
              </Button>
            </div>
          </div>
        )
      ) : run.room ? (
        <div className='df-card'>
          <div className='df-title'>{rooms[run.room.kind]?.name}</div>
          <p className='df-muted'>
            {run.retreats > 0
              ? t(
                  '这间战斗房已发出，刷新或离开后重进需消耗 1 次退路（当前还剩 {{n}} 次，退路用尽后再中断将直接结束本轮）。',
                  { n: run.retreats },
                )
              : run.ward
                ? t(
                    '这间战斗房已发出且已无退路，但持有护命符。可以消耗护命符以半条生命重开，也可以放弃本轮按当前重数结算。',
                  )
                : t(
                    '这间战斗房已发出且已无剩余退路，现在只能结束本轮，按已打通的重数结算。',
                  )}
          </p>
          <div className='df-actions'>
            <Button theme='solid' disabled={busy} onClick={retreat}>
              {run.retreats > 0
                ? t('消耗 1 次退路重新进入')
                : run.ward
                  ? t('消耗护命符半血重开')
                  : t('结束并按当前重数结算')}
            </Button>
            {run.retreats === 0 && run.ward && (
              <Button type='danger' disabled={busy} onClick={abandon}>
                {t('放弃本轮')}
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className='df-card'>
          <div className='df-title'>{t('选一间房进去')}</div>
          <p className='df-muted'>{t('两间房之间的进度已保存，可继续探索')}</p>
          <div className='df-choices'>
            {(run.choices || []).map((kind, i) => (
              <button
                key={`${kind}-${i}`}
                type='button'
                className={`df-choice is-${kind}`}
                disabled={busy}
                onClick={() => enter(i)}
              >
                <span className='df-choice-name'>
                  {kind === 'altar' && (
                    <Flame size={14} className='df-inline-icon' aria-hidden />
                  )}
                  {rooms[kind]?.name || kind}
                </span>
                <span className='df-choice-desc'>
                  {kind === 'rest'
                    ? restRoomDesc(session, rooms[kind]?.desc, t)
                    : rooms[kind]?.desc}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <div className='df-error'>{error}</div>}
      {run.floor > 1 && run.step <= 0 && !run.offer && !run.room && (
        <p className='df-muted'>
          {t('第 {{n}} 重的敌人更强了。', { n: run.floor })}
        </p>
      )}

      <PhoneSheet
        open={bagOpen}
        title={t('道具')}
        sheetId='rift-bag'
        onClose={() => setBagOpen(false)}
      >
        <div className='df-bag-sheet'>
          <p className='df-muted'>
            {t('本轮已用 {{used}} / {{max}} 件', {
              used: run.used || 0,
              max: itemsPerRun,
            })}
          </p>
          {bag.length === 0 ? (
            <p className='df-muted'>
              {t('背包是空的，可以在秘境入口的道具商店购买')}
            </p>
          ) : (
            <div className='df-bag-list'>
              {bag.map((id) => {
                const Icon = ITEM_ICONS[id];
                return (
                  <div key={id} className='df-bag-row'>
                    <div className='df-bag-info'>
                      <strong className='df-bag-name'>
                        {Icon && <Icon size={15} aria-hidden />}
                        <span>{itemTexts[id]?.name || id}</span>
                        <small className='na-tabular-nums'>
                          × {meta.items[id]}
                        </small>
                      </strong>
                      {itemTexts[id]?.desc && (
                        <span className='df-bag-desc'>
                          {itemTexts[id].desc}
                        </span>
                      )}
                    </div>
                    <Button
                      size='small'
                      theme='solid'
                      disabled={busy || !between}
                      onClick={() => useBagItem(id)}
                    >
                      {t('使用')}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </PhoneSheet>
    </div>
  );
}
