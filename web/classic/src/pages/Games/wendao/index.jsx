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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Button, Empty, Spin } from '@douyinfe/semi-ui';
import {
  IllustrationConstruction,
  IllustrationConstructionDark,
} from '@douyinfe/semi-illustrations';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../../context/User';
import { API as gameClient } from '../../../helpers';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  gameGet,
  gamePost,
  gamePostOnce,
  requestReceiptFor,
  settleRequestReceipt,
} from '../common/api';
import { playSound } from '../common/sound';
import { DungeonTextProvider, useDungeonText } from '../dungeon/parts';
import { SectTextProvider, useSectText } from '../sect/parts';
import SparkCard from './SparkCard';
import { heroEventLines } from './journey/lines';
import { WendaoConfirmProvider, useWendaoConfirm } from './confirm';
import WendaoPhoneShell from './PhoneShell';
import { WendaoLayout, WendaoSuspense, useWendaoPart } from './shell';
import {
  VALID_PARTS,
  WendaoPanelContext,
  WendaoStoreProvider,
  useWendaoState,
} from './store';
import '../sect/sect.css';
import './journey/journey.css';

// 每日解谜读写都转发取消信号，换日、换号或卸载即可中止。
const dailyPuzzleApi = {
  get: gameGet,
  async post(url, body, config) {
    const { data } = await gameClient.post(url, body, {
      ...config,
      skipErrorHandler: true,
    });
    return data.success ? { data: data.data } : { error: data.message };
  },
};

const Cave = React.lazy(() => import('./cave/Cave'));

const ILLUSTRATION_SIZE = { width: 120, height: 120 };
const TOAST_TTL_MS = 2800;
const ERROR_KIND = 'error';
// 旧规则可能没有 cave_quotes，按操作类型恢复报价，不依赖请求字段或本地化错误文案。
const CAVE_RESYNC_ON_REJECTION = new Set([
  'room',
  'build_room',
  'shake_spirit_tree',
  'forge_temper',
  'forge_temper_trial',
  'heart_mirror_choose',
  'tune_array',
  'shake_fortune_tree',
  'claim_spark',
  'open_meridian',
  'reset_meridians',
  'awaken_beast',
  'beast_pet',
  'beast_sniff',
  'beast_formation',
  'elixir',
  'inherit_gear',
  'batch_dismantle_gear',
  'tree_dew',
  'light_incense',
  'pill_refine_probe',
  'pill_refine_settle',
]);

