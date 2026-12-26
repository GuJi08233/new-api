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
import { ChevronDown, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveAllianceBossAdvisor } from './alliance_boss_advisor';
import { discipleName } from './text';
import './alliance_boss_advisor.css';

function Reward({ goal, t, number }) {
  if (goal.earned)
    return <span>{t('games.wendao.allianceBossAdvisor.earned')}</span>;
  const rewards = [];
  if (goal.stone) rewards.push(t('灵石') + ' ×' + number(goal.stone));
  if (goal.rep) rewards.push(t('声望') + ' ×' + number(goal.rep));
  if (goal.pills) rewards.push(t('破境丹') + ' ×' + number(goal.pills));
  return rewards.length ? <span>{rewards.join(' · ')}</span> : null;
}

function Target({ goal, t, number }) {
  return (
    <article>
      <strong>
        {goal.pct === 100
          ? t('games.wendao.allianceBossAdvisor.kill', {
              gap: number(goal.gap),
            })
          : t('games.wendao.allianceBossAdvisor.stage', {
              pct: goal.pct,
              gap: number(goal.gap),
            })}
      </strong>
      <span>
        {t('games.wendao.allianceBossAdvisor.odds', {
          pct: number(goal.chance * 100),
          min: number(goal.minHits),
          max: number(goal.maxHits),
        })}
      </span>
      {goal.shortHits > 0 ? (
        <b>
          {t('games.wendao.allianceBossAdvisor.deficit', {
            hits: number(goal.shortHits),
            damage: number(goal.shortDamage),
          })}
        </b>
      ) : goal.worstShortDamage > 0 ? (
        <b>
          {t('games.wendao.allianceBossAdvisor.risk', {
            damage: number(goal.worstShortDamage),
          })}
        </b>
      ) : null}
      <Reward goal={goal} t={t} number={number} />
    </article>
  );
}

function adviceText(key, report, t, number, language) {
  const { change, nextPeer } = report;
  const name = (d) => discipleName(d.name, language).trim() || '#' + d.id;
  switch (key) {
    case 'join':
      return t('games.wendao.allianceBossAdvisor.join');
    case 'unavailable':
      return t('games.wendao.allianceBossAdvisor.unavailable');
    case 'claim':
      return t('games.wendao.allianceBossAdvisor.claim');
    case 'defeated':
      return t('games.wendao.allianceBossAdvisor.defeated');
    case 'spent':
      return t('games.wendao.allianceBossAdvisor.spent');
    case 'weekOver':
      return t('games.wendao.allianceBossAdvisor.weekOver');
    case 'pick':
      return t('games.wendao.allianceBossAdvisor.pick');
    case 'finish':
      return t('games.wendao.allianceBossAdvisor.finish');
    case 'add':
      return t('games.wendao.allianceBossAdvisor.add', {
        name: name(change.add),
        bonus: change.bonus,
        gain: number(change.gain),
      });
    case 'swap':
      return t('games.wendao.allianceBossAdvisor.swap', {
        from: name(change.remove),
        to: name(change.add),
        bonus: change.bonus,
        gain: number(change.gain),
      });
    case 'peer':
      return t('games.wendao.allianceBossAdvisor.peer', {
        bonus: nextPeer.bonus,
        mean: number(nextPeer.expected),
      });
    case 'possible':
      return t('games.wendao.allianceBossAdvisor.possible');
    case 'help':
      return t('games.wendao.allianceBossAdvisor.help');
    case 'fury':
      return t('games.wendao.allianceBossAdvisor.fury', {
        mean: number(report.furyExpected),
      });
    case 'strike':
      return t('games.wendao.allianceBossAdvisor.strike');
  }
}

