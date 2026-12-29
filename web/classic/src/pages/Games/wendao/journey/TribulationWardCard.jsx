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
import { useTranslation } from 'react-i18next';
import { useDailySeal, useSealUserId, useSealPanel } from './useDailySeal';
import {
  replayWard,
  wardRequest,
  sealTargets,
  validWardView,
  wardLimit,
  wardTier,
} from './tribulation_ward';
import './tribulation_ward.css';

const ward = {
  slug: 'tribulation-ward',
  result: 'tribulation_ward_result',
  replay: replayWard,
  validate: validWardView,
  request: wardRequest,
};
const trigrams = ['111', '000', '001', '110'];
const emblems = [
  'M5 5l6 4 6-6-1 6 5 3-3 1 1 5-6 3-6-4 4-3-4-2-4 2 3-5zM13 11l2 1M8 18l-4 2',
  'M12 21l-3-7-5-2L2 4l8 5 2-6 2 6 8-5-2 8-5 2zM4 9l5 3M20 9l-5 3M12 12v4',
  'M4 10L3 4l6 2h6l6-2-1 6-2 8-6 3-6-3zM12 6v5M9 9h6M7 12l2 1M17 12l-2 1M10 16h4l-2 2z',
  'M5 9l4-4 6 0 4 4v7l-4 4H9l-4-4zM10 5l2-3 2 3M5 10L2 8M19 10l3-2M5 16l-2 3M19 16l2 3M8 11l4-3 4 3-1 5H9z',
];

function WardGates({ phases, gates, preview }) {
  const { t } = useTranslation();
  return (
    <div className='wd-ward-gates' aria-live='polite' aria-atomic='true'>
      {phases.map((phase, i) => (
        <div
          key={i}
          data-gate={i}
          data-phase={phase}
          data-target={sealTargets[preview]?.includes(i)}
        >
          <svg aria-hidden='true' viewBox='0 0 64 64'>
            <circle className='wd-ward-orbit' cx='32' cy='32' r='28' />
            <circle
              className='wd-ward-arc'
              cx='32'
              cy='32'
              r='28'
              pathLength='100'
              strokeDasharray={phase ? `${phase * 25} 100` : '100 100'}
              transform='rotate(-90 32 32)'
            />
            <path
              className='wd-ward-emblem'
              d={emblems[i]}
              transform='translate(14 9) scale(1.5)'
            />
            <path d='M32 0v7M64 32h-7M32 64v-7M0 32h7' />
          </svg>
          <b key={phase}>{phase}</b>
          <span>{gates[i]}</span>
          <span className='wd-ward-accessible'>
            {t('games.wendao.tribulationWard.phase', { n: phase })}
          </span>
        </div>
      ))}
    </div>
  );
}

