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
import { Modal } from '@douyinfe/semi-ui';
import { Award, Play, RotateCcw, Send, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames, getGameMetaMap } from '../../../constants';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { gameGet, gamePost, withTurnstile } from '../common/api';
import {
  formatClock,
  GameClock,
  levelReward,
  playSkillFeedback,
  rewardsLeftText,
  skillResultMessage,
  skillRuleSummary,
  SkillSide,
} from '../common/skill';
import { useGameInfo } from '../common/useGameInfo';
import { PlayTurnstile, usePlayTurnstile } from '../common/usePlayTurnstile';
import { writeGameStorage, removeGameStorage } from '../common/gameStorage';
import { LocalBestBox, localBestNote } from '../common/LocalBest';
import { useLocalBest } from '../common/useLocalBest';
import { playSound } from '../common/sound';
import { FLAGSHIP_ART } from '../common/gameArt';
import { spawnBurst } from '../common/effects';
import {
  DIRS,
  HEIGHT,
  WIDTH,
  buildGrid,
  clonePieces,
  isSolved,
  legalDirs,
  previewPieces,
  replayMoves,
  stepPiece,
} from './engine';
import './klotski.css';

const STATE_URL = '/api/game/klotski/state';
const MOVES_KEY = 'game-klotski-moves';
// 每步后原点平移一格，正向越过 55% 才走，反向退到 45% 以内才折返。
const DRAG_THRESHOLD = 0.55;

// 按 KeyboardEvent.code 匹配，中文输入法下也能正常使用 WASD 与方向键。
const CODE_TO_DIR = {
  ArrowUp: 'U',
  ArrowDown: 'D',
  ArrowLeft: 'L',
  ArrowRight: 'R',
  KeyW: 'U',
  KeyS: 'D',
  KeyA: 'L',
  KeyD: 'R',
};

function savedMoves(sessionId) {
  try {
    const saved = JSON.parse(localStorage.getItem(MOVES_KEY) || 'null');
    return saved?.session_id === sessionId ? saved.moves || '' : '';
  } catch {
    return '';
  }
}

// 恢复会把重放后的步串写回本地，先确认棋盘完整，避免用残缺数据截断存档。
function isRestorableSession(view) {
  if (
    !Number.isSafeInteger(view?.session_id) ||
    view.session_id <= 0 ||
    !Number.isInteger(view.difficulty) ||
    view.difficulty < 1 ||
    !Number.isSafeInteger(view.elapsed) ||
    view.elapsed < 0 ||
    !Array.isArray(view.pieces)
  ) {
    return false;
  }
  const specs = previewPieces(view.difficulty);
  return (
    view.pieces.length === specs.length &&
    view.pieces.every(
      (p, id) =>
        p?.id === id &&
        p.w === specs[id].w &&
        p.h === specs[id].h &&
        Number.isInteger(p.x) &&
        Number.isInteger(p.y) &&
        p.x >= 0 &&
        p.y >= 0 &&
        p.x + p.w <= WIDTH &&
        p.y + p.h <= HEIGHT,
    ) &&
    buildGrid(view.pieces)
      .flat()
      .filter((id) => id === -1).length === 2
  );
}

