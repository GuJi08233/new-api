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
import { ChevronDown, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveSectWeeklyExamAdvisor } from './sect_weekly_exam_advisor';
import './sect_weekly_exam_advisor.css';

function ExamAdvice({ report, t }) {
  if (!report)
    return <p>{t('games.wendao.sectWeeklyExamAdvisor.unavailable')}</p>;
  const { next, actions, score, route, tiers } = report;
  return (
    <div data-testid='sect-weekly-exam-advisor-report'>
      <h5>
        {next
          ? t('games.wendao.sectWeeklyExamAdvisor.target', {
              target: next.threshold,
              gap: next.gap,
              times: actions,
            })
          : t('games.wendao.sectWeeklyExamAdvisor.perfect')}
      </h5>
      {next && (
        <>
          <p>
            {t('games.wendao.sectWeeklyExamAdvisor.missing', {
              gap: 100 - score,
            })}
          </p>
          <ol>
            {route.map(({ key, gap, remaining, suggested }) => (
              <li key={key}>
                <div>
                  <strong>{t(`wendao.sectWeeklyExam.${key}`)}</strong>
                  <span>
                    {t('games.wendao.sectWeeklyExamAdvisor.capacity', {
                      gap,
                      times: remaining,
                    })}
                  </span>
                </div>
                {suggested > 0 && (
                  <b>
                    {t('games.wendao.sectWeeklyExamAdvisor.suggest', {
                      times: suggested,
                    })}
                  </b>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      <dl>
        {tiers.map((tier) => (
          <div
            key={tier.threshold}
            aria-current={tier === next ? 'step' : undefined}
          >
            <dt>{t('wendao.sectWeeklyExam.points', { n: tier.threshold })}</dt>
            {tier.gap > 0 && (
              <dd>{t('wendao.sectWeeklyExam.short', { n: tier.gap })}</dd>
            )}
            {tier.full && <dd>{t('wendao.sectWeeklyExam.full')}</dd>}
            {tier.claimed && <dd>{t('wendao.sectWeeklyExam.claimed')}</dd>}
            {tier.ready && (
              <dd>{t('games.wendao.sectWeeklyExamAdvisor.ready')}</dd>
            )}
          </div>
        ))}
      </dl>
      <p>{t('games.wendao.sectWeeklyExamAdvisor.readOnly')}</p>
    </div>
  );
}

const SectWeeklyExamAdvisorPanel = React.memo(
  function SectWeeklyExamAdvisorPanel(props) {
    const { t } = useTranslation();
    const id = useId();
    // The card supplies the week separately so the summary keeps focus and
    // changing weeks closes the report before touching the new snapshot.
    const getWeek = useMemo(() => {
      let week;
      return () => {
        if (week) return week;
        try {
          const key = Object.hasOwn(props, 'weekKey')
            ? props.weekKey
            : undefined;
          week = {
            key: key === undefined || typeof key === 'string' ? key : '',
          };
        } catch {
          week = { key: '' };
        }
        return week;
      };
    }, [props]);
    const [expandedWeek, setExpandedWeek] = useState(null);
    const expanded =
      expandedWeek !== null && expandedWeek.key === getWeek().key;
    if (expandedWeek !== null && !expanded) setExpandedWeek(null);

    const getReport = useMemo(() => {
      let report;
      return () => {
        if (report === undefined) {
          try {
            const exam = Object.hasOwn(props, 'exam') ? props.exam : null;
            report = deriveSectWeeklyExamAdvisor(exam, getWeek().key);
          } catch {
            report = null;
          }
        }
        return report;
      };
    }, [props, getWeek]);

    return (
      <details
        className='sc-exam-advisor'
        data-testid='sect-weekly-exam-advisor-panel'
        open={expanded}
        onToggle={(event) =>
          setExpandedWeek(event.currentTarget.open ? getWeek() : null)
        }
      >
        <summary
          data-testid='sect-weekly-exam-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
        >
          <Compass size={17} aria-hidden />
          <strong>{t('games.wendao.sectWeeklyExamAdvisor.title')}</strong>
          <ChevronDown size={16} aria-hidden />
        </summary>
        <div id={id} hidden={!expanded}>
          {expanded && <ExamAdvice report={getReport()} t={t} />}
        </div>
      </details>
    );
  },
);

export default SectWeeklyExamAdvisorPanel;
