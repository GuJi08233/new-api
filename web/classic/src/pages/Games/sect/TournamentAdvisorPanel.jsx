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

import React, { useId, useMemo, useReducer } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { discipleName, getElementNames, getMoveText } from './text';
import {
  deriveTournamentAdvisor,
  edgeFactor,
  SPELL_QI,
  tournamentName,
} from './tournament_advisor';
import './tournament_advisor.css';

function fighterName({ id, name }, language) {
  return discipleName(tournamentName(name), language).trim() || `#${id}`;
}

function Matchup({ edge, t }) {
  const factors = { outgoing: edgeFactor(edge), incoming: edgeFactor(-edge) };
  if (edge === 1)
    return <b>{t('games.wendao.tournamentAdvisor.advantage', factors)}</b>;
  if (edge === -1)
    return (
      <b className='sc-ta-risk'>
        {t('games.wendao.tournamentAdvisor.disadvantage', factors)}
      </b>
    );
  if (edge === 0)
    return <span>{t('games.wendao.tournamentAdvisor.neutral')}</span>;
  return <span>{t('games.wendao.tournamentAdvisor.unknown')}</span>;
}

function Lineup({ report, elements, t, language }) {
  const signup = report.phase === 'signup';
  return (
    <>
      <strong>
        {signup
          ? t('games.wendao.tournamentAdvisor.lineup', {
              n: report.team.length,
              coverage: report.coverage,
            })
          : t('games.wendao.tournamentAdvisor.pick', {
              element: elements[report.opponent.element] ?? '—',
            })}
      </strong>
      {report.team.length ? (
        <ol>
          {report.team.map((f, index) => (
            <li key={f.id}>
              <div className='sc-ta-row'>
                <strong>
                  {index + 1}. {fighterName(f, language)} ·{' '}
                  {elements[f.element] ?? '—'}
                </strong>
                {signup ? (
                  f.beats !== null && (
                    <b>
                      {t('games.wendao.tournamentAdvisor.beats', {
                        element: elements[f.beats],
                      })}
                    </b>
                  )
                ) : (
                  <Matchup edge={f.edge} t={t} />
                )}
              </div>
              <p>
                {t('战力 {{power}}', { power: f.power })} ·{' '}
                {t('games.wendao.tournamentAdvisor.hp', {
                  hp: f.hp,
                  max: f.maxHp ?? f.hp,
                })}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p>{t('games.wendao.tournamentAdvisor.empty')}</p>
      )}
      {signup ? (
        <>
          <strong className={report.carry ? '' : 'sc-ta-risk'}>
            {t('games.wendao.tournamentAdvisor.stock', {
              stock: report.stock,
              carry: report.carry,
            })}
          </strong>
          <p>{t('games.wendao.tournamentAdvisor.strategy')}</p>
        </>
      ) : (
        <p>{t('games.wendao.tournamentAdvisor.pickHint')}</p>
      )}
    </>
  );
}

const range = ([low, high]) => (low === high ? String(low) : `${low}–${high}`);

function DuelForecast({ report, elements, t, language }) {
  const { me, opponent, pills, intent, moves, bench, finalTurn } = report;
  const names = getMoveText(t);
  const blocked = {
    qi: t('games.wendao.tournamentAdvisor.needQi', { n: SPELL_QI }),
    pills: t('games.wendao.tournamentAdvisor.noPills'),
    full: t('games.wendao.tournamentAdvisor.full'),
    missing: t('games.wendao.tournamentAdvisor.missing'),
  };
  return (
    <>
      <div className='sc-ta-row'>
        <strong>
          {fighterName(me, language)} · {elements[me.element] ?? '—'} →{' '}
          {elements[opponent.element] ?? '—'}
        </strong>
        <Matchup edge={me.edge} t={t} />
      </div>
      <div className='sc-ta-row'>
        <strong>
          {t('games.wendao.tournamentAdvisor.intent', {
            move: names[intent]?.name ?? '—',
          })}
        </strong>
        <span>
          {t('games.wendao.tournamentAdvisor.resources', {
            qi: me.qi ?? '—',
            pills: pills ?? '—',
          })}
        </span>
      </div>
      {intent === 'charge' && !finalTurn && (
        <p className='sc-ta-risk'>
          {t('games.wendao.tournamentAdvisor.charge')}
        </p>
      )}
      {finalTurn && (
        <p className='sc-ta-risk'>
          {t('games.wendao.tournamentAdvisor.lastTurn')}
        </p>
      )}
      {moves.length ? (
        <ul>
          {moves.map((m) => (
            <li key={m.move} data-move={m.move}>
              <div className='sc-ta-row'>
                <strong>{names[m.move].name}</strong>
                {m.win && <b>{t('games.wendao.tournamentAdvisor.win')}</b>}
                {m.risk && (
                  <b className='sc-ta-risk'>
                    {m.risk === 'loss'
                      ? t('games.wendao.tournamentAdvisor.loss')
                      : t('games.wendao.tournamentAdvisor.danger')}
                  </b>
                )}
              </div>
              {m.blocked ? (
                <p>{blocked[m.blocked]}</p>
              ) : (
                <>
                  <p>
                    {t('games.wendao.tournamentAdvisor.exchange', {
                      dealt: range(m.dealt),
                      taken: range(m.taken),
                    })}
                  </p>
                  {m.reflected > 0 && (
                    <b>
                      {t('games.wendao.tournamentAdvisor.reflect', {
                        n: m.reflected,
                      })}
                    </b>
                  )}
                  {m.struck > 0 && (
                    <b className='sc-ta-risk'>
                      {t('games.wendao.tournamentAdvisor.recoil', {
                        n: m.struck,
                      })}
                    </b>
                  )}
                  {m.move === 'pill' ? (
                    <p>
                      {t('games.wendao.tournamentAdvisor.heal', { n: m.heal })}
                    </p>
                  ) : (
                    <p>
                      {t('games.wendao.tournamentAdvisor.qi', {
                        change: m.qiChange > 0 ? `+${m.qiChange}` : m.qiChange,
                        qi: m.qi,
                      })}
                    </p>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>{blocked.missing}</p>
      )}
      {bench.length > 0 && (
        <p>
          {t('games.wendao.tournamentAdvisor.bench', {
            names: bench.map((f) => fighterName(f, language)).join(' · '),
          })}
        </p>
      )}
    </>
  );
}

function Report({ report, language, t }) {
  if (report.phase === 'over')
    return <p>{t('games.wendao.tournamentAdvisor.over')}</p>;
  if (report.phase === 'missing')
    return <p>{t('games.wendao.tournamentAdvisor.missing')}</p>;
  const Content = report.phase === 'duel' ? DuelForecast : Lineup;
  return (
    <Content
      report={report}
      elements={getElementNames(t)}
      language={language}
      t={t}
    />
  );
}

const TournamentAdvisorPanel = React.memo(
  function TournamentAdvisorPanel(props) {
    const { t, i18n } = useTranslation();
    const [expanded, toggle] = useReducer((open) => !open, false);
    const id = useId();
    const report = useMemo(
      () => (expanded ? deriveTournamentAdvisor(props) : null),
      [expanded, props],
    );
    return (
      <section
        className='sc-tournament-advisor'
        data-testid='tournament-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='tournament-advisor-toggle'
          aria-controls={id}
          aria-expanded={expanded}
          onClick={toggle}
        >
          <span aria-hidden='true'>⚔️</span>
          <strong id={id + '-title'}>
            {t('games.wendao.tournamentAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <div className='sc-ta-body' data-testid='tournament-advisor-report'>
              <Report
                report={report}
                t={t}
                language={i18n.resolvedLanguage || i18n.language}
              />
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default TournamentAdvisorPanel;
