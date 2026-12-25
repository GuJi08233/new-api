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

import React, { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WendaoPanelContext, useWendaoNow, useWendaoState } from '../context';
import './array_tuning.css';

const maxSteps = 12;
const elements = ['metal', 'wood', 'water', 'fire', 'earth'];
const isElement = (value) =>
  Number.isInteger(value) && value >= 0 && value < elements.length;
const glyphs = [
  'M3 9l5-5h8l5 5-9 12zM3 9h18M8 4l-1 5 5 12 5-12-1-5M7 9l5-5 5 5',
  'M5 18C1 10 9 5 20 3c0 11-4 19-13 16M3 22 16 8M10 15v-5m0 5h6',
  'M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13zM8 15q0 3 3 4',
  'M9 21c-6-2-7-8-3-13q0 4 2 4c4-4 4-7 3-10q6 4 5 10 2-1 2-4c5 6 3 11-3 13q2-4-3-7-4 3-3 7z',
  'M2 18 9 5l5 9 3-5 5 9H2zm4 3h12M6 11l3 1 2-2',
];
const points = [
  [150, 46],
  [249, 118],
  [211, 234],
  [89, 234],
  [51, 118],
];

function ElementGlyph({ element }) {
  return (
    <svg
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.7'
      strokeLinejoin='round'
      strokeLinecap='round'
      aria-hidden='true'
    >
      <path d={glyphs[element]} />
    </svg>
  );
}

// 五瓣云纹、内外刻度与阵眼共用同一圆心。仅为最后一次点击点亮两条相邻的弦。
const dial = (
  <g>
    <circle cx='150' cy='150' r='144' strokeWidth='2' />
    <circle
      cx='150'
      cy='150'
      r='139'
      strokeDasharray='1.4 5.88'
      strokeWidth='5'
    />
    <circle cx='150' cy='150' r='131' />
    <circle cx='150' cy='150' r='104' strokeOpacity='.52' />
    <circle cx='150' cy='150' r='58' strokeDasharray='2 5.29' />
    {points.map((_, i) => (
      <g key={i} transform={`rotate(${i * 72 + 36} 150 150)`}>
        <path d='M150 12l5 9-5 9-5-9z' fill='#ffda91' />
        <path d='M150 36q-11 15-27 13t-6-13q8-4 9 4M150 36q11 15 27 13t6-13q-8-4-9 4' />
        <path
          d='M150 46v38m-7-29 7 7 7-7M111 95q24 2 39-18 15 20 39 18'
          strokeOpacity='.6'
        />
        <circle cx='150' cy='88' r='2.5' fill='#b9ffdd' />
      </g>
    ))}
    <polygon points={points.join(' ')} strokeWidth='2' />
    <path d='M150 46 211 234 51 118 249 118 89 234Z' strokeOpacity='.45' />
  </g>
);

function linkedNodes(index) {
  return [(index + 4) % 5, index, (index + 1) % 5];
}

