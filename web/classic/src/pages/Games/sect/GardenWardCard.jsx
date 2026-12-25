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
import React, { useState } from 'react';
import { Award, Droplet, Lock, ScrollText, Sun } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './garden_ward.css';

const remedies = [ScrollText, Sun, Droplet];

// 三幅虫谱只绘制一次。虫种与克制药剂使用同一编号，畦田顺序由服务端每日轮换。
const pests = [
  <g key='aphid' transform='rotate(-28 32 32)'>
    <path d='M29 15 23 5m12 10 7-10M23 27l-9-5-4-7m12 20-12-1-4 5m17 4-9 5-1 7m28-28 9-5 4-7M42 35l12-1 4 5M41 43l9 5 1 7' />
    <circle cx='32' cy='20' r='8' fill='currentColor' />
    <path
      d='M32 23c-14 0-24 32 0 32s14-32 0-32Z'
      fill='var(--wd-acc-green, #719450)'
    />
    <path d='M25 33q7 4 14 0m-16 8q9 5 18 0' stroke='var(--wd-paper, #fff)' />
  </g>,
  <g key='ant' transform='rotate(33 32 32)'>
    <path d='M28 14 19 5h-6m23 9 9-9h6M29 29 16 23l-6-8m19 18-16 1-6 6m22-3-13 9-1 9m20-26 13-6 6-8M35 33l16 1 6 6m-22-3 13 9 1 9' />
    <g fill='var(--wd-acc-fire, #bb5834)'>
      <circle cx='32' cy='18' r='8' />
      <ellipse cx='32' cy='32' rx='6' ry='7' />
      <ellipse cx='32' cy='48' rx='10' ry='11' />
    </g>
    <path d='M23 46q9 4 18 0' />
  </g>,
  <g key='moth'>
    <path d='M32 23Q24 8 18 8m14 15Q40 8 46 8' />
    <path
      d='M32 30C7 14 6 57 21 55q10-2 11-20 1 18 11 20c15 2 14-41-11-25Z'
      fill='var(--wd-paper-2, #e1e7ee)'
    />
    <path
      d='M32 32C21 17 1 6 4 24q4 22 28 12 24 10 28-12c3-18-17-7-28 8Z'
      fill='var(--wd-acc-ice, #5487a5)'
    />
    <path d='m12 24 8 8m-7-1 6-6m33-1-8 8m7-1-6-6' stroke='white' />
    <ellipse cx='32' cy='34' rx='3' ry='13' fill='currentColor' />
  </g>,
];

function PestIcon({ pest }) {
  return (
    <svg
      viewBox='0 0 64 64'
      width='48'
      height='48'
      fill='none'
      stroke='currentColor'
      strokeWidth='2'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
    >
      {pests[pest]}
    </svg>
  );
}

