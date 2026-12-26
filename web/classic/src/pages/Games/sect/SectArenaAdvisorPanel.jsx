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

import React, { useId, useMemo, useReducer, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { discipleName, getArenaRankText, getElementNames } from './text';
import { deriveSectArenaAdvisor } from './sect_arena_advisor';
import './sect_arena_advisor.css';

const signed = (n) => (n > 0 ? '+' + n : String(n));

function Progress({ report, t }) {
  const { rating, next, gap, remaining, goals } = report;
  const ranks = getArenaRankText(t);
  return (
    <div className='sc-saa-progress'>
      <strong>
        {remaining === null
          ? t('games.wendao.sectArenaAdvisor.dayUnknown')
          : t('games.wendao.sectArenaAdvisor.daily', { n: remaining })}
      </strong>
      <p>{t('games.wendao.sectArenaAdvisor.unlimited')}</p>
      {rating !== null && (
        <strong>
          {next
            ? t('games.wendao.sectArenaAdvisor.next', {
                rank: ranks[next],
                gap,
              })
            : t('games.wendao.sectArenaAdvisor.apex')}
        </strong>
      )}
      {goals.length > 0 && (
        <div className='sc-saa-goals'>
          <strong>{t('games.wendao.sectArenaAdvisor.month')}</strong>
          {goals.map((goal) => {
            const target = { n: goal.target };
            const title =
              goal.kind === 'wins'
                ? t('games.wendao.sectArenaAdvisor.winGoal', target)
                : goal.kind === 'peak'
                  ? t('games.wendao.sectArenaAdvisor.peakGoal', target)
                  : t('games.wendao.sectArenaAdvisor.battleGoal', target);
            const n = goal.remaining;
            let status;
            if (goal.claimed)
              status = t('games.wendao.sectArenaAdvisor.claimed');
            else if (!n) status = t('games.wendao.sectArenaAdvisor.ready');
            else if (goal.kind === 'wins')
              status = t('games.wendao.sectArenaAdvisor.wins', { n });
            else if (goal.kind === 'peak')
              status = t('games.wendao.sectArenaAdvisor.peak', { n });
            else status = t('games.wendao.sectArenaAdvisor.battles', { n });
            return (
              <span key={goal.id}>
                {title} · {status}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Match({ match, label, t }) {
  const { fighter, outgoing, incoming, gap } = match;
  return (
    <div className='sc-saa-match'>
      <span>
        {label(fighter)} · {fighter.power}
      </span>
      <span>
        {t('games.wendao.sectArenaAdvisor.factors', { outgoing, incoming })}{' '}
        <b className={gap < 0 ? 'sc-saa-risk' : 'sc-saa-good'}>
          {t('games.wendao.sectArenaAdvisor.gap', { n: signed(gap) })}
        </b>
      </span>
    </div>
  );
}

function Challenges({ opponents, t, language }) {
  const [selected, setSelected] = useState(null);
  const current = opponents.find((o) => o.id === selected) ?? opponents[0];
  const { rounds, team, order, rewards } = current;
  const elements = getElementNames(t);
  const label = (f) => {
    const name =
      discipleName(f.name, language).trim() || (f.id ? '#' + f.id : '—');
    return name + ' · ' + elements[f.element];
  };
  const bands = {
    strong: t('games.wendao.sectArenaAdvisor.strong'),
    close: t('games.wendao.sectArenaAdvisor.close'),
    risk: t('games.wendao.sectArenaAdvisor.risk'),
  };
  const heading = t('games.wendao.sectArenaAdvisor.targets');
  return (
    <>
      <strong>{heading}</strong>
      <div className='sc-saa-targets' role='group' aria-label={heading}>
        {opponents.map((o, index) => (
          <button
            key={o.id}
            type='button'
            aria-pressed={o.id === current.id}
            onClick={() => setSelected(o.id)}
          >
            <span className='sc-saa-line'>
              <strong>{o.name}</strong>
              <b className={o.band === 'risk' ? 'sc-saa-risk' : 'sc-saa-good'}>
                {index === 0 && o.band !== 'risk' && (
                  <>{t('games.wendao.sectArenaAdvisor.best')} · </>
                )}
                {bands[o.band]}
              </b>
            </span>
            <span className='sc-saa-line'>
              <span>
                {t('games.wendao.sectArenaAdvisor.power', { power: o.power })}
              </span>
              {o.change && (
                <span>
                  {t('games.wendao.sectArenaAdvisor.elo', {
                    win: signed(o.change.win),
                    loss: signed(o.change.loss),
                  })}
                </span>
              )}
            </span>
          </button>
        ))}
      </div>
      <div className='sc-saa-line' aria-live='polite'>
        <strong>{current.name}</strong>
        <strong>
          {t('games.wendao.sectArenaAdvisor.team', {
            names: team.map(label).join(' / '),
          })}
        </strong>
      </div>
      <p>{t('games.wendao.sectArenaAdvisor.order')}</p>
      <ol>
        {rounds.map(({ defender, matches }, i) => {
          const pick = order[i];
          const others = matches.filter((m) => m !== pick);
          return (
            <li key={i}>
              <strong>
                {i + 1}. {label(defender)} · {defender.power}
              </strong>
              {pick ? (
                <Match match={pick} label={label} t={t} />
              ) : (
                <p>{t('games.wendao.sectArenaAdvisor.stopped')}</p>
              )}
              {others.length > 0 && (
                <details>
                  <summary>
                    {t('games.wendao.sectArenaAdvisor.compare', {
                      n: others.length,
                    })}
                  </summary>
                  {others.map((m) => (
                    <Match key={m.fighter.id} match={m} label={label} t={t} />
                  ))}
                </details>
              )}
            </li>
          );
        })}
      </ol>
      {rewards.length > 0 && (
        <>
          <strong>{t('games.wendao.sectArenaAdvisor.rewards')}</strong>
          {rewards.map(({ wins, rep, stone }) => (
            <span key={wins}>
              {t('games.wendao.sectArenaAdvisor.payout', {
                wins,
                rep,
                stone: stone === null ? '—' : signed(stone),
              })}
            </span>
          ))}
        </>
      )}
      <p>{t('games.wendao.sectArenaAdvisor.method')}</p>
      <p>{t('games.wendao.sectArenaAdvisor.rules')}</p>
    </>
  );
}

function Report({ report, t, language }) {
  const { state } = report;
  if (state === 'unfounded')
    return <p>{t('games.wendao.sectArenaAdvisor.unfounded')}</p>;
  return (
    <>
      <Progress report={report} t={t} />
      {state === 'empty' && <p>{t('games.wendao.sectArenaAdvisor.empty')}</p>}
      {state === 'noOpponents' && (
        <p>{t('games.wendao.sectArenaAdvisor.noOpponents')}</p>
      )}
      {(state === 'missing' || (state === 'ready' && report.partial)) && (
        <p>{t('games.wendao.sectArenaAdvisor.missing')}</p>
      )}
      {state === 'ready' && (
        <Challenges opponents={report.opponents} language={language} t={t} />
      )}
    </>
  );
}

const SectArenaAdvisorPanel = React.memo(function SectArenaAdvisorPanel(props) {
  const { t, i18n } = useTranslation();
  const [expanded, toggle] = useReducer((open) => !open, false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveSectArenaAdvisor(props) : null),
    [expanded, props],
  );
  return (
    <section
      className='sc-sect-arena-advisor'
      data-testid='sect-arena-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='sect-arena-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={toggle}
      >
        <span aria-hidden='true'>🏟️</span>
        <strong id={id + '-title'}>
          {t('games.wendao.sectArenaAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div className='sc-saa-body' data-testid='sect-arena-advisor-report'>
            <Report
              report={report}
              language={i18n.resolvedLanguage || i18n.language}
              t={t}
            />
          </div>
        )}
      </div>
    </section>
  );
});

export default SectArenaAdvisorPanel;
