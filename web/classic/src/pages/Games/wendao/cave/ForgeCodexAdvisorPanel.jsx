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
import { Anvil, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getEquipQualityText, getEquipSlotText } from './text';
import { deriveForgeCodexAdvisor } from './forge_codex_advisor';
import './forge_codex_advisor.css';

function CollectionReport({ report, blocked, t }) {
  if (!report) return <p>{t('games.wendao.forgeCodexAdvisor.empty')}</p>;

  const { collected, total, missing, milestone, slots, qualities, partial } =
    report;
  const names = getEquipQualityText(t);
  const parts = getEquipSlotText(t);
  const best = slots[0].chance;

  return (
    <>
      <p className='wd-fca-note'>{t('games.wendao.forgeCodexAdvisor.scope')}</p>
      {partial && <p>{t('games.wendao.forgeCodexAdvisor.partial')}</p>}
      <dl className='wd-fca-counts'>
        <div>
          <dt>{t('games.wendao.forgeCodexAdvisor.collected')}</dt>
          <dd>
            {collected} / {total}
          </dd>
        </div>
        <div>
          <dt>{t('games.wendao.forgeCodexAdvisor.missing')}</dt>
          <dd>{missing}</dd>
        </div>
      </dl>
      <progress aria-hidden='true' value={collected} max={total} />
      <strong>
        {milestone
          ? t('games.wendao.forgeCodexAdvisor.milestone', milestone)
          : t('games.wendao.forgeCodexAdvisor.complete')}
      </strong>
      <div>
        <strong>{t('games.wendao.forgeCodexAdvisor.qualities')}</strong>
        <dl className='wd-fca-qualities'>
          {qualities.map((row) => (
            <div key={row.quality}>
              <dt>{names[row.quality]}</dt>
              <dd>
                {row.collected} / {row.total}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div>
        <strong>{t('games.wendao.forgeCodexAdvisor.slots')}</strong>
        {missing > 0 && (
          <>
            <p className='wd-fca-note'>
              {best === null
                ? t('games.wendao.forgeCodexAdvisor.noQuote')
                : best === 0
                  ? t('games.wendao.forgeCodexAdvisor.unreachable')
                  : t('games.wendao.forgeCodexAdvisor.order')}
            </p>
            {blocked === 'locked' && <p>{t('wendao.forgeCodex.locked')}</p>}
            {blocked === 'full' && (
              <p>{t('games.wendao.forgeAdvisor.space', { n: 1 })}</p>
            )}
            {blocked === 'materials' && (
              <p>{t('games.wendao.forgeCodexAdvisor.materials')}</p>
            )}
          </>
        )}
        <ol className='wd-fca-slots' data-priority={missing > 0 && best !== 0}>
          {slots.map(({ slot, collected, total, gaps, chance }) => (
            <li key={slot}>
              <div className='wd-fca-row'>
                <strong>
                  {parts[slot].name} · {collected} / {total}
                </strong>
                {gaps.length > 0 && chance !== null && (
                  <span>
                    {t('games.wendao.forgeCodexAdvisor.chance', { n: chance })}
                  </span>
                )}
              </div>
              {gaps.length > 0 && (
                <p className='wd-fca-note'>
                  {t('games.wendao.forgeCodexAdvisor.missing')} ·{' '}
                  {gaps.map((q) => names[q]).join(' · ')}
                </p>
              )}
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

const ForgeCodexAdvisorPanel = React.memo(
  function ForgeCodexAdvisorPanel(view) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    // Defer the scan until first disclosure, including after a closed update.
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined) report = deriveForgeCodexAdvisor(view);
        return report;
      };
    }, [view]);

    return (
      <section
        className='wd-fca-panel'
        data-testid='forge-codex-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='forge-codex-advisor-toggle'
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          <Anvil size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.forgeCodexAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-fca-report'
              data-testid='forge-codex-advisor-report'
            >
              <CollectionReport
                t={t}
                report={getReport()}
                blocked={view.blocked}
              />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default ForgeCodexAdvisorPanel;
