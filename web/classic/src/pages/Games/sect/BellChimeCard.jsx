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
import { Bell, RotateCcw, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  useDailySeal,
  useSealUserId,
  useSealPanel,
} from '../wendao/journey/useDailySeal';
import {
  bellChimeRequest,
  bellChimeTier,
  replayBellChime,
  validBellChimeView,
} from './bell_chime';
import './bell_chime.css';

const defaultGet = async (url, t, config, isCurrent) => {
  const { dailyPuzzleApi } = await import('../wendao/dailyPuzzleApi');
  if (!isCurrent()) return;
  return dailyPuzzleApi.get(url, t, config);
};
const defaultPost = async (url, body, config, isCurrent) => {
  const { dailyPuzzleApi } = await import('../wendao/dailyPuzzleApi');
  if (!isCurrent()) return;
  return dailyPuzzleApi.post(url, body, config);
};
const puzzle = {
  slug: 'bell-chime',
  submitPath: '/solve',
  result: 'bell_chime_result',
  replay: replayBellChime,
  validate: validBellChimeView,
  request: bellChimeRequest,
};

// 顺时针排列。原生按钮保留键盘焦点和触控热区，SVG 只负责绘制钟架与铜钟。
const positions = [
  [50, 14],
  [84.24, 38.88],
  [71.16, 79.12],
  [28.84, 79.12],
  [15.76, 38.88],
];
const symbols = ['○', '△', '◆'];

function BellChimeBoard({ view, locked, submit }) {
  const { t } = useTranslation();
  const [moves, setMoves] = useState([]);
  const tones = replayBellChime(view.initial, moves);
  const remaining = tones.filter((tone) => tone !== 2).length;
  const tier = bellChimeTier(tones, moves.length, view.par);
  const limit = view.par + 6;
  const toneNames = [
    t('games.wendao.bellChime.yu'),
    t('games.wendao.bellChime.shang'),
    t('games.wendao.bellChime.gong'),
  ];
  return (
    <div className='sc-bell-chime-board'>
      <p>{t('games.wendao.bellChime.rules')}</p>
      <div className='sc-bell-chime-legend'>
        {toneNames.map((name, i) => (
          <React.Fragment key={i}>
            {i > 0 && <span aria-hidden='true'>→</span>}
            <strong data-note={i}>
              <span aria-hidden='true'>{symbols[i]}</span> {name}
            </strong>
          </React.Fragment>
        ))}
      </div>
      <div
        className='sc-bell-chime-ring'
        role='group'
        aria-label={t('games.wendao.bellChime.board')}
      >
        <svg
          viewBox='0 0 300 300'
          fill='none'
          stroke='currentColor'
          aria-hidden='true'
        >
          <circle cx='150' cy='150' r='108' strokeWidth='2' />
          <circle
            cx='150'
            cy='150'
            r='114'
            strokeDasharray='1 6'
            strokeWidth='3'
          />
          <path d='M150 42 253 117 213 237 87 237 47 117Z' />
          <circle cx='150' cy='150' r='60' />
          <circle cx='150' cy='150' r='55' strokeDasharray='4 5' />
        </svg>
        <strong aria-hidden='true'>{5 - remaining} / 5</strong>
        {positions.map(([x, y], i) => (
          <button
            key={i}
            type='button'
            className='sc-bell-chime-strike'
            style={{ left: `${x}%`, top: `${y}%` }}
            data-note={tones[i]}
            aria-label={t('games.wendao.bellChime.strike', {
              n: i + 1,
              tone: toneNames[tones[i]],
            })}
            disabled={locked || moves.length >= limit}
            onClick={() => {
              if (!locked)
                setMoves((prev) => (prev.length < limit ? [...prev, i] : prev));
            }}
          >
            <svg
              viewBox='0 0 64 64'
              aria-hidden='true'
              strokeWidth='2.3'
              strokeLinejoin='round'
            >
              <circle cx='32' cy='9' r='5' fill='none' />
              <circle cx='32' cy='54' r='4.5' fill='#c88531' />
              <path
                fill='#eeb35b'
                d='M10 52 Q15 44 15 29 Q15 13 32 13 Q49 13 49 29 Q49 44 54 52Z'
              />
              <path fill='#ffda8d' d='M15 28 Q16 13 32 13 Q48 13 49 28Z' />
              <path fill='none' d='M13 46H51 M18 22H46' />
              <path stroke='none' fill='currentColor' d='M19 25H45L48 46H16Z' />
              <text
                x='32'
                y='42'
                textAnchor='middle'
                stroke='none'
                fontSize='18'
                fontWeight='bold'
              >
                {symbols[tones[i]]}
              </text>
            </svg>
          </button>
        ))}
      </div>
      <div className='sc-bell-chime-metrics' role='status' aria-live='polite'>
        <strong>
          {t('games.wendao.bellChime.remaining', { n: remaining })}
        </strong>
        <span>
          {t('games.wendao.bellChime.steps', { n: moves.length, max: limit })}
        </span>
        <span>{t('games.wendao.bellChime.par', { par: view.par })}</span>
      </div>
      <div className='sc-bell-chime-controls'>
        <button
          type='button'
          disabled={locked || moves.length === 0}
          onClick={() => setMoves((current) => current.slice(0, -1))}
        >
          <Undo2 size={15} aria-hidden='true' />{' '}
          {t('games.wendao.bellChime.undo')}
        </button>
        <button
          type='button'
          disabled={locked || moves.length === 0}
          onClick={() => setMoves([])}
        >
          <RotateCcw size={15} aria-hidden='true' />{' '}
          {t('games.wendao.bellChime.reset')}
        </button>
        <button
          type='button'
          className='sc-bell-chime-submit'
          disabled={locked || moves.length === 0 || !tier}
          onClick={() => submit(moves)}
        >
          {locked
            ? t('games.wendao.bellChime.submitting')
            : t('games.wendao.bellChime.submit')}
        </button>
      </div>
      <p className='sc-bell-chime-tier' role='status'>
        {tier
          ? t(`games.wendao.bellChime.tier.${tier}`)
          : moves.length >= limit
            ? t('games.wendao.bellChime.limit')
            : t('games.wendao.bellChime.target')}
      </p>
    </div>
  );
}