const Klotski = () => {
  const { t } = useTranslation();
  const { loading, unavailable, info, patch, reload } = useGameInfo('klotski');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const meta = getGameMetaMap(t).klotski;
  const levelNames = getGameLevelNames(t).klotski;
  const symbol = info?.symbol || '';
  const levels = info?.levels || [];
  const maxMoves = info?.max_moves || 2000;

  const [difficulty, setDifficulty] = useState(1);
  // 进行中或刚结束的一局：{ sessionId, difficulty, formation, par, initialPieces, since }
  const [game, setGame] = useState(null);
  const [pieces, setPieces] = useState([]);
  const [moves, setMoves] = useState('');
  const [selectedId, setSelectedId] = useState(0);
  const [dragState, setDragState] = useState(null);
  const [end, setEnd] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [storageWarning, setStorageWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [readError, setReadError] = useState('');

  const boardRef = useRef(null);
  const busyRef = useRef(false);
  const piecesRef = useRef(pieces);
  const movesRef = useRef(moves);
  const dragRef = useRef(null);
  const keyRef = useRef(null);
  const { bests, record } = useLocalBest('klotski');

  useEffect(() => {
    piecesRef.current = pieces;
  }, [pieces]);
  useEffect(() => {
    movesRef.current = moves;
  }, [moves]);

  const restore = useCallback((view) => {
    const initial = clonePieces(view.pieces);
    const replayed = replayMoves(initial, savedMoves(view.session_id));
    setGame({
      sessionId: view.session_id,
      difficulty: view.difficulty,
      formation: view.formation,
      par: view.par,
      initialPieces: initial,
      since: Date.now() - view.elapsed * 1000,
    });
    setPieces(replayed.pieces);
    setMoves(replayed.applied);
    setDifficulty(view.difficulty);
    setSelectedId(0);
    setEnd(null);
    setResult(null);
  }, []);

  const clearBoard = () => {
    setGame(null);
    setPieces([]);
    setMoves('');
    setEnd(null);
  };

  useEffect(() => {
    if (checked || readError) return;
    let alive = true;
    const failed = t('无法读取上次对局。为避免覆盖进度，请重试。');
    gameGet(STATE_URL, t)
      .then((response) => {
        if (!alive) return;
        const session = response.data?.session;
        if (
          response.error ||
          (session !== null && !isRestorableSession(session))
        ) {
          setReadError(
            response.error && !response.network
              ? `${failed} ${response.error}`
              : failed,
          );
          return;
        }
        if (session) restore(session);
        setChecked(true);
      })
      .catch(() => {
        if (alive) setReadError(failed);
      });
    return () => {
      alive = false;
    };
  }, [checked, readError, restore, t]);

  const sessionId = game?.sessionId;
  const over = !!end;
  const playing = !!game && !end;
  const moveCount = Math.floor(moves.length / 2);

  useEffect(() => {
    if (!sessionId || over) return;
    if (!writeGameStorage(MOVES_KEY, { session_id: sessionId, moves }).ok) {
      setStorageWarning(true);
    }
  }, [sessionId, over, moves]);

  const resync = async () => {
    const response = await gameGet(STATE_URL, t);
    if (response.data?.session) {
      if (response.data.session.session_id !== sessionId) {
        restore(response.data.session);
      }
    } else if (response.data) {
      clearBoard();
    }
    reload(true);
  };

  const submit = useCallback(
    async (allMoves) => {
      if (busyRef.current || !game) return;
      busyRef.current = true;
      setBusy(true);
      setError('');
      const response = await gamePost(
        '/api/game/klotski/finish',
        { session_id: game.sessionId, moves: allMoves },
        t,
      );
      busyRef.current = false;
      setBusy(false);
      if (response.error) {
        setError(response.error);
        if (!response.network && !response.limited) {
          resync();
        }
        return;
      }
      const settled = response.data;
      const at = Date.now();
      const improved = record(game.difficulty, {
        moves: Math.floor(allMoves.length / 2),
        time: Math.round((at - game.since) / 1000),
      });
      playSkillFeedback(settled, true);
      setEnd({ at, improved });
      setResult(settled);
      patch({
        balance: settled.balance,
        progress: settled.progress,
        best_score: settled.best_score,
      });
      if (!removeGameStorage(MOVES_KEY).ok) setStorageWarning(true);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game, patch, record, t],
  );

  const start = async () => {
    if (!checked || playing || busyRef.current || !turnstile.ready) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    const response = await gamePost(
      withTurnstile('/api/game/klotski/start', turnstile.take()),
      { difficulty },
      t,
    );
    busyRef.current = false;
    setBusy(false);
    if (response.error) {
      setError(response.error);
      return;
    }
    if (!removeGameStorage(MOVES_KEY).ok) setStorageWarning(true);
    restore(response.data);
  };

  const applyStep = useCallback(
    (id, dir) => {
      if (!playing || busyRef.current) return false;
      const curPieces = piecesRef.current;
      const curMoves = movesRef.current;
      if (isSolved(curPieces)) return false;
      if (curMoves.length / 2 >= maxMoves) return false;
      const next = stepPiece(curPieces, id, dir);
      if (!next) return false;

      const allMoves = `${curMoves}${id}${dir}`;
      piecesRef.current = next;
      movesRef.current = allMoves;
      setPieces(next);
      setMoves(allMoves);
      setSelectedId(id);
      playSound('woodClick', { pitch: id === 0 ? 0.86 : 1.04 });
      if (isSolved(next)) {
        spawnBurst({
          count: 34,
          colors: ['#fbbf24', '#ef4444', '#10b981', '#fef3c7'],
        });
        submit(allMoves);
      }
      return true;
    },
    [playing, maxMoves, submit],
  );

  const undoMove = useCallback(() => {
    if (!playing || busyRef.current || movesRef.current.length < 2) return;
    const curMoves = movesRef.current;
    const id = Number(curMoves.at(-2));
    const dir = curMoves.at(-1);
    const reverse = DIRS[dir]?.reverse;
    if (!reverse) return;
    const next = stepPiece(piecesRef.current, id, reverse);
    if (!next) return;
    const trimmed = curMoves.slice(0, -2);
    piecesRef.current = next;
    movesRef.current = trimmed;
    setPieces(next);
    setMoves(trimmed);
    setSelectedId(id);
    playSound('click');
  }, [playing]);

  const resetFormation = () => {
    if (!playing || busyRef.current || !moves) return;
    Modal.confirm({
      title: t('重置当前阵型'),
      content: t('将所有棋子恢复到开局位置并清空步数，计时继续。'),
      onOk: () => {
        const fresh = clonePieces(game.initialPieces);
        piecesRef.current = fresh;
        movesRef.current = '';
        setPieces(fresh);
        setMoves('');
        setSelectedId(0);
        playSound('click');
      },
    });
  };

  const confirmRestart = () => {
    if (!moves) {
      clearBoard();
      return;
    }
    Modal.confirm({
      title: t('重新选择阵型'),
      content: t('这一局不会结算，开始新的一局后就作废了。'),
      onOk: () => {
        clearBoard();
        setError('');
      },
    });
  };

  // 指针拖拽与点按滑动：拖过半格即实时滑入空位，松手若未拖动则智能单向滑动或选中。
  const onPiecePointerDown = (event, piece) => {
    if (!playing || busyRef.current || event.isPrimary === false) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSelectedId(piece.id);
    dragRef.current = {
      id: piece.id,
      pointerId: event.pointerId,
      originX: event.clientX,
      originY: event.clientY,
      cellW: rect.width / WIDTH,
      cellH: rect.height / HEIGHT,
      movedSteps: 0,
    };
    setDragState({ id: piece.id, dx: 0, dy: 0 });
  };

  const onPiecePointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    let dx = event.clientX - drag.originX;
    let dy = event.clientY - drag.originY;
    const thresholdX = drag.cellW * DRAG_THRESHOLD;
    const thresholdY = drag.cellH * DRAG_THRESHOLD;

    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx > thresholdX && applyStep(drag.id, 'R')) {
        drag.originX += drag.cellW;
        drag.movedSteps++;
        dx = event.clientX - drag.originX;
      } else if (dx < -thresholdX && applyStep(drag.id, 'L')) {
        drag.originX -= drag.cellW;
        drag.movedSteps++;
        dx = event.clientX - drag.originX;
      }
    } else {
      if (dy > thresholdY && applyStep(drag.id, 'D')) {
        drag.originY += drag.cellH;
        drag.movedSteps++;
        dy = event.clientY - drag.originY;
      } else if (dy < -thresholdY && applyStep(drag.id, 'U')) {
        drag.originY -= drag.cellH;
        drag.movedSteps++;
        dy = event.clientY - drag.originY;
      }
    }

    const dirs = legalDirs(piecesRef.current, drag.id);
    const clampedX = Math.max(
      dirs.includes('L') ? -drag.cellW * 0.48 : 0,
      Math.min(dirs.includes('R') ? drag.cellW * 0.48 : 0, dx),
    );
    const clampedY = Math.max(
      dirs.includes('U') ? -drag.cellH * 0.48 : 0,
      Math.min(dirs.includes('D') ? drag.cellH * 0.48 : 0, dy),
    );
    setDragState({ id: drag.id, dx: clampedX, dy: clampedY });
  };

  const onPiecePointerUp = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const movedSteps = drag.movedSteps;
    const id = drag.id;
    dragRef.current = null;
    setDragState(null);

    // 轻点(未发生拖拽移动)时：如果该棋子只有一个合法滑动方向，直接滑过去！
    if (movedSteps === 0) {
      const dirs = legalDirs(piecesRef.current, id);
      if (dirs.length === 1) {
        applyStep(id, dirs[0]);
      }
    }
  };

  // 键盘控制：WASD / 方向键移动当前选中棋子，Z / Backspace 撤销(按 event.code 兼容中文输入法)。
  const onKey = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (shouldIgnoreGameKey(event)) return;
    if (event.code === 'KeyZ' || event.code === 'Backspace') {
      event.preventDefault();
      undoMove();
      return;
    }
    const dir = CODE_TO_DIR[event.code];
    if (!dir) return;
    event.preventDefault();
    applyStep(selectedId, dir);
  };
  useEffect(() => {
    keyRef.current = onKey;
  });
  useEffect(() => {
    if (!playing) return undefined;
    const onKeyDown = (event) => keyRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playing]);

  const selectedLevel = levels.find((item) => item.difficulty === difficulty);
  const shownPieces = game ? pieces : previewPieces(difficulty);
  const currentPar = game?.par || selectedLevel?.par || 90;
  const solvedNow = playing && isSolved(pieces);
  const leftText = rewardsLeftText(info?.rule, info?.progress, t);

  const outcome = end && {
    kind: 'win',
    text: t('曹操脱困！共 {{moves}} 步，用时 {{time}}', {
      moves: moveCount,
      time: formatClock((end.at - game.since) / 1000),
    }),
    note: localBestNote(end.improved, t),
  };
  let reward = null;
  if (end && result) {
    reward = skillResultMessage(result, t, symbol, { byLevel: true });
  }

  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      levelNames={levelNames}
      extra={
        <SideBox label={t('操作说明')}>
          <RuleList
            items={[
              t('直接拖拽棋子滑入空位，或轻点只有一个可走方向的棋子自动滑动'),
              t('点击选中棋子后可用方向键或 WASD 移动，按 Z 撤销一步'),
              t('让 2×2 的「曹操」滑到底部正中出口即通关'),
            ]}
          />
        </SideBox>
      }
      after={
        <LocalBestBox
          bests={bests}
          levels={levels.map((level) => ({
            key: level.difficulty,
            name: levelNames[level.difficulty - 1],
          }))}
        />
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
      className='klotski-page'
    >
      <div className='games-stage'>
        <div className='game-hud'>
          <span>
            {t('步数')}
            <strong>{moveCount}</strong>
          </span>
          <span
            className={
              end && moveCount <= currentPar
                ? 'klotski-par-badge is-par'
                : 'klotski-par-badge'
            }
          >
            <Award size={13} />
            {t('参考最优 {{par}} 步', { par: currentPar })}
          </span>
          <span>
            {t('用时')}
            <strong>
              {game ? (
                <GameClock since={game.since} stoppedAt={end?.at} />
              ) : (
                formatClock(0)
              )}
            </strong>
          </span>
        </div>

        <div className='klotski-frame'>
          <div
            ref={boardRef}
            className={
              playing ? 'klotski-board is-playing' : 'klotski-board is-idle'
            }
          >
            <div className='klotski-grid-bg'>
              {Array.from({ length: WIDTH * HEIGHT }, (_, idx) => {
                const x = idx % WIDTH;
                const y = Math.floor(idx / WIDTH);
                const isExit = y === HEIGHT - 1 && (x === 1 || x === 2);
                return (
                  <div
                    key={idx}
                    className={
                      isExit ? 'klotski-grid-cell is-exit' : 'klotski-grid-cell'
                    }
                  />
                );
              })}
            </div>

            {shownPieces.map((piece) => {
              const dragging = dragState?.id === piece.id;
              const selected = playing && selectedId === piece.id;
              const dragOffset = dragging
                ? ` translate(${dragState.dx}px, ${dragState.dy}px)`
                : '';
              const baseTransform = `translate(${(piece.x / piece.w) * 100}%, ${(piece.y / piece.h) * 100}%)`;
              const cls = [
                'klotski-piece',
                `is-${piece.role}`,
                selected ? 'is-selected' : '',
                dragging ? 'is-dragging' : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <button
                  key={piece.id}
                  type='button'
                  tabIndex={playing ? 0 : -1}
                  className={cls}
                  style={{
                    width: `${(piece.w / WIDTH) * 100}%`,
                    height: `${(piece.h / HEIGHT) * 100}%`,
                    transform: `${baseTransform}${dragOffset}`,
                  }}
                  onPointerDown={(event) => onPiecePointerDown(event, piece)}
                  onPointerMove={onPiecePointerMove}
                  onPointerUp={onPiecePointerUp}
                  onPointerCancel={onPiecePointerUp}
                >
                  <span className='klotski-piece-face has-art'>
                    {FLAGSHIP_ART.klotski[piece.role] && (
                      <img
                        src={FLAGSHIP_ART.klotski[piece.role]}
                        alt=''
                        aria-hidden='true'
                        className='klotski-piece-art'
                        draggable={false}
                      />
                    )}
                    <span className='klotski-piece-label'>{piece.name}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className='klotski-exit-gate'>{t('华容道出口')}</div>
        </div>

        {!checked && !readError && (
          <StageMessage>{t('加载中...')}</StageMessage>
        )}
        {readError && (
          <>
            <StageMessage kind='error'>{readError}</StageMessage>
            <button
              type='button'
              className='game-chip'
              onClick={() => setReadError('')}
            >
              {t('重试')}
            </button>
          </>
        )}
        {!game && checked && (
          <div className='games-stage-counter klotski-preview'>
            {t('选择经典名阵，点击开始游戏即可挑战')}
          </div>
        )}
        {outcome && (
          <StageMessage kind={outcome.kind} note={outcome.note}>
            {outcome.text}
          </StageMessage>
        )}
        {reward && (
          <StageMessage kind={reward.kind} note={reward.note}>
            {reward.text}
          </StageMessage>
        )}
        {playing && maxMoves > 0 && moveCount >= maxMoves && (
          <StageMessage kind='error'>
            {t('已达到 {{max}} 步上限，请撤销或重置阵型', {
              max: maxMoves,
            })}
          </StageMessage>
        )}
        {error && <StageMessage kind='error'>{error}</StageMessage>}
        {storageWarning && (
          <StageMessage>
            {t(
              '浏览器无法保存游戏进度，请在本页完成结算，刷新或离开可能丢失进度',
            )}
          </StageMessage>
        )}

        {playing && (
          <div className='game-controls'>
            <button
              type='button'
              className='game-chip'
              disabled={busy || moveCount === 0 || solvedNow}
              onClick={undoMove}
            >
              <Undo2 size={14} className='klotski-chip-icon' />
              {t('撤销')}
            </button>
            <button
              type='button'
              className='game-chip'
              disabled={busy || moveCount === 0 || solvedNow}
              onClick={resetFormation}
            >
              <RotateCcw size={14} className='klotski-chip-icon' />
              {t('重置')}
            </button>
            {solvedNow && (
              <button
                type='button'
                className='game-chip'
                disabled={busy}
                onClick={() => submit(moves)}
              >
                <Send size={14} className='klotski-chip-icon' />
                {busy ? t('正在结算…') : t('交卷')}
              </button>
            )}
            <button
              type='button'
              className='game-chip'
              disabled={busy}
              onClick={confirmRestart}
            >
              {t('切换阵型')}
            </button>
          </div>
        )}

        {!playing && checked && (
          <div className='game-controls klotski-start'>
            <p className='klotski-summary'>
              {skillRuleSummary(info, t, symbol, meta.scoreName, levelNames)}
            </p>
            <div className='game-chips'>
              {levels.map((level) => {
                const coins = levelReward(info?.rule?.tiers, level.difficulty);
                return (
                  <button
                    key={level.difficulty}
                    type='button'
                    className={
                      level.difficulty === difficulty
                        ? 'game-chip is-active'
                        : 'game-chip'
                    }
                    onClick={() => setDifficulty(level.difficulty)}
                  >
                    {levelNames[level.difficulty - 1]}
                    <span className='klotski-chip-meta'>
                      {t('{{par}}步', { par: level.par })}
                    </span>
                    <span className='klotski-chip-reward'>
                      {coins > 0 ? `+${coins} ${symbol}` : t('不发奖')}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type='button'
              className='games-play-button is-free'
              disabled={busy || !turnstile.ready}
              onClick={start}
            >
              <Play size={16} className='klotski-play-icon' />
              {busy ? t('正在开局…') : end ? t('再来一局') : t('开始游戏')}
            </button>
            <PlayTurnstile turnstile={turnstile} />
            <div className='games-stage-counter'>{leftText}</div>
          </div>
        )}
      </div>
    </GameLayout>
  );
};

export default Klotski;
