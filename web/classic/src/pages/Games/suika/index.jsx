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

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Modal } from '@douyinfe/semi-ui';
import { Flag, Trophy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameMetaMap } from '../../../constants/game.constants';
import { formatNumber, gamePost, withTurnstile } from '../common/api';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import GameLayout from '../common/GameLayout';
import PendingReplay from '../common/PendingReplay';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  ReplayRunControls,
  SkillSide,
  playSkillFeedback,
  skillResultMessage,
  skillRuleSummary,
} from '../common/skill';
import { playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import { usePendingReplay } from '../common/usePendingReplay';
import {
  Suika,
  WIDTH,
  HEIGHT,
  LINE,
  RADII,
  HZ,
  STEPS_PER_DROP,
  MAX_DROPS,
  WATERMELON,
  WATERMELON_BONUS,
} from './engine';
import { drawFruit, paintBoard, paintPoster, paintValley } from './art';
import './suika.css';

// At most six simultaneous bursts, with up to 52 particles each.
const MAX_BURSTS = 6;
const WARNING_PULSE_MS = 1800;

function Fruit({ tier, name }) {
  const ref = useRef(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 96, 96);
    drawFruit(ctx, tier, 48, 54, 36);
  }, [tier]);
  return (
    <canvas
      ref={ref}
      className='suika-fruit'
      width='96'
      height='96'
      role='img'
      aria-label={name}
      title={name}
    />
  );
}

function finishPayload(run) {
  return { session_id: run.sessionId, drops: run.drops.slice() };
}