// 时钟每秒更新，只有换日、提交或收到新快照时才需要重绘虫谱。
const DailyWard = React.memo(function DailyWard({ view, busy, act }) {
  const { t } = useTranslation();
  const [bed, setBed] = useState(null);
  const [ward, setWard] = useState(null);
  const { day, beds, count, milestones, last_report: last } = view;
  const report = last?.day === day ? last : null;
  const ready = bed !== null && ward !== null;
  const matched = report ? report.matched : ready && beds[bed] === ward;
  const gain = report
    ? report.gain
    : matched
      ? view.matched_gain
      : view.base_gain;
  const full = !gain?.herb && !gain?.stone;
  const disabled = busy || full || !ready;
  const outcome = matched
    ? t('wendao.gardenWard.match')
    : t('wendao.gardenWard.mild');

  return (
    <section className='sc-ward' aria-label={t('wendao.gardenWard.title')}>
      <header>
        <h4>{t('wendao.gardenWard.title')}</h4>
        <strong>{t('wendao.gardenWard.total', { n: count })}</strong>
      </header>
      <p>{t('wendao.gardenWard.rule')}</p>
      {report ? (
        <div className='sc-ward-report'>
          <PestIcon pest={report.pest} />
          <div>
            <strong>{t('wendao.gardenWard.done')}</strong>
            <p>
              {t('wendao.gardenWard.bed', { n: report.bed + 1 })} ·{' '}
              {t(`wendao.gardenWard.pest.${report.pest}`)} ·{' '}
              {t(`wendao.gardenWard.ward.${report.ward}`)}
            </p>
          </div>
        </div>
      ) : (
        <>
          <div
            className='sc-ward-beds'
            role='group'
            aria-label={t('wendao.gardenWard.beds')}
          >
            {beds.map((pest, index) => (
              <button
                key={index}
                type='button'
                aria-pressed={bed === index}
                disabled={busy || full}
                onClick={() => setBed(index)}
              >
                <PestIcon pest={pest} />
                <small>{t('wendao.gardenWard.bed', { n: index + 1 })}</small>
                <b>{t(`wendao.gardenWard.pest.${pest}`)}</b>
                <span>{t(`wendao.gardenWard.hint.${pest}`)}</span>
              </button>
            ))}
          </div>
          <div
            className='sc-ward-remedies'
            role='group'
            aria-label={t('wendao.gardenWard.wards')}
          >
            {remedies.map((Icon, index) => (
              <button
                key={index}
                type='button'
                aria-pressed={ward === index}
                disabled={busy || full}
                onClick={() => setWard(index)}
              >
                <Icon size={20} aria-hidden='true' />
                {t(`wendao.gardenWard.ward.${index}`)}
              </button>
            ))}
          </div>
        </>
      )}
      <div className='sc-ward-summary'>
        <div role='status' aria-atomic='true'>
          <strong className={matched ? 'is-matched' : ''}>
            {full
              ? t('wendao.gardenWard.full')
              : report || ready
                ? outcome
                : t('wendao.gardenWard.choose')}
          </strong>
          {(report || ready) && !full && (
            <p>
              {gain.herb > 0 && (
                <span>{t('wendao.gardenWard.herb', { n: gain.herb })}</span>
              )}
              {gain.stone > 0 && (
                <span>{t('wendao.gardenWard.stone', { n: gain.stone })}</span>
              )}
            </p>
          )}
        </div>
        {!report && (
          <button
            className='sc-ward-submit'
            type='button'
            disabled={disabled}
            onClick={() => {
              // 宗门 act 通过 gamePostOnce 为本次驱护与断网重发分配同一 request_id。
              if (!disabled)
                act('garden_ward', { bed, ward, expected_day: day });
            }}
          >
            {t('wendao.gardenWard.submit')}
          </button>
        )}
      </div>
      <ul className='sc-ward-badges'>
        {milestones.map((target) => {
          const earned = count >= target;
          const Icon = earned ? Award : Lock;
          const name = t(`wendao.gardenWard.badge.${target}`);
          return (
            <li key={target} className={earned ? 'is-earned' : ''}>
              <Icon size={16} aria-hidden='true' />
              <span>
                {name} · {target}
              </span>
              <span className='sr-only'>
                {earned
                  ? t('wendao.gardenWard.earned')
                  : t('wendao.gardenWard.locked')}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
});

export default function GardenWardCard({ sect, now, busy, act }) {
  const view = sect?.garden_ward;
  if (!view?.day || sect.founded === false || view.clock_stale) return null;
  // 不完整的旧快照也只能在其所属的 UTC 日内展示，避免迟到的响应重新挂载昨日选择。
  const start = Date.parse(view.day) / 1000;
  if (
    !(now >= start && now < start + 86400) ||
    now >= view.reset_at ||
    !Array.isArray(view.beds) ||
    view.beds.length !== remedies.length ||
    !remedies.every((_, id) => view.beds.includes(id)) ||
    !Array.isArray(view.milestones)
  ) {
    return null;
  }
  return <DailyWard key={view.day} view={view} busy={busy} act={act} />;
}
