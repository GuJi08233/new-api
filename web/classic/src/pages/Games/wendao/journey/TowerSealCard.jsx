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
  replayTowerSeal,
  towerSealRequest,
  towerSealLimit,
  towerSealSums,
  towerSealTier,
  validTowerSealView,
} from './tower_seal';
import './tower_seal.css';

const towerSeal = {
  slug: 'tower-seal',
  result: 'tower_seal_result',
  replay: replayTowerSeal,
  validate: validTowerSealView,
  request: towerSealRequest,
};

function SealGrid({ board, selected, choose, disabled }) {
  const { t } = useTranslation();
  const sums = towerSealSums(board);
  const labels = [
    ...[1, 2, 3].map((n) => t('games.wendao.towerSeal.row', { n })),
    ...[1, 2, 3].map((n) => t('games.wendao.towerSeal.column', { n })),
    t('games.wendao.towerSeal.descending'),
    t('games.wendao.towerSeal.ascending'),
  ];
  return (
    <div
      className='wd-tseal-grid'
      role='group'
      aria-label={t('games.wendao.towerSeal.board')}
    >
      {/* 点击区按行排列并保持焦点。符牌的 DOM 顺序固定，两个方向的位移都能完成过渡。 */}
      {choose &&
        board.map((value, i) => {
          const row = Math.floor(i / 3) + 1;
          const col = (i % 3) + 1;
          return (
            <button
              key={i}
              type='button'
              className='wd-tseal-cell'
              data-cell={i}
              style={{ gridRow: row, gridColumn: col }}
              disabled={disabled}
              aria-pressed={selected === i}
              aria-label={t('games.wendao.towerSeal.cell', { row, col, value })}
              onClick={() => choose(i)}
            >
              <span className='wd-tseal-sr'>{value}</span>
            </button>
          );
        })}
      {(choose ? [1, 2, 3, 4, 5, 6, 7, 8, 9] : board).map((value) => {
        const i = board.indexOf(value);
        return (
          <span
            key={value}
            className='wd-tseal-stone'
            data-selected={selected === i}
            aria-hidden={Boolean(choose)}
            style={{ '--x': i % 3, '--y': Math.floor(i / 3) }}
          >
            <svg aria-hidden='true' viewBox='0 0 64 64'>
              <path d='M6 20V11L11 6H20M44 6H53L58 11V20M58 44V53L53 58H44M20 58H11L6 53V44' />
              <path d='M32 4L59 32L32 60L5 32Z' />
              <circle cx='32' cy='32' r='21' />
            </svg>
            <b>{value}</b>
          </span>
        );
      })}
      {sums.map((sum, i) => (
        <span
          key={`line-${i}`}
          className='wd-tseal-sum'
          data-line={i}
          data-lit={sum === 15}
          style={
            i < 6
              ? { gridRow: i < 3 ? i + 1 : 4, gridColumn: i < 3 ? 4 : i - 2 }
              : undefined
          }
          title={labels[i]}
        >
          <span className='wd-tseal-sr'>{labels[i]} </span>
          <span aria-hidden='true'>
            {i < 3 ? '→' : i < 6 ? '↓' : i === 6 ? '↘' : '↗'}
          </span>
          {sum}
        </span>
      ))}
      <span className='wd-tseal-count' role='status'>
        {t('games.wendao.towerSeal.lines', {
          n: sums.filter((n) => n === 15).length,
        })}
      </span>
    </div>
  );
}

const emptyPlay = { swaps: [], selected: null };

function SealBoard({ view, locked, submit, tiers }) {
  const { t } = useTranslation();
  const [{ swaps, selected }, setPlay] = useState(emptyPlay);
  const [confirming, setConfirming] = useState(false);
  const board = replayTowerSeal(view.initial, swaps);
  const tier = towerSealTier(board, swaps.length, view.par);
  const frozen = locked || confirming;

  const choose = (i) => {
    if (frozen) return;
    setPlay((prev) => {
      if (prev.swaps.length >= towerSealLimit) return prev;
      if (prev.selected === null) return { ...prev, selected: i };
      if (prev.selected === i) return { ...prev, selected: null };
      return { swaps: [...prev.swaps, [prev.selected, i]], selected: null };
    });
  };

  return (
    <>
      <p>{t('games.wendao.towerSeal.rules')}</p>
      <div className='wd-tseal-metrics'>
        <strong>
          {t('games.wendao.towerSeal.steps', {
            n: swaps.length,
            max: towerSealLimit,
          })}
        </strong>
        <span>{t('games.wendao.towerSeal.par', { par: view.par })}</span>
      </div>
      <SealGrid
        board={board}
        selected={confirming ? null : selected}
        choose={choose}
        disabled={frozen || swaps.length >= towerSealLimit}
      />
      <div className='wd-tseal-actions'>
        <button
          type='button'
          disabled={frozen || !swaps.length}
          onClick={() =>
            setPlay((prev) => ({
              swaps: prev.swaps.slice(0, -1),
              selected: null,
            }))
          }
        >
          {t('games.wendao.towerSeal.undo')}
        </button>
        <button
          type='button'
          disabled={frozen || (!swaps.length && selected === null)}
          onClick={() => setPlay(emptyPlay)}
        >
          {t('games.wendao.towerSeal.reset')}
        </button>
      </div>
      <div className='wd-tseal-grade' role='status' data-tier={tier}>
        <strong>{tiers[tier]}</strong>
        <p>
          {confirming
            ? t('games.wendao.towerSeal.once')
            : t('games.wendao.towerSeal.grades', {
                par: view.par,
                mid: view.par + 2,
              })}
        </p>
      </div>
      <div className='wd-tseal-actions'>
        {confirming && (
          <button
            type='button'
            disabled={locked}
            onClick={() => setConfirming(false)}
          >
            {t('games.wendao.towerSeal.cancel')}
          </button>
        )}
        <button
          type='button'
          className='wd-tseal-submit'
          disabled={locked || Boolean(view.full)}
          onClick={() => (confirming ? submit(swaps) : setConfirming(true))}
        >
          {confirming
            ? t('games.wendao.towerSeal.confirm')
            : t('games.wendao.towerSeal.settle')}
        </button>
      </div>
    </>
  );
}

