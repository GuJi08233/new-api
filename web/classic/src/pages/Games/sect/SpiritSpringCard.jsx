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

import React from 'react';
import { Droplets, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSectText } from './parts';
import './spirit_spring.css';

const EVENT_KEYS = {
  watch_sword: 'wendao.spiritSpring.event.watchSword',
  hear_pine: 'wendao.spiritSpring.event.hearPine',
  gather_qi: 'wendao.spiritSpring.event.gatherQi',
  flash_insight: 'wendao.spiritSpring.event.flashInsight',
};

const RESOURCE_KEYS = [
  ['stone', '灵石'],
  ['herb', '灵草'],
  ['ore', '玄铁'],
  ['rep', '声望'],
];

const SpiritSpringCard = ({ sect, busy, act }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const spring = sect?.spirit_spring || {};
  const drawn = Boolean(spring.drawn_today);
  const nextStreak = Math.min(7, Math.max(1, spring.next_streak || 1));
  const activeStreak = drawn ? Math.min(7, spring.streak || nextStreak) : 0;
  const report = spring.last_report;
  const disciple = report?.disciple_name ? text.name(report.disciple_name) : '';

  const draw = () => {
    if (busy || drawn || !spring.day) return;
    act('spring_draw', { expected_day: spring.day });
  };

  return (
    <section className='sc-spirit-spring' data-motion='lite'>
      <div className='sc-spirit-spring-head'>
        <div className='sc-spirit-spring-title'>
          <span className='sc-spirit-spring-icon' aria-hidden='true'>
            <Droplets size={18} />
          </span>
          <div>
            <h4>{t('wendao.spiritSpring.title')}</h4>
            <p>{t('wendao.spiritSpring.subtitle')}</p>
          </div>
        </div>
        <span className='sc-spirit-spring-day'>
          {t('wendao.spiritSpring.day', { day: spring.day })}
        </span>
      </div>
      <div
        className='sc-spirit-spring-streak'
        aria-label={t('wendao.spiritSpring.streak')}
      >
        {Array.from({ length: 7 }, (_, index) => {
          const day = index + 1;
          const purple = day === 7;
          return (
            <span
              key={day}
              className={`sc-spirit-spring-mark${
                day <= activeStreak ? ' is-active' : ''
              }${purple ? ' is-purple' : ''}`}
            >
              <b>{day}</b>
              {purple && <em>{t('wendao.spiritSpring.purple')}</em>}
            </span>
          );
        })}
      </div>
      <div className='sc-spirit-spring-reward'>
        <span>{t('wendao.spiritSpring.preview', { day: nextStreak })}</span>
        <div className='sc-spirit-spring-resources'>
          {RESOURCE_KEYS.map(([key, label]) => (
            <span key={key}>
              {t(label)} +{spring.preview?.[key] || 0}
            </span>
          ))}
        </div>
      </div>
      <button
        type='button'
        className='sc-spirit-spring-draw'
        disabled={busy || drawn}
        onClick={draw}
      >
        <Sparkles size={16} />
        {drawn ? t('wendao.spiritSpring.drawn') : t('wendao.spiritSpring.draw')}
      </button>
      {report && disciple && (
        <div className='sc-spirit-spring-report' role='status'>
          <strong>{t('wendao.spiritSpring.reportTitle')}</strong>
          <p>
            {t('wendao.spiritSpring.report', {
              name: disciple,
              event: t(
                EVENT_KEYS[report.event] ||
                  'wendao.spiritSpring.event.flashInsight',
              ),
            })}
          </p>
          {report.exp > 0 && (
            <span>{t('wendao.spiritSpring.exp', { n: report.exp })}</span>
          )}
          {report.gain &&
            RESOURCE_KEYS.map(([key, label]) =>
              report.gain[key] ? (
                <span key={key}>
                  {t('wendao.spiritSpring.resourceGain', {
                    name: t(label),
                    n: report.gain[key],
                  })}
                </span>
              ) : null,
            )}
        </div>
      )}
      {report && !disciple && (
        <p className='sc-spirit-spring-empty'>
          {t('wendao.spiritSpring.noDisciple')}
        </p>
      )}
    </section>
  );
};

export default React.memo(SpiritSpringCard);