// 洞府一级板块：共享统一 Store 中的主角与库房状态，操作后回写 Store 并返回服务端 data 供器室闪光与灵兽改名使用。
export const CaveStage = () => {
  const { t } = useTranslation();
  const text = useDungeonText();
  const sectText = useSectText();
  const { info } = useWendaoPart('cave');
  const {
    heroState,
    focus,
    go,
    patchState,
    syncTravelHero,
    refreshAgenda,
    notify,
    triggerCelebrate,
  } = useWendaoState();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const busyRef = useRef(false);
  const latestHero = useRef(null);
  const fortuneReceipt = useRef(null);
  const tuningReceipt = useRef(null);
  const fortuneUsed = heroState.hero?.fortune_tree?.used;
  const graft = useMemo(
    () => ({
      ...dailyPuzzleApi,
      onRefresh: syncTravelHero,
    }),
    [syncTravelHero],
  );

  useLayoutEffect(() => {
    latestHero.current = heroState.hero;
    return () => {
      latestHero.current = null;
    };
  }, [heroState.hero]);

  useEffect(() => {
    if (!heroState.loaded && !heroState.loading && !heroState.error) {
      syncTravelHero();
    }
  }, [heroState.loaded, heroState.loading, heroState.error, syncTravelHero]);

  const act = useCallback(
    async (action, fields = {}) => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setBusy(true);
      setError('');
      const temperTrial = action === 'forge_temper_trial';
      const pillRefineAction =
        action === 'pill_refine_probe' || action === 'pill_refine_settle';
      try {
        // 与其他洞府写操作互斥。卡片核对日期和路线后再回写，断线时只读回拉战报。
        if (action === 'meridian_flow_settle') {
          const reply = await gamePost(
            '/api/game/wendao/meridian-flow/settle',
            fields,
            t,
          );
          if (
            !latestHero.current ||
            reply.data?.hero?.now < latestHero.current.now
          )
            return null;
          return reply;
        }
        const body =
          temperTrial || pillRefineAction ? fields : { action, ...fields };
        // 同日同一解法在断网后手动重试也复用原编号。
        if (action === 'tune_array') {
          body.request_id = requestReceiptFor(
            tuningReceipt,
            `${fields.expected_day}:${fields.steps.join(',')}`,
          );
        }
        // 自动重试和随后读档都断网时，手动重试仍是同一摇。已同步到下一摇或次日才换号。
        if (action === 'shake_fortune_tree') {
          body.request_id = requestReceiptFor(
            fortuneReceipt,
            `${fields.expected_day}:${fortuneUsed}`,
          );
        }
        const response = await gamePostOnce(
          temperTrial
            ? '/api/game/wendao/cave/forge/temper'
            : pillRefineAction
              ? `/api/game/wendao/pill-refine/${action === 'pill_refine_probe' ? 'probe' : 'settle'}`
              : '/api/game/wendao/hero/action',
          body,
          t,
        );
        if (!latestHero.current) return null;
        if (temperTrial) {
          // 请求在途时心跳可能已经换日，或读到了另一页面推进后的炉况。
          const current = latestHero.current;
          const board = current?.forge_temper;
          if (!board || board.day !== fields.expected_day) return null;
          const next = response.data?.hero;
          const updated = next?.forge_temper;
          if (
            response.data &&
            (!response.data.forge_temper_result ||
              !updated?.day ||
              !Array.isArray(updated.steps) ||
              next.now < current.now ||
              updated.day < board.day ||
              (updated.day === board.day &&
                updated.steps.length < board.steps.length))
          ) {
            await syncTravelHero();
            return null;
          }
        }
        if (pillRefineAction && response.data) {
          // A response from yesterday must never overwrite a newer board. This
          // also protects the settled recipe when an old probe is replayed.
          const current = latestHero.current;
          const board = current?.pill_refine;
          const incoming = response.data?.hero;
          const updated = incoming?.pill_refine;
          if (
            !board ||
            board.day !== fields.expected_day ||
            !updated ||
            updated.day !== board.day ||
            incoming?.now < current.now ||
            (Array.isArray(updated.probes) &&
              updated.probes.length < board.probes.length) ||
            (board.done && !updated.done)
          ) {
            await syncTravelHero();
            return null;
          }
        }
        // 首次响应丢失后，自动重发遇到限流或登录过期仍无法确认首次是否入账。
        if (
          (action === 'tune_array' || action === 'shake_fortune_tree') &&
          !response.auth &&
          !response.limited &&
          (response.data || response.error)
        ) {
          settleRequestReceipt(
            action === 'tune_array' ? tuningReceipt : fortuneReceipt,
            response,
          );
        }
        if (!response.data) {
          playSound('error');
          setNotice(null);
          if (response.network || CAVE_RESYNC_ON_REJECTION.has(action)) {
            await syncTravelHero();
          }
          // 淬锋错误随当步控件显示，换日、推进或离开后不在页面底部留下旧提示。
          if (temperTrial || pillRefineAction)
            return response.network || !response.error
              ? null
              : { error: response.error };
          setError(response.error || '');
          return null;
        }
        const data = response.data;
        patchState(data);
        if (data.replayed) {
          notify?.(t('网络刚才断了一下，这一步上次已经做完了'), 'info');
        }
        refreshAgenda();
        if (data.events?.length) {
          // 寻宝、摇树收获与心魔镜评语由各自的卡片呈现。只有附带闭关、孵化等事件时才生成通用提示。
          if (
            data.events.every(
              (ev) =>
                ev.k === 'spirit_tree' ||
                ev.k === 'heart_mirror' ||
                (action === 'tune_array' && ev.k === 'res') ||
                ev.k === 'beast_sniff' ||
                (action === 'beast_formation' &&
                  ['res', 'hero_essence', 'hero_beast_formation'].includes(
                    ev.k,
                  )) ||
                (temperTrial &&
                  ['res', 'hero_essence', 'hero_forge_trial'].includes(ev.k)) ||
                (pillRefineAction &&
                  [
                    'res',
                    'hero_essence',
                    'hero_exp',
                    'hero_layer',
                    'hero_bottleneck',
                    'hero_pill_refine',
                  ].includes(ev.k)) ||
                ev.k === 'fortune_tree',
            )
          ) {
            setNotice(null);
          } else {
            const summary = heroEventLines(data.events, t, text, sectText);
            if (summary.lines.length || summary.gains.length)
              setNotice(summary);
            else if (action === 'beast_pet') setNotice(null);
          }
          if (data.events.some((ev) => ev.k === 'hero_realm')) {
            triggerCelebrate?.(1);
          } else {
            playSound('sparkle');
          }
        }
        return data;
      } finally {
        busyRef.current = false;
        if (latestHero.current) setBusy(false);
      }
    },
    [
      fortuneUsed,
      notify,
      patchState,
      refreshAgenda,
      sectText,
      syncTravelHero,
      t,
      text,
      triggerCelebrate,
    ],
  );

  const side = useMemo(
    () => (
      <SideBox label={t('玩法说明')}>
        <RuleList
          items={[
            t(
              '洞府是主角本人的修行之所：静室加快闭关，灵泉增加生命，丹室开炉炼丹，器室祭炼法宝',
            ),
            t(
              '洞府的屋子花宗门库房的资源扩建，境界越高能建得越高；洞府给的加成只在历练里生效，带不进九幽秘境',
            ),
          ]}
        />
      </SideBox>
    ),
    [t],
  );

  if (!heroState.loaded && !heroState.error) {
    return <WendaoLayout loading className='jn-page' side={side} />;
  }

  if (!heroState.loaded && heroState.error) {
    return (
      <WendaoLayout className='jn-page' side={side}>
        <div className='wd-boot-state'>
          <p role='alert'>{heroState.error}</p>
          <Button onClick={() => syncTravelHero()}>{t('重试')}</Button>
        </div>
      </WendaoLayout>
    );
  }

  if (!heroState.hero) {
    return (
      <WendaoLayout className='jn-page' side={side}>
        <div className='wd-boot-state'>
          <p>{t('选一条道途，开始历练')}</p>
          <Button theme='solid' onClick={() => go({ part: 'journey' })}>
            {t('去历练')}
          </Button>
        </div>
      </WendaoLayout>
    );
  }

  return (
    <WendaoLayout className='jn-page' side={side}>
      {heroState.hero.spark && !heroState.hero.battle && (
        <SparkCard
          key={heroState.hero.spark.id}
          spark={heroState.hero.spark}
          act={act}
          busy={busy}
          notify={notify}
        />
      )}
      <div className='games-stage jn-stage'>
        {notice && (
          <div className='sc-notice jn-notice' role='status'>
            <div>
              {notice.lines.map((line, index) => (
                <p key={index}>{line}</p>
              ))}
              {notice.gains.length > 0 && (
                <p className='sc-muted'>{notice.gains.join(' · ')}</p>
              )}
            </div>
            <button
              type='button'
              className='sc-notice-close'
              aria-label={t('关闭')}
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          </div>
        )}
        <WendaoSuspense>
          <Cave
            graft={graft}
            info={info}
            hero={heroState.hero}
            res={heroState.res}
            pills={heroState.pills}
            rare={heroState.rare}
            busy={busy}
            act={act}
            focus={focus?.part === 'cave' ? focus : null}
          />
        </WendaoSuspense>
        {error && <StageMessage kind={ERROR_KIND}>{error}</StageMessage>}
      </div>
    </WendaoLayout>
  );
};