function SealReport({ recover, view, tiers }) {
  const { t } = useTranslation();
  return (
    <div
      className='wd-tseal-grade'
      role='status'
      tabIndex={-1}
      data-recover={recover || undefined}
      data-tier={view.tier}
    >
      <span>
        {t('games.wendao.towerSeal.report', {
          day: view.day,
          n: view.steps,
          par: view.par,
        })}
      </span>
      <strong>{tiers[view.tier]}</strong>
      <p>
        {t('games.wendao.towerSeal.reward', {
          ...view.reward,
          exp: Number(view.reward.exp.toFixed(2)),
        })}
      </p>
    </div>
  );
}

function SealSession(props) {
  const { t } = useTranslation();
  const { busy, confirmed } = props;
  const { view, loading, error, expired, session, focusProps } = useDailySeal(
    props,
    towerSeal,
    t('games.wendao.towerSeal.retry'),
  );
  if (expired)
    return (
      <p role='alert' tabIndex={-1} {...focusProps}>
        {t('登录已过期，请重新登录')}
      </p>
    );
  const tiers = {
    steady: t('games.wendao.towerSeal.steady'),
    refined: t('games.wendao.towerSeal.refined'),
    supreme: t('games.wendao.towerSeal.supreme'),
  };
  return (
    <div className='wd-tseal-body' aria-busy={loading} {...focusProps}>
      {view &&
        (view.done ? (
          <>
            <SealGrid board={view.final} />
            <SealReport
              recover={!loading && !error}
              view={view}
              tiers={tiers}
            />
          </>
        ) : (
          <SealBoard
            key={view.day + view.initial.join()}
            view={view}
            tiers={tiers}
            locked={loading || busy}
            submit={(swaps) => {
              if (!busy && confirmed.current === view)
                return session.current?.(swaps);
            }}
          />
        ))}
      {loading && (
        <p role='status' tabIndex={-1} data-recover>
          {t('games.wendao.towerSeal.loading')}
        </p>
      )}
      {view?.full && <p role='alert'>{t('games.wendao.towerSeal.full')}</p>}
      {error && <p role='alert'>{error}</p>}
      {!loading && (error || view?.full) && (
        <button type='button' data-recover onClick={() => session.current?.()}>
          {t('games.wendao.towerSeal.refresh')}
        </button>
      )}
      {view && (
        <div className='wd-tseal-marks'>
          <strong>
            {t('games.wendao.towerSeal.marks', { n: view.solves })}
          </strong>
          {view.milestones.map(({ at, lit }) => (
            <span
              key={at}
              data-lit={lit}
              aria-label={
                lit
                  ? t('games.wendao.towerSeal.lit', { n: at })
                  : t('games.wendao.towerSeal.locked', { n: at })
              }
            >
              {lit ? '◆' : '◇'} {at}
            </span>
          ))}
        </div>
      )}
      {view?.history && <SealReport view={view.history} tiers={tiers} />}
    </div>
  );
}

function SealPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const { open, panel, toggle, onToggle, sessionProps } = useSealPanel();
  return (
    <section ref={panel} className='wd-tseal'>
      <button
        ref={toggle}
        type='button'
        className='wd-tseal-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={onToggle}
      >
        <svg aria-hidden='true' viewBox='0 0 32 32' width='30' height='30'>
          <path
            d='M16 1V5M5 11L16 5L27 11H5ZM10 11V14L4 18H28L22 14V11M9 18V22L2 26H30L23 22V18M8 26V30H24V26'
            fill='none'
            stroke='currentColor'
          />
          <path d='M14 12H18V15H14ZM14 19H18V22H14Z' fill='currentColor' />
        </svg>
        <strong>{t('games.wendao.towerSeal.title')}</strong>
        <span>{t('games.wendao.towerSeal.daily')}</span>
        <span aria-hidden='true'>{open ? '−' : '＋'}</span>
      </button>
      <div id={id} hidden={!open}>
        {open && <SealSession {...props} {...sessionProps} />}
      </div>
    </section>
  );
}

const TowerSealCard = React.memo(function TowerSealCard(props) {
  const userId = useSealUserId();
  if (
    userId === null ||
    typeof props.get !== 'function' ||
    typeof props.post !== 'function'
  )
    return null;
  return <SealPanel key={userId} {...props} userId={userId} />;
});

export default TowerSealCard;
