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

import React, { useEffect, useRef, useState } from 'react';
import { Crown, Flag, Hexagon, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StageMessage } from '../common/SideBox';
import {
  formatSkillScore,
  skillResultMessage,
  skillRuleSummary,
} from '../common/skillRules';
import { playSound } from '../common/sound';
import { MAX_MOVES, MAX_MOVES_PER_SECOND, move, newGame } from './engine';
import HexBoard from './HexBoard';

// Preview only. A real run always begins with the server's two seeded tiles.
const PREVIEW = {
  board: [0, 2, 4, 8, 16, 0, 2, 0, 32, 2048, 8, 0, 2, 0, 128, 4, 0, 16, 0],
  score: 0,
  moves: 0,
  maxTile: '—',
};

// The page owns the replay ref so it can checkpoint the latest move on exit.
export default function HexStage({
  info,
  run,
  pending,
  startSession,
  onSettled,
  children,
}) {
  const { t } = useTranslation();
  const symbol = info?.symbol || '';
  const scoreName = t('分数');
  const [game, setGame] = useState(PREVIEW);
  const [phase, setPhase] = useState('idle');
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const playing = phase === 'playing';
  const mounted = useRef(false);
  const starting = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function start() {
    if (!startSession || starting.current || run.current) return;
    if (pending.hasPending()) {
      pending.release();
      return;
    }
    starting.current = true;
    setPhase('starting');
    setNotice('');
    const response = await startSession();
    starting.current = false;
    if (!mounted.current) return;
    if (response.error) {
      setNotice(response.error);
      setPhase(result ? 'result' : 'idle');
      return;
    }
    const { session_id, seed } = response.data;
    const fresh = newGame(seed);
    run.current = {
      game: fresh,
      payload: { session_id, moves: '' },
      startedAt: performance.now(),
      previousBest: info?.best_score || 0,
    };
    pending.beginSession(session_id);
    setResult(null);
    setGame(fresh);
    setPhase('playing');
    playSound('start');
  }

  async function submit() {
    const current = run.current;
    if (!current?.payload.moves || current.submitting) return;
    current.submitting = true;
    setPhase('submitting');
    setNotice('');
    const response = await pending.send(current.payload);
    if (!mounted.current || run.current !== current) return;
    if (response.network || response.limited) {
      current.submitting = false;
      setPhase('error');
      setNotice(response.error || t('网络异常，结算没有完成，可以重新提交'));
      return;
    }
    run.current = null;
    if (response.error) {
      setResult({ rejected: response.error });
      setPhase('result');
      return;
    }
    const data = response.data;
    const newRecord = data.score > current.previousBest;
    setResult({ ...data, newRecord });
    setPhase('result');
    onSettled(data, newRecord);
  }

  function applyMove(dir) {
    const current = run.current;
    if (!playing || !current || current.submitting) return;
    const next = move(current.game, dir);
    if (next === current.game) {
      setNotice(t('games.hex2048.blocked'));
      return;
    }
    // Stay one second inside the server's two-second timestamp allowance.
    const seconds = (performance.now() - current.startedAt) / 1000;
    if (next.moves > (seconds + 1) * MAX_MOVES_PER_SECOND) {
      setNotice(t('操作太快了，请稍后再试'));
      return;
    }
    current.game = next;
    current.payload.moves += dir;
    setGame(next);
    setNotice('');
    playSound(next.last.gain ? 'merge' : 'move');
    if (next.over || next.moves === MAX_MOVES) submit();
  }

  function abandon() {
    pending.release();
    run.current = null;
    setGame(PREVIEW);
    setPhase('idle');
    setNotice('');
  }

  let message;
  if (notice || result?.rejected) {
    message = { kind: 'error', text: notice || result.rejected };
  } else if (phase === 'result') {
    message = skillResultMessage(result, t, symbol);
  } else if (game === PREVIEW) {
    message = { text: skillRuleSummary(info, t, symbol, scoreName) };
  } else {
    message = { text: t('games.hex2048.hint') };
  }

  let overlay;
  if (phase === 'confirm') {
    overlay = (
      <>
        <span>{t('结束后按当前成绩结算，不能继续。')}</span>
        <div className='hex-actions'>
          <button type='button' autoFocus onClick={() => setPhase('playing')}>
            {t('继续游戏')}
          </button>
          <button type='button' onClick={submit}>
            {t('结束本局')}
          </button>
        </div>
      </>
    );
  } else if (phase === 'submitting') overlay = t('正在结算…');
  else if (phase === 'error') overlay = t('结算未完成');
  else if (phase === 'result') {
    overlay = result.rejected ? (
      t('本局未能结算')
    ) : (
      <>
        {result.newRecord && (
          <b>
            <Crown size={17} />
            {t('新纪录')}
          </b>
        )}
        {result.detail?.over ? t('games.hex2048.over') : t('本局结束')}
        <strong>{formatSkillScore(result.score)}</strong>
        {result.score !== game.score && (
          <small>{t('成绩以服务器重放结果为准')}</small>
        )}
      </>
    );
  }

  return (
    <div className='games-stage'>
      <div className='hex-console'>
        <div className='hex-stats'>
          <div>
            <span>
              <Crown />
              {t('最高分')}
            </span>
            <strong>{formatSkillScore(info?.best_score)}</strong>
          </div>
          <div aria-live='polite' aria-atomic='true'>
            <span>
              <Zap />
              {scoreName}
            </span>
            <strong>{formatSkillScore(result?.score ?? game.score)}</strong>
            {playing && game.last?.gain > 0 && (
              <b className='hex-gain' key={game.moves} aria-hidden>
                +{game.last.gain}
              </b>
            )}
          </div>
          <div>
            <span>
              <Hexagon />
              {t('games.hex2048.maxTile')}
            </span>
            <strong>{result?.detail?.max_tile ?? game.maxTile}</strong>
          </div>
        </div>
        <HexBoard game={game} playing={playing} onMove={applyMove}>
          {overlay && (
            <div className='hex-overlay' role='status'>
              {overlay}
            </div>
          )}
        </HexBoard>
      </div>
      <div className='game-controls'>
        {playing ? (
          <button
            type='button'
            className='hex-end'
            disabled={game.moves === 0}
            onClick={() => setPhase('confirm')}
          >
            <Flag size={15} />
            {t('结束本局')}
          </button>
        ) : (
          phase !== 'confirm' &&
          phase !== 'submitting' &&
          (phase === 'error' || !pending.pending.length) &&
          children({
            phase,
            onStart: start,
            onResubmit: submit,
            onAbandon: abandon,
          })
        )}
      </div>
      <StageMessage kind={message.kind} note={message.note}>
        {message.text}
      </StageMessage>
    </div>
  );
}