function BellChimeReport({ recover, view }) {
  const { t } = useTranslation();
  return (
    <div
      className='sc-bell-chime-result'
      role='status'
      tabIndex={-1}
      data-recover={recover || undefined}
    >
      <time dateTime={view.day}>{view.day} UTC</time>
      <strong>{t(`games.wendao.bellChime.tier.${view.tier}`)}</strong>
      <span>
        {t('games.wendao.bellChime.score', { n: view.steps, par: view.par })}
      </span>
      <span>
        {t('games.wendao.bellChime.reward', {
          stone: view.reward.stone,
          rep: view.reward.rep,
          exp: view.reward.exp,
        })}
      </span>
    </div>
  );
}

function BellChimeSession(props) {
  const { busy, confirmed } = props;
  const { t } = useTranslation();
  const retry = t('games.wendao.bellChime.retry');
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
    <div className='sc-bell-chime-session' aria-busy={loading} {...focusProps}>
      {view && !view.done && !view.full && (
        <BellChimeBoard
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
          {t('games.wendao.bellChime.loading')}
        </p>
      )}
      {view?.full && <p role='alert'>{t('games.wendao.bellChime.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' data-recover onClick={() => session.current?.()}>
          {t('games.wendao.bellChime.refresh')}
        </button>
      )}
      {view?.done && (
        <BellChimeReport recover={!loading && !error} view={view} />
      )}
      {view && (
        <div className='sc-bell-chime-marks'>
          {t('games.wendao.bellChime.marks', { n: view.solves })}
        </div>
      )}
      {view?.history && (
        <div className='sc-bell-chime-history'>
          {t('games.wendao.bellChime.history')}
          <BellChimeReport view={view.history} />
        </div>
      )}
    </div>
  );
}

function BellChimePanel({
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
      className='sc-bell-chime'
      aria-label={t('games.wendao.bellChime.title')}
    >
      <button
        ref={toggle}
        type='button'
        className='sc-bell-chime-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <Bell size={20} aria-hidden='true' />
        <strong>{t('games.wendao.bellChime.title')}</strong>
        <span>{t('games.wendao.bellChime.daily')}</span>
        <span aria-hidden='true'>{open ? '−' : '＋'}</span>
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <BellChimeSession
            {...{
              get,
              post,
              onRefresh,
              busy,
              userId,
              ...sessionProps,
            }}
          />
        )}
      </div>
    </section>
  );
}

const BellChimeCard = React.memo(
  function BellChimeCard(props) {
    const userId = useSealUserId();
    if (userId === null || props.sect?.founded === false) return null;
    return <BellChimePanel key={userId} {...props} userId={userId} />;
  },
  (previous, next) =>
    previous.busy === next.busy &&
    previous.get === next.get &&
    previous.post === next.post &&
    previous.onRefresh === next.onRefresh &&
    previous.sect?.founded === next.sect?.founded,
);

export default BellChimeCard;
