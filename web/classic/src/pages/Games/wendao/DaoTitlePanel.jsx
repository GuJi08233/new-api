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

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import DaoTitleAdvisorPanel from './DaoTitleAdvisorPanel';
import { readDaoTitles } from './dao_title_advisor';
import './dao_titles.css';

// 山日、锤砧、丹鼎、兽面、星芒、山门、罗盘、长松。印框与印心均以单色篆线刻画。
const sealPaths = {
  dao_initiate:
    'M9 34 20 14l7 13 4-7 8 14H9Zm6-11 5 3 4-3M32 10a4 4 0 1 0 0 8 4 4 0 1 0 0-8',
  dao_smith:
    'm13 12 5-4 13 9-5 5-13-10Zm9 5-8 10m-4 0h28l-6 5h-5v4h4m-14 0h10m-7 0v-4l-5-1',
  dao_alchemist:
    'M11 19h26M15 20v6q0 7 9 7t9-7v-6M15 23H9v4h6m18 0h6v-4h-6M18 32l-2 5m14-5 2 5M21 27h6m-8-12q-3-3 0-5m6 5q-3-3 0-7m6 7q-3-3 0-5',
  dao_tamer:
    'M17 16 10 9l1 13 5 10 8 6 8-6 5-10 1-13-7 7-7-4-7 4Zm0 6 4 3m10-3-4 3m-6 5h6l-3 3-3-3Zm3-17v7',
  dao_starwalker:
    'm24 8 4 12 12 4-12 4-4 12-4-12-12-4 12-4 4-12ZM12 12l4 4m16 16 4 4m-24 0 4-4m16-16 4-4',
  dao_pillar:
    'M9 18q10 0 15-9 5 9 15 9l-5 3H14l-5-3Zm6 4v15m5-15v15m8-15v15m5-15v15M10 37h12m4 0h12M15 26h18',
  dao_roamer:
    'M24 9a15 15 0 1 0 0 30 15 15 0 1 0 0-30Zm9 6-6 12-12 6 6-12 12-6ZM9 24h4m22 0h4M24 9v4m0 22v4',
  dao_evergreen:
    'M24 9 13 20h7L10 31h11m6 0h11L28 20h7L24 9Zm0 12v16m-7 0h14m-12-9 5 4 5-4',
};

export const isDaoTitle = (id) =>
  typeof id === 'string' && Object.hasOwn(sealPaths, id);

export const DaoTitleSeal = ({ id }) => (
  <svg
    className='wd-title-seal'
    viewBox='0 0 48 48'
    width='44'
    height='44'
    fill='none'
    stroke='currentColor'
    strokeWidth='2'
    strokeLinejoin='round'
    strokeLinecap='round'
    aria-hidden='true'
  >
    <path strokeWidth='3' d='M4 3h39l2 3v36l-3 3H5l-2-3V6Z' />
    <path d='M7 12V7h5m24 0h5v5m0 24v5h-5m-24 0H7v-5' />
    <path d={sealPaths[id]} />
  </svg>
);

const DaoTitlePanel = React.memo(function DaoTitlePanel({
  titles,
  activeTitle,
  onEquip,
  busy = false,
}) {
  const { t } = useTranslation();
  const seals = useMemo(() => readDaoTitles(titles), [titles]);
  if (!seals.length) return null;
  const unlocked = seals.filter((seal) => seal.unlocked).length;

  return (
    <details className='wd-titles' open>
      <summary>
        <strong>{t('wendao.titles.heading')}</strong>
        <span>
          {t('wendao.titles.unlocked', { n: unlocked, total: seals.length })}
        </span>
      </summary>
      <p className='wd-titles-note'>{t('wendao.titles.honor')}</p>
      <DaoTitleAdvisorPanel titles={seals} activeTitle={activeTitle} />
      <div className='wd-titles-grid'>
        {seals.map(({ id, progress, target, unlocked }) => {
          const worn = unlocked && activeTitle === id;
          const name = t(`wendao.titles.${id}.name`);
          return (
            <article
              key={id}
              className='wd-title-tile'
              data-state={worn ? 'worn' : unlocked ? 'ready' : 'locked'}
            >
              <div className='wd-title-legend'>
                <DaoTitleSeal id={id} />
                <strong>{name}</strong>
              </div>
              <div className='wd-title-meter'>
                <progress value={progress} max={target} aria-label={name} />
                <span>
                  {progress}/{target}
                </span>
              </div>
              {unlocked ? (
                <button
                  type='button'
                  disabled={busy}
                  aria-pressed={worn}
                  aria-label={
                    worn
                      ? `${t('wendao.titles.remove')} · ${name}`
                      : t('wendao.titles.equipNamed', { name })
                  }
                  onClick={() => onEquip(worn ? '' : id)}
                >
                  {worn ? t('wendao.titles.remove') : t('wendao.titles.equip')}
                </button>
              ) : (
                <p>{t(`wendao.titles.${id}.hint`, { target })}</p>
              )}
            </article>
          );
        })}
      </div>
    </details>
  );
});

export default DaoTitlePanel;
