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
import { ChevronDown, GraduationCap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { discipleName, getRealmNames } from './text';
import { deriveMentorAdvisor } from './mentor_advisor';
import './mentor_advisor.css';

function duration(seconds) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
}

function Yield({ lesson, t }) {
  const { exp, style, insight, morale, relief, stone, herb, loss } = lesson;
  return (
    <span className='sc-ma-yield'>
      <b>{t('games.wendao.mentorAdvisor.exp', { exp })}</b>
      {loss > 0 && (
        <span>{t('games.wendao.mentorAdvisor.loss', { loss })}</span>
      )}
      {style === 'dao' && (
        <span>{t('games.wendao.mentorAdvisor.insight', { insight })}</span>
      )}
      {style === 'body' && (
        <span>
          {t('games.wendao.mentorAdvisor.body', {
            morale: duration(morale),
            relief: duration(relief),
          })}
        </span>
      )}
      {style === 'craft' && (
        <span>{t('games.wendao.mentorAdvisor.craft', { stone, herb })}</span>
      )}
    </span>
  );
}

function Student({ row, report, labels, t }) {
  const { names, styles, realms } = labels;
  const { teacherId, gap, slots, lectures, resets } = row;
  const best = report.today;
  return (
    <article data-testid={'mentor-advisor-disciple-' + row.id}>
      <h5>
        <strong>{names.get(row.id)}</strong>
        <span>
          {realms[row.realm] && realms[row.realm] + ' · '}
          {t('第 {{n}} 代弟子', { n: row.generation })}
        </span>
      </h5>
      {teacherId > 0 ? (
        <p>
          {t('师承：{{name}}', {
            name:
              names.get(teacherId) ||
              discipleName(row.teacherName, labels.language) ||
              '#' + teacherId,
          })}
          {' · '}
          {names.has(teacherId)
            ? t('games.wendao.mentorAdvisor.bonus', {
                gap: gap ?? '—',
                pct: row.teachingPct,
              })
            : t('师长已离宗，师承记录保留')}
        </p>
      ) : (
        <p>{t('games.wendao.mentorAdvisor.independent')}</p>
      )}
      {slots && (
        <p>
          {t('games.wendao.mentorAdvisor.slots', {
            free: slots.free,
            max: report.maxSlots,
          })}
        </p>
      )}
      <div className='sc-ma-progress'>
        {row.rate !== null && (
          <p>{t('games.wendao.mentorAdvisor.rate', { rate: row.rate })}</p>
        )}
        <p>
          {t('games.wendao.mentorAdvisor.progress', {
            insight: row.insight,
            max: report.insightMax,
          })}
          {' · '}
          {lectures === 0
            ? t('games.wendao.mentorAdvisor.capped')
            : t('games.wendao.mentorAdvisor.days', { lectures })}
          {resets !== null && lectures > 0 && (
            <>
              {' '}
              ·{' '}
              {resets === 0
                ? t('games.wendao.mentorAdvisor.finish')
                : t('games.wendao.mentorAdvisor.resets', { resets })}
            </>
          )}
        </p>
        {row.room !== null && (
          <p>
            {row.room === 0
              ? t('games.wendao.mentorAdvisor.full')
              : t('games.wendao.mentorAdvisor.room', {
                  exp: row.room,
                  n: row.realmLessons,
                })}
          </p>
        )}
      </div>
      {row.busy ? (
        <p>{t('games.wendao.mentorAdvisor.busy')}</p>
      ) : !row.lessons.length ? (
        <p>{t('games.wendao.mentorAdvisor.unknown')}</p>
      ) : (
        <>
          {row.injury > 0 && <p>{t('wendao.mentor.injured')}</p>}
          {row.lessons.map((lesson) => (
            <div
              className='sc-ma-lesson'
              key={lesson.style}
              data-best={best === lesson}
            >
              <strong>{styles[lesson.style]}</strong>
              <Yield lesson={lesson} t={t} />
            </div>
          ))}
        </>
      )}
    </article>
  );
}

