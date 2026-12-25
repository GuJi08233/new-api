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

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Crown,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import { getRegionText, REGION_IDS } from '../wendao/duel/text';
import { discipleName, getRealmNames } from './text';
import { analyzeDiscipleAdvisor } from './disciple_advisor';
import './disciple_advisor.css';

const PATROL_ELEMENT_KEYS = ['metal', 'wood', 'water', 'fire', 'earth'];
const PATROL_SECTOR_KEYS = ['east', 'south', 'north'];

function nameOf(disciple, labels) {
  const name = disciple?.name;
  if (
    Array.isArray(name) &&
    name.length === 3 &&
    name.every(Number.isSafeInteger)
  ) {
    const translated = discipleName(name, labels.language).trim();
    if (translated) return translated;
  }
  return labels.t('wendao.discipleAdvisor.unknown');
}

function DiscipleRow({ disciple, labels, detail }) {
  if (!disciple) return null;
  const { t, realms } = labels;
  // Recruits start at realm 0 and have no realm field in CandidateView.
  const realm = disciple.id == null ? 0 : disciple.realm;
  return (
    <div className='sc-disciple-advisor-row'>
      <strong>
        {t('wendao.discipleAdvisor.discipleMeta', {
          name: nameOf(disciple, labels),
          realm: (Number.isInteger(realm) && realms[realm]) || '—',
          talent:
            Number.isInteger(disciple.talent) &&
            disciple.talent >= 1 &&
            disciple.talent <= 5
              ? disciple.talent
              : '—',
        })}
      </strong>
      {detail && <span className='sc-disciple-advisor-detail'>{detail}</span>}
    </div>
  );
}

function Section({ icon: Icon, title, children }) {
  return (
    <section className='sc-disciple-advisor-section'>
      <h5>
        <Icon size={15} aria-hidden />
        {title}
      </h5>
      {children}
    </section>
  );
}

function EmptyState({ t }) {
  return (
    <p className='sc-disciple-advisor-empty' role='status'>
      {t('wendao.discipleAdvisor.empty')}
    </p>
  );
}