function ArrayBoard({ tuning, busy, act }) {
  const { t } = useTranslation();
  const { day, target, solved, solves, milestones, full } = tuning;
  const [steps, setSteps] = useState([]);
  const pending = useRef(false);
  const names = elements.map((key) => t(`wendao.arrayTuning.element.${key}`));
  const nodes = [...tuning.nodes];
  if (solved) {
    nodes.fill(target);
  } else {
    for (const i of steps) {
      for (const j of linkedNodes(i)) {
        nodes[j] = (nodes[j] + 1) % 5;
      }
    }
  }
  const matches = nodes.filter((element) => element === target).length;
  const ready = matches === 5 && steps.length > 0;
  const moving = steps.length && !solved ? linkedNodes(steps.at(-1)) : [];
  const locked = busy || solved || ready || steps.length >= maxSteps;

  const submit = async () => {
    if (busy || pending.current || solved || full || !ready) return;
    pending.current = true;
    try {
      await act('tune_array', { steps, expected_day: day });
    } finally {
      pending.current = false;
    }
  };

  return (
    <div className='cv-array-body'>
      <div
        className='cv-array-wheel'
        role='group'
        aria-label={t('wendao.arrayTuning.target', { element: names[target] })}
      >
        <svg
          className='cv-array-dial'
          viewBox='0 0 300 300'
          fill='none'
          stroke='#d4b781'
          aria-hidden='true'
        >
          {dial}
          {moving.length > 0 && (
            <path
              key={steps.length}
              className='cv-array-pulse'
              d={`M${moving.map((i) => points[i]).join(' ')}`}
            />
          )}
        </svg>
        <div className='cv-array-center' aria-hidden='true'>
          <ElementGlyph element={target} />
          <strong>{names[target]}</strong>
        </div>
        {nodes.map((element, i) => (
          <button
            key={i}
            type='button'
            className={`cv-array-node is-${elements[element]}`}
            style={{
              left: `${points[i][0] / 3}%`,
              top: `${points[i][1] / 3}%`,
            }}
            aria-label={t('wendao.arrayTuning.node', {
              n: i + 1,
              element: names[element],
            })}
            disabled={locked}
            onClick={() => {
              if (locked || pending.current) return;
              setSteps((prev) =>
                prev.length < maxSteps ? [...prev, i] : prev,
              );
            }}
          >
            <span
              key={element}
              className={moving.includes(i) ? 'cv-array-turn' : undefined}
            >
              <ElementGlyph element={element} />
            </span>
            {names[element]}
            {element === target && <b aria-hidden='true'>✓</b>}
          </button>
        ))}
      </div>
      <div className='cv-array-guide'>
        <strong>
          {t('wendao.arrayTuning.target', { element: names[target] })}
        </strong>
        {solved ? (
          <p className='cv-array-done' role='status'>
            {t('wendao.arrayTuning.done', { n: tuning.stone })}
          </p>
        ) : (
          <>
            <p>{t('wendao.arrayTuning.rule')}</p>
            <div className='cv-array-cycle'>{names.join(' → ')} ↻</div>
            <div
              className='cv-array-count'
              aria-live='polite'
              aria-atomic='true'
            >
              <span>
                {t('wendao.arrayTuning.steps', {
                  n: steps.length,
                  max: maxSteps,
                })}
              </span>
              <span>{t('wendao.arrayTuning.aligned', { n: matches })}</span>
            </div>
            {full && (
              <p role='alert'>
                {t('wendao.arrayTuning.full', { n: tuning.stone })}
              </p>
            )}
            {!ready && steps.length === maxSteps && (
              <p role='status'>{t('wendao.arrayTuning.limit')}</p>
            )}
            <div className='cv-array-actions'>
              <button
                type='button'
                disabled={busy || !steps.length}
                onClick={() => setSteps([])}
              >
                {t('wendao.arrayTuning.reset')}
              </button>
              <button
                type='button'
                disabled={busy || full || !ready}
                onClick={submit}
              >
                {t('wendao.arrayTuning.submit')}
              </button>
            </div>
          </>
        )}
        <div className='cv-array-badges'>
          <span>{t('wendao.arrayTuning.total', { n: solves })}</span>
          {milestones.map(({ at, lit }) => (
            <span
              key={at}
              role='img'
              className={lit ? 'is-lit' : undefined}
              aria-label={
                lit
                  ? t('wendao.arrayTuning.lit', { n: at })
                  : t('wendao.arrayTuning.locked', { n: at })
              }
            >
              {lit ? '◆' : '◇'} {at}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const ArrayTuningCard = React.memo(function ArrayTuningCard({
  tuning,
  act,
  busy,
}) {
  const { t } = useTranslation();
  const { isActive } = useContext(WendaoPanelContext);
  const { syncTravelHero, heroState } = useWendaoState() ?? {};
  const start = Date.parse(tuning?.day);
  const validDay =
    Number.isFinite(start) &&
    new Date(start).toISOString().slice(0, 10) === tuning.day;
  const expired = useWendaoNow(
    (now) => validDay && now >= start / 1000 + 86400,
  );
  useEffect(() => {
    if (expired && isActive && !busy) syncTravelHero?.({ summary: true });
  }, [expired, isActive, busy, syncTravelHero]);

  if (
    !validDay ||
    !Array.isArray(tuning.nodes) ||
    tuning.nodes.length !== 5 ||
    !tuning.nodes.every(isElement) ||
    !isElement(tuning.target) ||
    !Array.isArray(tuning.milestones) ||
    !tuning.milestones.every(
      (badge) => Number.isInteger(badge?.at) && typeof badge.lit === 'boolean',
    )
  ) {
    return null;
  }
  const title = t('wendao.arrayTuning.title');
  return (
    <section className='cv-array' aria-label={title}>
      <header>
        <strong>{title}</strong>
        {!expired && !tuning.solved && (
          <span>{t('wendao.arrayTuning.reward', { n: tuning.stone })}</span>
        )}
      </header>
      {expired ? (
        <button
          className='cv-array-refresh'
          type='button'
          disabled={busy || heroState?.loading || !syncTravelHero}
          onClick={() => syncTravelHero({ summary: true })}
        >
          {t('wendao.arrayTuning.refresh')}
        </button>
      ) : (
        <ArrayBoard
          key={`${tuning.day}:${tuning.target}:${tuning.nodes.join('')}`}
          tuning={tuning}
          busy={busy}
          act={act}
        />
      )}
      <footer>{t('wendao.arrayTuning.daily')}</footer>
    </section>
  );
});

export default ArrayTuningCard;
