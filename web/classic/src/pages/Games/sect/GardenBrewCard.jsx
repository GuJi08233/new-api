/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Award, ChevronDown, ChevronUp, Lock, Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './garden_brew.css';

const ELEMENTS = 5;
const LIMIT = 4;

function newBrewRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto?.getRandomValues?.(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function validView(view, now) {
  if (!view?.day || view.clock_stale || !Array.isArray(view.ingredients)) return false;
  const start = Date.parse(`${view.day}T00:00:00Z`) / 1000;
  if (!Number.isFinite(start) || now < start || now >= start + 86400) return false;
  if (view.reset_at !== undefined && now >= view.reset_at) return false;
  if (
    view.ingredients.length !== 3 ||
    view.ingredients.some((element) =>
      !Number.isInteger(element) || element < 0 || element >= ELEMENTS,
    ) ||
    new Set(view.ingredients).size !== 3
  ) {
    return false;
  }
  return Array.isArray(view.attempts) && view.attempts.length <= LIMIT;
}

const HeatIcon = ({ value }) => {
  if (value < 0) return <ChevronDown size={14} aria-hidden='true' />;
  if (value > 0) return <ChevronUp size={14} aria-hidden='true' />;
  return <span aria-hidden='true'>●</span>;
};

const DailyBrew = React.memo(function DailyBrew({ view, busy, act }) {
  const { t } = useTranslation();
  const [ratios, setRatios] = useState([3, 3, 4]);
  const [pending, setPending] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const total = ratios.reduce((sum, value) => sum + value, 0);
  const validTotal = total === 10;
  const attempts = view.attempts || [];
  const done = Boolean(view.done);
  const full = Boolean(view.full);

  useEffect(() => {
    setRatios([3, 3, 4]);
    setPending(null);
  }, [view.day]);

  const names = useMemo(
    () => view.ingredients.map((element) => t(`wendao.gardenBrew.ingredient.${element}`)),
    [t, view.ingredients],
  );

  const changeRatio = (index, delta) => {
    setRatios((current) => {
      const next = [...current];
      next[index] = Math.min(8, Math.max(1, next[index] + delta));
      return next;
    });
  };

  const submit = async () => {
    if (busy || isSubmitting || submittingRef.current || done || full || !validTotal) return;
    const requestId = pending || newBrewRequestId();
    submittingRef.current = true;
    setIsSubmitting(true);
    if (!pending) setPending(requestId);
    try {
      const success = await act('garden_brew', {
        ratios,
        expected_day: view.day,
        request_id: requestId,
      });
      if (success) setPending(null);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <section
      className='sc-brew'
      aria-label={t('wendao.gardenBrew.title')}
      aria-busy={busy || isSubmitting}
    >
      <header className='sc-brew-head'>
        <div>
          <h4>{t('wendao.gardenBrew.title')}</h4>
          <p>{t('wendao.gardenBrew.rule')}</p>
        </div>
        <strong>{t('wendao.gardenBrew.left', { n: Math.max(0, LIMIT - attempts.length) })}</strong>
      </header>
      <div className='sc-brew-ingredients' role='list' aria-label={t('wendao.gardenBrew.ingredients')}>
        {view.ingredients.map((element, index) => (
          <div className='sc-brew-ingredient' key={`${view.day}-${element}`} role='listitem'>
            <span className={`sc-brew-element is-element-${element}`} aria-hidden='true'>
              {element + 1}
            </span>
            <strong>{names[index]}</strong>
            <label htmlFor={`garden-brew-ratio-${index}`}>
              {t('wendao.gardenBrew.ratio', { n: ratios[index] })}
            </label>
            <input
              id={`garden-brew-ratio-${index}`}
              type='range'
              min='1'
              max='8'
              value={ratios[index]}
              disabled={busy || done || full}
              onChange={(event) =>
                setRatios((current) => {
                  const next = [...current];
                  next[index] = Number(event.target.value);
                  return next;
                })
              }
            />
            <div className='sc-brew-adjust'>
              <button
                type='button'
                aria-label={t('wendao.gardenBrew.decrease', { name: names[index] })}
                disabled={busy || done || full || ratios[index] <= 1}
                onClick={() => changeRatio(index, -1)}
              >
                <Minus size={16} aria-hidden='true' />
              </button>
              <b aria-live='polite'>{ratios[index]}</b>
              <button
                type='button'
                aria-label={t('wendao.gardenBrew.increase', { name: names[index] })}
                disabled={busy || done || full || ratios[index] >= 8}
                onClick={() => changeRatio(index, 1)}
              >
                <Plus size={16} aria-hidden='true' />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className='sc-brew-summary' role='status' aria-atomic='true'>
        <strong className={validTotal ? 'is-valid' : 'is-invalid'}>
          {t('wendao.gardenBrew.total', { n: total })}
        </strong>
        {!validTotal && <span>{t('wendao.gardenBrew.totalHint')}</span>}
        {full && <span>{t('wendao.gardenBrew.full')}</span>}
      </div>
      {!done && (
        <button
          className='sc-brew-submit'
          type='button'
          disabled={busy || isSubmitting || full || !validTotal}
          onClick={submit}
        >
          {busy || isSubmitting
            ? t('wendao.gardenBrew.submitting')
            : t('wendao.gardenBrew.submit')}
        </button>
      )}
      {done && (
        <div className='sc-brew-result'>
          <strong>{view.solved ? t('wendao.gardenBrew.solved') : t('wendao.gardenBrew.failed')}</strong>
          {view.target && (
            <span>{t('wendao.gardenBrew.target', { values: view.target.join(' · ') })}</span>
          )}
          {view.reward && <span>{t('wendao.gardenBrew.reward', { n: view.reward.gain?.herb || 0 })}</span>}
        </div>
      )}
      <div className='sc-brew-history'>
        <h5>{t('wendao.gardenBrew.history')}</h5>
        {attempts.length === 0 ? (
          <p>{t('wendao.gardenBrew.targetHidden')}</p>
        ) : (
          <ol>
            {attempts.map((attempt, index) => (
              <li key={`${view.day}-${index}`}>
                <b>{t('wendao.gardenBrew.trial', { n: index + 1 })}</b>
                <span className='sc-brew-history-ratios'>{attempt.ratios?.join(' · ')}</span>
                <span className='sc-brew-heat-list'>
                  {(attempt.heat || []).map((heat, heatIndex) => (
                    <span className={`is-heat-${heat}`} key={heatIndex}>
                      <HeatIcon value={heat} />
                      {t(`wendao.gardenBrew.heat.${heat}`)}
                    </span>
                  ))}
                </span>
                <em>{t('wendao.gardenBrew.score', { n: attempt.fit })}</em>
              </li>
            ))}
          </ol>
        )}
      </div>
      <ul className='sc-brew-badges'>
        {(view.milestones || [3, 10, 25]).map((target) => {
          const earned = (view.count || 0) >= target;
          const Icon = earned ? Award : Lock;
          return (
            <li key={target} className={earned ? 'is-earned' : ''}>
              <Icon size={16} aria-hidden='true' />
              <span>{t(`wendao.gardenBrew.badge.${target}`)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
});

function GardenBrewCardView({ sect, now, busy, act }) {
  const view = sect?.garden_brew;
  if (!validView(view, now) || sect.founded === false) return null;
  return <DailyBrew key={view.day} view={view} busy={busy} act={act} />;
}

const GardenBrewCard = React.memo(
  GardenBrewCardView,
  (previous, next) => {
    if (
      previous.sect?.garden_brew !== next.sect?.garden_brew ||
      previous.sect?.founded !== next.sect?.founded ||
      previous.busy !== next.busy ||
      previous.act !== next.act
    ) {
      return false;
    }
    return validView(previous.sect?.garden_brew, previous.now) === validView(next.sect?.garden_brew, next.now);
  },
);

export default GardenBrewCard;
