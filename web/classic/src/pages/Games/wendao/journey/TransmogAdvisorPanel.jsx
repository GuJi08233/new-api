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

import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, Shirt } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getEquipQualityText } from '../cave/text';
import { deriveTransmogAdvisor } from './transmog_advisor';
import './transmog_advisor.css';

const skinName = (t, id) => t(`wendao.transmog.skin.${id}`);

function TransmogReport({ report, t }) {
  const {
    owned,
    free,
    locked,
    closest,
    cheapest,
    missingAffix,
    missingQuality,
  } = report;
  if (!owned.length && !free.length && !locked.length)
    return <span>{t('games.wendao.transmogAdvisor.unavailable')}</span>;

  const missing = missingAffix
    ? t(`wendao.transmog.affix.${missingAffix}`)
    : missingQuality != null
      ? getEquipQualityText(t)[missingQuality]
      : null;
  return (
    <>
      <div className='jn-transmog-counts'>
        <span>
          {t('wendao.transmog.owned')}{' '}
          <b>
            {owned.length}/{report.total}
          </b>
        </span>
        <span>
          {t('wendao.transmog.free')} <b>{free.length}</b>
        </span>
        <span>
          {t('games.wendao.transmogAdvisor.pending')} <b>{locked.length}</b>
        </span>
      </div>
      {report.incomplete && (
        <span>{t('games.wendao.transmogAdvisor.incomplete')}</span>
      )}
      {report.complete && <b>{t('games.wendao.transmogAdvisor.complete')}</b>}
      {free.length > 0 && (
        <div className='jn-transmog-next'>
          <b>
            {t('games.wendao.transmogAdvisor.claim', {
              name: skinName(t, report.recommended),
              n: report.saving,
            })}
          </b>
          {free.length > 1 && (
            <span>
              {t('games.wendao.transmogAdvisor.also')}{' '}
              {free
                .slice(1)
                .map((id) => skinName(t, id))
                .join(' · ')}
            </span>
          )}
          {free.some((id) => id !== 'crimson_flame') && (
            <span>{t('games.wendao.transmogAdvisor.protect')}</span>
          )}
        </div>
      )}
      {closest && (
        <div className='jn-transmog-next'>
          <b>
            {t('games.wendao.transmogAdvisor.near', {
              name: skinName(t, closest.id),
            })}
          </b>
          <span>
            {t(`wendao.transmog.goal.${closest.id}`)} · {closest.progress}/
            {closest.target}
          </span>
          {closest.id === 'crimson_flame' && (
            <span>{t('games.wendao.transmogAdvisor.gear')}</span>
          )}
          {missing && (
            <span>
              {t('games.wendao.transmogAdvisor.missing', { name: missing })}
            </span>
          )}
          <span>
            {t('games.wendao.transmogAdvisor.save', {
              remaining: closest.remaining,
              n: closest.stone,
            })}
          </span>
        </div>
      )}
      {!free.length && cheapest && (
        <div className='jn-transmog-price'>
          {cheapest.short > 0 ? (
            <>
              <span>
                {t('games.wendao.transmogAdvisor.cost', {
                  name: skinName(t, cheapest.id),
                  n: cheapest.stone,
                })}
              </span>
              <span>{t('wendao.transmog.short', { n: cheapest.short })}</span>
            </>
          ) : (
            <b>
              {t('games.wendao.transmogAdvisor.afford', {
                name: skinName(t, report.recommended),
                n: cheapest.stone,
              })}
            </b>
          )}
        </div>
      )}
    </>
  );
}

const TransmogAdvisorPanel = React.memo(function TransmogAdvisorPanel({
  view,
  codex,
  stone,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveTransmogAdvisor({ view, codex, stone }) : null),
    [expanded, view, codex, stone],
  );
  return (
    <section
      className='jn-transmog-advisor'
      data-testid='transmog-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='transmog-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Shirt size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.transmogAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div
            className='jn-transmog-report'
            data-testid='transmog-advisor-report'
          >
            <TransmogReport report={report} t={t} />
          </div>
        )}
      </div>
    </section>
  );
});

export default TransmogAdvisorPanel;
