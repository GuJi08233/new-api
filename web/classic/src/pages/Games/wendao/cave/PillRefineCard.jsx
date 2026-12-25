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
import { Flame, Leaf, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './pill_refine.css';

const HERBS = [
  { yinYang: '+2', tone: 'yang' },
  { yinYang: '−2', tone: 'yin' },
  { yinYang: '+1', tone: 'warm' },
  { yinYang: '−1', tone: 'cool' },
  { yinYang: '0', tone: 'neutral' },
];
const FIRES = [0, 1];
const HINTS = ['cold', 'balanced', 'hot'];
const GRADES = ['nine_turn', 'upper', 'dregs'];

function validView(view) {
  if (!view || typeof view.day !== 'string' || !Array.isArray(view.probes))
    return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(view.day) || view.probes.length > 2)
    return false;
  if (
    typeof view.done !== 'boolean' ||
    !Number.isSafeInteger(view.solves) ||
    view.solves < 0 ||
    (view.full !== undefined && typeof view.full !== 'boolean')
  )
    return false;
  const validReward = (reward) => {
    if (!reward || typeof reward !== 'object' || !reward.gain || typeof reward.gain !== 'object')
      return false;
    const { stone = 0, herb = 0, ore = 0, rep = 0 } = reward.gain;
    return (
      [stone, herb, ore, rep, reward.essence].every(
        (value) => Number.isSafeInteger(value) && value >= 0,
      ) &&
      typeof reward.exp === 'number' &&
      Number.isFinite(reward.exp) &&
      reward.exp >= 0 &&
      (reward.capped === undefined || typeof reward.capped === 'boolean')
    );
  };
  if (
    view.target_herbs !== undefined &&
    (!Array.isArray(view.target_herbs) ||
      view.target_herbs.length !== 3 ||
      new Set(view.target_herbs).size !== 3 ||
      !view.target_herbs.every(
        (herb) => Number.isSafeInteger(herb) && herb >= 0 && herb < 5,
      ))
  )
    return false;
  if (
    view.target_fire !== undefined &&
    view.target_fire !== 0 &&
    view.target_fire !== 1
  )
    return false;
  if (view.grade !== undefined && !GRADES.includes(view.grade)) return false;
  if (view.reward !== undefined && !validReward(view.reward)) return false;
  return view.probes.every(
    (probe) =>
      Array.isArray(probe.herbs) &&
      probe.herbs.length === 3 &&
      new Set(probe.herbs).size === 3 &&
      probe.herbs.every((herb) => Number.isInteger(herb) && herb >= 0 && herb < 5) &&
      (probe.fire === 0 || probe.fire === 1) &&
      Number.isInteger(probe.herb_matches) &&
      probe.herb_matches >= 1 &&
      probe.herb_matches <= 3 &&
      typeof probe.fire_match === 'boolean' &&
      HINTS.includes(probe.balance_hint),
  );
}

