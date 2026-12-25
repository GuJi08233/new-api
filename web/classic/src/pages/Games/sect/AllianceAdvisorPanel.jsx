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
import { ChevronDown, Gem, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { discipleName, getResourceNames } from './text';
import { deriveAllianceAdvisor } from './alliance_advisor';
import './alliance_advisor.css';

function Checklist({ daily, gains, t }) {
  const names = {
    assist: t('wendao.allianceAdvisor.assist'),
    publish: t('wendao.allianceAdvisor.publish'),
    wish: t('wendao.allianceAdvisor.wish'),
    boost: t('wendao.allianceAdvisor.boost'),
    infuse: t('wendao.allianceAdvisor.infuse'),
    infuseClaim: t('wendao.allianceAdvisor.infuseClaim'),
    stars: t('wendao.allianceAdvisor.stars'),
    post: t('wendao.allianceAdvisor.post'),
    learn: t('wendao.allianceAdvisor.learn'),
    learnBonus: t('wendao.allianceAdvisor.learnBonus'),
    send: t('wendao.allianceAdvisor.send'),
    receive: t('wendao.allianceAdvisor.receive'),
    toast: t('wendao.allianceAdvisor.toast'),
    feast: t('wendao.allianceAdvisor.feast'),
    bounty: t('wendao.allianceAdvisor.bounty'),
    attack: t('wendao.allianceAdvisor.attack'),
    pending: t('wendao.allianceAdvisor.pending'),
  };
  return (
    <div>
      <h4>
        {t('wendao.allianceAdvisor.daily', {
          n: daily.actions.length,
          contribution: daily.contribution,
        })}
      </h4>
      {daily.actions.length ? (
        <ol className='sc-aa-tasks'>
          {daily.actions.map(({ id, times, gain, used, limit }) => (
            <li key={id}>
              <div className='sc-aa-row'>
                <strong>
                  {names[id]}
                  {times > 1 && ` ×${times}`}
                </strong>
                {limit && (
                  <small>
                    {t('wendao.allianceAdvisor.used', { used, limit })}
                  </small>
                )}
              </div>
              {Object.keys(gain).length > 0 && <p>{gains(gain)}</p>}
            </li>
          ))}
        </ol>
      ) : (
        <p>{t('wendao.allianceAdvisor.clear')}</p>
      )}
      {daily.capped.length > 0 && (
        <p>
          {t('wendao.allianceAdvisor.capped', {
            names: daily.capped.map((id) => names[id]).join(' · '),
          })}
        </p>
      )}
    </div>
  );
}

function Battle({ battle, gains, t, language }) {
  if (!battle) return <p>{t('wendao.allianceAdvisor.missing')}</p>;
  const {
    kind,
    hp,
    maxHp,
    stage = { pct: 0, gap: 0 },
    personalGap = 0,
    remaining = 0,
  } = battle;
  const team = Array.isArray(battle.team) ? battle.team : [];
  const names = {
    iron_shell: t('玄甲妖王'),
    blood_fury: t('狂血魔尊'),
    spirit_tide: t('聚灵古蛟'),
  };
  const advice = {
    iron_shell: t('wendao.allianceAdvisor.iron'),
    blood_fury:
      hp * 2 < maxHp
        ? t('wendao.allianceAdvisor.fury')
        : t('wendao.allianceAdvisor.blood'),
    spirit_tide: t('wendao.allianceAdvisor.tide'),
  };
  const lineup = team.map(
    ({ id, name }) =>
      (Array.isArray(name) &&
        name.length === 3 &&
        name.every(Number.isSafeInteger) &&
        discipleName(name, language).trim()) ||
      `#${id}`,
  );
  return (
    <div>
      <h4>
        <Swords size={16} aria-hidden /> {t('wendao.allianceAdvisor.battle')}
      </h4>
      <div className='sc-aa-row'>
        <strong>{names[kind] ?? t('wendao.allianceAdvisor.missing')}</strong>
        <span>
          {hp} / {maxHp}
        </span>
      </div>
      <meter
        min={0}
        max={maxHp}
        value={hp}
        aria-label={t('wendao.allianceAdvisor.hp')}
      />
      <p>
        {t('wendao.allianceAdvisor.array', {
          strokes: battle.strokes,
          total: battle.total,
          mine: battle.mine,
        })}
      </p>
      {hp === 0 ? (
        <b>{t('wendao.allianceAdvisor.defeated')}</b>
      ) : (
        <>
          <p>
            {t('wendao.allianceAdvisor.attempts', {
              today: battle.today,
              remaining,
            })}
          </p>
          {personalGap > 0 && (
            <p className={personalGap > remaining ? 'sc-aa-warn' : ''}>
              {t('wendao.allianceAdvisor.seal', { gap: personalGap })}
            </p>
          )}
          <div className='sc-aa-stage'>
            <strong>
              {t('wendao.allianceAdvisor.stage', {
                pct: stage.pct,
                gap: stage.gap,
              })}
            </strong>
            {stage.earned ? (
              <p>{t('wendao.allianceAdvisor.earned')}</p>
            ) : (
              <p>{gains(stage) || t('wendao.allianceAdvisor.missing')}</p>
            )}
            {team.length > 0 && (
              <b>
                {t('wendao.allianceAdvisor.hits', {
                  min: battle.minHits,
                  max: battle.maxHits,
                })}
              </b>
            )}
            {battle.minHits > remaining && (
              <p className='sc-aa-warn'>
                {t('wendao.allianceAdvisor.support')}
              </p>
            )}
            {battle.averageHits && (
              <b>
                {t('wendao.allianceAdvisor.history', { n: battle.averageHits })}
              </b>
            )}
          </div>
          {team.length ? (
            <>
              <strong>
                {t('wendao.allianceAdvisor.team', {
                  names: lineup.join(' · '),
                })}
              </strong>
              <p>
                {t('wendao.allianceAdvisor.damage', {
                  bonus: battle.bonus,
                  low: battle.low,
                  high: battle.high,
                })}
              </p>
            </>
          ) : (
            <p>{t('wendao.allianceAdvisor.noTeam')}</p>
          )}
          {kind && <p>{advice[kind]}</p>}
          <p>{t('wendao.allianceAdvisor.tactics')}</p>
        </>
      )}
    </div>
  );
}

function Vault({ vault, t }) {
  const items = {
    vault_essence: t('器魂'),
    vault_qi: t('聚气丹'),
    vault_break: t('破境丹'),
    vault_fruit: t('朱果'),
    vault_lotus: t('七彩莲'),
  };
  return (
    <div>
      <h4>
        <Gem size={16} aria-hidden /> {t('wendao.allianceAdvisor.vault')}
      </h4>
      {!vault ? (
        <p>{t('wendao.allianceAdvisor.missing')}</p>
      ) : (
        <>
          <strong>
            {t('wendao.allianceAdvisor.budget', {
              budget: vault.budget,
              spent: vault.spent,
              left: vault.left,
            })}
          </strong>
          {Array.isArray(vault.goods) && vault.goods.length ? (
            <>
              <p>{t('wendao.allianceAdvisor.priority')}</p>
              <ul>
                {vault.goods.map(
                  ({ id, amount, quantity, remaining, cost }) => (
                    <li key={id}>
                      <div className='sc-aa-row'>
                        <strong>
                          {items[id]} ×{amount}
                        </strong>
                        {quantity > 0 && (
                          <b>
                            {t('wendao.allianceAdvisor.buy', { n: quantity })}
                          </b>
                        )}
                      </div>
                      <p>
                        {t('wendao.allianceAdvisor.price', { cost, remaining })}
                      </p>
                    </li>
                  ),
                )}
              </ul>
              {vault.gap > 0 && (
                <p className='sc-aa-warn'>
                  {t('wendao.allianceAdvisor.gap', { gap: vault.gap })}
                </p>
              )}
            </>
          ) : (
            <p>{t('wendao.allianceAdvisor.none')}</p>
          )}
        </>
      )}
    </div>
  );
}

function Report({ report, t, language }) {
  if (!report.joined) return <p>{t('wendao.allianceAdvisor.join')}</p>;
  const daily = report.daily || { actions: [], capped: [], contribution: 0 };
  const labels = {
    contribution: t('贡献'),
    ...getResourceNames(t),
    pills: t('破境丹'),
  };
  const gains = (reward) =>
    Object.keys(labels)
      .filter((key) => reward[key] > 0)
      .map((key) => `${labels[key]} +${reward[key]}`)
      .join(' · ');
  return (
    <>
      <Checklist daily={daily} gains={gains} t={t} />
      <div className='sc-aa-plans'>
        <Battle
          battle={report.battle}
          gains={gains}
          t={t}
          language={language}
        />
        <Vault vault={report.vault} t={t} />
      </div>
      <p>{t('wendao.allianceAdvisor.note')}</p>
    </>
  );
}

const AllianceAdvisorPanel = React.memo(function AllianceAdvisorPanel(props) {
  const { t, i18n } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveAllianceAdvisor(props) : null),
    [expanded, props],
  );
  return (
    <section
      className='sc-alliance-advisor'
      data-testid='alliance-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='alliance-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <span aria-hidden='true'>🏯</span>
        <strong id={id + '-title'}>{t('wendao.allianceAdvisor.title')}</strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {report && (
          <div className='sc-aa-body' data-testid='alliance-advisor-report'>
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
});

export default AllianceAdvisorPanel;
