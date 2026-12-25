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

import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Droplets,
  Flame,
  Gem,
  Hammer,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './forge_temper.css';

const techniques = {
  gentle: { icon: Flame, heat: 6, purity: 16, clean: 2 },
  fierce: { icon: Hammer, heat: 18, purity: 6, clean: 8 },
  quench: { icon: Droplets, heat: -14, purity: 8, clean: 7 },
  steady: { icon: Gem, heat: 1, purity: 4, clean: 14 },
};
const payouts = {
  iron: [20, 6, 2],
  steel: [32, 10, 4],
  spirit: [48, 16, 6],
  masterwork: [68, 24, 9],
};
const seals = [1, 3, 10, 25];

function validTemper(view) {
  if (!view || typeof view.day !== 'string') return false;
  const { day, steps, hint, done, full, solves, milestones } = view;
  const date = Date.parse(day);
  if (
    !Number.isFinite(date) ||
    new Date(date).toISOString().slice(0, 10) !== day ||
    !Array.isArray(steps) ||
    steps.length > 3 ||
    done !== (steps.length === 3) ||
    !['cold', 'warm', 'sweet', 'hot', 'scorch'].includes(hint) ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isSafeInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== seals.length ||
    !milestones.every((m, i) => {
      const lit = solves >= seals[i];
      return m?.at === seals[i] && m.lit === lit;
    })
  )
    return false;
  let temperature = 50;
  let purity = 40;
  let impurity = 30;
  for (const step of steps) {
    if (typeof step !== 'string' || !Object.hasOwn(techniques, step))
      return false;
    const move = techniques[step];
    temperature = Math.min(100, temperature + move.heat);
    purity += move.purity;
    impurity = Math.max(0, impurity - move.clean);
  }
  if (
    view.temperature !== temperature ||
    view.purity !== purity ||
    view.impurity !== impurity
  )
    return false;
  // 前两步只渲染炉况与卦象，不能把多余字段当作结算。
  if (!done) return true;
  const { target, grade, reward } = view;
  if (
    full ||
    !Number.isInteger(target) ||
    target < 35 ||
    target > 85 ||
    typeof grade !== 'string' ||
    !Object.hasOwn(payouts, grade) ||
    !reward?.gain ||
    typeof reward.gain !== 'object' ||
    Array.isArray(reward.gain) ||
    Object.keys(reward.gain).some((key) => !['stone', 'ore'].includes(key)) ||
    (reward.capped !== undefined && typeof reward.capped !== 'boolean')
  )
    return false;
  // 火候按三度分组，品阶按实际温差结算。两者都必须与本炉的第三步相符。
  const offset = temperature - Math.round(target / 3) * 3;
  let expectedHint = 'scorch';
  if (offset < -12) expectedHint = 'cold';
  else if (offset < -4) expectedHint = 'warm';
  else if (offset <= 4) expectedHint = 'sweet';
  else if (offset <= 12) expectedHint = 'hot';
  const diff = Math.abs(temperature - target);
  const score = purity - impurity - 2 * diff;
  let expectedGrade = 'iron';
  if (diff <= 5 && score >= 49) expectedGrade = 'masterwork';
  else if (score >= 34) expectedGrade = 'spirit';
  else if (score >= 14) expectedGrade = 'steel';
  if (
    hint !== expectedHint ||
    grade !== expectedGrade ||
    (solves === 0 && (grade === 'spirit' || grade === 'masterwork'))
  )
    return false;
  const { stone = 0, ore = 0 } = reward.gain;
  const stored = [stone, ore, reward.essence];
  const limits = payouts[grade];
  return (
    stored.every((n, i) => Number.isInteger(n) && n >= 0 && n <= limits[i]) &&
    stored.some((n) => n > 0) &&
    Boolean(reward.capped) === stored.some((n, i) => n < limits[i])
  );
}

