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
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getPathText, getRealmNames, getResourceNames } from '../../sect/text';
import {
  getSkillNames,
  getSkillText,
  getWeaponNames,
  getWeaponText,
} from '../doufa/text';
import { COMBO_WINDOW, deriveArmsAdvisor, NODE_SHIELD } from './arms_advisor';
import './arms_advisor.css';

function ItemStats({ item, labels, t }) {
  return (
    <p>
      <strong>{labels.names[item.id]}</strong>
      {' · '}
      {t('games.wendao.armsAdvisor.stats', {
        hit: item.damage,
        frames: item.cooldown,
        mp: item.cost,
      })}
      {item.splash > 0 && (
        <> · {t('games.wendao.armsAdvisor.splash', { n: item.splash })}</>
      )}
      {item.heal > 0 && (
        <>
          {' '}
          ·{' '}
          {t('games.wendao.armsAdvisor.heal', { pct: item.heal, n: item.ward })}
        </>
      )}
      {item.slow > 0 && (
        <> · {t('games.wendao.armsAdvisor.slow', { n: item.slow })}</>
      )}
    </p>
  );
}

function PairAdvice({ pair, labels, t }) {
  const { weapon, skill, balance } = pair;
  return (
    <>
      <ItemStats item={weapon} labels={labels} t={t} />
      <ItemStats item={skill} labels={labels} t={t} />
      <p>{labels.effects[skill.id]}</p>
      <p>
        {weapon.melee
          ? t('games.wendao.armsAdvisor.melee')
          : skill.clear
            ? t('games.wendao.armsAdvisor.cover')
            : t('games.wendao.armsAdvisor.ranged')}
      </p>
      <b className={balance < 0 ? 'wd-aa-short' : ''}>
        {balance < 0
          ? t('games.wendao.armsAdvisor.drain', { n: (-balance).toFixed(2) })
          : t('games.wendao.armsAdvisor.stable', { n: balance.toFixed(2) })}
      </b>
    </>
  );
}

