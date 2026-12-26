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
import { discipleName } from './text';
import MentorAdvisorPanel from './MentorAdvisorPanel';
import { MAX_DISCIPLES, mentorAdvisorView } from './mentor_advisor';
import { validDiscipleName } from './mission_advisor';
import './mentor_teaching.css';

const STYLES = ['dao', 'body', 'craft'];
const isDay = (day) =>
  typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);

export default function MentorTeachingPanel({ sect, lineage, now, busy, act }) {
  const { t, i18n } = useTranslation();
  const group = useId();
  const [selection, setSelection] = useState(null);
  const [style, setStyle] = useState('dao');
  const teaching = sect?.mentor_teaching;
  if (!teaching?.day || !teaching.preview || now >= teaching.reset_at)
    return null;

  const { day, taught_today: taughtToday, preview } = teaching;
  const rawRecords = Array.isArray(teaching.records)
    ? teaching.records.slice(0, 3)
    : [];
  if (
    (taughtToday !== undefined && typeof taughtToday !== 'boolean') ||
    (teaching.reset_at !== undefined &&
      !Number.isSafeInteger(teaching.reset_at)) ||
    !isDay(day) ||
    ![
      preview.dao_exp,
      preview.exp,
      preview.insight_max,
      preview.morale_hours,
      preview.relief_minutes,
      preview.stone,
      preview.herb,
    ].every((value) => Number.isSafeInteger(value) && value > 0)
  )
    return null;
  // A recorded day consumes the lesson even if its quote cannot be displayed.
  const taught =
    taughtToday === true || rawRecords.some((entry) => entry?.day === day);
  const records = rawRecords.filter(
    (entry) =>
      isDay(entry?.day) &&
      validDiscipleName(entry.name) &&
      STYLES.includes(entry.style) &&
      Number.isInteger(entry.quote) &&
      entry.quote >= 1 &&
      entry.quote <= 3,
  );
  const disciples = Array.isArray(sect.disciples)
    ? sect.disciples.slice(0, MAX_DISCIPLES)
    : [];
  const occupied = Array.isArray(lineage?.busy)
    ? lineage.busy.slice(0, MAX_DISCIPLES)
    : [];
  const expeditionBusy = Array.isArray(sect.expedition?.busy)
    ? sect.expedition.busy.slice(0, MAX_DISCIPLES)
    : [];
  const expeditionTeam = Array.isArray(sect.expedition?.active?.team)
    ? sect.expedition.active.team.slice(0, MAX_DISCIPLES)
    : [];
  const eligible = disciples.filter(
    (d) =>
      Number.isSafeInteger(d?.id) &&
      d.id > 0 &&
      !d.mission &&
      !d.outpost &&
      !occupied.includes(d.id) &&
      !expeditionBusy.includes(d.id) &&
      !expeditionTeam.includes(d.id),
  );
  // 选择只对当前 UTC 日有效，刷新名单或伤势后不能替掌门改选弟子或流派。
  const student =
    selection?.day === day ? eligible.find((d) => d.id === selection.id) : null;
  const injured = student?.injured > now;
  const chosen = injured && style !== 'body' ? null : style;
  const canTeach = !busy && !taught && Boolean(student && chosen);
  const names = {
    dao: t('wendao.mentor.dao'),
    body: t('wendao.mentor.body'),
    craft: t('wendao.mentor.craft'),
  };
  const effects = {
    dao:
      student?.insight >= preview.insight_max
        ? t('wendao.mentor.insightFull')
        : t('wendao.mentor.daoEffect', { max: preview.insight_max }),
    body: t('wendao.mentor.bodyEffect', {
      hours: preview.morale_hours,
      minutes: preview.relief_minutes,
    }),
    craft: t('wendao.mentor.craftEffect', {
      stone: preview.stone,
      herb: preview.herb,
    }),
  };

  const chooseStudent = (event) => {
    const id = Number(event.target.value);
    setSelection({ id, day });
    // 等待确认期间即便痊愈，也保留选人时看到的演武流派。
    if (eligible.find((d) => d.id === id)?.injured > now) setStyle('body');
  };

  const teach = () => {
    if (!canTeach) return;
    act('mentor_teach', {
      disciple: student.id,
      style: chosen,
      expected_day: day,
    });
  };

  return (
    <section className='sc-mentor' aria-labelledby={group}>
      <div className='sc-mentor-head'>
        <h4 id={group}>{t('wendao.mentor.title')}</h4>
        <span role='status' className={taught ? 'is-taught' : ''}>
          {taught ? t('wendao.mentor.done') : t('wendao.mentor.ready')}
        </span>
      </div>
      <p className='sc-mentor-note'>{t('wendao.mentor.reset')}</p>
      {sect.founded !== false && Number.isSafeInteger(sect.now) && (
        <MentorAdvisorPanel {...mentorAdvisorView(sect, lineage)} />
      )}
      {!taught &&
        (eligible.length ? (
          <>
            <label className='sc-mentor-student'>
              {t('wendao.mentor.student')}
              <select
                value={student?.id ?? ''}
                disabled={busy}
                onChange={chooseStudent}
              >
                <option value='' disabled>
                  {t('wendao.mentor.choose')}
                </option>
                {eligible.map((d) => (
                  <option key={d.id} value={d.id}>
                    {t('wendao.mentor.candidate', {
                      name: discipleName(d.name, i18n.language),
                      generation:
                        Number.isSafeInteger(d.generation) && d.generation > 0
                          ? d.generation
                          : 1,
                    })}
                  </option>
                ))}
              </select>
            </label>
            {injured && (
              <p className='sc-mentor-note'>{t('wendao.mentor.injured')}</p>
            )}
            <div
              className='sc-mentor-cards'
              role='radiogroup'
              aria-label={t('wendao.mentor.style')}
            >
              {STYLES.map((key) => {
                const disabled = busy || (injured && key !== 'body');
                return (
                  <label
                    key={key}
                    className={chosen === key ? 'is-chosen' : ''}
                    aria-disabled={disabled}
                  >
                    <strong>
                      <input
                        type='radio'
                        name={group}
                        value={key}
                        checked={chosen === key}
                        disabled={disabled}
                        onChange={() => setStyle(key)}
                      />
                      {names[key]}
                    </strong>
                    <span>
                      {student?.need > 0 && student.exp >= student.need
                        ? t('wendao.mentor.expFull')
                        : t('wendao.mentor.exp', {
                            exp: key === 'dao' ? preview.dao_exp : preview.exp,
                          })}
                    </span>
                    {effects[key]}
                  </label>
                );
              })}
            </div>
            <button
              type='button'
              className='sc-mentor-teach'
              disabled={!canTeach}
              onClick={teach}
            >
              {student
                ? t('wendao.mentor.teach', {
                    name: discipleName(student.name, i18n.language),
                  })
                : t('wendao.mentor.choose')}
            </button>
          </>
        ) : (
          <p className='sc-mentor-note'>{t('wendao.mentor.empty')}</p>
        ))}
      {records.length > 0 && (
        <div className='sc-mentor-scroll' aria-live='polite'>
          <h5>{t('wendao.mentor.scroll')}</h5>
          {records.map((entry) => (
            <figure key={entry.day}>
              <figcaption>
                <strong>{discipleName(entry.name, i18n.language)}</strong>
                {names[entry.style]}
                <time dateTime={entry.day}>{entry.day}</time>
              </figcaption>
              <blockquote>
                {t(`wendao.mentor.quote.${entry.style}.${entry.quote}`)}
              </blockquote>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}