const PillRefineCard = React.memo(function PillRefineCard({
  view,
  act,
  busy = false,
}) {
  const { t } = useTranslation();
  const [herbs, setHerbs] = useState([]);
  const [fire, setFire] = useState(0);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef(false);
  const active = useRef(false);

  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  if (!validView(view)) return null;
  const done = view.done;
  const locked = busy || submitting || Boolean(view.full);
  const canProbe = !done && view.probes.length < 2 && herbs.length === 3;

  const submit = async (action) => {
    if (
      !active.current ||
      pending.current ||
      locked ||
      typeof act !== 'function' ||
      (action === 'pill_refine_probe' && !canProbe)
    )
      return;
    pending.current = true;
    setSubmitting(true);
    setError(null);
    const index = action === 'pill_refine_probe' ? `probe:${view.probes.length + 1}` : 'settle';
    try {
      const response = await act(action, {
        herbs: [...herbs],
        fire,
        expected_day: view.day,
        request_id: `pill-refine:${view.day}:${index}`,
      });
      if (active.current && response?.error) setError(response.error);
    } catch {
      if (active.current) setError('');
    } finally {
      pending.current = false;
      if (active.current) setSubmitting(false);
    }
  };

  return (
    <section className='wd-pill-refine' data-testid='pill-refine-card'>
      <header className='wd-pill-refine-head'>
        <div>
          <span className='wd-pill-refine-kicker'>⚗️ {t('games.wendao.pillRefine.kicker')}</span>
          <h5><Sparkles size={17} aria-hidden='true' /> {t('games.wendao.pillRefine.title')}</h5>
          <p>{t('games.wendao.pillRefine.subtitle')}</p>
        </div>
        <span className='wd-pill-refine-count'>
          {done ? t('games.wendao.pillRefine.settled') : t('games.wendao.pillRefine.probesLeft', { n: 2 - view.probes.length })}
        </span>
      </header>

      {!done && <p className='wd-pill-refine-rule'>{t('games.wendao.pillRefine.rule')}</p>}
      {view.full && !done && <p className='wd-pill-refine-alert' role='status'>{t('games.wendao.pillRefine.storageFull')}</p>}

      <div className='wd-pill-refine-herbs' role='group' aria-label={t('games.wendao.pillRefine.selectHerbs')}>
        {HERBS.map((herb, index) => {
          const selected = herbs.includes(index);
          return (
            <button
              type='button'
              key={index}
              className={`wd-pill-refine-herb is-${herb.tone}${selected ? ' is-selected' : ''}`}
              aria-pressed={selected}
              disabled={locked || done}
              onClick={() =>
                setHerbs((current) =>
                  selected
                    ? current.filter((value) => value !== index)
                    : current.length < 3
                      ? [...current, index]
                      : current,
                )
              }
            >
              <Leaf size={16} aria-hidden='true' />
              <strong>{t(`games.wendao.pillRefine.herb.${index}`)}</strong>
              <span>{herb.yinYang} {t('games.wendao.pillRefine.yinYang')}</span>
            </button>
          );
        })}
      </div>

      <div className='wd-pill-refine-fire' role='radiogroup' aria-label={t('games.wendao.pillRefine.fire')}>
        {FIRES.map((value) => (
          <button
            type='button'
            role='radio'
            key={value}
            aria-checked={fire === value}
            className={fire === value ? 'is-selected' : ''}
            disabled={locked || done}
            onClick={() => setFire(value)}
          >
            <Flame size={15} aria-hidden='true' />
            {t(`games.wendao.pillRefine.fire.${value}`)}
          </button>
        ))}
      </div>

      {!done && (
        <div className='wd-pill-refine-actions'>
          <button type='button' disabled={locked || !canProbe} onClick={() => submit('pill_refine_probe')}>
            {t('games.wendao.pillRefine.probe')}
          </button>
          <button type='button' className='is-primary' disabled={locked || herbs.length !== 3} onClick={() => submit('pill_refine_settle')}>
            {t('games.wendao.pillRefine.settle')}
          </button>
        </div>
      )}

      {error !== null && <p className='wd-pill-refine-alert' role='alert'>{error || t('games.wendao.pillRefine.retry')}</p>}

      {view.probes.length > 0 && (
        <div className='wd-pill-refine-report' aria-live='polite'>
          <strong>{t('games.wendao.pillRefine.report')}</strong>
          {view.probes.map((probe, index) => (
            <div className='wd-pill-refine-row' key={index}>
              <span>{t('games.wendao.pillRefine.step', { n: index + 1 })}</span>
              <span>{t('games.wendao.pillRefine.herbMatches', { n: probe.herb_matches })}</span>
              <span>{probe.fire_match ? t('games.wendao.pillRefine.fireMatch') : t('games.wendao.pillRefine.fireMiss')}</span>
              <span>{t(`games.wendao.pillRefine.balance.${probe.balance_hint}`)}</span>
            </div>
          ))}
        </div>
      )}

      {done && view.target_herbs && view.target_fire !== undefined && (
        <div className='wd-pill-refine-result' data-testid='pill-refine-result'>
          <strong>{t('games.wendao.pillRefine.recipe')}</strong>
          <span>{view.target_herbs.map((herb) => t(`games.wendao.pillRefine.herb.${herb}`)).join(' · ')}</span>
          <span>{t(`games.wendao.pillRefine.fire.${view.target_fire}`)}</span>
          <b>{t(`games.wendao.pillRefine.grade.${GRADES.includes(view.grade) ? view.grade : 'dregs'}`)}</b>
          {view.reward && <span>{t('games.wendao.pillRefine.reward', { stone: view.reward.gain?.stone || 0, herb: view.reward.gain?.herb || 0, exp: view.reward.exp || 0, essence: view.reward.essence || 0 })}</span>}
        </div>
      )}
    </section>
  );
});

export default PillRefineCard;
