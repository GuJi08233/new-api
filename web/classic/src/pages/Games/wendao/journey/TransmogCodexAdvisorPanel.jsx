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
import { BookOpenCheck, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getEquipQualityText } from '../cave/text';
import { readGearField } from './transmog_advisor';
import * as advisor from './transmog_codex_advisor';
import './transmog_codex_advisor.css';

function renderCodexReport(report, t) {
  if (!report)
    return <p>{t('games.wendao.transmogCodexAdvisor.unavailable')}</p>;
  const { owned, total, incomplete, collection, groups, first } = report;
  const qualities = getEquipQualityText(t);
  const name = first && t(`wendao.transmog.skin.${first.id}`);

  return (
    <>
      <div className='jn-tca-summary'>
        <b>{t('games.wendao.transmogCodexAdvisor.swords', { owned, total })}</b>
        {collection && (
          <span>
            {t('wendao.transmog.codex')} {collection.found}/{collection.total}
          </span>
        )}
      </div>
      {incomplete && <p>{t('games.wendao.transmogCodexAdvisor.partial')}</p>}
      {!collection && <p>{t('games.wendao.transmogCodexAdvisor.noCodex')}</p>}
      {owned === total && (
        <b>{t('games.wendao.transmogCodexAdvisor.complete')}</b>
      )}
      {first && (
        <div className='jn-tca-first'>
          <b>
            {first.ready
              ? t('games.wendao.transmogCodexAdvisor.ready', { name })
              : t('games.wendao.transmogCodexAdvisor.next', {
                  name,
                  gap: first.target - first.progress,
                })}
          </b>
          <p>{t('games.wendao.transmogCodexAdvisor.order')}</p>
        </div>
      )}
      {groups.length > 0 && (
        <dl>
          {groups.map(({ source, goals, gaps, shared }) => (
            <div key={source} data-source={source}>
              <dt>{t(`games.wendao.transmogCodexAdvisor.${source}`)}</dt>
              {goals.map(({ id, progress, target }) => (
                <dd key={id}>
                  <b>{t(`wendao.transmog.skin.${id}`)}</b> {progress}/{target}
                  <p>{t(`wendao.transmog.goal.${id}`)}</p>
                </dd>
              ))}
              {gaps.map(({ kind, items }) => (
                <dd key={kind}>
                  {t(`games.wendao.transmogCodexAdvisor.${kind}`, {
                    names: items
                      .map((item) =>
                        kind === 'quality'
                          ? qualities[item]
                          : t(`wendao.transmog.affix.${item}`),
                      )
                      .join(' · '),
                    quality: qualities[2],
                  })}
                </dd>
              ))}
              {shared && (
                <dd className='jn-tca-shared'>
                  {source === 'affixes'
                    ? t('games.wendao.transmogCodexAdvisor.sharedRare')
                    : t('games.wendao.transmogCodexAdvisor.sharedQuality')}
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
      <p>{t('games.wendao.transmogCodexAdvisor.readOnly')}</p>
    </>
  );
}

const TransmogCodexAdvisorPanel = React.memo(
  function TransmogCodexAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    // Discard the old selection before deriving, keeping the focused button mounted.
    const [expandedFor, setExpandedFor] = useState(null);
    const getScope = useMemo(() => {
      let scope;
      return () =>
        (scope ??= {
          active: readGearField(props, 'isActive'),
          pageKey: readGearField(props, 'pageKey'),
          skinId: readGearField(props, 'skinId'),
        });
    }, [props]);
    const scope = expandedFor && getScope();
    const expanded =
      expandedFor !== null &&
      (scope.active === undefined || scope.active === true) &&
      expandedFor.pageKey === scope.pageKey &&
      expandedFor.skinId === scope.skinId;
    if (expandedFor && !expanded) setExpandedFor(null);

    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined)
          report = advisor.deriveTransmogCodexAdvisor(props);
        return report;
      };
    }, [props]);

    return (
      <section
        className='jn-transmog-codex-advisor'
        data-testid='transmog-codex-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='transmog-codex-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpandedFor(expanded ? null : getScope())}
        >
          <BookOpenCheck size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.transmogCodexAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='jn-tca-report'
              data-testid='transmog-codex-advisor-report'
            >
              {renderCodexReport(getReport(), t)}
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default TransmogCodexAdvisorPanel;
