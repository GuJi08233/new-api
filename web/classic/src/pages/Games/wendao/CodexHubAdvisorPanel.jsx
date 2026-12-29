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
import { ChevronDown, Library } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getCodexText } from './journey/text';
import { codexHubField, deriveCodexHubAdvisor } from './codex_hub_advisor';
import './codex_hub_advisor.css';

function CodexHubReport({ report, t }) {
  if (!report) return <p>{t('games.wendao.codexHubAdvisor.incomplete')}</p>;

  const {
    collected,
    total,
    percent,
    rank,
    next,
    rows,
    priorities,
    milestones,
  } = report;
  const nearest = milestones?.nearest;
  const entries = nearest || milestones?.ready.length ? getCodexText(t) : null;
  return (
    <>
      <div className='wd-cha-goal'>
        <strong>
          {t(`wendao.codexHub.rank.${rank}`)} ·{' '}
          {t('games.wendao.codexHubAdvisor.progress', {
            collected,
            total,
            percent,
          })}
        </strong>
        <p>
          {next
            ? t('games.wendao.codexHubAdvisor.next', {
                name: t(`wendao.codexHub.rank.${next.rank}`),
                n: next.gap,
              })
            : t('wendao.codexHub.allComplete')}
        </p>
      </div>
      <div>
        <strong>{t('games.wendao.codexHubAdvisor.milestones')}</strong>
        <p>
          {!milestones
            ? t('games.wendao.codexHubAdvisor.unknown')
            : milestones.ready.length > 0
              ? t('games.wendao.codexHubAdvisor.ready', {
                  n: milestones.ready.length,
                  name: entries[milestones.ready[0]].name,
                })
              : t('games.wendao.codexHubAdvisor.none')}
        </p>
        {nearest && (
          <p>
            {t('games.wendao.codexHubAdvisor.nearest', {
              name: entries[nearest.id].name,
              progress: nearest.progress,
              target: nearest.target,
              gap: nearest.gap,
            })}
          </p>
        )}
      </div>
      {priorities.length > 0 && (
        <div>
          <strong>{t('games.wendao.codexHubAdvisor.priority')}</strong>
          <ol>
            {priorities.map(({ key, gap }) => (
              <li key={key}>
                {t('games.wendao.codexHubAdvisor.gap', {
                  name: t(`wendao.codexHub.dimension.${key}`),
                  n: gap,
                })}
              </li>
            ))}
          </ol>
          <p className='wd-cha-note'>
            {t('games.wendao.codexHubAdvisor.order')}
          </p>
        </div>
      )}
      <dl aria-label={t('wendao.codexHub.dimensions')}>
        {rows.map((row) => (
          <div key={row.key}>
            <dt>{t(`wendao.codexHub.dimension.${row.key}`)}</dt>
            <dd>
              {row.collected}/{row.total} · {row.percent}%
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export const CodexHubAdvisorPanel = React.memo(
  function CodexHubAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    // A new day closes the report without replacing the focused button.
    const [expandedDay, setExpandedDay] = useState();
    const day = useMemo(() => {
      // The host supplies a scalar UTC day. If it cannot be verified
      // without invoking a getter, never carry the report across snapshots.
      try {
        const field = Object.getOwnPropertyDescriptor(props, 'day');
        if (!field) return null;
        if (Object.hasOwn(field, 'value')) return field.value ?? null;
      } catch {
        // An unreadable descriptor also identifies only this snapshot.
      }
      return Symbol('unverified day');
    }, [props]);
    // A day seen again after a clock correction is a new disclosure scope.
    const scope = useMemo(() => ({ day }), [day]);
    const expanded = expandedDay === scope;
    // Keep both valid and rejected reports across toggles and locale changes.
    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined) {
          const hub = codexHubField(props, 'hub');
          const deferredHero = codexHubField(props, 'deferredHero');
          const snapshot = deferredHero
            ? codexHubField(deferredHero, 'achieves')
            : codexHubField(props, 'achieves');
          report = deriveCodexHubAdvisor(hub, snapshot);
        }
        return report;
      };
    }, [props]);

    return (
      <section
        className='wd-codex-hub-advisor'
        data-testid='codex-hub-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='codex-hub-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() =>
            setExpandedDay((open) => (open === scope ? undefined : scope))
          }
        >
          <Library size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.codexHubAdvisor.title')}
          </strong>
          <ChevronDown size={18} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {expanded && (
            <div
              className='wd-cha-report'
              data-testid='codex-hub-advisor-report'
            >
              <CodexHubReport report={getReport()} t={t} />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default CodexHubAdvisorPanel;
