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
import { RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useDailySeal,
  useSealUserId,
  useSealPanel,
} from '../wendao/journey/useDailySeal';
import {
  ARRAY_ALIGN_LEVERS,
  ARRAY_ALIGN_TRIGRAMS,
  arrayAlignRequest,
  arrayAlignTier,
  replayArrayAlign,
  validArrayAlignView,
} from './array_align';
import './array_align.css';

const defaultGet = async (url, t, config, active) => {
  const { dailyPuzzleApi } = await import('../wendao/dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.get(url, t, config);
};
const defaultPost = async (url, body, config, active) => {
  const { dailyPuzzleApi } = await import('../wendao/dailyPuzzleApi');
  if (active()) return dailyPuzzleApi.post(url, body, config);
};
const puzzle = {
  slug: 'array-align',
  submitPath: '/solve',
  result: 'array_align_result',
  replay: replayArrayAlign,
  validate: validArrayAlignView,
  request: arrayAlignRequest,
};

function ArrayAlignBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const [moves, setMoves] = useState([]);
  const phase = replayArrayAlign(view.initial, moves);
  const tier = arrayAlignTier(phase, moves.length, view.par);
  const limit = view.par + 4;
  const addMove = (lever, dir) => {
    if (!locked)
      setMoves((current) =>
        current.length < limit ? [...current, { lever, dir }] : current,
      );
  };
  return (
    <div className='sc-array-align-board'>
      <p>{t('games.wendao.arrayAlign.rules')}</p>
      <div className='sc-array-align-metrics' role='status' aria-live='polite'>
        <strong>
          {t('games.wendao.arrayAlign.steps', { n: moves.length, max: limit })}
        </strong>
        <span>{t('games.wendao.arrayAlign.par', { par: view.par })}</span>
      </div>
      <div
        className='sc-array-align-disc'
        role='img'
        aria-label={[
          t('games.wendao.arrayAlign.board'),
          ...phase.map(
            (value, ring) =>
              t(`games.wendao.arrayAlign.ring.${ring}`) + ' ' + value + '/8',
          ),
        ].join(' · ')}
      >
        {phase.map((value, ring) => (
          <div
            key={ring}
            className={`sc-array-align-ring sc-array-align-ring-${ring}`}
            data-phase={value}
            style={{ '--phase': value }}
          >
            {ARRAY_ALIGN_TRIGRAMS.map((glyph, position) => (
              <span
                key={`slot-${ring}-${position}`}
                className={position === 0 ? 'is-qian' : ''}
                style={{ '--slot': position }}
                aria-hidden='true'
              >
                {glyph}
              </span>
            ))}
          </div>
        ))}
        <span className='sc-array-align-center' aria-hidden='true'>
          ☰
        </span>
      </div>
      <div
        className='sc-array-align-levers'
        role='group'
        aria-label={t('games.wendao.arrayAlign.levers')}
      >
        {ARRAY_ALIGN_LEVERS.map((lever, index) => (
          <div className='sc-array-align-lever' key={lever.key}>
            <strong>{t(`games.wendao.arrayAlign.lever.${index}`)}</strong>
            <span>{t(`games.wendao.arrayAlign.link.${index}`)}</span>
            <div>
              {[1, -1].map((dir) => (
                <button
                  type='button'
                  key={`${lever.key}-${dir}`}
                  className='sc-array-align-action'
                  disabled={locked || moves.length >= limit}
                  aria-label={t(
                    `games.wendao.arrayAlign.${dir > 0 ? 'forward' : 'backward'}`,
                    {
                      lever: t(`games.wendao.arrayAlign.lever.${index}`),
                    },
                  )}
                  onClick={() => addMove(index, dir)}
                >
                  {dir > 0 ? '＋' : '－'}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className='sc-array-align-controls'>
        <button
          type='button'
          disabled={locked || moves.length === 0}
          onClick={() => setMoves((current) => current.slice(0, -1))}
        >
          <Undo2 size={15} aria-hidden='true' />{' '}
          {t('games.wendao.arrayAlign.undo')}
        </button>
        <button
          type='button'
          disabled={locked || moves.length === 0}
          onClick={() => setMoves([])}
        >
          <RotateCcw size={15} aria-hidden='true' />{' '}
          {t('games.wendao.arrayAlign.reset')}
        </button>
        <button
          type='button'
          className='sc-array-align-submit'
          disabled={locked || moves.length === 0 || !tier}
          onClick={() => submit(moves)}
        >
          {locked
            ? t('games.wendao.arrayAlign.submitting')
            : t('games.wendao.arrayAlign.submit')}
        </button>
      </div>
      <p className='sc-array-align-tier' role='status'>
        {tier
          ? t(`games.wendao.arrayAlign.tier.${tier}`)
          : t('games.wendao.arrayAlign.target')}
      </p>
    </div>
  );
}

function ArrayAlignReport({ recover, view }) {
  const { t } = useTranslation();
  return (
    <div
      className='sc-array-align-result'
      role='status'
      tabIndex={-1}
      data-recover={recover || undefined}
    >
      <time dateTime={view.day}>{view.day} UTC</time>
      <strong>{t(`games.wendao.arrayAlign.tier.${view.tier}`)}</strong>
      <span>
        {t('games.wendao.arrayAlign.reward', {
          stone: view.reward.stone,
          rep: view.reward.rep,
          exp: view.reward.exp,
        })}
      </span>
    </div>
  );
}

function ArrayAlignSession(props) {
  const { busy, confirmed } = props;
  const { t } = useTranslation();
  const retry = t('games.wendao.arrayAlign.retry');
  const { view, loading, error, expired, session, focusProps } = useDailySeal(
    props,
    puzzle,
    retry,
  );
  if (expired)
    return (
      <p role='alert' tabIndex={-1} {...focusProps}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  return (
    <div className='sc-array-align-session' aria-busy={loading} {...focusProps}>
      {view && !view.done && !view.full && (
        <ArrayAlignBoard
          key={`${view.day}-${view.initial.join('')}`}
          view={view}
          locked={loading || busy}
          submit={(moves) => {
            if (!busy && !loading && confirmed.current === view)
              void session.current?.(moves);
          }}
        />
      )}
      {loading && (
        <p role='status' tabIndex={-1} data-recover>
          {t('games.wendao.arrayAlign.loading')}
        </p>
      )}
      {view?.full && <p role='alert'>{t('games.wendao.arrayAlign.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' data-recover onClick={() => session.current?.()}>
          {t('games.wendao.arrayAlign.refresh')}
        </button>
      )}
      {view?.done && (
        <ArrayAlignReport recover={!loading && !error} view={view} />
      )}
      {view && (
        <div className='sc-array-align-marks'>
          {t('games.wendao.arrayAlign.marks', { n: view.solves })}
        </div>
      )}
      {view?.history && (
        <div className='sc-array-align-history'>
          {t('games.wendao.arrayAlign.history')}
          <ArrayAlignReport view={view.history} />
        </div>
      )}
    </div>
  );
}

function ArrayAlignPanel({
  userId,
  busy,
  get = defaultGet,
  post = defaultPost,
  onRefresh,
}) {
  const { t } = useTranslation();
  const id = useId();
  const { open, panel, toggle, onToggle, sessionProps } = useSealPanel();
  return (
    <section
      ref={panel}
      className='sc-array-align'
      aria-label={t('games.wendao.arrayAlign.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='sc-array-align-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <span className='sc-array-align-toggle-glyph' aria-hidden='true'>
          ☷
        </span>
        <strong>{t('games.wendao.arrayAlign.title')}</strong>
        <span>{t('games.wendao.arrayAlign.daily')}</span>
        <span aria-hidden='true'>{open ? '−' : '＋'}</span>
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <ArrayAlignSession
            {...{ get, post, onRefresh, busy, userId, ...sessionProps }}
          />
        )}
      </div>
    </section>
  );
}

const ArrayAlignCard = React.memo(
  function ArrayAlignCard(props) {
    const userId = useSealUserId();
    if (userId === null || props.sect?.founded === false) return null;
    return <ArrayAlignPanel key={userId} {...props} userId={userId} />;
  },
  (previous, next) =>
    previous.busy === next.busy &&
    previous.get === next.get &&
    previous.post === next.post &&
    previous.onRefresh === next.onRefresh &&
    previous.sect?.founded === next.sect?.founded,
);

export default ArrayAlignCard;
