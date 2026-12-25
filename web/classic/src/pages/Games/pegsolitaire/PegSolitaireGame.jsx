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
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowRight,
  Award,
  Check,
  LayoutGrid,
  Lightbulb,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { skillResultMessage } from '../common/skillRules';
import {
  EMPTY,
  LEVELS,
  OUTSIDE,
  PEG,
  availableJumps,
  createGame,
  jump,
  remaining,
  undo,
} from './engine';

const previews = LEVELS.map(({ difficulty }) => createGame(difficulty));

function Board({ game, selected, targets, onChoose, locked, landing }) {
  const { t } = useTranslation();
  const { board, size } = game;
  const [cursor, setCursor] = useState(() => board.indexOf(EMPTY));
  const preview = !onChoose;
  const viewport = useRef(null);
  const center = Math.floor(board.length / 2);

  // Keep every hole at least 44px wide. Center the scrollable board on phones.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || preview) return;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    el.querySelector('[tabindex="0"]')?.focus({ preventScroll: true });
  }, [preview, size]);

  // A hint can point to the opposite edge of a scrolled diamond board.
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || selected == null || el.scrollWidth <= el.clientWidth) return;
    for (const hole of el.querySelectorAll(
      '[aria-pressed="true"], [data-target]',
    )) {
      hole.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [selected]);

  function navigate(event, index) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!event.repeat) onChoose(index);
      return;
    }
    const offsets = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -size,
      ArrowDown: size,
    };
    const delta = offsets[event.key];
    if (!delta) return;
    event.preventDefault();
    const next = index + delta;
    if (next < 0 || next >= board.length || board[next] === OUTSIDE) return;
    if (
      Math.abs(delta) === 1 &&
      Math.floor(next / size) !== Math.floor(index / size)
    )
      return;
    setCursor(next);
    event.currentTarget.parentElement
      .querySelector(`[data-index="${next}"]`)
      ?.focus();
  }

  const pegLabel = t('games.pegsolitaire.peg');
  const emptyLabel = t('games.pegsolitaire.empty');
  const targetLabel = t('games.pegsolitaire.target');
  return (
    <div
      className={preview ? 'ps-preview' : 'ps-scroll'}
      ref={viewport}
      aria-hidden={preview || undefined}
    >
      <div
        className='ps-board'
        role={preview ? undefined : 'group'}
        aria-label={preview ? undefined : t('games.pegsolitaire.board')}
        style={{ '--size': size }}
      >
        {board.map((cell, index) => {
          if (cell === OUTSIDE) return null;
          const row = Math.floor(index / size) + 1;
          const col = (index % size) + 1;
          const style = { gridRow: row, gridColumn: col };
          const isPeg = cell === PEG;
          const isTarget = targets?.includes(index);
          const moving = landing?.[1] === index;
          if (moving) {
            style['--dx'] = ((landing[0] % size) - (index % size)) * 100 + '%';
            style['--dy'] =
              (Math.floor(landing[0] / size) - Math.floor(index / size)) * 100 +
              '%';
          }
          const content = isPeg ? <span className='ps-jade' /> : null;
          const className =
            game.difficulty === 1 && index === center
              ? 'ps-hole ps-center'
              : 'ps-hole';
          if (preview) {
            return (
              <span key={index} className={className} style={style}>
                {content}
              </span>
            );
          }
          return (
            <button
              type='button'
              key={index}
              className={className}
              style={style}
              data-index={index}
              data-target={isTarget || undefined}
              data-landing={moving || undefined}
              aria-label={t('games.pegsolitaire.cell', {
                row,
                col,
                state: isPeg ? pegLabel : isTarget ? targetLabel : emptyLabel,
              })}
              aria-pressed={isPeg ? selected === index : undefined}
              disabled={locked}
              tabIndex={cursor === index ? 0 : -1}
              onFocus={() => setCursor(index)}
              onKeyDown={(event) => navigate(event, index)}
              onClick={() => onChoose(index)}
            >
              {content}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Table({ game, levelName, change, leave, busy, error, retry }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [landing, setLanding] = useState(null);
  const moves = useMemo(() => availableJumps(game), [game]);
  const targets = moves
    .filter(([from]) => from === selected)
    .map(([, to]) => to);
  const left = remaining(game);
  const locked = busy || left === 1 || !!confirm;
  const stuck = !moves.length && left > 1;

  function choose(index) {
    if (locked || stuck) return;
    if (game.board[index] === PEG) {
      setSelected(selected === index ? null : index);
      return;
    }
    const next = jump(game, selected, index);
    if (next === game) return;
    setLanding(next.jumps.at(-1));
    setSelected(null);
    change(next);
  }

  function restore(next) {
    setSelected(null);
    setLanding(null);
    setConfirm(null);
    change(next);
  }

  function hint() {
    const sources = [...new Set(moves.map(([from]) => from))];
    setSelected(sources[(sources.indexOf(selected) + 1) % sources.length]);
  }

  let status = t('games.pegsolitaire.select');
  if (busy) status = t('games.pegsolitaire.submitting');
  else if (confirm === 'restart')
    status = t('games.pegsolitaire.confirmRestart');
  else if (confirm === 'leave') status = t('games.pegsolitaire.confirmLeave');
  else if (stuck) status = t('games.pegsolitaire.deadlock');
  else if (targets.length) status = t('games.pegsolitaire.land');
  else if (selected !== null) status = t('games.pegsolitaire.blocked');

  return (
    <div className='ps-table' data-size={game.size}>
      <div className='ps-stats' aria-live='polite'>
        <span>
          {t('games.pegsolitaire.remaining')} <b>{left}</b>
        </span>
        <strong>{levelName}</strong>
        <span>
          {t('games.pegsolitaire.available')} <b>{moves.length}</b>
        </span>
      </div>
      <Board
        game={game}
        selected={selected}
        targets={targets}
        onChoose={choose}
        locked={locked || stuck}
        landing={landing}
      />
      <small className='ps-swipe'>{t('games.pegsolitaire.swipe')}</small>
      <p
        role='status'
        className='ps-status'
        data-warning={stuck || !!error || undefined}
      >
        {error || status}
      </p>
      <div className='ps-actions'>
        {error ? (
          <button type='button' disabled={busy} onClick={retry}>
            {t('重新提交')}
          </button>
        ) : confirm ? (
          <>
            <button type='button' onClick={() => setConfirm(null)}>
              {t('取消')}
            </button>
            {confirm === 'restart' ? (
              <button
                type='button'
                onClick={() =>
                  restore({
                    ...createGame(game.difficulty),
                    session_id: game.session_id,
                  })
                }
              >
                {t('games.pegsolitaire.restart')}
              </button>
            ) : (
              <button type='button' onClick={leave}>
                {t('games.pegsolitaire.leave')}
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type='button'
              disabled={locked || !game.jumps.length}
              onClick={() => restore(undo(game))}
            >
              <Undo2 size={17} aria-hidden='true' />
              {t('games.pegsolitaire.undo')}
            </button>
            <button type='button' disabled={locked || stuck} onClick={hint}>
              <Lightbulb size={17} aria-hidden='true' />
              {t('games.pegsolitaire.hint')}
            </button>
            <button
              type='button'
              disabled={locked || !game.jumps.length}
              onClick={() => setConfirm('restart')}
            >
              <RotateCcw size={17} aria-hidden='true' />
              {t('games.pegsolitaire.restart')}
            </button>
            <button
              type='button'
              disabled={locked}
              onClick={() =>
                game.jumps.length ? setConfirm('leave') : leave()
              }
            >
              <LayoutGrid size={17} aria-hidden='true' />
              {t('games.pegsolitaire.leave')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function PegSolitaireGame({
  ready,
  symbol,
  verification,
  startRound,
  replay,
  onSettled,
  result,
}) {
  const { t } = useTranslation();
  const [difficulty, setDifficulty] = useState(1);
  const [game, setGame] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const names = useMemo(() => getGameLevelNames(t).pegsolitaire, [t]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function request(send) {
    if (inFlight.current) return null;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      return await send();
    } catch {
      return { network: true, error: t('games.pegsolitaire.retry') };
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function start() {
    if (!ready || inFlight.current) return;
    if (replay.hasPending()) {
      replay.release();
      return;
    }
    const response = await request(() => startRound(difficulty));
    if (!mounted.current || !response) return;
    const data = response.data;
    const initial = createGame(difficulty);
    if (
      !data?.session_id ||
      data.difficulty !== difficulty ||
      data.size !== initial.size ||
      !Array.isArray(data.board) ||
      data.board.length !== initial.board.length ||
      !initial.board.every((cell, i) => cell === data.board[i])
    ) {
      setError(response.error || t('games.pegsolitaire.retry'));
      return;
    }
    replay.beginSession(data.session_id);
    setGame({ ...initial, session_id: data.session_id });
  }

  async function finish({ session_id, jumps }) {
    const response = await request(() => replay.send({ session_id, jumps }));
    if (!mounted.current || !response) return;
    if (!response.network && !response.limited) setGame(null);
    if (!response.data) {
      setError(response.error || t('games.pegsolitaire.retry'));
      return;
    }
    onSettled(response.data);
  }

  const message =
    result && skillResultMessage(result, t, symbol, { byLevel: true });
  return (
    <section className='ps-stage'>
      {game ? (
        <Table
          game={game}
          levelName={names[game.difficulty - 1]}
          change={(next) => {
            setGame(next);
            if (remaining(next) === 1) finish(next);
          }}
          leave={() => {
            replay.release();
            setGame(null);
          }}
          busy={busy}
          error={error}
          retry={() => finish(game)}
        />
      ) : (
        <div className='ps-welcome'>
          <Board game={previews[difficulty - 1]} />
          <div className='ps-menu'>
            <h2>
              {result
                ? t('games.pegsolitaire.won')
                : t('games.pegsolitaire.name')}
            </h2>
            {result ? (
              <div role='status'>
                {result.detail?.center_finish && (
                  <strong className='ps-badge'>
                    <Award size={21} aria-hidden='true' />
                    {t('games.pegsolitaire.centerFinish')}
                  </strong>
                )}
                <p>
                  {names[result.score - 1]} · {message.text}
                </p>
                {message.note && <p>{message.note}</p>}
              </div>
            ) : (
              <p>{t('games.pegsolitaire.how')}</p>
            )}
            <div className='ps-levels' role='group' aria-label={t('难度')}>
              {previews.map(({ difficulty: level, size, board }) => (
                <button
                  type='button'
                  key={level}
                  disabled={busy}
                  aria-pressed={difficulty === level}
                  onClick={() => setDifficulty(level)}
                >
                  <svg
                    width='32'
                    height='32'
                    viewBox={`0 0 ${size} ${size}`}
                    aria-hidden='true'
                  >
                    {board.map(
                      (value, i) =>
                        value !== OUTSIDE && (
                          <circle
                            key={i}
                            cx={(i % size) + 0.5}
                            cy={Math.floor(i / size) + 0.5}
                            r='.36'
                            fill='currentColor'
                          />
                        ),
                    )}
                  </svg>
                  <span>{names[level - 1]}</span>
                  <small>
                    {t('games.pegsolitaire.holes', {
                      n: board.filter((v) => v !== OUTSIDE).length,
                    })}
                  </small>
                  {difficulty === level && (
                    <Check size={17} aria-hidden='true' />
                  )}
                </button>
              ))}
            </div>
            {error && <p role='alert'>{error}</p>}
            <button
              type='button'
              className='ps-start'
              disabled={busy || !ready}
              onClick={start}
            >
              {busy ? t('正在开局…') : result ? t('再来一局') : t('开始游戏')}
              <ArrowRight size={19} aria-hidden='true' />
            </button>
            {verification}
          </div>
        </div>
      )}
    </section>
  );
}