const PART_COMPONENTS = {
  journey: React.lazy(() => import('./journey')),
  cave: CaveStage,
  world: React.lazy(() => import('./world/World')),
  sect: React.lazy(() => import('../sect')),
  abyss: React.lazy(() => import('./doufa/Abyss')),
};

const KeepAlivePanel = React.memo(function KeepAlivePanel({
  panelKey,
  isActive,
  Component,
  panelRefs,
  scrollPosRef,
}) {
  const onRef = useCallback(
    (node) => {
      panelRefs.current[panelKey] = node;
      if (!node) delete scrollPosRef.current[panelKey];
    },
    [panelKey, panelRefs, scrollPosRef],
  );
  const onScroll = useCallback(
    (event) => {
      if (isActive)
        scrollPosRef.current[panelKey] = event.currentTarget.scrollTop;
    },
    [isActive, panelKey, scrollPosRef],
  );
  const ctxValue = useMemo(
    () => ({ panelKey, isActive }),
    [panelKey, isActive],
  );
  return (
    <WendaoPanelContext.Provider value={ctxValue}>
      <section
        ref={onRef}
        role='tabpanel'
        className={`wd-tab-panel${isActive ? ' is-active' : ''}`}
        data-testid={`wendao-panel-${panelKey}`}
        hidden={!isActive}
        aria-hidden={!isActive}
        onScroll={onScroll}
      >
        <WendaoSuspense>
          <Component />
        </WendaoSuspense>
      </section>
    </WendaoPanelContext.Provider>
  );
});

