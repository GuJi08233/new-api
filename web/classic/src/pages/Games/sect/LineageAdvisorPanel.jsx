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
import { ChevronDown, Network } from 'lucide-react';
import { lazyAdvisorReport } from '../wendao/advisor_report';
import { useTranslation } from 'react-i18next';
import { deriveLineageAdvisor } from './lineage_advisor';
import { discipleName } from './text';
import './lineage_advisor.css';

const displayName = (name, id, language) =>
  name ? discipleName(name, language) : '#' + id;

function successionText(plan, t, language) {
  if (plan?.teacher) {
    const { name, id, generation } = plan.teacher;
    return t('games.wendao.lineageAdvisor.extend', {
      teacher: displayName(name, id, language),
      generation: generation + 1,
    });
  }
  switch (plan?.reason) {
    case 'noTeacher':
      return t('games.wendao.lineageAdvisor.noTeacher');
    case 'noSeat':
      return t('games.wendao.lineageAdvisor.noSeat');
    case 'full':
      return t('games.wendao.lineageAdvisor.full');
    case 'maxCapacity':
      return t('games.wendao.mentorAdvisor.rosterFull');
    case 'away':
      return t('games.wendao.lineageAdvisor.away');
    case 'noCandidate':
      return t('games.wendao.lineageAdvisor.noCandidate');
    default:
      return t('games.wendao.lineageAdvisor.unknownSeats');
  }
}

function teachingText(member, t) {
  switch (member.status) {
    case 'active':
      return t('games.wendao.lineageAdvisor.bonus', { pct: member.pct });
    case 'departed':
      return t('games.wendao.lineageAdvisor.record');
    case 'graduated':
      return t('games.wendao.lineageAdvisor.graduated');
    case 'waiting':
      return t('games.wendao.lineageAdvisor.waiting');
    default:
      return t('games.wendao.lineageAdvisor.origin');
  }
}

function LineageReport({ report, t, language }) {
  if (!report) return <p>{t('games.wendao.lineageAdvisor.unavailable')}</p>;
  if (!report.enrolled) return <p>{t('games.wendao.lineageAdvisor.empty')}</p>;
  const { plan } = report;
  const metrics = [
    [t('games.wendao.lineageAdvisor.depth'), report.depth],
    [t('games.wendao.lineageAdvisor.enrolled'), report.enrolled],
    [t('games.wendao.lineageAdvisor.active'), report.active],
    [t('games.wendao.lineageAdvisor.graduated'), report.graduated],
    [t('games.wendao.lineageAdvisor.waiting'), report.waiting],
    [t('games.wendao.lineageAdvisor.departed'), report.departed],
  ];
  return (
    <div className='sc-la-report' data-testid='lineage-advisor-report'>
      <dl className='sc-la-metrics'>
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className='sc-la-plan'>
        {plan && (
          <strong>
            {t('games.wendao.lineageAdvisor.seats', {
              free: plan.free,
              total: plan.total,
            })}
          </strong>
        )}
        <p>{successionText(plan, t, language)}</p>
      </div>
      {report.missing > 0 && (
        <p className='sc-la-gap'>
          {t('games.wendao.lineageAdvisor.missing', { n: report.missing })}
        </p>
      )}
      {report.generations.map(({ generation, members }) => (
        <div className='sc-la-generation' key={generation}>
          <h5>
            {t('games.wendao.lineageAdvisor.generation', {
              generation,
              n: members.length,
            })}
          </h5>
          <ul>
            {members.map((member) => {
              const student = displayName(member.name, member.id, language);
              return (
                <li key={member.id}>
                  <span>
                    {member.teacherId
                      ? t('games.wendao.lineageAdvisor.bond', {
                          student,
                          teacher: displayName(
                            member.teacherName,
                            member.teacherId,
                            language,
                          ),
                        })
                      : student}
                  </span>
                  <strong data-status={member.status}>
                    {teachingText(member, t)}
                  </strong>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <p>{t('games.wendao.lineageAdvisor.graduationRule')}</p>
      {report.waiting > 0 && <p>{t('games.wendao.lineageAdvisor.check')}</p>}
    </div>
  );
}

const LineageAdvisorPanel = React.memo(function LineageAdvisorPanel(snapshot) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(
    () => lazyAdvisorReport(deriveLineageAdvisor, snapshot),
    [snapshot],
  );
  return (
    <section
      className='sc-lineage-advisor'
      aria-labelledby={id + '-title'}
      data-testid='lineage-advisor-panel'
    >
      <button
        type='button'
        aria-controls={id}
        aria-expanded={expanded}
        data-testid='lineage-advisor-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <Network size={19} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.lineageAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded} className='sc-la-body'>
        {expanded && (
          <LineageReport
            report={getReport()}
            t={t}
            language={i18n.resolvedLanguage || i18n.language}
          />
        )}
      </div>
    </section>
  );
});

export default LineageAdvisorPanel;