function PairRanking({ weapons, ranked, labels, t }) {
  const [open, setOpen] = useState(false);
  const [weapon, setWeapon] = useState();
  const [skill, setSkill] = useState();
  const id = useId();
  const active = weapons.includes(weapon) ? weapon : ranked[0].pair.weapon.id;
  const options = open
    ? ranked.filter(({ pair }) => pair.weapon.id === active)
    : [];
  const selected =
    options.find(({ pair }) => pair.skill.id === skill) ?? options[0];
  return (
    <div className='wd-aa-ranking'>
      <button
        type='button'
        aria-controls={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t('games.wendao.armsAdvisor.compare')}
        <ChevronDown size={16} aria-hidden />
      </button>
      <div id={id} hidden={!open}>
        {selected && (
          <>
            <div role='group' aria-label={t('法宝')} className='wd-aa-options'>
              {weapons.map((key) => (
                <button
                  key={key}
                  type='button'
                  aria-pressed={active === key}
                  onClick={() => setWeapon(key)}
                >
                  {labels.names[key]}
                </button>
              ))}
            </div>
            <p>
              {t('games.wendao.armsAdvisor.placement', { n: ranked.length })}
            </p>
            <div role='group' aria-label={t('法术')} className='wd-aa-options'>
              {options.map(({ pair, rank }) => (
                <button
                  key={pair.skill.id}
                  type='button'
                  aria-pressed={selected.pair === pair}
                  onClick={() => setSkill(pair.skill.id)}
                >
                  {rank}. {labels.names[pair.skill.id]}
                </button>
              ))}
            </div>
            <div aria-live='polite'>
              <p>{getWeaponText(t)[active]}</p>
              <PairAdvice pair={selected.pair} labels={labels} t={t} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Route({ route, labels, t }) {
  const { sect, minRealm, alt, realmGap } = route;
  return (
    <div className='wd-aa-route'>
      <p>
        {sect ? (
          <>
            {labels.path.sects[sect].name} · {labels.path.ranks[route.rank]}
            {route.foreign && <> · {t('games.wendao.armsAdvisor.foreign')}</>}
            {route.rankGap > 0 && (
              <>
                {' '}
                · {t('games.wendao.armsAdvisor.rankGap', { n: route.rankGap })}
              </>
            )}
            {route.earnedGap > 0 && (
              <>
                {' '}
                · {t('games.wendao.armsAdvisor.earned', { n: route.earnedGap })}
              </>
            )}
          </>
        ) : (
          <>
            {t('参悟绝学')}
            {route.busy && <> · {t('历练斗法进行中')}</>}
          </>
        )}
        {realmGap > 0 && (
          <>
            {' · '}
            {t('games.wendao.armsAdvisor.realm', {
              realm: labels.realms[minRealm],
              n: realmGap,
            })}
            {alt === 'gx_warden' && t('games.wendao.armsAdvisor.warden')}
            {alt === 'gx_throne' && t('games.wendao.armsAdvisor.throne')}
          </>
        )}
      </p>
      <div className='wd-aa-row'>
        {route.materials.map(({ key, need, missing }) => (
          <span key={key}>
            {labels.resources[key]} {need}
            {missing > 0 && (
              <span className='wd-aa-short'>
                {' '}
                {t('games.wendao.armsAdvisor.short', { n: missing })}
              </span>
            )}
          </span>
        ))}
        {route.ready && <b>{t('games.wendao.armsAdvisor.ready')}</b>}
      </div>
    </div>
  );
}

function Unlocks({ items, unknown, labels, t }) {
  const [all, setAll] = useState(false);
  const id = useId();
  return (
    <>
      {items.length > 0 && (
        <>
          <h4>{t('games.wendao.armsAdvisor.next')}</h4>
          <p>{t('games.wendao.armsAdvisor.value')}</p>
          <ol id={id}>
            {(all ? items : items.slice(0, 1)).map((item, i) => (
              <li key={item.id} data-arm={item.id}>
                <div className='wd-aa-row'>
                  <strong>
                    {i + 1}. {labels.names[item.id]}
                  </strong>
                  {item.upgrade && (
                    <b>{t('games.wendao.armsAdvisor.upgrade')}</b>
                  )}
                </div>
                <p>
                  {t('games.wendao.armsAdvisor.partner', {
                    name: labels.names[
                      item.pair.weapon.id === item.id
                        ? item.pair.skill.id
                        : item.pair.weapon.id
                    ],
                    n: item.beaten,
                  })}
                </p>
                {item.routes.map((route) => (
                  <Route
                    key={route.sect ?? 'study'}
                    route={route}
                    labels={labels}
                    t={t}
                  />
                ))}
              </li>
            ))}
          </ol>
          {items.length > 1 && (
            <button
              type='button'
              aria-expanded={all}
              aria-controls={id}
              onClick={() => setAll(!all)}
            >
              {all
                ? t('games.wendao.armsAdvisor.less')
                : t('games.wendao.armsAdvisor.more', { n: items.length })}
              <ChevronDown size={16} aria-hidden />
            </button>
          )}
        </>
      )}
      {unknown.length > 0 && (
        <p>
          {t('games.wendao.armsAdvisor.noRules', {
            names: unknown.map((key) => labels.names[key]).join(' · '),
          })}
        </p>
      )}
    </>
  );
}

function Report({ report, t }) {
  const [style, setStyle] = useState('sustain');
  const { current, styles, pairs } = report;
  const { best, backup, ranks, unlocks } = styles[style];
  const labels = {
    names: { ...getWeaponNames(t), ...getSkillNames(t) },
    effects: getSkillText(t),
    resources: { ...getResourceNames(t), merit: t('贡献') },
    path: getPathText(t),
    realms: getRealmNames(t),
  };
  const choices = {
    sustain: t('games.wendao.armsAdvisor.sustain'),
    burst: t('games.wendao.armsAdvisor.burst'),
    control: t('games.wendao.armsAdvisor.control'),
  };
  const scope = { pct: report.damage, n: pairs.length };
  return (
    <>
      <p>
        {report.journey
          ? t('games.wendao.armsAdvisor.journey', scope)
          : t('games.wendao.armsAdvisor.contract', scope)}
      </p>
      <div
        className='wd-aa-choices'
        role='group'
        aria-label={t('games.wendao.armsAdvisor.style')}
      >
        {Object.entries(choices).map(([key, name]) => (
          <button
            key={key}
            type='button'
            aria-pressed={style === key}
            onClick={() => setStyle(key)}
          >
            {name}
          </button>
        ))}
      </div>
      <div aria-live='polite'>
        {style === 'sustain' && (
          <p>
            {t('games.wendao.armsAdvisor.sustainHint', { n: report.regen })}
          </p>
        )}
        {style === 'burst' && (
          <p>
            {t('games.wendao.armsAdvisor.burstHint', {
              hit: best.hit,
              shielded: best.shielded,
              pct: NODE_SHIELD,
            })}
          </p>
        )}
        {style === 'control' && (
          <p>{t('games.wendao.armsAdvisor.controlHint')}</p>
        )}
      </div>
      <div className='wd-aa-cards'>
        <div>
          <h4>{t('games.wendao.armsAdvisor.saved')}</h4>
          {current.length ? (
            <>
              <b>
                {t('games.wendao.armsAdvisor.rank', {
                  n: ranks[0],
                  total: pairs.length,
                })}
              </b>
              <PairAdvice pair={current[0]} labels={labels} t={t} />
              {current[1] && (
                <p>
                  {t('games.wendao.armsAdvisor.secondary', {
                    name: labels.names[current[1].weapon.id],
                    n: ranks[1],
                    total: pairs.length,
                  })}
                </p>
              )}
            </>
          ) : (
            <p>{t('games.wendao.armsAdvisor.missing')}</p>
          )}
        </div>
        <div>
          <h4>{t('games.wendao.armsAdvisor.best')}</h4>
          {best === current[0] ? (
            <b>{t('games.wendao.armsAdvisor.keep')}</b>
          ) : (
            <PairAdvice pair={best} labels={labels} t={t} />
          )}
          {backup && (
            <p>
              {backup.melee
                ? t('games.wendao.armsAdvisor.backMelee', {
                    name: labels.names[backup.id],
                  })
                : t('games.wendao.armsAdvisor.backShot', {
                    name: labels.names[backup.id],
                  })}
            </p>
          )}
        </div>
      </div>
      <p>{t('games.wendao.armsAdvisor.note', { frames: COMBO_WINDOW })}</p>
      <PairRanking
        weapons={report.weapons}
        ranked={styles[style].ranked}
        labels={labels}
        t={t}
      />
      {report.complete ? (
        <b>{t('games.wendao.armsAdvisor.complete')}</b>
      ) : (
        <Unlocks
          items={unlocks}
          unknown={report.unknown}
          labels={labels}
          t={t}
        />
      )}
    </>
  );
}

const ArmsAdvisorPanel = React.memo(function ArmsAdvisorPanel(props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const report = useMemo(
    () => (expanded ? deriveArmsAdvisor(props) : null),
    [expanded, props],
  );
  return (
    <section
      className='wd-arms-advisor'
      data-testid='arms-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='arms-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded(!expanded)}
      >
        <span aria-hidden='true'>⚔️</span>
        <strong id={id + '-title'}>
          {t('games.wendao.armsAdvisor.title')}
        </strong>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && (
          <div className='wd-aa-body' data-testid='arms-advisor-report'>
            {report ? (
              <Report report={report} t={t} />
            ) : (
              <p>{t('games.wendao.armsAdvisor.missing')}</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
});

export default ArmsAdvisorPanel;