export const KeepAliveStage = ({
  activePanelRef,
  components = PART_COMPONENTS,
}) => {
  const { part, combatLock, focus } = useWendaoState();
  // Store 记录访问历史，舞台只挂载当前板块和一个备用板块。
  const [{ active, standby }, setPanels] = useState({
    active: part,
    standby: null,
  });
  if (part !== active) {
    if (!combatLock) {
      setPanels({ active: part, standby: active });
    } else if (part !== standby) {
      // 外部路由变化时先让目标待命。战斗板块失活会卸载 PhoneOverlay 并提前解锁。
      setPanels({ active, standby: part });
    }
  }
  const panelRefs = useRef({});
  const scrollPosRef = useRef({});

  useLayoutEffect(() => {
    const activeEl = panelRefs.current[active] || null;
    if (activePanelRef) activePanelRef.current = activeEl;
    if (activeEl && typeof scrollPosRef.current[active] === 'number') {
      activeEl.scrollTop = scrollPosRef.current[active];
    }
  }, [activePanelRef, active, components]);

  // 罗盘直达同一板块内的不同卡片。先恢复保活页，再等懒加载和子页签切换完成。
  useEffect(() => {
    if (!focus?.anchor || focus.part !== active) return;
    const panel = panelRefs.current[active];
    if (!panel) return;
    const locate = () => {
      const card = panel.getElementsByClassName(focus.anchor)[0];
      if (!card) return false;
      card.scrollIntoView({ block: 'start' });
      return true;
    };
    if (locate()) return;
    panel.scrollTop = 0;
    if (typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      if (locate()) observer.disconnect();
    });
    observer.observe(panel, { childList: true, subtree: true });
    // 未解锁或视图缺失时卡片可能不渲染，不长期监听保活面板。
    const timeout = setTimeout(() => observer.disconnect(), 5000);
    return () => {
      observer.disconnect();
      clearTimeout(timeout);
    };
  }, [active, focus]);

  return (
    <main className='wd-stage' data-testid='wendao-stage'>
      {VALID_PARTS.map((key) => {
        if (key !== active && key !== standby) return null;
        const PartComponent = components[key];
        if (!PartComponent) return null;
        const isActive = active === key;
        return (
          <KeepAlivePanel
            key={key}
            panelKey={key}
            isActive={isActive}
            Component={PartComponent}
            panelRefs={panelRefs}
            scrollPosRef={scrollPosRef}
          />
        );
      })}
    </main>
  );
};

