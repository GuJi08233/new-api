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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Modal } from '@douyinfe/semi-ui';
import { Check, Crown, Flag, Flame, Layers, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameMetaMap } from '../../../constants/game.constants';
import GameLayout from '../common/GameLayout';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { usePendingReplay } from '../common/usePendingReplay';
import PendingReplay from '../common/PendingReplay';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import { formatNumber, gamePost, withTurnstile } from '../common/api';
import {
  ReplayRunControls,
  SkillSide,
  playSkillFeedback,
  skillResultMessage,
  skillRuleSummary,
} from '../common/skill';
import { Floaters, celebrate, useFloaters } from '../common/effects';
import { playSound } from '../common/sound';
import { useGameInfo } from '../common/useGameInfo';
import { usePlayTurnstile } from '../common/usePlayTurnstile';
import {
  firstFit,
  newGame,
  place,
  preview,
  SHAPES,
  SIZE,
  MAX_MOVES,
  MAX_MOVES_PER_SECOND,
  MAX_MULTIPLIER,
  ALL_CLEAR_BONUS,
} from './engine';
import './blockblast.css';

// A static example before play. The opening hand always comes from /start.
const EXAMPLE = {
  ...newGame(0),
  hand: [15, 4, 10],
  board: [
    '00070000',
    '0aa70007',
    'faa70007',
    'f0070007',
    'ff000dd7',
    '000500d0',
    'ii0500aa',
    '0ii500aa',
  ]
    .join('')
    .split('')
    .map((v) => parseInt(v, 20)),
};
const EXAMPLE_GHOST = preview(EXAMPLE, 1, 4, 2);
const ARROWS = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};
const clamp = (n, max) => Math.min(Math.max(n, 0), max);

function Piece({ id }) {
  const { width, height, cells } = SHAPES[id];
  return (
    <span
      className='bb-piece'
      data-piece={id}
      data-tall={height > 3}
      aria-hidden='true'
      style={{ '--cols': width, '--rows': height }}
    >
      {cells.map((cell) => (
        <i
          key={cell}
          className='bb-gem'
          style={{
            gridRow: Math.floor(cell / SIZE) + 1,
            gridColumn: (cell % SIZE) + 1,
          }}
        />
      ))}
    </span>
  );
}

// Only the old and new footprints and affected lines change during hover.
const Cell = React.memo(function Cell({
  index,
  id,
  projected,
  clears,
  invalid,
  fresh,
  flash,
}) {
  return (
    <span
      data-cell={index}
      aria-hidden='true'
      className={`bb-cell${clears ? ' is-line' : ''}${invalid ? ' is-invalid' : ''}`}
    >
      {id || projected ? (
        <i
          data-piece={id || projected}
          className={`bb-gem${projected ? ' is-ghost' : ''}${fresh ? ' is-new' : ''}`}
        />
      ) : null}
      {flash ? <i key={flash} className='bb-flash' /> : null}
    </span>
  );
});

// During a drag the pointer tracks the centre. A click or key instead targets
// the top-left corner of the bounding box, including its empty cells.
function dragTarget(event, drag) {
  const { left, top, width, height } = drag.rect;
  const x = (event.clientX - left) / width;
  const y = (event.clientY - top) / height;
  if (x < 0 || y < 0 || x >= 1 || y >= 1) return -1;
  const shape = SHAPES[drag.id];
  return (
    clamp(Math.round(y * SIZE - shape.height / 2), SIZE - shape.height) * SIZE +
    clamp(Math.round(x * SIZE - shape.width / 2), SIZE - shape.width)
  );
}