function Report({ report, t, language }) {
  const {
    rows,
    lineage,
    choices,
    day,
    used,
    remaining,
    stoneAfter,
    herbAfter,
  } = report;
  const { recruit, teacher } = lineage;
  const names = new Map(
    rows.map((r) => [r.id, discipleName(r.name, language) || '#' + r.id]),
  );
  const styles = {
    dao: t('wendao.mentor.dao'),
    body: t('wendao.mentor.body'),
    craft: t('wendao.mentor.craft'),
  };
  const labels = { language, names, styles, realms: getRealmNames(t) };
  return (
    <div className='sc-ma-report' data-testid='mentor-advisor-report'>
      <div className='sc-ma-plan'>
        <strong>
          {t('games.wendao.mentorAdvisor.daily', { day, used, remaining })}
        </strong>
        {choices.length ? (
          <>
            <p>{t('games.wendao.mentorAdvisor.strategy')}</p>
            {choices.map((lesson, i) => (
              <div key={lesson.style} className='sc-ma-choice'>
                <strong>
                  {i === 0
                    ? t('games.wendao.mentorAdvisor.total')
                    : t('games.wendao.mentorAdvisor.alternative')}
                  {' · '}
                  {names.get(lesson.id)} · {styles[lesson.style]}
                </strong>
                <Yield lesson={lesson} t={t} />
              </div>
            ))}
            {choices.some((l) => l.style === 'craft') &&
              stoneAfter !== null &&
              herbAfter !== null && (
                <p>
                  {t('games.wendao.mentorAdvisor.stock', {
                    stone: stoneAfter,
                    herb: herbAfter,
                  })}
                </p>
              )}
          </>
        ) : (
          <p>
            {used
              ? t('games.wendao.mentorAdvisor.done')
              : t('games.wendao.mentorAdvisor.wait')}
          </p>
        )}
      </div>
      <div className='sc-ma-lineage'>
        <h5>{t('薪火相传')}</h5>
        <p>
          {lineage.met
            ? t('games.wendao.mentorAdvisor.met')
            : t('games.wendao.mentorAdvisor.milestone')}
        </p>
        {lineage.known && (
          <p>
            {t('games.wendao.mentorAdvisor.capacity', {
              free: lineage.free,
              total: lineage.total,
            })}
          </p>
        )}
        {lineage.full ? (
          <p>{t('games.wendao.mentorAdvisor.rosterFull')}</p>
        ) : recruit ? (
          <p>
            {t('games.wendao.mentorAdvisor.recruit', {
              teacher: names.get(teacher),
              name: discipleName(recruit.name, language),
              stone: recruit.stone,
              rep: recruit.rep,
            })}
            {' · '}
            {t('games.wendao.mentorAdvisor.short', {
              stone: recruit.stoneGap ?? '—',
              rep: recruit.repGap ?? '—',
            })}
          </p>
        ) : lineage.breakthroughs > 0 ? (
          <p>
            {t('games.wendao.mentorAdvisor.realms', {
              n: lineage.breakthroughs,
            })}
          </p>
        ) : !lineage.known ? (
          <p>{t('games.wendao.mentorAdvisor.unknown')}</p>
        ) : !teacher ? (
          <p>{t('暂无可收徒的师长，请等金丹弟子空闲并回到本宗。')}</p>
        ) : (
          <p>
            {t('games.wendao.mentorAdvisor.candidate', {
              name: names.get(teacher),
            })}
          </p>
        )}
      </div>
      {rows.length > 0 && (
        <>
          <p>
            {t('games.wendao.mentorAdvisor.rules', {
              hours: report.moraleHours,
            })}
          </p>
          <p>
            {t('games.wendao.mentorAdvisor.passive', { pct: report.bonusPct })}
          </p>
          <div className='sc-ma-roster'>
            {rows.map((row) => (
              <Student
                key={row.id}
                row={row}
                labels={labels}
                report={report}
                t={t}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const MentorAdvisorPanel = React.memo(function MentorAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveMentorAdvisor(view) : null),
    [expanded, view],
  );
  return (
    <section
      className='sc-mentor-advisor'
      aria-labelledby={id + '-title'}
      data-testid='mentor-advisor-panel'
    >
      <button
        type='button'
        data-testid='mentor-advisor-toggle'
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <GraduationCap size={20} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.mentorAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded &&
          (report ? (
            <Report
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          ) : (
            <p className='sc-ma-report'>
              {t('games.wendao.mentorAdvisor.unknown')}
            </p>
          ))}
      </div>
    </section>
  );
});

export default MentorAdvisorPanel;
