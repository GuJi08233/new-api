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

import React, { useContext, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { WendaoPanelContext, useWendaoNow, useWendaoState } from '../context';
import './heart_mirror.css';

// 铜镜边沿的十二道回纹与镜中月色共用一幅静态画。
const bronzeMirror = (
  <svg viewBox='0 0 128 128' fill='none' aria-hidden='true'>
    <ellipse cx='64' cy='118' rx='41' ry='4' fill='var(--wd-line)' />
    <path
      d='M37 99q2 12-9 16v3h72v-3q-11-4-9-16'
      fill='#704426'
      stroke='#492f20'
      strokeWidth='2'
    />
    <path d='M34 114h60M42 109h44' stroke='#dcb06c' strokeWidth='2' />
    <circle
      cx='64'
      cy='58'
      r='54'
      fill='#9c6439'
      stroke='#55371f'
      strokeWidth='2'
    />
    <circle
      cx='64'
      cy='58'
      r='51.5'
      fill='#61432a'
      stroke='#efc585'
      strokeWidth='2'
    />
    <circle cx='64' cy='58' r='47' stroke='#91633a' strokeWidth='7' />
    {Array.from({ length: 12 }, (_, i) => (
      <g key={i} transform={`rotate(${i * 30} 64 58)`}>
        <path d='M60 11l4-4 4 4-4 4z' fill='#42776c' stroke='#ffe1a3' />
        <path
          d='M59 13l-6 1-1-4 5-1M69 13l6 1 1-4-5-1'
          stroke='#eec280'
          strokeWidth='1.5'
        />
      </g>
    ))}
    <circle
      cx='64'
      cy='58'
      r='42'
      fill='#153f42'
      stroke='#edbd76'
      strokeWidth='2'
    />
    <circle cx='64' cy='58' r='38.5' fill='#2a625e' stroke='#659782' />
    <circle cx='64' cy='56' r='29' fill='#457f71' />
    <circle cx='68' cy='44' r='17' fill='#8fb59b' opacity='.5' />
    <circle cx='68' cy='44' r='12' fill='#fff0c1' />
    <path d='M26 58q9-1 17-16l13 16 7-6 8 9 14-20 17 16v4H26Z' fill='#a8c7a6' />
    <path
      d='m26 62 13-10 7 5 6-8 18 16 13-11 6 2 5-7 8 8-1 10H27Z'
      fill='#4c8c7a'
    />
    <path d='M26 56q12 1 22 9l7-5 10 7 18-7 5 2 14-7-1 12H27Z' fill='#1c4946' />
    <path
      d='M32 44h20m-13-4h17m14 11h21m-17-3h8M30 67h68M49 72h30m-20 5h13m-10 5h5'
      stroke='#f9e1a5'
      strokeWidth='1.6'
      strokeLinecap='round'
    />
    <path
      d='M39 33q10-9 20-10M77 92q12-4 19-17'
      stroke='#eefadd'
      strokeWidth='2.4'
      strokeLinecap='round'
      opacity='.6'
    />
    <path
      d='M2 78h17q6 0 6-5a4 4 0 0 0-8 0H8m-2 9h30m59-46h27m-13-4q0-7 6-7 5 0 5 5h6'
      stroke='var(--wd-gold)'
      strokeWidth='1.8'
      strokeLinecap='round'
    />
  </svg>
);

const choices = ['clear', 'temper'];

const HeartMirrorCard = React.memo(function HeartMirrorCard({
  mirror,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const pending = useRef(false);
  const { isActive } = useContext(WendaoPanelContext);
  const { syncTravelHero, heroState } = useWendaoState() ?? {};
  const resetsAt = Date.parse(mirror?.day) / 1000 + 86400;
  const expired = useWendaoNow((now) => now >= resetsAt);
  useEffect(() => {
    if (expired && isActive && !busy) syncTravelHero?.({ summary: true });
  }, [expired, isActive, busy, syncTravelHero]);

  if (!mirror?.day) return null;
  const { day, step, score, scene, results = [], gift } = mirror;
  const title = t('wendao.heartMirror.title');
  // 跨日同步可能失败或复用零点前发出的请求。立即收起旧境与旧回执，允许手动重试。
  if (expired) {
    return (
      <section
        className='cv-mirror'
        aria-label={title}
        aria-busy={heroState?.loading}
      >
        <header>
          <strong>{title}</strong>
        </header>
        <div className='cv-mirror-choices'>
          <button
            type='button'
            disabled={busy || heroState?.loading || !syncTravelHero}
            onClick={() => syncTravelHero({ summary: true })}
          >
            {t('wendao.heartMirror.refresh')}
          </button>
        </div>
      </section>
    );
  }

  const choose = async (choice) => {
    if (busy || pending.current || gift) return;
    pending.current = true;
    try {
      // 洞府的 act 通过 gamePostOnce 为同一次抉择及其网络重试复用 request_id。
      await act('heart_mirror_choose', { step, choice, expected_day: day });
    } finally {
      pending.current = false;
    }
  };

  return (
    <section className='cv-mirror' aria-label={title}>
      <header>
        <strong>{title}</strong>
        <span>{t('wendao.heartMirror.score', { score })}</span>
      </header>
      <div className='cv-mirror-body'>
        {bronzeMirror}
        <div aria-live='polite' aria-atomic='true'>
          <div
            className='cv-mirror-progress'
            role='progressbar'
            aria-label={t('wendao.heartMirror.progress')}
            aria-valuemin={0}
            aria-valuemax={3}
            aria-valuenow={step}
          >
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={
                  i < step ? 'is-lit' : i === step ? 'is-current' : undefined
                }
              />
            ))}
            <b>{step}/3</b>
          </div>
          <div className='cv-mirror-scene' key={day + step}>
            <strong>
              {gift
                ? t(`wendao.heartMirror.gift.${gift.tier}`)
                : t(`wendao.heartMirror.scene.${scene}.name`)}
            </strong>
            <p>
              {gift
                ? t(`wendao.heartMirror.verdict.${gift.tier}`)
                : t(`wendao.heartMirror.scene.${scene}.verse`)}
            </p>
          </div>
        </div>
      </div>
      <div aria-live='polite'>
        {(gift ? results : results.slice(-1)).map((result) => (
          <p className='cv-mirror-note' key={result.scene}>
            <b>
              {t(`wendao.heartMirror.${result.choice}`)} +{result.points}
            </b>
            {t(`wendao.heartMirror.comment.${result.comment}`)}
          </p>
        ))}
        {gift && (
          <p className='cv-mirror-receipt'>
            {t('wendao.heartMirror.receipt', {
              exp: Number(gift.exp.toFixed(2)),
              stone: gift.stone,
            })}
          </p>
        )}
      </div>
      {!gift && (
        <div className='cv-mirror-choices'>
          {choices.map((key, i) => (
            <button
              type='button'
              disabled={busy}
              key={key}
              onClick={() => choose(i)}
            >
              {t(`wendao.heartMirror.${key}`)}
            </button>
          ))}
        </div>
      )}
      <footer>
        {!gift && <span>{t('wendao.heartMirror.rules')}</span>}
        <span>{t('wendao.heartMirror.reset')}</span>
      </footer>
    </section>
  );
});

export default HeartMirrorCard;
