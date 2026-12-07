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
import { Bomb, Flag, Play, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames, getGameMetaMap } from '../../../constants';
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
import './minesweeper.css';

// 连锁展开时每往外一圈晚这么久翻开，最多晚 REVEAL_MAX_DELAY_MS，大片空地也很快铺完。
const REVEAL_RING_MS = 35;
const REVEAL_MAX_DELAY_MS = 420;

const STATE_URL = '/api/game/minesweeper/state';
// 旗子只是玩家自己的记号，服务端不存：按对局存在浏览器里，刷新页面后接着用。
const FLAGS_KEY = 'game-minesweeper-flags';
const HIDDEN = -1;
const LONG_PRESS_MS = 450;
// 长按插旗之后紧跟着的点击与系统菜单不再算数。
const PRESS_GUARD_MS = 600;

// 一格周围在雷区之内的格子。
function neighbors(index, width, height) {
  const x = index % width;
  const y = Math.floor(index / width);
  const around = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx;
      const ny = y + dy;
      if ((dx || dy) && nx >= 0 && nx < width && ny >= 0 && ny < height) {
        around.push(ny * width + nx);
      }
    }
  }
  return around;
}

// 浏览器里存的旗子，只认同一局的。
function savedFlags(sessionId) {
  try {
    const saved = JSON.parse(localStorage.getItem(FLAGS_KEY) || 'null');
    return saved?.session_id === sessionId && Array.isArray(saved.flags)
      ? saved.flags
      : [];
  } catch {
    return [];
  }
}

