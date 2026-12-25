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
import { discipleName, RESOURCES } from './text';
import './disciple_study.css';

const ROUTES = [0, 1, 2];

function pairFit(first, second) {
  let fit = 24 + 8 * ((first.talent || 0) + (second.talent || 0));
  fit += 5 * ((first.realm || 0) + (second.realm || 0));
  if (first.trait && first.trait === second.trait) fit += 16;
  return Math.min(100, Math.max(0, fit));
}

function ResourceChips({ gain, t }) {
  return (
    <span className='sc-study-gains'>
      {RESOURCES.filter((key) => gain?.[key]).map((key) => (
        <span key={key} className={`sc-study-gain is-${key}`}>
          +{gain[key]} {t(`wendao.discipleStudy.resource.${key}`)}
        </span>
      ))}
    </span>
  );
}

function StudyDeparture({ study, eligible, busy, act }) {
  const { t, i18n } = useTranslation();
  const routeLabel = useId();
  const [pair, setPair] = useState(() => [eligible[0].id, eligible[1].id]);
  const [route, setRoute] = useState(0);

  // 名单刷新后若原弟子已离宗或被占用，留空等掌门重新确认。
  const members = pair.map((id) => eligible.find((d) => d.id === id));
  const [first, second] = members;
  const selected = first && second && first.id !== second.id;
  const canDepart = !busy && selected;

  const choose = (slot, value) => {
    const id = Number(value);
    if (id === members[1 - slot]?.id) return;
    const next = members.map((d) => d?.id);
    next[slot] = id;
    setPair(next);
  };

  const depart = () => {
    if (!canDepart) return;
    // 宗门 act 通过 gamePostOnce 添加 request_id，断网重发沿用同一编号。
    act('disciple_study', {
      route,
      team: [first.id, second.id],
      expected_day: study.day,
    });
  };

  return (
    <>
      <div className='sc-study-pair'>
        {members.map((member, slot) => (
          <label key={slot}>
            {t(`wendao.discipleStudy.disciple${slot + 1}`)}
            <select
              value={member?.id ?? ''}
              disabled={busy}
              onChange={(event) => choose(slot, event.target.value)}
            >
              <option value='' disabled>
                {t('wendao.discipleStudy.choose')}
              </option>
              {eligible.map((disciple) => (
                <option
                  key={disciple.id}
                  value={disciple.id}
                  disabled={disciple.id === members[1 - slot]?.id}
                >
                  {discipleName(disciple.name, i18n.language)}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p className='sc-study-fit' role='status'>
        {selected
          ? t('wendao.discipleStudy.fit', { n: pairFit(first, second) })
          : t('wendao.discipleStudy.fitEmpty')}
      </p>
      <p className='sc-study-note' id={routeLabel}>
        {t('wendao.discipleStudy.routeLabel')}
      </p>
      <div
        className='sc-study-routes'
        role='group'
        aria-labelledby={routeLabel}
      >
        {ROUTES.map((destination) => (
          <button
            type='button'
            key={destination}
            disabled={busy}
            aria-pressed={destination === route}
            onClick={() => setRoute(destination)}
            data-testid={`disciple-study-route-${destination}`}
          >
            <strong>{t(`wendao.discipleStudy.route.${destination}`)}</strong>
            <span>{t(`wendao.discipleStudy.routeHint.${destination}`)}</span>
            <ResourceChips gain={study.preview?.[destination]?.gain} t={t} />
          </button>
        ))}
      </div>
      <button
        type='button'
        className='sc-study-depart'
        disabled={!canDepart}
        onClick={depart}
      >
        {t('wendao.discipleStudy.depart')}
      </button>
    </>
  );
}

export default function DiscipleStudyCard({ sect, lineage, now, busy, act }) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const study = sect?.disciple_study;
  if (!study?.day) return null;
  const resetAt = study.reset_at ?? Date.parse(study.day) / 1000 + 86400;
  if (now >= resetAt) return null;

  const eligible = (sect.disciples || []).filter(
    (d) =>
      d?.id > 0 &&
      !d.mission &&
      !d.outpost &&
      !(d.injured > now) &&
      !lineage?.busy?.includes(d.id) &&
      !sect.expedition?.busy?.includes(d.id) &&
      !sect.expedition?.active?.team?.includes(d.id),
  );
  const { drawn_today: done, last_report: report } = study;
  const showReport =
    done && report && (!report.day || report.day === study.day);
  const routeName = showReport
    ? t(`wendao.discipleStudy.route.${report.route}`)
    : '';

  return (
    <section className='sc-disciple-study' aria-labelledby={titleId}>
      <header className='sc-study-head'>
        <div>
          <p className='sc-study-kicker'>{t('wendao.discipleStudy.kicker')}</p>
          <h4 id={titleId}>{t('wendao.discipleStudy.title')}</h4>
        </div>
        {(done || eligible.length >= 2) && (
          <span className={done ? 'is-done' : ''} role='status'>
            {done
              ? t('wendao.discipleStudy.done')
              : t('wendao.discipleStudy.ready')}
          </span>
        )}
      </header>
      <p className='sc-study-note'>{t('wendao.discipleStudy.reset')}</p>
      {!done &&
        (eligible.length < 2 ? (
          <p className='sc-study-empty'>{t('wendao.discipleStudy.needTwo')}</p>
        ) : (
          <StudyDeparture
            key={study.day}
            study={study}
            eligible={eligible}
            busy={busy}
            act={act}
          />
        ))}
      {showReport && (
        <article className='sc-study-scroll' aria-live='polite'>
          <h5>
            {t('wendao.discipleStudy.scroll')} · {routeName}
          </h5>
          <p>
            {t(`wendao.discipleStudy.anecdote.${report.anecdote}`, {
              first: discipleName(report.names?.[0], i18n.language),
              second: discipleName(report.names?.[1], i18n.language),
              route: routeName,
            })}
          </p>
          <ResourceChips gain={report.gain} t={t} />
        </article>
      )}
    </section>
  );
}
