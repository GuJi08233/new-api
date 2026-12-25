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
import { getRegionText } from '../duel/text';
import './travel_atlas.css';

// 山岚、流火、冰晶、双叶、幽月与星潮。收藏后朱印落款。
const sealPaths = {
  qinglan: 'M7 23 13 10 21 23M17 17l4-5 4 11M8 25h16M8 9h2m10-1h4',
  chixia:
    'M16 25C6 24 7 16 12 12l1 5c5-5 1-8 5-11-1 6 7 7 6 13-1 4-4 6-8 6Zm0 0q-5-3 1-8 4 6-1 8Z',
  beiming:
    'M16 6v20M8 11l16 10M8 21l16-10M12 9l4 3 4-3M12 23l4-3 4 3M8 15l4-2-1-4M24 17l-4 2 1 4',
  wanyao:
    'M9 25Q18 15 23 9M15 18Q11 9 24 8q1 13-9 10ZM12 21Q5 21 8 12q6 3 4 9Zm1 1q6-4 11-1-4 7-11 1Z',
  jiuyou: 'M22 17A8 8 0 0 1 12 7a8 8 0 1 0 10 10ZM18 10h6m-3-3v6M8 24h16',
  guixu:
    'M16 6l2 5 5 2-5 2-2 5-2-5-5-2 5-2ZM7 20q3-3 6 0t6 0t6 0M7 24q3-3 6 0t6 0t6 0',
};

function AtlasSeal({ region }) {
  return (
    <svg
      className='wd-atlas-seal'
      viewBox='0 0 32 32'
      width='34'
      height='34'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.7'
      strokeLinecap='round'
      strokeLinejoin='round'
      aria-hidden='true'
    >
      <path d='M3 2.5 27 2l3 3-.6 22-2 3L4 29l-2-2L2.5 6Z' />
      <path d={sealPaths[region] || sealPaths.qinglan} />
    </svg>
  );
}

function AtlasPage({ page, name, busy, onAction }) {
  const { t, i18n } = useTranslation();
  const complete = page.found === page.curios.length;
  return (
    <article className={page.claimed ? 'is-sealed' : ''}>
      <header>
        <AtlasSeal region={page.id} />
        <strong>{name}</strong>
        <span>
          {page.found}/{page.curios.length}
        </span>
      </header>
      <ul>
        {page.curios.map((curio) => (
          <li key={curio.id} className={curio.found ? 'is-found' : ''}>
            <b>{curio.found ? t(curio.name_key) : t('wendao.atlas.unknown')}</b>
            <small>{t(curio.source_key)}</small>
            {curio.found && <p>{t(curio.story_key)}</p>}
          </li>
        ))}
      </ul>
      <footer aria-live='polite'>
        {page.claimed ? (
          <strong>{t('wendao.atlas.sealed', { region: name })}</strong>
        ) : (
          <>
            <span>
              {t('wendao.atlas.reward', {
                exp: page.exp.toLocaleString(i18n.language, {
                  maximumFractionDigits: 2,
                }),
                stone: page.stone,
              })}
            </span>
            {complete && page.claimable && (
              <button
                type='button'
                disabled={busy || !onAction}
                aria-label={t('wendao.atlas.claimRegion', {
                  region: name,
                })}
                onClick={() =>
                  onAction({
                    action: 'atlas_claim',
                    region: page.region,
                  })
                }
              >
                {t('wendao.atlas.claim')}
              </button>
            )}
          </>
        )}
      </footer>
    </article>
  );
}

const TravelAtlasPanel = React.memo(function TravelAtlasPanel({
  atlas,
  region,
  busy,
  error,
  onAction,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const pagesId = useId();
  if (!atlas?.regions?.length) return null;

  const regions = open ? getRegionText(t) : null;
  // 当前游历的地域排在最前，领印时保持原位，方便接着读小传。
  const current = atlas.regions.find((page) => page.region === region);
  const pages =
    open && current
      ? [current, ...atlas.regions.filter((page) => page !== current)]
      : atlas.regions;
  return (
    <section className='wd-atlas'>
      <button
        type='button'
        className='wd-atlas-summary'
        aria-expanded={open}
        aria-controls={pagesId}
        onClick={() => setOpen(!open)}
      >
        <AtlasSeal />
        <strong>{t('wendao.atlas.title')}</strong>
        <span>
          {t('wendao.atlas.progress', {
            found: atlas.found,
            total: atlas.total,
          })}
        </span>
        {atlas.claimable > 0 && (
          <i
            className='wd-atlas-dot'
            role='img'
            aria-label={t('wendao.atlas.ready')}
          />
        )}
      </button>
      <div id={pagesId} hidden={!open}>
        {open && (
          <>
            <p className='wd-atlas-hint'>{t('wendao.atlas.hint')}</p>
            {error && <p role='alert'>{error}</p>}
            <div className='wd-atlas-pages'>
              {pages.map((page) => (
                <AtlasPage
                  key={page.id}
                  name={regions[page.id]?.name}
                  page={page}
                  busy={busy}
                  onAction={onAction}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
});

export default TravelAtlasPanel;