function WardBoard({ view, locked, submit, gates, tiers }) {
  const { t } = useTranslation();
  const [moves, setMoves] = useState([]);
  const [preview, setPreview] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const seals = [
    t('games.wendao.tribulationWard.qian'),
    t('games.wendao.tribulationWard.kun'),
    t('games.wendao.tribulationWard.zhen'),
    t('games.wendao.tribulationWard.xun'),
  ];
  const phases = replayWard(view.initial, moves);
  const tier = wardTier(phases, moves.length, view.par);
  const atLimit = moves.length >= wardLimit;
  return (
    <>
      <p>{t('games.wendao.tribulationWard.rules')}</p>
      <div className='wd-ward-metrics'>
        <strong>
          {t('games.wendao.tribulationWard.steps', {
            n: moves.length,
            max: wardLimit,
          })}
        </strong>
        <span>{t('games.wendao.tribulationWard.par', { par: view.par })}</span>
      </div>
      <WardGates
        gates={gates}
        phases={phases}
        preview={confirming ? null : preview}
      />
      <div className='wd-ward-seals'>
        {seals.map((name, i) => {
          const label = t('games.wendao.tribulationWard.link', {
            name,
            gates: sealTargets[i].map((n) => gates[n]).join(' · '),
          });
          return (
            <button
              key={i}
              type='button'
              data-seal={i}
              aria-label={label}
              title={label}
              disabled={locked || atLimit || confirming}
              onMouseEnter={() => setPreview(i)}
              onMouseLeave={() => setPreview(null)}
              onFocus={() => setPreview(i)}
              onBlur={() => setPreview(null)}
              onClick={() =>
                setMoves((prev) =>
                  prev.length < wardLimit ? [...prev, i] : prev,
                )
              }
            >
              <svg
                width='30'
                height='20'
                aria-hidden='true'
                viewBox='0 0 30 20'
              >
                {[...trigrams[i]].map((bit, j) => (
                  <path
                    key={j}
                    d={bit === '1' ? 'M1 0h28' : 'M1 0h11m6 0h11'}
                    transform={`translate(0 ${3 + j * 7})`}
                  />
                ))}
              </svg>
              <strong>{name}</strong>
              <span className='wd-ward-links' aria-hidden='true'>
                {gates.map((gate, n) => (
                  <i
                    key={gate}
                    data-gate={n}
                    data-on={sealTargets[i].includes(n)}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div
        className='wd-ward-trace'
        aria-label={t('games.wendao.tribulationWard.sequence')}
      >
        {moves.length
          ? moves.map((n, i) => <span key={i}>{seals[n]}</span>)
          : t('games.wendao.tribulationWard.dots')}
      </div>
      <div className='wd-ward-actions'>
        <button
          type='button'
          disabled={locked || confirming || !moves.length}
          onClick={() => setMoves((prev) => prev.slice(0, -1))}
        >
          {t('games.wendao.tribulationWard.undo')}
        </button>
        <button
          type='button'
          disabled={locked || confirming || !moves.length}
          onClick={() => setMoves([])}
        >
          {t('games.wendao.tribulationWard.reset')}
        </button>
      </div>
      <div className='wd-ward-grade' role='status' data-tier={tier}>
        <strong>{tiers[tier]}</strong>
        <p>
          {confirming
            ? t('games.wendao.tribulationWard.once')
            : t('games.wendao.tribulationWard.grades', {
                par: view.par,
                mid: view.par + 4,
              })}
        </p>
      </div>
      <div className='wd-ward-actions'>
        {confirming && (
          <button
            type='button'
            disabled={locked}
            onClick={() => setConfirming(false)}
          >
            {t('games.wendao.tribulationWard.cancel')}
          </button>
        )}
        <button
          type='button'
          className='wd-ward-submit'
          disabled={locked || view.full}
          onClick={() => (confirming ? submit(moves) : setConfirming(true))}
        >
          {confirming
            ? t('games.wendao.tribulationWard.confirm')
            : t('games.wendao.tribulationWard.settle')}
        </button>
      </div>
    </>
  );
}

function WardReport({ recover, view, tiers }) {
  const { t } = useTranslation();
  return (
    <div
      className='wd-ward-grade'
      role='status'
      tabIndex={-1}
      data-recover={recover || undefined}
      data-tier={view.tier}
    >
      <span>
        {t('games.wendao.tribulationWard.report', {
          day: view.day,
          n: view.steps,
          par: view.par,
        })}
      </span>
      <strong>{tiers[view.tier]}</strong>
      <p>
        {t('games.wendao.tribulationWard.reward', {
          ...view.reward,
          exp: Number(view.reward.exp.toFixed(2)),
        })}
      </p>
    </div>
  );
}

function WardSession(props) {
  const { t } = useTranslation();
  const { busy, confirmed } = props;
  const { view, loading, error, expired, session, focusProps } = useDailySeal(
    props,
    ward,
    t('games.wendao.tribulationWard.retry'),
  );
  if (expired)
    return (
      <p role='alert' tabIndex={-1} {...focusProps}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  const gates = [
    t('games.wendao.tribulationWard.dragon'),
    t('games.wendao.tribulationWard.bird'),
    t('games.wendao.tribulationWard.tiger'),
    t('games.wendao.tribulationWard.tortoise'),
  ];
  const tiers = {
    steady: t('games.wendao.tribulationWard.steady'),
    refined: t('games.wendao.tribulationWard.refined'),
    supreme: t('games.wendao.tribulationWard.supreme'),
  };
  return (
    <div className='wd-ward-body' aria-busy={loading} {...focusProps}>
      {view &&
        (view.done ? (
          <>
            <WardGates gates={gates} phases={view.final} />
            <WardReport
              recover={!loading && !error}
              view={view}
              tiers={tiers}
            />
          </>
        ) : (
          <WardBoard
            key={view.day + view.initial.join()}
            view={view}
            gates={gates}
            tiers={tiers}
            locked={loading || busy}
            submit={(moves) => {
              if (!busy && confirmed.current === view)
                return session.current?.(moves);
            }}
          />
        ))}
      {loading && (
        <p role='status' tabIndex={-1} data-recover>
          {t('games.wendao.tribulationWard.loading')}
        </p>
      )}
      {view?.full && (
        <p role='alert'>{t('games.wendao.tribulationWard.full')}</p>
      )}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' data-recover onClick={() => session.current?.()}>
          {t('games.wendao.tribulationWard.refresh')}
        </button>
      )}
      {view && (
        <div className='wd-ward-marks'>
          <strong>
            {t('games.wendao.tribulationWard.marks', { n: view.solves })}
          </strong>
          {view.milestones.map(({ at, lit }) => (
            <span
              key={at}
              data-lit={lit}
              aria-label={
                lit
                  ? t('games.wendao.tribulationWard.lit', { n: at })
                  : t('games.wendao.tribulationWard.locked', { n: at })
              }
            >
              {lit ? '◆' : '◇'} {at}
            </span>
          ))}
        </div>
      )}
      {view?.history && <WardReport view={view.history} tiers={tiers} />}
    </div>
  );
}

function WardPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const { open, panel, toggle, onToggle, sessionProps } = useSealPanel();
  return (
    <section ref={panel} className='wd-ward'>
      <button
        ref={toggle}
        type='button'
        className='wd-ward-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <svg aria-hidden='true' viewBox='0 0 32 32' width='30' height='30'>
          <path
            d='M10 2H22L30 10V22L22 30H10L2 22V10Z'
            fill='none'
            stroke='currentColor'
          />
          <path d='M18 5L8 18H15L13 27L24 13H17Z' fill='currentColor' />
        </svg>
        <strong>{t('games.wendao.tribulationWard.title')}</strong>
        <span>{t('games.wendao.tribulationWard.daily')}</span>
        <span aria-hidden='true'>{open ? '−' : '＋'}</span>
      </button>
      <div id={id} hidden={!open}>
        {open && <WardSession {...props} {...sessionProps} />}
      </div>
    </section>
  );
}

const TribulationWardCard = React.memo(function TribulationWardCard(props) {
  const userId = useSealUserId();
  if (
    userId === null ||
    typeof props.get !== 'function' ||
    typeof props.post !== 'function'
  )
    return null;
  return <WardPanel key={userId} {...props} userId={userId} />;
});

export default TribulationWardCard;
