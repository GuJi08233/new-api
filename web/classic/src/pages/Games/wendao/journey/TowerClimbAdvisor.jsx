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
import {
  ChevronDown,
  Compass,
  Crown,
  Heart,
  Shield,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getEnemyNames, getRelicText } from '../../dungeon/text';
import { FPS } from '../doufa/engine';
import { getEquipElementText, getEquipSlotText } from '../cave/text';
import {
  getBeastNames,
  getDoufaEnemyNames,
  getSkillNames,
  getWeaponNames,
} from '../doufa/text';
import {
  analyzeTowerClimb,
  OUTPUT_SECONDS,
  SURVIVAL_HITS,
} from './tower_advisor';
import './tower_advisor.css';

function guardianNames(enemies, names) {
  return (
    enemies
      .map((id) => (Object.hasOwn(names, id) ? names[id] : '—'))
      .join(' · ') || '—'
  );
}

function FloorComparison({ target, next, names, t }) {
  const { floor, boss, chest, groups, totalHP, peak, seconds, survives } =
    target;
  return (
    <li
      className='jn-advisor-floor'
      data-testid={`tower-advisor-floor-${floor}`}
    >
      <div className='jn-advisor-heading'>
        {boss && <Crown size={15} aria-hidden />}
        <strong>{t('wendao.towerIntel.floor', { floor })}</strong>
        {next && <span>{t('wendao.towerAdvisor.next')}</span>}
        {boss && <span>{t('wendao.towerAdvisor.boss')}</span>}
        {chest && <span>{t('wendao.towerAdvisor.chest')}</span>}
      </div>
      {groups?.map(({ id, count, hp, damage }, i) => (
        <p key={i}>
          {t('wendao.towerAdvisor.enemy', {
            wave: i === 0 ? 1 : 2,
            name: names[id] ?? '—',
            units: count,
            hp,
            damage,
          })}
        </p>
      ))}
      {target.hpScale && (
        <p className='jn-advisor-muted'>
          {t('wendao.towerAdvisor.scale', {
            hp: target.hpScale,
            dmg: target.damageScale,
          })}
        </p>
      )}
      {totalHP ? (
        <>
          {target.effectiveDamageScale !== target.damageScale && (
            <p>
              {t('wendao.towerAdvisor.weakened', {
                dmg: target.effectiveDamageScale,
              })}
            </p>
          )}
          <p>{t('wendao.towerAdvisor.pressure', { hp: totalHP, peak })}</p>
          {target.shield && (
            <p className='jn-advisor-shield'>
              {t('wendao.towerAdvisor.shield', target.shield)}
            </p>
          )}
          <div className='jn-advisor-checks'>
            {seconds != null && (
              <span className={target.slow ? 'is-risk' : ''}>
                {t('wendao.towerAdvisor.time', { seconds })}
                {target.slow && <> · {t('wendao.towerAdvisor.slow')}</>}
              </span>
            )}
            {survives != null && (
              <span className={target.fragile ? 'is-risk' : ''}>
                {t('wendao.towerAdvisor.survive', { hits: survives })}
                {target.fragile && <> · {t('wendao.towerAdvisor.fragile')}</>}
              </span>
            )}
          </div>
        </>
      ) : (
        <p>{t('wendao.towerAdvisor.unavailable')}</p>
      )}
    </li>
  );
}