// Keep pointer updates local to the board. Movement within one square only
// changes the drag transform, never the score panel or session state.
function Playfield({ game, playing, onPlace, children }) {
  const { t } = useTranslation();
  const grid = useRef(null);
  const drag = useRef(null);
  const flying = useRef(null);
  const [selected, setSelected] = useState(0);
  const [hover, setHover] = useState(-1);
  const [cursor, setCursor] = useState(-1);
  const spots = useMemo(
    () => game.hand.map((id) => firstFit(game.board, id)),
    [game],
  );
  const slot = hover >= 0 ? hover : selected;
  const target = hover >= 0 ? spots[hover] : cursor;
  const row = Math.floor(target / SIZE);
  const col = target % SIZE;
  const ghost =
    game === EXAMPLE
      ? EXAMPLE_GHOST
      : playing && target >= 0
        ? preview(game, slot, row, col)
        : null;
  const last = game.last;
  const [floaters, float] = useFloaters();

  useEffect(() => {
    if (playing) grid.current?.focus();
  }, [playing]);

  function choose(index) {
    if (!playing || spots[index] < 0) return;
    setHover(-1);
    setSelected(index);
    setCursor(spots[index]);
    grid.current?.focus({ preventScroll: true });
  }

  function drop(index, cell) {
    if (!playing || cell < 0) return;
    setCursor(cell);
    const next = onPlace(index, Math.floor(cell / SIZE), cell % SIZE);
    if (!next) return;
    const { combo, allClear } = next.last;
    // The all-clear bonus has its own floater.
    const points = next.last.points - (allClear ? ALL_CLEAR_BONUS : 0);
    playSound(allClear ? 'levelUp' : combo ? 'clear' : 'place', {
      pitch: 1 + Math.min(combo, MAX_MULTIPLIER) / 10,
    });
    const gain =
      combo > 1
        ? t('games.blockblast.bonus', {
            multiplier: Math.min(combo, MAX_MULTIPLIER),
            points,
          })
        : '+' + points;
    float(gain, { kind: combo ? 'gold' : 'gain', y: combo ? 40 : 18 });
    if (allClear) {
      float(t('games.blockblast.allClear'), { kind: 'gold', y: 60 });
      celebrate();
    }
    setHover(-1);
    setSelected(next.hand.findIndex((id) => firstFit(next.board, id) >= 0));
    setCursor(-1);
  }

  function keyDown(event) {
    if (
      !playing ||
      drag.current ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      shouldIgnoreGameKey(event)
    )
      return;
    const dir = ARROWS[event.key];
    const activate = event.key === 'Enter' || event.key === ' ';
    const digit = /^[123]$/.test(event.key);
    if (!dir && !activate && !digit) return;
    event.preventDefault();
    setHover(-1);
    if (digit) {
      choose(Number(event.key) - 1);
    } else if (dir) {
      const start = cursor < 0 ? spots[selected] : cursor;
      const shape = SHAPES[game.hand[selected]];
      setCursor(
        clamp(Math.floor(start / SIZE) + dir[0], SIZE - shape.height) * SIZE +
          clamp((start % SIZE) + dir[1], SIZE - shape.width),
      );
    } else if (!event.repeat) {
      if (cursor < 0) choose(selected);
      else drop(selected, cursor);
    }
  }

  function startDrag(event, index) {
    if (
      !playing ||
      drag.current ||
      event.button !== 0 ||
      event.isPrimary === false
    )
      return;
    event.preventDefault();
    choose(index);
    const rect = grid.current.getBoundingClientRect();
    drag.current = {
      pointer: event.pointerId,
      index,
      id: game.hand[index],
      rect,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event) {
    const active = drag.current;
    if (!active || event.pointerId !== active.pointer) return;
    const cell = dragTarget(event, active);
    setCursor(cell);
    // The floating piece gives way to the grid preview on entering the board.
    const node = flying.current;
    node.hidden = cell >= 0;
    if (cell < 0) {
      node.style.transform = `translate3d(${event.clientX - active.rect.left}px,${event.clientY - active.rect.top}px,0) translate(-50%,-50%)`;
    }
  }

  function endDrag(event, commit) {
    const active = drag.current;
    if (!active || event.pointerId !== active.pointer) return;
    drag.current = null;
    flying.current.hidden = true;
    const cell = dragTarget(event, active);
    if (commit && cell >= 0) drop(active.index, cell);
    else setCursor(spots[active.index]);
  }

  return (
    <div className='bb-field' onKeyDown={keyDown}>
      <div className='bb-frame'>
        <div
          ref={grid}
          className='bb-grid'
          tabIndex={playing ? 0 : -1}
          role='group'
          aria-label={t('games.blockblast.board')}
          onPointerLeave={() => {
            if (!drag.current) setCursor(-1);
          }}
          onPointerOver={(event) => {
            const cell = event.target.dataset.cell;
            if (playing && !drag.current && cell !== undefined)
              setCursor(Number(cell));
          }}
          onClick={(event) => {
            const cell = event.target.dataset.cell;
            if (cell !== undefined && !drag.current)
              drop(selected, Number(cell));
          }}
        >
          {game.board.map((id, i) => (
            <Cell
              key={i}
              index={i}
              id={id}
              projected={ghost?.cells.includes(i) ? ghost.id : 0}
              clears={!!ghost?.cleared.has(i)}
              invalid={playing && target === i && !ghost}
              fresh={!!id && last?.cells.includes(i)}
              flash={last?.cleared.has(i) ? game.moves : 0}
            />
          ))}
          <div className='bb-flying' ref={flying} hidden>
            {playing && game.hand[selected] ? (
              <Piece id={game.hand[selected]} />
            ) : null}
          </div>
        </div>
        <Floaters items={floaters} />
        {children}
      </div>
      <div className='bb-tray'>
        {game.hand.map((id, index) => (
          <button
            type='button'
            key={index}
            disabled={!playing || spots[index] < 0}
            aria-pressed={playing && selected === index}
            aria-label={t('games.blockblast.piece', {
              n: index + 1,
              cells: SHAPES[id].cells.length,
            })}
            onPointerEnter={(event) => {
              if (
                playing &&
                !drag.current &&
                event.pointerType === 'mouse' &&
                spots[index] >= 0
              )
                setHover(index);
            }}
            onPointerLeave={() => setHover(-1)}
            onPointerDown={(event) => startDrag(event, index)}
            onPointerMove={moveDrag}
            onPointerUp={(event) => endDrag(event, true)}
            onPointerCancel={(event) => endDrag(event, false)}
            onLostPointerCapture={(event) => endDrag(event, false)}
            onClick={(event) => {
              if (!event.detail) choose(index);
            }}
          >
            <small>{index + 1}</small>
            {id ? <Piece id={id} /> : <Check size={18} aria-hidden />}
          </button>
        ))}
      </div>
      {playing && target >= 0 && (
        <span className='bb-reader' aria-live='polite'>
          {t('games.blockblast.position', { row: row + 1, col: col + 1 })}
          {ghost ? ' +' + ghost.points : t('games.blockblast.invalid')}
        </span>
      )}
    </div>
  );
}

export default function BlockBlast() {
  const { t } = useTranslation();
  const meta = getGameMetaMap(t).blockblast;
  const { loading, unavailable, info, patch, reload } =
    useGameInfo('blockblast');
  const turnstile = usePlayTurnstile(info?.play_turnstile);
  const [game, setGame] = useState(EXAMPLE);
  const [phase, setPhase] = useState('idle');
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState('');
  const mounted = useRef(false);
  const run = useRef(null);
  const playing = phase === 'playing';
  const symbol = info?.symbol || '';
  const pending = usePendingReplay('blockblast', {
    snapshot: () => {
      const current = run.current;
      return !current?.submitted && current?.payload.moves.length
        ? current.payload
        : null;
    },
    onSettled: () => reload(true),
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function start() {
    if (!turnstile.ready || phase === 'starting') return;
    if (pending.hasPending()) {
      pending.release();
      return;
    }
    setPhase('starting');
    setNotice('');
    const response = await gamePost(
      withTurnstile('/api/game/blockblast/start', turnstile.take()),
      {},
      t,
    );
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
      payload: { session_id, moves: [] },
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
    if (!current || current.submitting || current.submitted) return;
    current.submitting = true;
    setPhase('submitting');
    setNotice('');
    const response = await pending.send(current.payload);
    current.submitting = false;
    if (!mounted.current || current !== run.current) return;
    if (response.network || response.limited) {
      setPhase('error');
      return;
    }
    current.submitted = true;
    if (response.error) {
      setResult({ rejected: response.error });
      setPhase('result');
      return;
    }
    const data = response.data;
    const newRecord = data.score > current.previousBest;
    setResult({ ...data, newRecord });
    setPhase('result');
    patch({
      balance: data.balance,
      progress: data.progress,
      best_score: data.best_score,
    });
    playSkillFeedback(data, newRecord);
  }

  function applyMove(slot, row, col) {
    const current = run.current;
    if (
      !playing ||
      !current ||
      current.submitting ||
      current.submitted ||
      current.game !== game
    )
      return;
    // Use one second of the server's two-second grace to cover clock rounding.
    const seconds = (performance.now() - current.startedAt) / 1000;
    if (game.moves >= Math.floor((seconds + 1) * MAX_MOVES_PER_SECOND)) {
      setNotice(t('操作太快了，请稍后再试'));
      return;
    }
    const next = place(game, slot, row, col);
    if (!next) {
      setNotice(t('games.blockblast.invalid'));
      return;
    }
    current.payload.moves.push({ slot, row, col });
    current.game = next;
    setNotice('');
    setGame(next);
    if (next.over || next.moves >= MAX_MOVES) submit();
    return next;
  }

  function abandon() {
    pending.release();
    run.current = null;
    setGame(EXAMPLE);
    setPhase('idle');
    reload(true);
  }

  const endGame = () =>
    Modal.confirm({
      title: t('结束本局'),
      content: t('结束后按当前成绩结算，不能继续。'),
      onOk: () => {
        submit();
      },
    });

  let message;
  if (notice || result?.rejected) {
    message = { kind: 'error', text: notice || result.rejected };
  } else if (phase === 'error') {
    message = {
      kind: 'error',
      text: t('网络异常，结算没有完成，可以重新提交'),
    };
  } else if (phase === 'result') {
    message = skillResultMessage(result, t, symbol);
  } else if (playing || phase === 'submitting') {
    message = { text: t('games.blockblast.hint') };
  } else {
    message = { text: skillRuleSummary(info, t, symbol, meta.scoreName) };
  }

  let overlay;
  if (phase === 'submitting') overlay = t('正在结算…');
  else if (phase === 'error') overlay = t('结算未完成');
  else if (phase === 'result') {
    if (result.rejected) overlay = t('本局未能结算');
    else
      overlay = (
        <>
          {result.newRecord && (
            <span>
              <Crown size={17} />
              {t('新纪录')}
            </span>
          )}
          {game.over ? t('games.blockblast.over') : t('本局结束')}
          <strong>{formatNumber(result.score)}</strong>
          {result.score !== game.score && (
            <small>{t('成绩以服务器重放结果为准')}</small>
          )}
        </>
      );
  }

  const side = info && (
    <SkillSide
      info={info}
      symbol={symbol}
      scoreName={meta.scoreName}
      extra={
        <SideBox label={t('操作说明')}>
          <RuleList
            items={[
              t('games.blockblast.deal'),
              t('games.blockblast.hint'),
              t('games.blockblast.keys'),
              t('games.blockblast.points'),
              t('games.blockblast.streak'),
              t('走不动时自动结算，也可以随时结束本局'),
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
      className='blockblast-page'
    >
      <PendingReplay replay={pending} />
      <div className='games-stage'>
        <div className={`bb-console${playing ? ' is-playing' : ''}`}>
          <div className='bb-stats'>
            <span>
              <Crown />
              {t('最高分')}
              <strong>{formatNumber(info?.best_score || 0)}</strong>
            </span>
            <span>
              <Sparkles />
              {t('分数')}
              <strong>{formatNumber(result?.score ?? game.score)}</strong>
            </span>
            <span>
              <Layers />
              {t('games.blockblast.lines')}
              <strong>{game.lines}</strong>
            </span>
            <span>
              <Flame />
              {t('games.blockblast.combo')}
              <strong>{game.combo}</strong>
            </span>
          </div>
          <Playfield
            key={run.current?.payload.session_id || 0}
            game={game}
            playing={playing}
            onPlace={applyMove}
          >
            {overlay && (
              <div className='bb-overlay' role='status'>
                {overlay}
              </div>
            )}
          </Playfield>
        </div>
        <StageMessage kind={message.kind} note={message.note}>
          {message.text}
        </StageMessage>
        <div className='game-controls'>
          {playing ? (
            <Button icon={<Flag size={14} />} onClick={endGame}>
              {t('结束本局')}
            </Button>
          ) : (
            phase !== 'submitting' &&
            !pending.pending.length && (
              <ReplayRunControls
                phase={phase}
                info={info}
                turnstile={turnstile}
                onStart={start}
                onResubmit={submit}
                onAbandon={abandon}
              />
            )
          )}
        </div>
      </div>
    </GameLayout>
  );
}