function Report({ report, t, language }) {
  const { kind, stage, kill, personal } = report;
  const hit = report.remaining > 0 ? report.hit : null;
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
    .format;
  return (
    <div className='sc-aba-body' data-testid='alliance-boss-advisor-report'>
      {report.hp !== undefined && (
        <div className='sc-aba-status'>
          <strong>
            {t('games.wendao.allianceBossAdvisor.hp', {
              hp: number(report.hp),
              pct:
                report.hpPct > 0 && report.hpPct < 0.01
                  ? '≤' + number(0.01)
                  : number(report.hpPct),
            })}
          </strong>
          {report.today || report.attacked || report.hp === 0 ? (
            <span>
              {t('games.wendao.allianceBossAdvisor.turns', {
                today: report.today,
                week: report.remaining,
              })}
            </span>
          ) : null}
        </div>
      )}
      {hit && (
        <div className='sc-aba-strike'>
          <strong>
            {t('games.wendao.allianceBossAdvisor.damage', {
              low: number(hit.low),
              high: number(hit.high),
              mean: number(hit.expected),
            })}
          </strong>
          <span>
            {t('games.wendao.allianceBossAdvisor.base', {
              low: number(hit.baseLow),
              high: number(hit.baseHigh),
              bonus: hit.bonus,
            })}
          </span>
          {kind === 'iron_shell' && (
            <span>
              {hit.bonus
                ? t('games.wendao.allianceBossAdvisor.pierced')
                : t('games.wendao.allianceBossAdvisor.armor')}
            </span>
          )}
          {kind === 'blood_fury' && (
            <span>
              {report.furyGap
                ? t('games.wendao.allianceBossAdvisor.furyGap', {
                    gap: number(report.furyGap),
                  })
                : t('games.wendao.allianceBossAdvisor.exposed')}
            </span>
          )}
          {kind === 'spirit_tide' && (
            <span>
              {t('games.wendao.allianceBossAdvisor.tide', {
                peers: report.peerBonus,
                elements: report.elementBonus,
              })}
            </span>
          )}
        </div>
      )}
      <ul>
        {report.advice.map((key) => (
          <li key={key}>{adviceText(key, report, t, number, language)}</li>
        ))}
      </ul>
      {hit && (
        <>
          <p>{t('games.wendao.allianceBossAdvisor.projection')}</p>
          <div className='sc-aba-goals'>
            {stage.pct !== 100 && <Target goal={stage} t={t} number={number} />}
            <Target goal={kill} t={t} number={number} />
          </div>
        </>
      )}
      {report.hp > 0 &&
        (report.today || report.attacked) &&
        personal !== undefined && (
          <article>
            {personal ? (
              <>
                <strong>
                  {t('games.wendao.allianceBossAdvisor.personal', {
                    target: personal.target,
                    gap: personal.gap,
                  })}
                </strong>
                {personal.shortHits > 0 && (
                  <b>
                    {t('games.wendao.allianceBossAdvisor.short', {
                      n: personal.shortHits,
                    })}
                  </b>
                )}
                <Reward goal={personal} t={t} number={number} />
              </>
            ) : (
              <strong>{t('games.wendao.allianceBossAdvisor.top')}</strong>
            )}
          </article>
        )}
    </div>
  );
}

const AllianceBossAdvisorPanel = React.memo(
  function AllianceBossAdvisorPanel(snapshot) {
    const { t, i18n } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const report = useMemo(
      () => (expanded ? deriveAllianceBossAdvisor(snapshot) : null),
      [expanded, snapshot],
    );
    return (
      <section
        className='sc-alliance-boss-advisor'
        aria-labelledby={id + '-title'}
        data-testid='alliance-boss-advisor-panel'
      >
        <button
          type='button'
          aria-expanded={expanded}
          aria-controls={id}
          data-testid='alliance-boss-advisor-toggle'
          onClick={() => setExpanded((open) => !open)}
        >
          <Swords size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.allianceBossAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <Report
              report={report}
              t={t}
              language={i18n.resolvedLanguage || i18n.language}
            />
          )}
        </div>
      </section>
    );
  },
);

export default AllianceBossAdvisorPanel;