function ClimbReport({ report, t, language }) {
  if (report.status !== 'ready') {
    return <p role='status'>{t(`wendao.towerAdvisor.${report.status}`)}</p>;
  }
  const { player, gear, current, top, targets, last, chest, claim, actions } =
    report;
  const names = { ...getEnemyNames(t), ...getDoufaEnemyNames(t) };
  const weapons = getWeaponNames(t);
  const skills = getSkillNames(t);
  const beasts = getBeastNames(t);
  const elements = getEquipElementText(t);
  const relics = getRelicText(t);
  const { element } = gear;
  const actionValues = {
    deploy: { beast: beasts[top?.kind] },
    shield: { skill: skills.lotus_ward },
    swap: { weapon: weapons[player.weapons[1]?.id] },
    equip: { slot: getEquipSlotText(t)[gear.empty[0]]?.name },
    resonate: { element: elements[current?.element] },
    set: { element: elements[element], missing: 4 - gear.pieces },
  };
  return (
    <div className='jn-advisor-report' data-testid='tower-advisor-report'>
      <div>
        <strong>
          {t('wendao.towerAdvisor.record', {
            floor: report.floor,
            best: report.best ?? '—',
            total: report.total ?? '—',
          })}
        </strong>
        {last?.hpScale && (
          <p className='jn-advisor-muted'>
            {t('wendao.towerAdvisor.last', {
              floor: last.floor,
              names: guardianNames(last.enemies, names),
              hp: last.hpScale,
              dmg: last.damageScale,
            })}
          </p>
        )}
        {claim && <p>{t('wendao.towerAdvisor.claim', { floor: claim })}</p>}
        {chest && <p>{t('wendao.towerAdvisor.near', chest)}</p>}
      </div>

      <div className='jn-advisor-stats'>
        <span>
          <Swords size={15} aria-hidden />
          {t('wendao.towerAdvisor.damage')}
          <b>{player.damage == null ? '—' : `+${player.damage}%`}</b>
        </span>
        <span>
          <Shield size={15} aria-hidden />
          {t('wendao.towerAdvisor.ward')}
          <b>{player.ward ?? '—'}</b>
        </span>
        <span>
          <Heart size={15} aria-hidden />
          {t('wendao.towerAdvisor.hp')}
          <b>{player.hp ?? '—'}</b>
        </span>
      </div>
      <ul className='jn-advisor-floors'>
        {targets.map((target, i) => (
          <FloorComparison
            key={target.floor}
            target={target}
            next={i === 0}
            names={names}
            t={t}
          />
        ))}
      </ul>
      <div className='jn-advisor-advice'>
        <h5>{t('wendao.towerAdvisor.priority')}</h5>
        <ol>
          {actions.map((key) => (
            <li key={key}>
              {t(`wendao.towerAdvisor.action.${key}`, actionValues[key])}
            </li>
          ))}
        </ol>
      </div>

      <div className='jn-advisor-build'>
        <h5>{t('wendao.towerAdvisor.build')}</h5>
        {player.weapons.map(({ id, hit, dps }, i) => (
          <p key={id}>
            {t('wendao.towerAdvisor.weapon', {
              position: i + 1,
              weapon: weapons[id],
              hit,
              dps: dps.toLocaleString(language, { maximumFractionDigits: 1 }),
            })}
          </p>
        ))}
        <p>
          {t('wendao.towerAdvisor.skill', {
            skill: Object.hasOwn(skills, player.skill)
              ? skills[player.skill]
              : '—',
          })}
        </p>
        <p>
          {t('wendao.towerAdvisor.relics', {
            used: player.worn.length,
            max: player.relicSlots ?? '—',
            names:
              player.worn
                .map((id) =>
                  Object.hasOwn(relics, id) ? relics[id].name : '—',
                )
                .join(' · ') || '—',
          })}
        </p>
        <p>
          {t('wendao.towerAdvisor.gear', {
            used: 4 - gear.empty.length,
            score: gear.score ?? '—',
          })}
        </p>
        {gear.sets.length ? (
          gear.sets.map(({ element, pieces }) => (
            <p key={element}>
              {t('wendao.towerAdvisor.set', {
                element: elements[element],
                pieces,
              })}
            </p>
          ))
        ) : (
          <p>{t('wendao.towerAdvisor.noSet')}</p>
        )}
        <p>
          {current
            ? t('wendao.towerAdvisor.beast', {
                beast: beasts[current.kind],
                level: current.level ?? '—',
                state: current.resonance
                  ? t('wendao.towerAdvisor.resonant')
                  : t('wendao.towerAdvisor.unmatched'),
              })
            : t('wendao.towerAdvisor.noBeast')}
        </p>
        {current?.skillCd && (
          <p>
            {t('wendao.towerAdvisor.beastCooldown', {
              seconds: (current.skillCd / FPS).toLocaleString(language),
            })}
          </p>
        )}
      </div>
      <p className='jn-advisor-muted'>
        {t('wendao.towerAdvisor.basis', {
          guard: names.abyss_guard,
          seconds: OUTPUT_SECONDS,
          hits: SURVIVAL_HITS,
        })}
      </p>
    </div>
  );
}

function TowerClimbAdvisor({ info, team, heroClass, ...hero }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  if (hero.tower?.unlocked !== true) return null;
  return (
    <section className='jn-detail jn-tower-advisor' data-testid='tower-advisor'>
      <button
        type='button'
        className='jn-advisor-toggle'
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Compass size={19} aria-hidden />
        <strong>{t('wendao.towerAdvisor.title')}</strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      {open && (
        <ClimbReport
          report={analyzeTowerClimb({ ...hero, class: heroClass }, info, team)}
          t={t}
          language={i18n.language}
        />
      )}
    </section>
  );
}

export default React.memo(TowerClimbAdvisor);
