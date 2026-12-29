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

import React, { useId, useState } from 'react';
import {
  Check,
  Droplet,
  Flame,
  Gem,
  Leaf,
  Mountain,
  Swords,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useDailySeal,
  useSealUserId,
  useSealPanel,
} from '../journey/useDailySeal';
import { STANCE_TARGETS, swordStancePuzzle } from './sword_stance';
import './sword_stance.css';

const defaultGet = async (url, t, config, active) => {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.get(url, t, config);
};
const defaultPost = async (url, body, config, active) => {
  const { dailyPuzzleApi } = await import('../dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.post(url, body, config);
};
const icons = [Gem, Leaf, Droplet, Flame, Mountain];

function SwordStanceBoard({ view, locked, submit, showFeedback }) {
  const { t } = useTranslation();
  const [round, setRound] = useState(0);
  const [picks, setPicks] = useState(() => Array(5).fill(null));
  const [attempt, setAttempt] = useState(null);
  const names = [
    t('games.wendao.swordStance.metal'),
    t('games.wendao.swordStance.wood'),
    t('games.wendao.swordStance.water'),
    t('games.wendao.swordStance.fire'),
    t('games.wendao.swordStance.earth'),
  ];
  const count = picks.filter((pick) => pick !== null).length;
  const feedback = showFeedback && view.retryable && attempt;
  const prompt = t('games.wendao.swordStance.prompt', {
    n: round + 1,
    enemy: names[view.enemy_stances[round]],
  });

  function choose(pick) {
    if (locked) return;
    const next = picks.slice();
    next[round] = pick;
    setPicks(next);
    const empty = next.indexOf(null, round + 1);
    const remaining = empty < 0 ? next.indexOf(null) : empty;
    if (remaining >= 0) setRound(remaining);
  }

  return (
    <div className='df-sword-board'>
      <p>{t('games.wendao.swordStance.rules')}</p>
      <div
        className='df-sword-rounds'
        role='group'
        aria-label={t('games.wendao.swordStance.rounds')}
      >
        {view.enemy_stances.map((enemy, i) => {
          const Icon = icons[enemy];
          const match =
            feedback && attempt[i] === picks[i] ? view.matches[i] : undefined;
          return (
            <button
              type='button'
              key={i}
              disabled={locked}
              aria-pressed={round === i}
              onClick={() => setRound(i)}
            >
              <b>{i + 1}</b>
              <span>
                <Icon size={16} aria-hidden='true' /> {names[enemy]}
              </span>
              <span>
                {picks[i] === null
                  ? t('games.wendao.swordStance.empty')
                  : t('games.wendao.swordStance.chosen', {
                      pick: names[picks[i]],
                    })}
              </span>
              {match === true && (
                <strong className='df-sword-hit'>
                  <Check size={16} aria-hidden='true' />
                  {t('games.wendao.swordStance.hit')}
                </strong>
              )}
              {match === false && (
                <strong className='df-sword-miss'>
                  <X size={16} aria-hidden='true' />
                  {t('games.wendao.swordStance.miss')}
                </strong>
              )}
            </button>
          );
        })}
      </div>
      <div className='df-sword-progress' role='status'>
        <strong>{prompt}</strong>
        <span>{t('games.wendao.swordStance.count', { n: count })}</span>
      </div>
      <div className='df-sword-choices' role='group' aria-label={prompt}>
        {names.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              type='button'
              key={i}
              aria-pressed={picks[round] === i}
              disabled={locked}
              onClick={() => choose(i)}
            >
              <Icon size={20} aria-hidden='true' />
              <strong>{name}</strong>
              <span>
                {t('games.wendao.swordStance.beats', {
                  target: names[STANCE_TARGETS[i]],
                })}
              </span>
            </button>
          );
        })}
      </div>
      {feedback && attempt === picks && (
        <p role='status'>{t('games.wendao.swordStance.again')}</p>
      )}
      <button
        type='button'
        className='df-sword-submit'
        disabled={locked || count !== 5}
        onClick={() => {
          if (locked || count !== 5) return;
          setAttempt(picks);
          submit(picks);
        }}
      >
        {t('games.wendao.swordStance.submit')}
      </button>
    </div>
  );
}

function SwordStanceSession(props) {
  const { t } = useTranslation();
  const { view, loading, error, expired, session, focusProps } = useDailySeal(
    props,
    swordStancePuzzle,
    t('games.wendao.swordStance.retry'),
  );
  if (expired)
    return (
      <p role='alert' tabIndex={-1} {...focusProps}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  return (
    <div className='df-sword-session' aria-busy={loading} {...focusProps}>
      {view && !view.done && !view.full && (
        <SwordStanceBoard
          key={view.day}
          view={view}
          locked={loading || props.busy}
          showFeedback={!loading && !error}
          submit={(picks) => {
            if (props.confirmed.current === view) void session.current?.(picks);
          }}
        />
      )}
      {loading && (
        <p role='status' tabIndex={-1} data-recover>
          {t('games.wendao.swordStance.loading')}
        </p>
      )}
      {view?.full && <p role='alert'>{t('games.wendao.swordStance.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' data-recover onClick={() => session.current?.()}>
          {t('games.wendao.swordStance.refresh')}
        </button>
      )}
      {view?.done && (
        <div
          role='status'
          tabIndex={-1}
          data-recover={(!loading && !error) || undefined}
        >
          <time dateTime={view.day}>{view.day} UTC</time>{' '}
          <strong className='df-sword-hit'>
            {t('games.wendao.swordStance.won', view.reward)}
          </strong>
        </div>
      )}
      {view?.history && (
        <p>{t('games.wendao.swordStance.history', view.history.reward)}</p>
      )}
      {view && <p>{t('games.wendao.swordStance.total', { n: view.solves })}</p>}
    </div>
  );
}

function SwordStancePanel({
  userId,
  get = defaultGet,
  post = defaultPost,
  onRefresh,
  busy = false,
}) {
  const { t } = useTranslation();
  const id = useId();
  const { open, panel, toggle, onToggle, sessionProps } = useSealPanel();
  return (
    <section
      ref={panel}
      className='df-sword'
      aria-label={t('games.wendao.swordStance.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='df-sword-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <Swords size={22} aria-hidden='true' />
        <strong>{t('games.wendao.swordStance.title')}</strong>
        <span>{t('games.wendao.swordStance.daily')}</span>
        <span aria-hidden='true'>{open ? '−' : '＋'}</span>
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <SwordStanceSession
            {...{
              userId,
              get,
              post,
              onRefresh,
              busy,
              ...sessionProps,
            }}
          />
        )}
      </div>
    </section>
  );
}

const SwordStanceCard = React.memo(function SwordStanceCard(props) {
  const userId = useSealUserId();
  if (userId === null) return null;
  return <SwordStancePanel key={userId} {...props} userId={userId} />;
});

export default SwordStanceCard;
