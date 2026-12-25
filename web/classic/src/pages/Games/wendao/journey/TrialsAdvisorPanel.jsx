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
import { ChevronDown, Compass, Gift } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { discipleName, getPillText, getResourceNames } from '../../sect/text';
import { getNodeKindNames, getSignText } from './text';
import { deriveTrialsAdvisor, WEEKLY_TRIALS } from './trials_advisor';
import './trials_advisor.css';

function StageAdvice({ stage, kindLabel, riskLabel, tip, t, language }) {
  const { number, sign, hp, dmg, finalWave, risk, team } = stage;
  return (
    <li data-testid={`trials-advisor-stage-${number}`}>
      <div className='jn-ta-row'>
        <strong>
          {t('第 {{n}} 关', { n: number })} · {kindLabel} ·{' '}
          {getSignText(t, sign)[sign.key]?.name ??
            t('games.wendao.trialsAdvisor.unknown')}
        </strong>
        <span className={`jn-ta-risk is-${risk}`}>{riskLabel}</span>
      </div>
      {sign.bare && (
        <strong className='jn-ta-alert'>
          {t('games.wendao.trialsAdvisor.solo')}
        </strong>
      )}
      {(sign.hp || sign.dmg) && (
        <p className='jn-ta-muted'>
          {t('games.wendao.trialsAdvisor.sign', {
            hp: sign.hp ?? '—',
            dmg: sign.dmg ?? '—',
          })}
        </p>
      )}
      <p className='jn-ta-muted'>
        {t('games.wendao.trialsAdvisor.scale', {
          hp: hp ?? '—',
          dmg: dmg ?? '—',
        })}
        {finalWave > 0 && (
          <> · {t('games.wendao.trialsAdvisor.wave', { n: finalWave })}</>
        )}
      </p>
      {sign.extra && <p>{t('games.wendao.trialsAdvisor.extra')}</p>}
      {(sign.strength || sign.block) && (
        <p>
          {t('games.wendao.trialsAdvisor.opening', {
            strength: sign.strength ?? '—',
            block: sign.block ?? '—',
          })}
        </p>
      )}
      <p>{tip}</p>
      {!sign.bare &&
        (team?.members.length ? (
          <p className='jn-ta-team'>
            <strong>{t('games.wendao.trialsAdvisor.team')}</strong>{' '}
            {team.members
              .map((d) => discipleName(d.name, language).trim() || `#${d.id}`)
              .join(' → ')}
            {team.damage != null && team.hp != null && (
              <>
                <br />
                {t('games.wendao.trialsAdvisor.bonus', {
                  damage: team.damage,
                  hp: team.hp,
                })}
              </>
            )}
          </p>
        ) : (
          <p className='jn-ta-muted'>
            {t('games.wendao.trialsAdvisor.unavailable')}
          </p>
        ))}
    </li>
  );
}

function TrialsReport({ report, t, language }) {
  const { cleared, complete, pending, chest, resources, pills } = report;
  const kinds = getNodeKindNames(t);
  const names = getResourceNames(t);
  const pillNames = getPillText(t);
  const risks = {
    low: t('games.wendao.trialsAdvisor.low'),
    medium: t('games.wendao.trialsAdvisor.medium'),
    high: t('games.wendao.trialsAdvisor.high'),
    unknown: t('games.wendao.trialsAdvisor.unrated'),
  };
  const tips = {
    iron: t('games.wendao.trialsAdvisor.iron'),
    fury: t('games.wendao.trialsAdvisor.fury'),
    horde: t('games.wendao.trialsAdvisor.horde'),
    bare: t('games.wendao.trialsAdvisor.bare'),
    blessed: t('games.wendao.trialsAdvisor.blessed'),
    unknown: t('games.wendao.trialsAdvisor.check'),
  };
  const rewards = [
    ...Object.entries(resources).map(([key, n]) => `${names[key]} ×${n}`),
    ...Object.entries(pills).map(([key, n]) => `${pillNames[key].name} ×${n}`),
  ];
  return (
    <div className='jn-ta-report' data-testid='trials-advisor-report'>
      <div className='jn-ta-row'>
        <strong>
          {t('games.wendao.trialsAdvisor.progress', {
            done: cleared,
            total: WEEKLY_TRIALS,
          })}
        </strong>
        {report.stages
          .filter((stage) => stage.cleared)
          .map((stage) => (
            <span key={stage.number} className='jn-ta-done'>
              {t('第 {{n}} 关', { n: stage.number })} · {t('已过')}
            </span>
          ))}
      </div>
      <div className='jn-ta-rewards'>
        {!complete && (
          <p>
            <strong>{t('games.wendao.trialsAdvisor.remaining')}</strong>{' '}
            {rewards.join(' · ') || '—'}
          </p>
        )}
        <p>
          <Gift size={15} aria-hidden />{' '}
          <strong>
            {complete
              ? t('games.wendao.trialsAdvisor.received')
              : t('games.wendao.trialsAdvisor.chest')}
          </strong>{' '}
          {chest &&
            t('games.wendao.trialsAdvisor.loot', {
              pill: pillNames[chest].name,
            })}
        </p>
      </div>
      {!complete && report.partial && (
        <p className='jn-ta-muted'>{t('games.wendao.trialsAdvisor.partial')}</p>
      )}
      {!complete && report.traveling && (
        <strong className='jn-ta-alert'>
          {t('games.wendao.trialsAdvisor.travel')}
        </strong>
      )}
      {!complete && report.meditating && (
        <strong className='jn-ta-alert'>
          {t('games.wendao.trialsAdvisor.meditation')}
        </strong>
      )}
      {pending.length > 0 && (
        <>
          <strong className='jn-ta-order'>
            {t('games.wendao.trialsAdvisor.order')}{' '}
            {pending
              .map(({ number }) => t('第 {{n}} 关', { n: number }))
              .join(' → ')}
          </strong>
          <p className='jn-ta-muted'>{t('games.wendao.trialsAdvisor.basis')}</p>
          <ol className='jn-ta-stages'>
            {pending.map((stage) => (
              <StageAdvice
                key={stage.number}
                stage={stage}
                kindLabel={kinds[stage.kind]}
                riskLabel={risks[stage.risk]}
                tip={tips[stage.sign.key]}
                t={t}
                language={language}
              />
            ))}
          </ol>
          {pending.some((stage) => stage.team?.members.length > 0) && (
            <p className='jn-ta-muted'>
              {t('games.wendao.trialsAdvisor.selection')}
            </p>
          )}
          <p className='jn-ta-muted'>
            {t('games.wendao.trialsAdvisor.mechanics')}
          </p>
        </>
      )}
    </div>
  );
}

const TrialsAdvisorPanel = React.memo(function TrialsAdvisorPanel(view) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveTrialsAdvisor(view) : null),
    [expanded, view],
  );
  if (!view.unlocked) return null;
  return (
    <section
      className='jn-trials-advisor'
      data-testid='trials-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        data-testid='trials-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Compass size={19} aria-hidden />
        <strong id={`${id}-title`}>
          {t('games.wendao.trialsAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <TrialsReport report={report} t={t} language={i18n.language} />
        )}
      </div>
    </section>
  );
});

export default TrialsAdvisorPanel;
