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
import { useTranslation } from 'react-i18next';
import { StageMessage } from '../common/SideBox';
import { skillResultMessage } from '../common/skillRules';
import { CategoryMark, Die, lockStamp, Regatta, rerollMark } from './art';

const base = '/api/game/yahtzee';
const unlocked = [false, false, false, false, false];
const sections = {
  upper: ['ones', 'twos', 'threes', 'fours', 'fives', 'sixes'],
  lower: [
    'three_kind',
    'four_kind',
    'full_house',
    'small_straight',
    'large_straight',
    'yahtzee',
    'chance',
  ],
};

function Scorecard({ round, disabled, onChoose }) {
  const { t } = useTranslation();
  return (
    <div className='yd-sheet'>
      {Object.entries(sections).map(([section, names]) => (
        <section key={section} className={`yd-${section}`}>
          <h3>{t(`games.yahtzee.${section}`)}</h3>
          {names.map((name, i) => {
            const points = round.scores[name];
            const preview = round.candidates[name];
            const filled = points != null;
            const available = !filled && preview != null;
            const category = t(`games.yahtzee.${name}`);
            const label = available
              ? t('games.yahtzee.choose', { category, points: preview })
              : filled
                ? t('games.yahtzee.recorded', { category, points })
                : category;
            return (
              <button
                key={name}
                type='button'
                className='yd-entry'
                data-category={name}
                data-zero={preview === 0}
                data-state={filled ? 'filled' : available ? 'open' : 'blocked'}
                aria-label={label}
                disabled={disabled || !available}
                onClick={() => onChoose(name)}
              >
                <CategoryMark
                  name={name}
                  face={section === 'upper' ? i + 1 : null}
                />
                <span>{category}</span>
                <b>{filled ? points : available ? `+${preview}` : '—'}</b>
              </button>
            );
          })}
          {section === 'upper' && (
            <div className='yd-meter' data-earned={round.upper_bonus > 0}>
              <span>{round.upper_total} / 63</span>
              <strong>{round.upper_bonus > 0 ? '✓ ' : ''}+35</strong>
              <progress
                max='63'
                value={Math.min(round.upper_total, 63)}
                aria-label={t('games.yahtzee.upperRule')}
              />
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function Confirmation({ choice, onCancel, onConfirm }) {
  const { t } = useTranslation();
  const dialog = useRef(null);
  const giveUp = choice === 'giveup';
  const prompt = giveUp
    ? t('games.yahtzee.giveupPrompt')
    : t('games.yahtzee.zeroPrompt', { category: t(`games.yahtzee.${choice}`) });
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-label={prompt}
      className='yd-confirm'
      onCancel={onCancel}
    >
      <p>{prompt}</p>
      <div>
        <button type='button' className='yd-secondary' onClick={onCancel}>
          {t('games.yahtzee.cancel')}
        </button>
        <button type='button' className='yd-primary' onClick={onConfirm}>
          {giveUp ? t('games.yahtzee.giveup') : t('games.yahtzee.confirm')}
        </button>
      </div>
    </dialog>
  );
}

export default function YahtzeeGame({
  api,
  turnstile,
  symbol,
  onResult,
  children,
}) {
  const { t } = useTranslation();
  // undefined while checking for an open game, null at the launch screen.
  const [round, setRound] = useState();
  const [held, setHeld] = useState(unlocked);
  const [lastHold, setLastHold] = useState(null);
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const mounted = useRef(false);
  const playing = round?.status === 'playing';
  const allHeld = held.every(Boolean);
  const canRoll = playing && round.rerolls_left > 0;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (round !== undefined) return;
    let cancelled = false;
    api.gameGet(`${base}/state`, t).then(({ data, error }) => {
      if (cancelled) return;
      setRound(data?.session ?? null);
      setError(error || '');
    });
    return () => {
      cancelled = true;
    };
  }, [api, round, t]);

  const send = async (action, category) => {
    const start = action === 'start';
    if (sending.current || (start ? playing || !turnstile.ready : !playing))
      return;
    sending.current = true;
    setChoice('');
    setBusy(true);
    setError('');
    try {
      const response = await api.gamePost(
        start
          ? api.withTurnstile(`${base}/start`, turnstile.take())
          : `${base}/${action}`,
        start
          ? {}
          : {
              session_id: round.session_id,
              version: round.version,
              ...(action === 'roll' ? { hold: held } : {}),
              ...(action === 'score' ? { category } : {}),
            },
        t,
      );
      if (!mounted.current) return;
      let next = response.data;
      if (!next) {
        setError(response.error);
        if (response.limited || response.auth || (start && !response.network))
          return;
        // A lost reply may be a committed roll or even the last score.
        // Read that exact session before allowing another action.
        const query = start ? '' : `?session_id=${round.session_id}`;
        const restored = await api.gameGet(`${base}/state${query}`, t);
        if (!mounted.current || !restored.data) return;
        next = restored.data.session;
        if (!next) {
          if (!start) setRound(null);
          return;
        }
        if (!start && next.version === round.version) return;
        setError(response.network ? '' : t('games.yahtzee.synced'));
      }
      // Only a successful reroll of this hand can preserve our local locks.
      const nextHold = action === 'roll' && response.data ? held : unlocked;
      setHeld(nextHold);
      setLastHold(next.result || !response.data ? null : nextHold);
      setRound(next);
      if (next.result) onResult(next.result);
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const choose = (name) => {
    if (round.candidates[name] === 0) setChoice(name);
    else send('score', name);
  };
  const gaveUp = round?.result?.detail?.gave_up;
  const message =
    round?.result && !gaveUp && skillResultMessage(round.result, t, symbol);
  const hint = !canRoll
    ? t('games.yahtzee.chooseHint')
    : allHeld
      ? t('games.yahtzee.allHeld')
      : t('games.yahtzee.holdHint');

  return (
    <div className='yd-game' aria-busy={busy || round === undefined}>
      {round === undefined && <p role='status'>{t('games.yahtzee.loading')}</p>}
      {round === null && (
        <div className='yd-intro'>
          <div className='yd-poster'>
            <Regatta />
            <div className='yd-heading'>
              <span>{t('games.yahtzee.tagline')}</span>
              <h2>{t('games.yahtzee.title')}</h2>
            </div>
          </div>
          <div className='yd-display' aria-hidden='true'>
            {[3, 5, 1, 6, 4].map((face) => (
              <Die key={face} face={face} />
            ))}
          </div>
          <p>{t('games.yahtzee.description')}</p>
        </div>
      )}
      {round && (
        <div className='yd-table'>
          <div className='yd-header' aria-live='polite'>
            <div>
              <span>
                {playing
                  ? t('games.yahtzee.round')
                  : gaveUp
                    ? t('games.yahtzee.gaveUp')
                    : t('games.yahtzee.finished')}
              </span>
              {playing && (
                <strong>
                  {round.filled + 1}
                  <small> / 13</small>
                </strong>
              )}
            </div>
            <div className='yd-emblem' aria-hidden='true'>
              <CategoryMark name='yahtzee' />
            </div>
            <div>
              <span>{t('games.yahtzee.score')}</span>
              <strong>{round.result?.score ?? round.score}</strong>
            </div>
          </div>
          <div className='yd-dice'>
            {round.dice.map((face, i) => (
              <button
                type='button'
                className='yd-slot'
                key={i}
                aria-label={t('games.yahtzee.die', { index: i + 1, face })}
                aria-pressed={held[i]}
                disabled={busy || !canRoll}
                onClick={() =>
                  setHeld((previous) =>
                    previous.map((value, j) => (i === j ? !value : value)),
                  )
                }
              >
                <span
                  key={round.version}
                  className={lastHold && !lastHold[i] ? 'yd-spin' : ''}
                >
                  <Die face={face} />
                </span>
                {held[i] && lockStamp}
              </button>
            ))}
          </div>
          {playing && (
            <div className='yd-controls'>
              <span aria-live='polite'>{hint}</span>
              <button
                type='button'
                className='yd-primary'
                disabled={busy || !canRoll || allHeld}
                onClick={() => send('roll')}
              >
                {rerollMark}
                {t('games.yahtzee.reroll')}
                <b>{round.rerolls_left}</b>
              </button>
            </div>
          )}
          {(round.joker || round.yahtzee_bonus > 0) && (
            <div className='yd-bonus' role='status'>
              {round.yahtzee_bonus > 0 && (
                <span>
                  {t('games.yahtzee.bonus', { points: round.yahtzee_bonus })}
                </span>
              )}
              {round.joker && (
                <span>
                  {t('games.yahtzee.joker')}{' '}
                  {round.bonus_available > 0 && `+${round.bonus_available}`}
                </span>
              )}
            </div>
          )}
          {message && (
            <StageMessage kind={message.kind} note={message.note}>
              {message.text}
            </StageMessage>
          )}
        </div>
      )}
      {error && (
        <p className='yd-error' role='alert'>
          {error}
        </p>
      )}
      {round !== undefined && !playing && (
        <div className='yd-launch'>
          <button
            type='button'
            className='yd-primary'
            disabled={busy || !turnstile.ready}
            onClick={() => send('start')}
          >
            <CategoryMark name='yahtzee' />
            {round ? t('games.yahtzee.again') : t('games.yahtzee.start')}
          </button>
          {children}
        </div>
      )}
      {round && (
        <Scorecard
          round={round}
          disabled={busy || !playing}
          onChoose={choose}
        />
      )}
      {playing && (
        <button
          type='button'
          className='yd-giveup'
          disabled={busy}
          onClick={() => setChoice('giveup')}
        >
          {t('games.yahtzee.giveup')}
        </button>
      )}
      {choice && (
        <Confirmation
          choice={choice}
          onCancel={() => setChoice('')}
          onConfirm={() =>
            choice === 'giveup' ? send('giveup') : send('score', choice)
          }
        />
      )}
    </div>
  );
}