function FireControls({ view, act, busy }) {
  const { day, steps, temperature, impurity } = view;
  const { t } = useTranslation();
  const pending = useRef(false);
  const active = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const locked = Boolean(busy || submitting || typeof act !== 'function');

  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function temper(action) {
    if (!active.current || locked || pending.current) return;
    pending.current = true;
    setError(null);
    setSubmitting(true);
    try {
      // 同一炉次、同一步只用一个编号，断网后换手法也不能误扣下一步。
      const data = await act('forge_temper_trial', {
        action,
        expected_day: day,
        request_id: `forge-temper:${day}:${steps.length + 1}`,
      });
      if (active.current && (!data || data.error))
        setError(typeof data?.error === 'string' ? data.error : '');
    } catch {
      if (active.current) setError('');
    } finally {
      pending.current = false;
      if (active.current) setSubmitting(false);
    }
  }

  return (
    <>
      <div className='wd-temper-controls' aria-busy={submitting}>
        {Object.entries(techniques).map(
          ([action, { icon: Icon, heat, purity, clean }]) => (
            <button
              key={action}
              type='button'
              data-technique={action}
              disabled={locked}
              onClick={() => temper(action)}
            >
              <strong>
                <Icon size={16} aria-hidden='true' />
                {t(`wendao.forgeTemper.action.${action}`)}
              </strong>
              <span>
                {heat > 0 ? '+' : ''}
                {Math.min(heat, 100 - temperature)}°
              </span>
              <small>
                {t('wendao.forgeTemper.effect', {
                  purity,
                  clean: Math.min(clean, impurity),
                })}
              </small>
            </button>
          ),
        )}
      </div>
      {error !== null && (
        <p role='alert'>{error || t('wendao.forgeTemper.retry')}</p>
      )}
    </>
  );
}

const ForgeTemperCard = React.memo(function ForgeTemperCard({
  view,
  act,
  busy = false,
}) {
  const { t } = useTranslation();
  if (!validTemper(view)) return null;
  const {
    day,
    steps,
    temperature,
    purity,
    impurity,
    hint,
    full,
    done,
    solves,
    milestones,
  } = view;
  const grade = done ? t(`wendao.forgeTemper.grade.${view.grade}`) : '';
  return (
    <details className='wd-temper'>
      <summary>
        <Flame size={22} aria-hidden='true' />
        <strong>{t('wendao.forgeTemper.title')}</strong>
        <span>
          {done ? grade : t('wendao.forgeTemper.progress', { n: steps.length })}
        </span>
        <ChevronDown size={16} aria-hidden='true' />
      </summary>
      <div className='wd-temper-body'>
        {!done && <p>{t('wendao.forgeTemper.rule')}</p>}
        <div className='wd-temper-hearth' aria-live='polite' aria-atomic='true'>
          <div className='wd-temper-reading'>
            <span>
              {t('wendao.forgeTemper.heat')} <b>{temperature}°</b>
            </span>
            <strong data-hint={hint}>
              {t(`wendao.forgeTemper.hint.${hint}`)}
            </strong>
          </div>
          <div className='wd-temper-scale' aria-hidden='true'>
            <i style={{ '--heat': `${temperature}%` }} />
          </div>
          <div className='wd-temper-stats'>
            <label>
              {t('wendao.forgeTemper.purity')} <b>{purity}</b>
              <meter min='0' max='100' value={purity} />
            </label>
            <label>
              {t('wendao.forgeTemper.impurity')} <b>{impurity}</b>
              <meter min='0' max='30' value={impurity} />
            </label>
          </div>
        </div>
        {steps.length > 0 && (
          <ol
            className='wd-temper-history'
            aria-label={t('wendao.forgeTemper.history')}
          >
            {steps.map((action, index) => (
              <li key={index}>
                {index + 1} · {t(`wendao.forgeTemper.action.${action}`)}
              </li>
            ))}
          </ol>
        )}
        {done ? (
          <div className='wd-temper-report' role='status'>
            <strong>{grade}</strong>
            <div>
              <b>{t('wendao.forgeTemper.target', { n: view.target })}</b>
              <p>
                {t('wendao.forgeTemper.reward', {
                  stone: view.reward.gain.stone ?? 0,
                  ore: view.reward.gain.ore ?? 0,
                  essence: view.reward.essence,
                })}
              </p>
              {view.reward.capped && (
                <small>{t('wendao.forgeTemper.capped')}</small>
              )}
            </div>
          </div>
        ) : (
          <>
            {full && <p role='status'>{t('wendao.forgeTemper.full')}</p>}
            <FireControls
              key={`${day}:${steps.length}`}
              view={view}
              busy={busy || full}
              act={act}
            />
          </>
        )}
        <div className='wd-temper-seals'>
          <span>{t('wendao.forgeTemper.seals', { n: solves })}</span>
          {milestones.map(({ at, lit }) => (
            <b
              key={at}
              role='img'
              data-lit={lit}
              aria-label={
                lit
                  ? t('wendao.forgeTemper.lit', { n: at })
                  : t('wendao.forgeTemper.locked', { n: at })
              }
            >
              <Sparkles size={13} aria-hidden='true' /> {at}
            </b>
          ))}
        </div>
      </div>
    </details>
  );
});

export default ForgeTemperCard;