function AdvisorContent({ analysis, language, t }) {
  if (analysis.empty) return <EmptyState t={t} />;
  const { officers, roles, charms, lineage } = analysis;
  const { expedition, patrol, patrolStatus, outpost, study } = roles;
  const labels = { language, t, realms: getRealmNames(t) };
  const regions = outpost.assignments.length ? getRegionText(t) : null;
  const hasAnyAdvice =
    officers.slots.some((row) => row.recommendation) ||
    expedition.length > 0 ||
    patrol.length > 0 ||
    outpost.assignments.length > 0 ||
    study.pair ||
    charms.length > 0 ||
    lineage.best;

  return (
    <>
      <div className='sc-disciple-advisor-summary'>
        {t('wendao.discipleAdvisor.summary', {
          total: analysis.total,
          available: analysis.available,
        })}
      </div>
      <Section icon={Crown} title={t('wendao.discipleAdvisor.officerTitle')}>
        {officers.vacancies === 0 && (
          <p className='sc-disciple-advisor-muted'>
            {t('wendao.discipleAdvisor.allSlotsFilled')}
          </p>
        )}
        <div className='sc-disciple-advisor-grid'>
          {officers.slots.map((row) => (
            <div className='sc-disciple-advisor-card' key={row.post}>
              <strong>
                {t(`wendao.discipleAdvisor.officerPost.${row.post}`)}
              </strong>
              {row.current || row.recommendation ? (
                <DiscipleRow
                  disciple={row.current ?? row.recommendation}
                  labels={labels}
                  detail={
                    row.vacant
                      ? t('wendao.discipleAdvisor.appointment')
                      : row.suspended
                        ? t('暂离暂停')
                        : t('wendao.discipleAdvisor.current')
                  }
                />
              ) : (
                <span className='sc-disciple-advisor-muted'>
                  {row.vacant
                    ? t('wendao.discipleAdvisor.officerNoCandidate')
                    : t('wendao.discipleAdvisor.unknown')}
                </span>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section icon={Shield} title={t('wendao.discipleAdvisor.roleTitle')}>
        <div className='sc-disciple-advisor-columns'>
          <div>
            <h6>{t('wendao.discipleAdvisor.expedition')}</h6>
            {expedition.length ? (
              expedition.map((row) => (
                <DiscipleRow
                  key={row.discipleId}
                  disciple={row.disciple}
                  labels={labels}
                  detail={t('wendao.discipleAdvisor.main')}
                />
              ))
            ) : (
              <span className='sc-disciple-advisor-muted'>
                {t('wendao.discipleAdvisor.none')}
              </span>
            )}
          </div>
          <div>
            <h6>{t('wendao.discipleAdvisor.patrol')}</h6>
            {patrol.length ? (
              patrol.map((row) => (
                <DiscipleRow
                  key={row.sector}
                  disciple={row.disciple}
                  labels={labels}
                  detail={`${t(
                    `wendao.patrolBounty.sector.${PATROL_SECTOR_KEYS[row.sector]}`,
                  )} · ${t(
                    `wendao.patrolBounty.element.${PATROL_ELEMENT_KEYS[row.element]}`,
                  )} · ${
                    row.bonus
                      ? t('wendao.discipleAdvisor.counterBonus')
                      : t('wendao.discipleAdvisor.patrolFallback')
                  }`}
                />
              ))
            ) : (
              <span className='sc-disciple-advisor-muted'>
                {patrolStatus
                  ? t(`wendao.patrolBounty.${patrolStatus}`)
                  : t('wendao.discipleAdvisor.noPatrol')}
              </span>
            )}
          </div>
          <div>
            <h6>{t('wendao.discipleAdvisor.outpost')}</h6>
            {outpost.assignments.length ? (
              outpost.assignments.map((row) => (
                <DiscipleRow
                  key={`${row.region}-${row.discipleId}`}
                  disciple={row.disciple}
                  labels={labels}
                  detail={t('wendao.discipleAdvisor.outpostNeed', {
                    region: regions[REGION_IDS[row.region]].name,
                  })}
                />
              ))
            ) : (
              <span className='sc-disciple-advisor-muted'>
                {outpost.vacancies > 0
                  ? t(
                      '需要空闲、未受伤且已筑基的弟子；正在斗法的弟子需等结束。',
                    )
                  : t('wendao.discipleAdvisor.noOutpostNeed')}
              </span>
            )}
          </div>
        </div>
      </Section>

      <Section icon={Compass} title={t('wendao.discipleAdvisor.studyTitle')}>
        {study.done ? (
          <p className='sc-disciple-advisor-muted'>
            {t('wendao.discipleAdvisor.studyDone')}
          </p>
        ) : study.pair ? (
          <div className='sc-disciple-advisor-pair'>
            <DiscipleRow disciple={study.pair.first} labels={labels} />
            <span className='sc-disciple-advisor-plus'>+</span>
            <DiscipleRow disciple={study.pair.second} labels={labels} />
            <span className='sc-disciple-advisor-detail'>
              {t('wendao.discipleAdvisor.studyPair', { fit: study.pair.fit })}
              {study.route &&
                ` · ${t('wendao.discipleAdvisor.studyGain', {
                  route: t(`wendao.discipleStudy.route.${study.route.route}`),
                })}`}
            </span>
          </div>
        ) : (
          <p className='sc-disciple-advisor-muted'>
            {study.unavailable
              ? t('wendao.discipleAdvisor.none')
              : t('wendao.discipleAdvisor.studyNeedTwo')}
          </p>
        )}
      </Section>

      <Section icon={Sparkles} title={t('wendao.discipleAdvisor.charmTitle')}>
        {charms.length ? (
          charms.map((row) => (
            <DiscipleRow
              key={row.discipleId}
              disciple={row.disciple}
              labels={labels}
              detail={t(`wendao.discipleAdvisor.charm.${row.charm}`)}
            />
          ))
        ) : (
          <p className='sc-disciple-advisor-muted'>
            {t(
              analysis.available > 0
                ? 'wendao.discipleAdvisor.allAssigned'
                : 'wendao.discipleAdvisor.none',
            )}
          </p>
        )}
      </Section>

      <Section icon={Users} title={t('wendao.discipleAdvisor.lineageTitle')}>
        {lineage.best ? (
          <DiscipleRow
            disciple={lineage.best.candidate}
            labels={labels}
            detail={
              lineage.best.teacher
                ? t('wendao.discipleAdvisor.lineageRecommend', {
                    teacher: nameOf(lineage.best.teacher, labels),
                  })
                : t('wendao.discipleAdvisor.lineageNoTeacher')
            }
          />
        ) : (
          <p className='sc-disciple-advisor-muted'>
            {lineage.full
              ? t('弟子已满，升级主殿可以多收弟子，或者让一名弟子下山')
              : t('wendao.discipleAdvisor.noLineageCandidate')}
          </p>
        )}
      </Section>
      {!hasAnyAdvice && (
        <p className='sc-disciple-advisor-empty' role='status'>
          {t('wendao.discipleAdvisor.noAdvice')}
        </p>
      )}
    </>
  );
}

function DiscipleAdvisorPanel(props) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);

  return (
    <section
      className='sc-disciple-advisor'
      data-testid='disciple-advisor-panel'
    >
      <button
        type='button'
        className='sc-disciple-advisor-toggle'
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>
          <Sparkles size={16} aria-hidden />
          {t('wendao.discipleAdvisor.title')}
        </span>
        {open ? (
          <ChevronUp size={18} aria-hidden />
        ) : (
          <ChevronDown size={18} aria-hidden />
        )}
      </button>
      {open && (
        <div className='sc-disciple-advisor-body'>
          <p className='sc-disciple-advisor-note'>
            {t('wendao.discipleAdvisor.subtitle')}
          </p>
          <AdvisorContent
            analysis={analyzeDiscipleAdvisor(props)}
            language={i18n.language}
            t={t}
          />
        </div>
      )}
    </section>
  );
}

export default React.memo(DiscipleAdvisorPanel);