export default function SuikaPage() {
  const { t } = useTranslation();
  const meta = getGameMetaMap(t).suika;
  const { info, patch, reload, loading, unavailable } = useGameInfo('suika');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [phase, setPhase] = useState('idle');
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const [stats, setStats] = useState(null);
  const runRef = useRef(null);
  const board = useRef(null);
  const valley = useRef(null);
  const mounted = useRef(false);
  const playing = phase === 'playing';
  const symbol = info?.symbol || '';
  const replay = usePendingReplay('suika', {
    snapshot: () => {
      const run = runRef.current;
      return run && !run.submitted && run.drops.length
        ? finishPayload(run)
        : null;
    },
    onSettled: () => reload(true),
  });
  const sendReplay = replay.send;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const start = async () => {
    if (phase === 'starting' || !turnstile.ready) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    setPhase('starting');
    setNotice('');
    const res = await gamePost(
      withTurnstile('/api/game/suika/start', turnstile.take()),
      {},
      t,
    );
    if (!mounted.current) return;
    if (res.error) {
      setNotice(res.error);
      setPhase(result ? 'result' : 'idle');
      return;
    }
    const game = new Suika(res.data.seed);
    runRef.current = {
      sessionId: res.data.session_id,
      game,
      aim: WIDTH / 2,
      drops: [],
      bursts: [],
      previousBest: info?.best_score || 0,
    };
    replay.beginSession(res.data.session_id);
    setStats({ score: 0, current: game.current, next: game.next, maxTier: -1 });
    setResult(null);
    playSound('start');
    board.current?.focus({ preventScroll: true });
    setPhase('playing');
  };

  const submit = useCallback(async () => {
    const run = runRef.current;
    if (
      !run ||
      run.submitting ||
      run.submitted ||
      !run.drops.length ||
      run.game.remaining
    )
      return;
    run.submitting = true;
    setPhase('submitting');
    const res = await sendReplay(finishPayload(run));
    if (!mounted.current || runRef.current !== run) return;
    run.submitting = false;
    if (res.network || res.limited) {
      setPhase('error');
      return;
    }
    run.submitted = true;
    if (res.error) {
      setResult({ rejected: res.error });
    } else {
      const data = res.data;
      const newRecord = data.score > run.previousBest;
      setResult({ ...data, newRecord });
      playSkillFeedback(data, newRecord);
      patch({
        balance: data.balance,
        progress: data.progress,
        best_score: data.best_score,
      });
    }
    setPhase('result');
  }, [sendReplay, patch]);

  const endGame = () => {
    const run = runRef.current;
    if (!run || run.confirming || run.game.remaining || !run.drops.length)
      return;
    run.confirming = true;
    Modal.confirm({
      title: t('games.suika.finish'),
      content: t('games.suika.confirm'),
      onOk: () => {
        if (run === runRef.current) submit();
      },
      afterClose: () => {
        run.confirming = false;
      },
    });
  };

  const abandon = () => {
    replay.release();
    runRef.current = null;
    setResult(null);
    setStats(null);
    setPhase('idle');
    reload(true);
  };

  const drop = useCallback(() => {
    const run = runRef.current;
    if (
      !run ||
      run.confirming ||
      run.submitting ||
      run.submitted ||
      !run.game.drop(run.aim)
    )
      return;
    run.drops.push(run.aim);
    run.dropTime = performance.now();
    run.turnStartScore = run.game.score;
    run.requestDraw?.();
    setStats((prev) => ({ ...prev, falling: true, next: run.game.current }));
    playSound('move');
  }, []);

  useEffect(() => {
    if (!playing) return;
    const keyDown = (event) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        shouldIgnoreGameKey(event)
      )
        return;
      if (!['ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) return;
      event.preventDefault();
      const run = runRef.current;
      if (run.confirming || run.pointer != null) return;
      if (event.code === 'Space') {
        if (!event.repeat) drop();
      } else {
        run.aim = Math.max(
          0,
          Math.min(WIDTH, run.aim + (event.code === 'ArrowLeft' ? -8 : 8)),
        );
        run.requestDraw?.();
      }
    };
    const beforeUnload = (event) => {
      if (!runRef.current?.drops.length) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('keydown', keyDown);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [playing, drop]);

  useEffect(() => {
    const bg = valley.current?.getContext('2d');
    if (!bg) return;
    bg.setTransform(2, 0, 0, 2, 0, 0);
    paintValley(bg);
  }, [loading, unavailable]);

  useEffect(() => {
    const ctx = board.current?.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    const run = runRef.current;
    if (!run) {
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      paintPoster(ctx);
      return;
    }
    if (phase !== 'playing') return;
    const { game } = run;
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let frame = null;
    // Coalesce input into one paint. A resting board needs no frame loop.
    const requestDraw = () => {
      if (frame === null) frame = requestAnimationFrame(draw);
    };
    const draw = (now) => {
      frame = null;
      const reduced = !!motion?.matches;
      if (reduced) run.bursts.length = 0;
      // Wall time determines how many fixed ticks are due, never their size.
      const falling = game.remaining > 0;
      const target = falling
        ? Math.floor(((now - run.dropTime) * HZ) / 1000)
        : 0;
      while (game.remaining && STEPS_PER_DROP - game.remaining < target) {
        game.step();
        if (!game.merges.length) continue;
        for (const merge of game.merges) {
          if (!reduced) {
            if (run.bursts.length >= MAX_BURSTS) run.bursts.shift();
            run.bursts.push({
              ...merge,
              time: now,
              points: game.score - run.turnStartScore,
            });
          }
          playSound(merge.tier === WATERMELON ? 'levelUp' : 'merge', {
            pitch: 1 + merge.tier * 0.07,
          });
        }
        setStats((prev) => ({
          ...prev,
          score: game.score,
          maxTier: game.maxTier,
        }));
      }
      if (falling && !game.remaining) {
        run.warning = game.fruits.some(
          (f) => f.y / 1000 - RADII[f.tier] < LINE + 44,
        );
        run.warningUntil = run.warning && !reduced ? now + WARNING_PULSE_MS : 0;
        setStats({
          score: game.score,
          maxTier: game.maxTier,
          current: game.current,
          next: game.next,
          drops: game.drops,
          warning: run.warning,
        });
        if (game.over || game.drops >= MAX_DROPS) submit();
      }
      const animating = paintBoard(ctx, run, now, reduced, t);
      if (!run.submitting && (game.remaining || animating)) requestDraw();
    };
    run.requestDraw = requestDraw;
    motion?.addEventListener?.('change', requestDraw);
    requestDraw();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      motion?.removeEventListener?.('change', requestDraw);
      run.requestDraw = null;
    };
  }, [phase, loading, unavailable, submit, t]);

  const aim = (event) => {
    const run = runRef.current;
    if (!playing || run.confirming || event.isPrimary === false) return;
    if (
      run.pointer !== event.pointerId &&
      (event.pointerType !== 'mouse' || run.pointer != null)
    )
      return;
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const x = Math.max(
      0,
      Math.min(
        WIDTH,
        Math.round(((event.clientX - box.left) * WIDTH) / box.width),
      ),
    );
    if (run.aim === x) return;
    run.aim = x;
    run.requestDraw?.();
  };
  const pointerDown = (event) => {
    if (!playing || event.button !== 0 || event.isPrimary === false) return;
    const run = runRef.current;
    if (run.pointer != null || run.confirming) return;
    run.pointer = event.pointerId;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    aim(event);
  };
  const release = (event) => {
    const run = runRef.current;
    if (!playing || run.pointer !== event.pointerId) return;
    if (event.type === 'pointerup') {
      aim(event);
      drop();
    }
    run.pointer = null;
  };

  const fruitNames = RADII.map((_, tier) => t(`games.suika.fruit.${tier}`));
  let message = { text: skillRuleSummary(info, t, symbol, meta.scoreName) };
  if (notice || result?.rejected)
    message = { kind: 'error', text: notice || result.rejected };
  else if (phase === 'error')
    message = {
      kind: 'error',
      text: t('网络异常，结算没有完成，可以重新提交'),
    };
  else if (result) message = skillResultMessage(result, t, symbol);
  else if (playing)
    message = stats.warning
      ? { kind: 'error', text: t('games.suika.warning') }
      : { text: t('games.suika.controls') };

  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      extra={
        <SideBox label={t('games.suika.rules')}>
          <RuleList
            items={[
              t('games.suika.controls'),
              t('games.suika.merge'),
              t('games.suika.chain'),
              t('games.suika.bonus', { points: WATERMELON_BONUS }),
              t('games.suika.line'),
            ]}
          />
        </SideBox>
      }
    />
  );
  return (
    <GameLayout
      title={meta.name}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={symbol}
      side={side}
      className='suika-page'
    >
      <PendingReplay replay={replay} />
      <div className='games-stage suika-stage'>
        <div className='suika-frame'>
          <div className='suika-hud'>
            <span>
              {meta.scoreName}
              <strong>
                {formatNumber(result?.score ?? stats?.score ?? 0)}
              </strong>
            </span>
            <span>
              {t('games.suika.best')}
              <strong>
                <Trophy size={15} />
                {formatNumber(info?.best_score || 0)}
              </strong>
            </span>
            <span>
              {t('games.suika.next')}
              <strong>
                {stats ? (
                  <Fruit tier={stats.next} name={fruitNames[stats.next]} />
                ) : (
                  '?'
                )}
              </strong>
            </span>
          </div>
          <div className='suika-scene'>
            <canvas
              aria-hidden='true'
              ref={valley}
              width={WIDTH * 2}
              height={HEIGHT * 2}
            />
            <canvas
              className={playing ? 'suika-board is-playing' : 'suika-board'}
              tabIndex={playing ? 0 : -1}
              ref={board}
              width={WIDTH * 2}
              height={HEIGHT * 2}
              aria-label={
                playing
                  ? t('games.suika.aim', { fruit: fruitNames[stats.current] })
                  : meta.name
              }
              onPointerDown={pointerDown}
              onPointerMove={aim}
              onPointerUp={release}
              onPointerCancel={release}
              onLostPointerCapture={release}
            />
            {!playing && (
              <div
                className={stats ? 'suika-overlay is-result' : 'suika-overlay'}
              >
                <div className='suika-panel'>
                  {phase === 'submitting' ? (
                    <h2>{t('正在结算…')}</h2>
                  ) : phase === 'error' || result?.rejected ? (
                    <h2>{t('本局未能结算')}</h2>
                  ) : result ? (
                    <>
                      <h2>
                        {result.detail?.over
                          ? t('games.suika.over')
                          : t('games.suika.settled')}
                      </h2>
                      <strong>{formatNumber(result.score)}</strong>
                      {result.newRecord && <p>{t('新纪录')}</p>}
                      {result.score !== stats.score && (
                        <p>{t('成绩以服务器重放结果为准')}</p>
                      )}
                    </>
                  ) : (
                    <>
                      <h2>{t('games.suika.hero')}</h2>
                      <p>{t('games.suika.tagline')}</p>
                    </>
                  )}
                  {phase !== 'submitting' && !replay.pending.length && (
                    <div className='game-controls'>
                      <ReplayRunControls
                        phase={phase}
                        info={info}
                        turnstile={turnstile}
                        onStart={start}
                        onResubmit={submit}
                        onAbandon={abandon}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <ol className='suika-track' aria-label={t('games.suika.collection')}>
            {fruitNames.map((name, i) => (
              <li
                key={i}
                aria-current={i === stats?.maxTier ? 'step' : undefined}
              >
                <Fruit tier={i} name={name} />
              </li>
            ))}
          </ol>
        </div>
        <StageMessage kind={message.kind} note={message.note}>
          {message.text}
        </StageMessage>
        {playing && (
          <Button
            icon={<Flag size={14} />}
            disabled={!stats.drops || stats.falling}
            onClick={endGame}
          >
            {t('games.suika.finish')}
          </Button>
        )}
      </div>
    </GameLayout>
  );
}
