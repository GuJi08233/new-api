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

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gameGet } from '../common/api';
import { getRealmNames } from '../sect/text';
import { getTitleNames } from './journey/text';
import { PhoneOverlay } from './Sheet';
import JourneyMemoirAdvisorPanel from './JourneyMemoirAdvisorPanel';
import {
  memoirAxes as axes,
  readJourneyMemoir,
} from './journey_memoir_advisor';
import './journey_memoir.css';

const directions = axes.map((_, i) => {
  const angle = (i * Math.PI * 2) / axes.length;
  return [Math.sin(angle), -Math.cos(angle)];
});
const point = (i, radius) => directions[i].map((n) => +(n * radius).toFixed(2));
const rings = [16, 32, 48, 64].map((radius) =>
  axes.map((_, i) => point(i, radius)).join(' '),
);

const DaoStarChart = React.memo(function DaoStarChart({ radar }) {
  const { t } = useTranslation();
  const scores = axes.map((axis) => Math.min(100, Math.max(0, radar[axis])));
  const stars = scores.map((score, i) => point(i, (score * 64) / 100));
  return (
    <figure className='wd-memoir-chart'>
      <svg
        viewBox='-102 -102 204 204'
        role='img'
        aria-label={t('wendao.memoir.chart')}
      >
        <g fill='none' stroke='var(--wd-line-2)'>
          <circle r='73' strokeDasharray='1 4.73' />
          {rings.map((points) => (
            <polygon key={points} points={points} />
          ))}
          {directions.map((_, i) => {
            const [x, y] = point(i, 72);
            return <line key={axes[i]} x2={x} y2={y} />;
          })}
        </g>
        <polygon
          points={stars.join(' ')}
          fill='var(--wd-jade)'
          fillOpacity='.28'
          stroke='var(--wd-jade)'
          strokeWidth='2'
          strokeLinejoin='round'
        />
        {stars.map(([x, y], i) => {
          const [tx, ty] = point(i, 84);
          return (
            <g key={axes[i]}>
              <path
                transform={`translate(${x} ${y})`}
                d='M0 -6 Q1 -1 6 0 Q1 1 0 6 Q-1 1 -6 0 Q-1 -1 0 -6Z'
                fill='var(--wd-red)'
                stroke='var(--wd-paper)'
                strokeWidth='.8'
              />
              <text
                x={tx}
                y={ty}
                dominantBaseline='central'
                textAnchor='middle'
                fill='var(--wd-red)'
                fontSize='18'
              >
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        <strong>{t('wendao.memoir.chart')}</strong>
        <ol>
          {axes.map((axis, i) => (
            <li key={axis}>
              <span>{t(`wendao.memoir.axis.${axis}`)}</span>
              <b>{scores[i]}</b>
            </li>
          ))}
        </ol>
      </figcaption>
    </figure>
  );
});

function MemoirPages({ memoir }) {
  const { t } = useTranslation();
  const [copyState, setCopyState] = useState({ status: 'idle' });
  const fallback = useRef(null);
  const titles = getTitleNames(t);
  const title =
    Object.hasOwn(titles, memoir.title) &&
    !['rift_walker', 'rift_breaker', 'tribulation_walker'].includes(
      memoir.title,
    )
      ? titles[memoir.title]
      : t('wendao.memoir.noTitle');
  const persona = t(`wendao.memoir.persona.${memoir.persona}`);
  const verse = t(`wendao.memoir.verse.${memoir.persona}`);
  const chapters = memoir.chapters.map(({ id, done, stats }) => {
    const values = { ...stats };
    if (id === 'realm') values.realm = getRealmNames(t)[stats.realm];
    let detail = t(`wendao.memoir.detail.${id}`, values);
    if (!done && id === 'alliance') detail = t('wendao.memoir.noAlliance');
    if (!done && id === 'tree') detail = t('wendao.memoir.treeGoal', values);
    return { id, done, name: t(`wendao.memoir.chapter.${id}`), detail };
  });
  const completed = chapters.filter((chapter) => chapter.done);
  const bio = [
    t('wendao.memoir.shareTitle'),
    `${title} · ${persona}`,
    verse,
    ...completed.map(({ name, detail }) => `${name} · ${detail}`),
  ].join('\n');
  const copied = copyState.status === 'copied' && copyState.bio === bio;

  const selectBio = React.useCallback(() => {
    fallback.current?.focus();
    fallback.current?.select();
  }, []);
  useEffect(() => {
    if (copyState.status === 'manual') selectBio();
  }, [copyState.status, selectBio]);

  const copy = async () => {
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        setCopyState({ status: 'copying' });
        await navigator.clipboard.writeText(bio);
        setCopyState({ status: 'copied', bio });
        return;
      }
    } catch {
      // 拒绝剪贴板权限时保留可选中的完整小传。
    }
    if (fallback.current) selectBio();
    setCopyState({ status: 'manual' });
  };

  return (
    <>
      <div className='wd-memoir-pages' tabIndex={0}>
        <div className='wd-memoir-identity'>
          <span>{title}</span>
          <h3>{persona}</h3>
          <p>{verse}</p>
        </div>
        <DaoStarChart radar={memoir.radar} />
        <JourneyMemoirAdvisorPanel memoir={memoir} />
        <h3 className='wd-memoir-timeline'>
          {t('wendao.memoir.timeline')}
          <span>
            {completed.length} / {chapters.length}
          </span>
        </h3>
        <ol className='wd-memoir-chapters'>
          {chapters.map(({ id, done, name, detail }, index) => (
            <li key={id} className={done ? 'is-done' : ''}>
              <span className='wd-memoir-number' aria-hidden>
                {index + 1}
              </span>
              <div>
                <strong>{name}</strong>
                <p>{detail}</p>
              </div>
              <span className='wd-memoir-mark'>
                {done ? t('wendao.memoir.done') : t('wendao.memoir.pending')}
              </span>
            </li>
          ))}
        </ol>
        {copyState.status === 'manual' && (
          <>
            <p role='status'>{t('wendao.memoir.manual')}</p>
            <textarea
              ref={fallback}
              aria-label={t('wendao.memoir.shareTitle')}
              value={bio}
              readOnly
              rows={4}
            />
          </>
        )}
      </div>
      <footer className='wd-memoir-footer'>
        <button
          type='button'
          disabled={copyState.status === 'copying'}
          onClick={copy}
          data-testid='journey-memoir-copy'
        >
          {copied ? (
            <Check size={16} aria-hidden />
          ) : (
            <Copy size={16} aria-hidden />
          )}
          <span aria-live='polite'>
            {copied ? t('wendao.memoir.copied') : t('wendao.memoir.copy')}
          </span>
        </button>
      </footer>
    </>
  );
}

function MemoirContent() {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setData(undefined);
    // The snapshot is language independent. Keep the focused review mounted
    // when react-i18next replaces the translation function.
    gameGet('/api/game/wendao/memoir', i18n.t.bind(i18n))
      .then((response) => {
        if (!active) return;
        const memoir = Object.hasOwn(response, 'data') ? response.data : null;
        setData(readJourneyMemoir(memoir));
      })
      .catch(() => {
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, [attempt, i18n]);

  if (data === undefined) {
    return (
      <p className='wd-memoir-status' role='status'>
        {t('加载中')}
      </p>
    );
  }
  if (!data) {
    return (
      <div className='wd-memoir-status' role='alert'>
        <p>{t('wendao.memoir.failed')}</p>
        <button
          type='button'
          className='wd-path-secondary'
          onClick={() => setAttempt((n) => n + 1)}
        >
          {t('重试')}
        </button>
      </div>
    );
  }
  if (!data.chapters[0].done) {
    return (
      <p className='wd-memoir-status' role='status'>
        {t('wendao.memoir.noHero')}
      </p>
    );
  }
  return <MemoirPages memoir={data} />;
}

export const JourneyMemoirModal = React.memo(function JourneyMemoirModal({
  open,
  onClose,
}) {
  const { t } = useTranslation();
  if (!open) return null;
  return (
    <PhoneOverlay
      open
      onBack={onClose}
      ariaLabel={t('wendao.memoir.heading')}
      zIndex={182}
      className='wd-memoir-overlay'
      testId='journey-memoir-modal'
    >
      <div
        className='wd-memoir-layer'
        onClick={(event) => event.target === event.currentTarget && onClose?.()}
      >
        <section className='wd-memoir-scroll'>
          <header>
            <svg width='30' height='30' viewBox='0 0 32 32' aria-hidden>
              <rect
                x='1'
                y='1'
                width='30'
                height='30'
                rx='4'
                fill='var(--wd-red-btn)'
              />
              <path
                d='M5 23 14 10 20 19 23 15 28 23M5 26H27'
                fill='none'
                stroke='var(--wd-on-red)'
                strokeWidth='1.6'
              />
              <circle cx='22' cy='9' r='3' fill='var(--wd-on-red)' />
            </svg>
            <h2>{t('wendao.memoir.heading')}</h2>
            <button
              type='button'
              className='wd-sheet-close'
              aria-label={t('关闭')}
              onClick={onClose}
            >
              <X size={18} aria-hidden />
            </button>
          </header>
          <MemoirContent />
        </section>
      </div>
    </PhoneOverlay>
  );
});

export default JourneyMemoirModal;