const Minesweeper = () => {
  const { t } = useTranslation();
  const { loading, unavailable, info, patch, reload } =
    useGameInfo('minesweeper');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const meta = getGameMetaMap(t).minesweeper;
  const levelNames = getGameLevelNames(t).minesweeper;
  const symbol = info?.symbol || '';
  const levels = info?.levels || [];

  const [difficulty, setDifficulty] = useState(1);
  // 进行中或刚结束的一局：{ sessionId, difficulty, width, height, mines, since }。
  const [game, setGame] = useState(null);
  // 每格周围的雷数，没翻开为 HIDDEN。
  const [cells, setCells] = useState([]);
  // 最近一次翻开的格子各自的展开延迟(毫秒)：连锁展开按离点击处的距离一圈一圈铺开。
  const revealDelayRef = useRef(new Map());
  const [flags, setFlags] = useState(() => new Set());
  // 一局结束：{ status, mines(雷所在的格子), exploded(踩到的那一格), at(结束时刻) }。
  const [end, setEnd] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [storageWarning, setStorageWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [flagMode, setFlagMode] = useState(false);
  const busyRef = useRef(false);
  // 最新的局面版本：收到回应之后、页面重绘之前的点击也要带上它。
  const versionRef = useRef(0);
  const pressRef = useRef(null);
  const guardUntilRef = useRef(0);
  const { bests, record } = useLocalBest('minesweeper');

  const restore = useCallback((view) => {
    const next = new Array(view.width * view.height).fill(HIDDEN);
    for (const [x, y, count] of view.revealed) next[y * view.width + x] = count;
    versionRef.current = view.version;
    setGame({
      sessionId: view.session_id,
      difficulty: view.difficulty,
      width: view.width,
      height: view.height,
      mines: view.mines,
      since: Date.now() - view.elapsed * 1000,
    });
    setCells(next);
    setFlags(
      new Set(
        savedFlags(view.session_id).filter((index) => next[index] === HIDDEN),
      ),
    );
    setDifficulty(view.difficulty);
    setEnd(null);
    setResult(null);
  }, []);

  const clearBoard = () => {
    setGame(null);
    setCells([]);
    setFlags(new Set());
    setEnd(null);
  };

  // 刷新页面后接着玩进行中的一局。
  useEffect(() => {
    let alive = true;
    gameGet(STATE_URL, t).then((response) => {
      if (!alive) return;
      if (response.data?.session) restore(response.data.session);
      setChecked(true);
    });
    return () => {
      alive = false;
    };
  }, [restore, t]);

  const sessionId = game?.sessionId;
  const over = !!end;
  useEffect(() => {
    if (!sessionId || over) return;
    if (
      !writeGameStorage(FLAGS_KEY, { session_id: sessionId, flags: [...flags] })
        .ok
    )
      setStorageWarning(true);
  }, [sessionId, over, flags]);

  useEffect(
    () => () => {
      if (pressRef.current) clearTimeout(pressRef.current.timer);
    },
    [],
  );

  const settle = (settled, finished) => {
    const at = Date.now();
    const won = finished.status === 'won';
    // 赢下的一局记进本机最佳用时；踩雷时一声爆炸。
    const improved =
      won && game
        ? record(game.difficulty, {
            time: Math.round((at - game.since) / 1000),
          })
        : null;
    if (won) playSkillFeedback(settled, true);
    else playSound('bomb');
    setEnd({ ...finished, at, improved });
    setResult(settled);
    patch({
      balance: settled.balance,
      progress: settled.progress,
      best_score: settled.best_score,
    });
    if (!removeGameStorage(FLAGS_KEY).ok) setStorageWarning(true);
  };

  // 局面和服务端对不上时(版本冲突、网络中断、这局已被新开的一局作废)重新读取进行中的一局。
  const resync = async () => {
    const response = await gameGet(STATE_URL, t);
    if (response.data?.session) {
      restore(response.data.session);
    } else if (response.data) {
      clearBoard();
    }
    reload(true);
  };

  const start = async () => {
    if (busyRef.current || !turnstile.ready) return;
    busyRef.current = true;
    setBusy(true);
    setError('');
    const response = await gamePost(
      withTurnstile('/api/game/minesweeper/start', turnstile.take()),
      { difficulty },
      t,
    );
    busyRef.current = false;
    setBusy(false);
    if (response.error) {
      setError(response.error);
      return;
    }
    if (!removeGameStorage(FLAGS_KEY).ok) setStorageWarning(true);
    restore(response.data);
    setFlagMode(false);
    playSound('start');
  };

  const reveal = async (targets) => {
    if (busyRef.current || !game || end) return;
    busyRef.current = true;
    if (pressRef.current) clearTimeout(pressRef.current.timer);
    pressRef.current = null;
    setBusy(true);
    setError('');
    const { width } = game;
    try {
      const response = await gamePost(
        '/api/game/minesweeper/reveal',
        {
          session_id: game.sessionId,
          version: versionRef.current,
          cells: targets.map((index) => [
            index % width,
            Math.floor(index / width),
          ]),
        },
        t,
      );
      if (response.error) {
        setError(response.error);
        await resync();
        return;
      }
      const data = response.data;
      // 这局已经结算过(例如在别的标签页里玩完了)：服务端直接回应第一次的结算结果。
      if (data.status === undefined) {
        settle(data, { status: data.detail?.won ? 'won' : 'lost' });
        return;
      }
      versionRef.current = data.version;
      const opened = data.revealed.map(([x, y]) => y * width + x);
      if (data.status === 'playing' && opened.length > 0) {
        playSound(opened.length > 1 ? 'flip' : 'reveal');
      }
      const [originX, originY] = data.revealed.length
        ? [targets[0] % width, Math.floor(targets[0] / width)]
        : [0, 0];
      revealDelayRef.current = new Map(
        data.revealed.map(([x, y]) => [
          y * width + x,
          Math.min(
            Math.max(Math.abs(x - originX), Math.abs(y - originY)) *
              REVEAL_RING_MS,
            REVEAL_MAX_DELAY_MS,
          ),
        ]),
      );
      setCells((previous) => {
        const next = previous.slice();
        data.revealed.forEach(([x, y, count]) => {
          next[y * width + x] = count;
        });
        return next;
      });
      // 连锁展开会翻开插错旗的空格，旗子跟着拿掉。
      setFlags((previous) => {
        if (!opened.some((index) => previous.has(index))) return previous;
        const next = new Set(previous);
        opened.forEach((index) => next.delete(index));
        return next;
      });
      if (data.status === 'playing') return;
      settle(data.result, {
        status: data.status,
        mines: new Set(data.mine_cells.map(([x, y]) => y * width + x)),
        exploded: data.exploded
          ? data.exploded[1] * width + data.exploded[0]
          : null,
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const toggleFlag = (index) => {
    playSound('click');
    setFlags((previous) => {
      const next = new Set(previous);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  };

  const playing = !!game && !end;

  useEffect(() => {
    if (!playing) return undefined;
    const onKeyDown = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (
        event.target.closest?.(
          'input, textarea, select, [contenteditable], .semi-modal',
        )
      ) {
        return;
      }
      if (event.code === 'KeyF' || event.code === 'Space') {
        event.preventDefault();
        playSound('click');
        setFlagMode((previous) => !previous);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playing]);

  const cellAt = (event) => {
    const cell = event.target.closest('[data-index]');
    return cell ? Number(cell.dataset.index) : null;
  };

  const chordReveal = (index) => {
    const count = cells[index];
    if (!(count > 0)) return;
    const around = neighbors(index, game.width, game.height);
    const flagged = around.filter((near) => flags.has(near)).length;
    const targets = around.filter(
      (near) => cells[near] === HIDDEN && !flags.has(near),
    );
    if (flagged === count && targets.length > 0) {
      reveal(targets);
    }
  };

  const onBoardClick = (event) => {
    const index = cellAt(event);
    if (index === null || !playing || Date.now() < guardUntilRef.current) {
      return;
    }
    if (cells[index] === HIDDEN) {
      if (flagMode) {
        toggleFlag(index);
      } else if (!flags.has(index)) {
        reveal([index]);
      }
      return;
    }
    // 点一个数字：周围插的旗正好等于它时，一次翻开周围其余的格子。
    chordReveal(index);
  };

  const onBoardAuxClick = (event) => {
    if (event.button !== 1 || !playing) return;
    const index = cellAt(event);
    if (index !== null && cells[index] > 0) {
      event.preventDefault();
      chordReveal(index);
    }
  };

  const onBoardContextMenu = (event) => {
    event.preventDefault();
    // 手机长按也会弹出系统菜单，那一下已经由长按插过旗了。
    if (pressRef.current || Date.now() < guardUntilRef.current) return;
    const index = cellAt(event);
    if (index !== null && playing && cells[index] === HIDDEN) {
      toggleFlag(index);
    }
  };

  const onBoardPointerDown = (event) => {
    if (
      event.pointerType !== 'touch' ||
      event.isPrimary === false ||
      !playing ||
      busyRef.current
    )
      return;
    const index = cellAt(event);
    if (index === null || cells[index] !== HIDDEN) return;
    if (pressRef.current) clearTimeout(pressRef.current.timer);
    const press = {
      index,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    press.timer = setTimeout(() => {
      guardUntilRef.current = Date.now() + PRESS_GUARD_MS;
      pressRef.current = null;
      toggleFlag(index);
    }, LONG_PRESS_MS);
    pressRef.current = press;
  };

  const onBoardPointerMove = (event) => {
    if (!pressRef.current || event.pointerId !== pressRef.current.pointerId) {
      return;
    }
    const dx = event.clientX - pressRef.current.x;
    const dy = event.clientY - pressRef.current.y;
    if (dx * dx + dy * dy > 100) {
      clearTimeout(pressRef.current.timer);
      pressRef.current = null;
    }
  };

  const cancelPress = (event) => {
    if (!pressRef.current) return;
    if (event && event.pointerId !== pressRef.current.pointerId) return;
    clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  };

  const confirmRestart = () => {
    if (!cells.some((count) => count !== HIDDEN)) {
      clearBoard();
      return;
    }
    Modal.confirm({
      title: t('重新选择难度'),
      content: t('这一局不会结算，开始新的一局后就作废了。'),
      onOk: () => {
        clearBoard();
        setError('');
      },
    });
  };

  const selected = levels.find((level) => level.difficulty === difficulty);
  const width = game?.width || selected?.width || 9;
  const height = game?.height || selected?.height || 9;
  const boardLevel = game?.difficulty || difficulty;
  const shownCells = game ? cells : new Array(width * height).fill(HIDDEN);

  const cellView = (index) => {
    const count = shownCells[index];
    const flagged = flags.has(index);
    if (end?.mines?.has(index)) {
      if (index === end.exploded) {
        return { className: 'is-exploded', icon: <Bomb /> };
      }
      if (end.status === 'won' || flagged) {
        return { className: 'is-flag', icon: <Flag /> };
      }
      return { className: 'is-mine', icon: <Bomb /> };
    }
    if (count !== HIDDEN) {
      let chordable = false;
      if (playing && count > 0) {
        const around = neighbors(index, width, height);
        let flaggedAround = 0;
        let hiddenUnflagged = false;
        for (const near of around) {
          if (flags.has(near)) flaggedAround += 1;
          else if (shownCells[near] === HIDDEN) hiddenUnflagged = true;
        }
        chordable = flaggedAround === count && hiddenUnflagged;
      }
      return {
        className: `is-open is-n${count}${chordable ? ' is-chordable' : ''}`,
        icon: count > 0 ? count : null,
      };
    }
    if (flagged) {
      // 输了之后公开了雷的位置，插在空格上的旗就是插错了。
      const wrong = end?.mines && end.status === 'lost';
      return {
        className: wrong ? 'is-flag is-wrong' : 'is-flag',
        icon: <Flag />,
      };
    }
    return { className: '', icon: null };
  };

  // 赢了之后所有的雷都算插上了旗。
  const minesLeft =
    end?.status === 'won'
      ? 0
      : (game?.mines ?? selected?.mines ?? 0) - flags.size;
  const leftText = rewardsLeftText(info?.rule, info?.progress, t);

  let outcome = null;
  if (end?.status === 'won') {
    outcome = {
      kind: 'win',
      text: t('扫雷成功，用时 {{time}}', {
        time: formatClock((end.at - game.since) / 1000),
      }),
      note: localBestNote(end.improved, t),
    };
  } else if (end) {
    outcome = { kind: 'loss', text: t('踩到雷了，这局结束') };
  }
  let reward = null;
  if (end?.status === 'won' && result) {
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
              t('点击翻开格子，第一下一定不会踩雷'),
              t('右键或长按插旗；手机上也可以打开插旗模式再点'),
              t('点一个周围旗子已经插够的数字，一次翻开它周围其余的格子'),
              t('翻开所有不是雷的格子就赢了，踩到雷这局结束'),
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
          columns={['time']}
        />
      }
    />
  );

  const boardClass = [
    'minesweeper-board',
    `is-level-${boardLevel}`,
    playing ? 'is-playing' : '',
    playing && flagMode ? 'is-flag-mode' : '',
  ].join(' ');

  return (
    <GameLayout
      title={meta.name}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={symbol}
      side={side}
      className='minesweeper-page'
    >
      <div className='games-stage'>
        <div className='game-hud'>
          <span>
            {t('剩余雷数')}
            <strong className={minesLeft < 0 ? 'minesweeper-overflagged' : ''}>
              {minesLeft}
            </strong>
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

        <div className='minesweeper-scroll'>
          <div
            className={boardClass}
            style={{
              gridTemplateColumns: `repeat(${width}, var(--minesweeper-cell))`,
            }}
            onClick={onBoardClick}
            onAuxClick={onBoardAuxClick}
            onContextMenu={onBoardContextMenu}
            onPointerDown={onBoardPointerDown}
            onPointerMove={onBoardPointerMove}
            onPointerUp={cancelPress}
            onPointerLeave={cancelPress}
            onPointerCancel={cancelPress}
          >
            {shownCells.map((count, index) => {
              const view = cellView(index);
              return (
                <button
                  key={index}
                  type='button'
                  tabIndex={playing ? 0 : -1}
                  data-index={index}
                  aria-label={t('第 {{row}} 行第 {{col}} 列，{{state}}', {
                    row: Math.floor(index / width) + 1,
                    col: (index % width) + 1,
                    state: end?.mines?.has(index)
                      ? t('地雷')
                      : flags.has(index)
                        ? t('已插旗')
                        : count === HIDDEN
                          ? t('未翻开')
                          : t('周围 {{count}} 颗雷', { count }),
                  })}
                  className={`minesweeper-cell ${view.className}`}
                  style={
                    revealDelayRef.current.has(index)
                      ? {
                          '--reveal-delay': `${revealDelayRef.current.get(index)}ms`,
                        }
                      : undefined
                  }
                >
                  {view.icon}
                </button>
              );
            })}
          </div>
        </div>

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
              className={flagMode ? 'game-chip is-active' : 'game-chip'}
              aria-pressed={flagMode}
              onClick={() => setFlagMode((previous) => !previous)}
            >
              <Flag size={14} className='minesweeper-chip-icon' />
              {t('插旗模式')}
            </button>
            <button
              type='button'
              className='game-chip'
              disabled={busy}
              onClick={confirmRestart}
            >
              <RotateCcw size={14} className='minesweeper-chip-icon' />
              {t('重新选择难度')}
            </button>
          </div>
        )}

        {!playing && checked && (
          <div className='game-controls minesweeper-start'>
            <p className='minesweeper-summary'>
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
                    <span className='minesweeper-chip-note'>
                      {t('{{width}}×{{height}} · {{mines}} 雷', {
                        width: level.width,
                        height: level.height,
                        mines: level.mines,
                      })}
                    </span>
                    <span className='minesweeper-chip-reward'>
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
              <Play size={16} className='minesweeper-play-icon' />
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

export default Minesweeper;
