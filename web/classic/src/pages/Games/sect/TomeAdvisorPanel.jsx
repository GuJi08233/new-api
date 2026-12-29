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
import { BookOpen, ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { manualEffectText, schoolLabel } from './manual';
import { getRareText, getResourceNames } from './text';
import { deriveTomeAdvisor } from './tome_advisor';
import './tome_advisor.css';

function DailyAdvice({ daily, hasOptions, t }) {
  if (!hasOptions && daily?.state === 'preview')
    return t('wendao.tomeStudy.preview', {
      stone: daily.stone,
      exp: daily.exp,
    });
  if (!hasOptions && daily?.state === 'received')
    return t('wendao.tomeStudy.received', {
      stone: daily.stone,
      exp: Number(daily.exp.toPrecision(4)),
    });
  switch (daily?.state) {
    case 'preview':
      return t('games.wendao.tomeAdvisor.before');
    case 'received':
      return t('games.wendao.tomeAdvisor.after', {
        stone: daily.stone,
        exp: Number(daily.exp.toPrecision(4)),
      });
    case 'expired':
      return t('games.wendao.tomeAdvisor.expired');
    case 'empty':
      return t('wendao.tomeStudy.empty');
    default:
      return t('games.wendao.tomeAdvisor.unavailable');
  }
}

function Materials({ costs, labels, t }) {
  return (
    <ul className='sc-ta-materials'>
      {costs.map(({ key, need, gap }) => (
        <li key={key}>
          <span>
            {labels[key]} × {need}
          </span>
          <span className={gap > 0 ? 'sc-ta-short' : ''}>
            {gap == null
              ? t('games.wendao.sectManualAdvisor.stockUnknown')
              : gap > 0
                ? t('games.wendao.sectManualAdvisor.short', { n: gap })
                : t('games.wendao.sectManualAdvisor.enough')}
          </span>
        </li>
      ))}
    </ul>
  );
}

function volumeName(volume, t) {
  if (!volume) return t('games.wendao.tomeAdvisor.newVolume');
  // Names may repeat. The school uniquely identifies a manual in the sect.
  const school = schoolLabel(volume.school, t);
  return volume.name ? `${volume.name} · ${school}` : school;
}

function StudyOption({ volume, option, rank, max, labels, t }) {
  const title = volumeName(volume, t);
  return (
    <li
      className='sc-ta-option'
      data-testid={`tome-advisor-volume-${volume?.id ?? 'new'}`}
    >
      <div className='sc-ta-heading'>
        <strong>
          {option && `${rank}. `}
          <bdi>{title}</bdi>
        </strong>
        {volume && (
          <span>
            {t('games.wendao.sectManualAdvisor.level', {
              level: volume.level,
              max,
            })}
          </span>
        )}
      </div>
      {volume && (
        <>
          <progress aria-label={title} value={volume.level} max={max} />
          <p>{manualEffectText(volume.school, volume.bonus, t)}</p>
          <p>
            {volume.remaining
              ? t('games.wendao.sectManualAdvisor.remaining', {
                  n: volume.remaining,
                })
              : t('games.wendao.tomeAdvisor.mastered')}
          </p>
        </>
      )}
      {option ? (
        <>
          {option.choices?.map(({ school, bonus }) => (
            <p key={school}>
              {schoolLabel(school, t)} · {manualEffectText(school, bonus, t)}
            </p>
          ))}
          {option.gain && (
            <p className='sc-ta-gain'>
              {t('games.wendao.sectManualAdvisor.gain')} ·{' '}
              {manualEffectText(option.school, option.gain, t)}
            </p>
          )}
          <Materials costs={option.costs} labels={labels} t={t} />
          <strong className='sc-ta-status'>
            {!option.quoted
              ? t('games.wendao.tomeAdvisor.estimate')
              : option.ready
                ? t('games.wendao.sectManualAdvisor.enough')
                : option.unknownStock
                  ? t('games.wendao.sectManualAdvisor.stockUnknown')
                  : t('games.wendao.sectManualAdvisor.insufficient')}
          </strong>
          <p>{t('games.wendao.tomeAdvisor.payback', { n: option.payback })}</p>
        </>
      ) : volume.remaining ? (
        <p>{t('games.wendao.tomeAdvisor.unavailable')}</p>
      ) : null}
    </li>
  );
}

function Report({ report, t }) {
  if (report.state === 'missing')
    return <p>{t('games.wendao.tomeAdvisor.unavailable')}</p>;
  if (report.state === 'locked') {
    return (
      <p>
        {t('games.wendao.sectManualAdvisor.locked', {
          hall: report.hall ?? '—',
          min: report.minHall,
        })}
      </p>
    );
  }
  const { daily, seals, nextSeal, plan, volumes, recommendations, maxLevel } =
    report;
  const labels = { ...getResourceNames(t), ...getRareText(t) };
  const first = recommendations[0];
  const options = recommendations.map((option) => ({
    option,
    volume: volumes.find((v) => v.id === option.id),
  }));
  for (const volume of volumes) {
    if (!recommendations.some((option) => option.id === volume.id))
      options.push({ volume });
  }
  return (
    <div className='sc-ta-report' data-testid='tome-advisor-report'>
      <div className='sc-ta-overview'>
        <strong>
          {t('games.wendao.tomeAdvisor.progress', {
            level: report.total,
            max: report.max,
          })}
        </strong>
        <p>
          <DailyAdvice daily={daily} hasOptions={Boolean(first)} t={t} />
        </p>
        {first && (
          <p>
            {t('games.wendao.tomeAdvisor.increment', {
              stone: first.extraStone,
              exp: first.extraExp,
            })}
          </p>
        )}
        {seals
          .filter((seal) => seal.claimable)
          .map((seal) => (
            <p key={seal.tier} className='sc-ta-gain'>
              {t('games.wendao.tomeAdvisor.claimable', {
                seal: t(`wendao.tomeStudy.seal${seal.tier}`),
              })}
              {' · '}
              {t('wendao.tomeStudy.gift', {
                stone: seal.stone,
                herb: seal.herb,
              })}
            </p>
          ))}
      </div>
      {nextSeal && (
        <div className='sc-ta-plan' data-testid='tome-advisor-plan'>
          <strong>
            {t('games.wendao.tomeAdvisor.nextSeal', {
              seal: t(`wendao.tomeStudy.seal${nextSeal.tier}`),
              n: nextSeal.remaining,
            })}
          </strong>
          {plan && (
            <>
              <p>{t('games.wendao.tomeAdvisor.route')}</p>
              <ul className='sc-ta-targets'>
                {plan.targets.map(({ id, level }, index) => (
                  <li key={id ?? `new-${index}`}>
                    <bdi>
                      {volumeName(
                        volumes.find((v) => v.id === id),
                        t,
                      )}
                    </bdi>
                    {' → '}
                    {t('games.wendao.sectManualAdvisor.level', {
                      level,
                      max: maxLevel,
                    })}
                  </li>
                ))}
              </ul>
              <Materials costs={plan.costs} labels={labels} t={t} />
            </>
          )}
        </div>
      )}
      {report.state === 'partial' ? (
        <p>{t('games.wendao.tomeAdvisor.partial')}</p>
      ) : (
        <>
          <div>
            <h5>{t('games.wendao.tomeAdvisor.priority')}</h5>
            <p>{t('games.wendao.tomeAdvisor.pages')}</p>
            {report.allMaxed && (
              <strong>{t('games.wendao.sectManualAdvisor.allMaxed')}</strong>
            )}
          </div>
          {options.length > 0 && (
            <ol className='sc-ta-options'>
              {options.map(({ volume, option }, index) => (
                <StudyOption
                  key={volume?.id ?? 'new'}
                  volume={volume}
                  option={option}
                  rank={index + 1}
                  max={maxLevel}
                  labels={labels}
                  t={t}
                />
              ))}
            </ol>
          )}
          {first && (
            <p className='sc-ta-note'>{t('games.wendao.tomeAdvisor.method')}</p>
          )}
        </>
      )}
    </div>
  );
}

const TomeAdvisorPanel = React.memo(function TomeAdvisorPanel(snapshot) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const report = useMemo(
    () => (expanded ? deriveTomeAdvisor(snapshot) : null),
    [expanded, snapshot],
  );
  return (
    <section
      className='sc-tome-advisor'
      data-testid='tome-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        className='sc-ta-toggle'
        data-testid='tome-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <BookOpen size={16} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.tomeAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div hidden={!expanded} id={id}>
        {report && <Report report={report} t={t} />}
      </div>
    </section>
  );
});

export default TomeAdvisorPanel;
