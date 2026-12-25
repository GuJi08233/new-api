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
import {
  Award,
  Check,
  ChevronLeft,
  Flag,
  Play,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { skillResultMessage } from '../common/skillRules';
import {
  MAX_MOVES,
  canMove,
  createGame,
  move,
  restoreGame,
  solved,
  undo,
} from './engine';

const landscape = (
  <svg
    className='hn-landscape'
    viewBox='0 0 720 300'
    preserveAspectRatio='none'
    aria-hidden='true'
  >
    <g fill='none' stroke='#f4db9c' strokeLinecap='round'>
      <path opacity='.48' d='M489 61h86m-22 5h54M78 97h88m-33 5h65M314 49h53' />
      <path
        strokeWidth='2'
        d='M381 73q7 -1 10 5 2 -7 10 -9m14 -18q5 0 8 4 1 -5 8 -7M347 86q5 -1 8 3 1 -5 7 -6'
      />
    </g>
    <path
      fill='#548c7c'
      opacity='.32'
      d='M0 140 52 103 94 137 121 123 192 168 276 89 296 100 334 77 406 146 437 120 492 166 593 104 628 127 688 67 720 82V300H0Z'
    />
    <path
      fill='#214e49'
      d='M0 78 36 118 76 138 143 197 222 170 276 136 321 162 348 153 402 182 458 140 485 152 539 117 572 131 645 111 720 148V300H0Z'
    />
    <path
      fill='#113834'
      d='M0 157 48 181 93 173 162 216 262 182 327 206 405 195 492 222 558 189 613 182 666 137 720 115V300H0Z'
    />
    <path
      fill='none'
      stroke='#93caac'
      strokeOpacity='.23'
      d='M10 222h150m-27 6h110m154 -9h94m96 8h99m-456 8h230'
    />
  </svg>
);

function Board({ game, selected, locked, choose }) {
  const { t } = useTranslation();
  return (
    <div className='hn-board' role='group' aria-label={t('games.hanoi.board')}>
      {landscape}
      {game.towers.map((tower, peg) => {
        const lifted = selected === peg;
        const target = canMove(game, selected, peg);
        const label = t('games.hanoi.peg', {
          peg: peg + 1,
          disks: tower.length
            ? tower.slice().reverse().join(' · ')
            : t('games.hanoi.empty'),
        });
        return (
          <button
            type='button'
            className='hn-peg'
            key={peg}
            disabled={locked}
            aria-label={
              peg === 2 ? label + ' · ' + t('games.hanoi.goal') : label
            }
            aria-keyshortcuts={String(peg + 1)}
            aria-pressed={lifted}
            data-target={target || undefined}
            onClick={() => choose(peg)}
          >
            <span className='hn-post' />
            <span className='hn-stack'>
              {tower.map((disk, i) => (
                <span
                  key={disk}
                  className='hn-disk'
                  data-disk={disk}
                  data-lifted={(lifted && i === tower.length - 1) || undefined}
                  style={{ width: `${28 + (disk * 68) / game.disks}%` }}
                >
                  {disk}
                </span>
              ))}
            </span>
            <span className='hn-marker'>
              {peg === 2 && <Flag size={15} fill='currentColor' />}
              {peg + 1}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export default function HanoiGame({
  ready,
  verification,
  bests,
  onStart,
  onResume,
  onOpened,
  onProgress,
  onFinish,
  onLeave,
  onSound,
  symbol,
  keyboard = globalThis.window,
}) {
  const { t } = useTranslation();
  const names = useMemo(() => getGameLevelNames(t).hanoi, [t]);
  const [game, setGame] = useState(() => createGame(1));
  const [sessionId, setSessionId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  // A keyboard event and a tap can both arrive before React commits disabled.
  const inFlight = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const { difficulty, moves, minimum_moves: minimum } = game;
  const bestMoves = bests?.[difficulty]?.moves;
  const complete = solved(game);
  const atLimit = moves.length >= MAX_MOVES;
  const playing = !!sessionId && !complete && !busy && !atLimit;
  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });

  async function begin(resume) {
    if (inFlight.current || busy || (resume ? !onResume : !ready)) return;
    if (!resume && onResume && !confirm) {
      setConfirm(true);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError('');
    setConfirm(false);
    try {
      const response = resume ? await onResume() : await onStart(difficulty);
      const session = response.data;
      const next = resume
        ? restoreGame(session?.difficulty, response.moves)
        : createGame(difficulty);
      if (
        !next ||
        solved(next) ||
        !Number.isSafeInteger(session?.session_id) ||
        session.session_id <= 0 ||
        session.difficulty !== next.difficulty ||
        session.disks !== next.disks ||
        session.minimum_moves !== next.minimum_moves ||
        session.max_moves !== MAX_MOVES
      ) {
        setError(response.error || t('games.hanoi.invalid'));
        return;
      }
      setSessionId(session.session_id);
      setGame(next);
      onOpened?.(session.session_id);
      onProgress?.(session.session_id, next.moves);
      onSound?.('start');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function submit(next) {
    if (inFlight.current || busy || result) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await onFinish({
        session_id: sessionId,
        difficulty: next.difficulty,
        moves: next.moves,
      });
      if (response.data) setResult(response.data);
      else setError(response.error || t('games.hanoi.invalid'));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function update(next) {
    if (inFlight.current) return;
    setGame(next);
    setSelected(null);
    setError('');
    if (solved(next)) return submit(next);
    onProgress?.(sessionId, next.moves);
  }

  function choose(peg) {
    if (!playing || inFlight.current) return;
    setError('');
    if (selected === peg) {
      setSelected(null);
      return;
    }
    if (selected === null) {
      if (!game.towers[peg].length) {
        setError(t('games.hanoi.emptyPeg'));
        return;
      }
      setSelected(peg);
      onSound?.('tick');
      return;
    }
    const next = move(game, selected, peg);
    if (!next) {
      setError(t('games.hanoi.blocked'));
      onSound?.('error');
      return;
    }
    onSound?.('place');
    return update(next);
  }

  const keyHandler = useRef(null);
  keyHandler.current = (event) => {
    if (
      event.repeat ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      shouldIgnoreGameKey(event)
    )
      return;
    if (event.key === 'Escape') {
      setSelected(null);
      setError('');
      return;
    }
    if (!['1', '2', '3'].includes(event.key)) return;
    event.preventDefault();
    choose(Number(event.key) - 1);
  };
  useEffect(() => {
    if (!playing || !keyboard) return;
    const onKey = (event) => keyHandler.current(event);
    keyboard.addEventListener('keydown', onKey);
    return () => keyboard.removeEventListener('keydown', onKey);
  }, [keyboard, playing]);

  function leave() {
    if (inFlight.current) return;
    onLeave?.();
    setSessionId(null);
    setGame(createGame(difficulty));
    setSelected(null);
    setResult(null);
    setError('');
  }

  return (
    <section className='hn-stage'>
      {sessionId ? (
        <div className='hn-stage-title'>
          <button type='button' disabled={busy} onClick={leave}>
            <ChevronLeft size={17} />
            {t('games.hanoi.levels')}
          </button>
          <strong>{names[difficulty - 1]}</strong>
        </div>
      ) : (
        <div
          className='hn-levels'
          role='group'
          aria-label={t('games.hanoi.score')}
        >
          {names.map((name, i) => (
            <button
              type='button'
              key={i}
              disabled={busy || confirm}
              aria-pressed={difficulty === i + 1}
              onClick={() => {
                setGame(createGame(i + 1));
                setError('');
              }}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <div className='hn-stats'>
        <span>
          {t('games.hanoi.moves')}
          <b data-over={moves.length > minimum || undefined}>{moves.length}</b>
        </span>
        <span>
          {t('games.hanoi.minimum')}
          <b>{minimum}</b>
        </span>
        <span>
          {t('games.hanoi.personal')}
          <b>
            {Number.isInteger(bestMoves) &&
            bestMoves >= minimum &&
            bestMoves <= MAX_MOVES
              ? bestMoves
              : '—'}
          </b>
        </span>
      </div>
      <Board
        game={game}
        selected={selected}
        locked={!playing}
        choose={choose}
      />
      {error && <p role='alert'>{error}</p>}
      {!sessionId ? (
        <>
          <p>
            {confirm
              ? t('games.hanoi.newPrompt')
              : t('games.hanoi.description')}
          </p>
          <div className='hn-actions'>
            {confirm ? (
              <button type='button' onClick={() => setConfirm(false)}>
                {t('games.hanoi.cancel')}
              </button>
            ) : (
              onResume && (
                <button
                  type='button'
                  disabled={busy}
                  onClick={() => begin(true)}
                >
                  {t('games.hanoi.resume')}
                </button>
              )
            )}
            <button
              type='button'
              className='hn-primary'
              disabled={!ready || busy}
              onClick={() => begin(false)}
            >
              <Play size={17} fill='currentColor' />
              {busy
                ? t('games.hanoi.loading')
                : confirm
                  ? t('games.hanoi.confirm')
                  : t('games.hanoi.start')}
            </button>
          </div>
          {verification}
        </>
      ) : complete ? (
        <div role='status' className='hn-finish'>
          {busy ? (
            t('games.hanoi.sending')
          ) : result ? (
            <>
              <strong>
                <Check size={22} />
                {t('games.hanoi.won', { moves: result.detail.moves })}
              </strong>
              {result.detail.optimal && (
                <span className='hn-medal'>
                  <Award size={21} />
                  {t('games.hanoi.optimalMaster')}
                </span>
              )}
              <p>{message.text}</p>
              {message.note && <p>{message.note}</p>}
              <button type='button' className='hn-primary' onClick={leave}>
                {t('games.hanoi.again')}
              </button>
            </>
          ) : (
            <button
              type='button'
              className='hn-primary'
              onClick={() => submit(game)}
            >
              {t('games.hanoi.retry')}
            </button>
          )}
        </div>
      ) : (
        <>
          {!error && (
            <p role='status'>
              {atLimit
                ? t('games.hanoi.limit', { limit: MAX_MOVES })
                : selected === null
                  ? t('games.hanoi.pick')
                  : t('games.hanoi.drop', {
                      disk: game.towers[selected].at(-1),
                    })}
            </p>
          )}
          <div className='hn-actions'>
            <button
              type='button'
              disabled={!moves.length}
              onClick={() => update(undo(game))}
            >
              <Undo2 size={17} />
              {t('games.hanoi.undo')}
            </button>
            <button
              type='button'
              disabled={!moves.length && selected === null}
              onClick={() => update(createGame(difficulty))}
            >
              <RotateCcw size={17} />
              {t('games.hanoi.restart')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