const WendaoBody = ({ portalRef, activePanelRef, toasts, onDismissToast }) => {
  const { t } = useTranslation();
  const {
    loading,
    unavailable,
    info,
    agendaReady,
    agendaError,
    loadAgenda,
    exitToGames,
  } = useWendaoState();

  const stage = useMemo(
    () => (
      <DungeonTextProvider>
        <SectTextProvider>
          <KeepAliveStage activePanelRef={activePanelRef} />
        </SectTextProvider>
      </DungeonTextProvider>
    ),
    [activePanelRef],
  );

  // 先检查游戏启用/封禁状态，避免禁用或被拦时卡在待办同步重试页。
  if (loading || unavailable || !info) {
    return (
      <WendaoPhoneShell
        portalRef={portalRef}
        toasts={toasts}
        onDismissToast={onDismissToast}
        showChrome={false}
      >
        <main className='wd-stage wd-stage-center' data-testid='wendao-stage'>
          {loading ? (
            <div className='wd-boot-state'>
              <Spin spinning size='large' />
            </div>
          ) : (
            <div className='wd-boot-state'>
              <Empty
                image={<IllustrationConstruction style={ILLUSTRATION_SIZE} />}
                darkModeImage={
                  <IllustrationConstructionDark style={ILLUSTRATION_SIZE} />
                }
                title={unavailable || t('暂无')}
              >
                <Button onClick={exitToGames}>{t('返回游戏中心')}</Button>
              </Empty>
            </div>
          )}
        </main>
      </WendaoPhoneShell>
    );
  }

  if (!agendaReady) {
    return (
      <WendaoPhoneShell
        portalRef={portalRef}
        toasts={toasts}
        onDismissToast={onDismissToast}
        showChrome={false}
      >
        <main className='wd-stage wd-stage-center' data-testid='wendao-stage'>
          {agendaError ? (
            <div className='wd-boot-state'>
              <p role='alert'>{agendaError}</p>
              <Button onClick={() => loadAgenda({ syncHud: true })}>
                {t('重试')}
              </Button>
            </div>
          ) : (
            <div className='wd-boot-state'>
              <Spin spinning size='large' />
            </div>
          )}
        </main>
      </WendaoPhoneShell>
    );
  }

  return (
    <WendaoPhoneShell
      portalRef={portalRef}
      toasts={toasts}
      onDismissToast={onDismissToast}
      wardApi={dailyPuzzleApi}
      showChrome
    >
      {stage}
    </WendaoPhoneShell>
  );
};

const WendaoInner = ({
  portalRef,
  portalContainer,
  confirmOpen,
  cancelConfirmRef,
  activePanelRef,
  toasts,
  notify,
  dismissToast,
}) => {
  const confirm = useWendaoConfirm();
  return (
    <WendaoStoreProvider
      confirmApi={confirm}
      confirmOpen={confirmOpen}
      cancelConfirmRef={cancelConfirmRef}
      notifyApi={notify}
      portalContainer={portalContainer}
      activePanelRef={activePanelRef}
    >
      <WendaoBody
        portalRef={portalRef}
        activePanelRef={activePanelRef}
        toasts={toasts}
        onDismissToast={dismissToast}
      />
    </WendaoStoreProvider>
  );
};

// 问道移动端单屏入口：统一保活 Store + 手机视口壳 + 5 个底部主标签(历练/洞府/世界/宗门/秘境)。
const Wendao = () => {
  // 换号时销毁旧账号的保活面板和主角快照，包括待同步的御兽印记。
  const userId = React.useContext(UserContext)?.[0]?.user?.id;
  const portalRef = useRef(null);
  const activePanelRef = useRef(null);
  const cancelConfirmRef = useRef(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toasts, setToasts] = useState([]);
  const toastSeqRef = useRef(0);
  const toastTimersRef = useRef(new Map());

  const portalContainer = useCallback(() => portalRef.current, []);

  const dismissToast = useCallback((id) => {
    const timer = toastTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback((message, type = 'info') => {
    if (!message) return;
    toastSeqRef.current += 1;
    const id = toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    const timer = setTimeout(() => {
      toastTimersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, TOAST_TTL_MS);
    toastTimersRef.current.set(id, timer);
  }, []);

  useEffect(
    () => () => {
      toastTimersRef.current.forEach(clearTimeout);
      toastTimersRef.current.clear();
    },
    [],
  );

  return (
    <WendaoConfirmProvider
      getContainer={portalContainer}
      onOpenChange={setConfirmOpen}
      cancelRef={cancelConfirmRef}
    >
      <WendaoInner
        key={userId}
        portalRef={portalRef}
        portalContainer={portalContainer}
        confirmOpen={confirmOpen}
        cancelConfirmRef={cancelConfirmRef}
        activePanelRef={activePanelRef}
        toasts={toasts}
        notify={notify}
        dismissToast={dismissToast}
      />
    </WendaoConfirmProvider>
  );
};

export default Wendao;
