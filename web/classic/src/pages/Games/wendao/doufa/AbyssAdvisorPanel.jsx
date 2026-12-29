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
import { Castle, ChevronDown, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText, getEnemyNames } from '../../dungeon/text';
import { getFloorPoolNames, getRoomText } from './text';
import { deriveAbyssAdvisor } from './abyss_advisor';
import './abyss_advisor.css';

function affixLabel(t, key) {
  switch (key) {
    case 'damage':
      return t('games.wendao.abyssAdvisor.affixDamage');
    case 'speed':
      return t('games.wendao.abyssAdvisor.affixSpeed');
    case 'haste':
      return t('games.wendao.abyssAdvisor.affixHaste');
    case 'pierce':
      return t('games.wendao.abyssAdvisor.affixPierce');
    case 'regen':
      return t('games.wendao.abyssAdvisor.affixRegen');
    case 'vigor':
      return t('games.wendao.abyssAdvisor.affixVigor');
    case 'dodge':
      return t('games.wendao.abyssAdvisor.affixDodge');
    case 'focus':
      return t('games.wendao.abyssAdvisor.affixFocus');
    case 'reach':
      return t('games.wendao.abyssAdvisor.affixReach');
    case 'ward':
      return t('games.wendao.abyssAdvisor.affixWard');
    default:
      return key;
  }
}

function aiText(t, ai) {
  switch (ai) {
    case 'shoot':
      return t('games.wendao.abyssAdvisor.aiShoot');
    case 'turret':
      return t('games.wendao.abyssAdvisor.aiTurret');
    case 'charge':
      return t('games.wendao.abyssAdvisor.aiCharge');
    case 'boss':
      return t('games.wendao.abyssAdvisor.aiBoss');
    default:
      return t('games.wendao.abyssAdvisor.aiChase');
  }
}

function strategyText(t, key) {
  switch (key) {
    case 'boss':
      return t('games.wendao.abyssAdvisor.strategyBoss');
    case 'recover':
      return t('games.wendao.abyssAdvisor.strategyRecover');
    case 'sustain':
      return t('games.wendao.abyssAdvisor.strategySustain');
    case 'projectiles':
      return t('games.wendao.abyssAdvisor.strategyProjectiles');
    case 'rush':
      return t('games.wendao.abyssAdvisor.strategyRush');
    default:
      return t('games.wendao.abyssAdvisor.strategySteady');
  }
}

function counterText(t, key, n) {
  switch (key) {
    case 'projectiles':
      return t('games.wendao.abyssAdvisor.counterProjectiles');
    case 'rush':
      return t('games.wendao.abyssAdvisor.counterRush');
    case 'boss':
      return t('games.wendao.abyssAdvisor.counterBoss', { n });
    case 'defense':
      return t('games.wendao.abyssAdvisor.counterDefense', { n });
    default:
      return t('games.wendao.abyssAdvisor.counterSpacing', { n });
  }
}

function rewardText(t, reward) {
  return t('games.wendao.abyssAdvisor.reward', {
    crystals: reward.crystals,
    stone: reward.stone,
    herb: reward.herb,
    ore: reward.ore,
  });
}

function ThreatBlock({ report, t }) {
  const names = getEnemyNames(t);
  const roomNames = getRoomText(t);
  const threat = report.threat;
  if (!threat) return null;
  return (
    <section
      className='wd-aaa-section wd-aaa-threat'
      data-testid='abyss-advisor-threat'
    >
      <div className='wd-aaa-section-head'>
        <h4>{t('games.wendao.abyssAdvisor.threat')}</h4>
        <span className={`wd-aaa-threat-level is-${threat.level}`}>
          {report.roomKind
            ? roomNames[report.roomKind].name
            : t('games.wendao.abyssAdvisor.pool')}
        </span>
      </div>
      <p className='wd-aaa-muted'>
        {t('games.wendao.abyssAdvisor.scale', {
          hp: threat.hpPct,
          dmg: threat.dmgPct,
        })}
        {' · '}
        {threat.exact
          ? t('games.wendao.abyssAdvisor.enemyCount', { n: threat.enemyCount })
          : t('games.wendao.abyssAdvisor.possible')}
      </p>
      <ul className='wd-aaa-enemies'>
        {threat.enemies.map((enemy) => (
          <li key={enemy.id}>
            <strong>{names[enemy.id] || enemy.id}</strong>
            <span>
              {enemy.n !== null && `×${enemy.n} · `}
              {aiText(t, enemy.ai)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RewardBlock({ report, t }) {
  if (!report.rewards) return null;
  return (
    <section
      className='wd-aaa-section wd-aaa-rewards'
      data-testid='abyss-advisor-reward'
    >
      <div className='wd-aaa-section-head'>
        <h4>{t('games.wendao.abyssAdvisor.rewardTitle')}</h4>
        <span>{t('games.wendao.abyssAdvisor.readOnly')}</span>
      </div>
      <p>
        {t('games.wendao.abyssAdvisor.accumulated', {
          cleared: report.rewards.cleared,
          floors: report.rewards.floors,
        })}
      </p>
      <p className='wd-aaa-muted'>{rewardText(t, report.rewards.current)}</p>
      {report.rewards.onBoss && (
        <p className='wd-aaa-muted'>
          {t('games.wendao.abyssAdvisor.bossReward', {
            text: rewardText(t, report.rewards.onBoss),
          })}
        </p>
      )}
    </section>
  );
}

function AffixBlock({ report, t }) {
  return (
    <section className='wd-aaa-section' data-testid='abyss-advisor-affixes'>
      <div className='wd-aaa-section-head'>
        <h4>{t('games.wendao.abyssAdvisor.affixes')}</h4>
        <span>{report.affixes.length}</span>
      </div>
      {report.affixes.length ? (
        <ul className='wd-aaa-affixes'>
          {report.affixes.map(({ key, value }) => (
            <li key={key}>
              <span>{affixLabel(t, key)}</span>
              <b>
                {value}
                {!['vigor', 'pierce', 'ward'].includes(key) && '%'}
              </b>
            </li>
          ))}
        </ul>
      ) : (
        <p className='wd-aaa-muted'>
          {t('games.wendao.abyssAdvisor.noAffixes')}
        </p>
      )}
    </section>
  );
}

function StrategyBlock({ report, t }) {
  return (
    <section
      className='wd-aaa-section wd-aaa-strategy'
      data-testid='abyss-advisor-strategy'
    >
      <h4>{t('games.wendao.abyssAdvisor.strategy')}</h4>
      <p>{strategyText(t, report.strategy.key)}</p>
      <h5>{t('games.wendao.abyssAdvisor.counters')}</h5>
      <ul className='wd-aaa-counters' data-testid='abyss-advisor-counter'>
        {report.counters.map(({ key, value }) => (
          <li key={key}>{counterText(t, key, value)}</li>
        ))}
      </ul>
    </section>
  );
}

function Report({ report, t }) {
  if (!report || !report.hasSnapshot || !report.valid) {
    return (
      <p
        className='wd-aaa-message wd-aaa-muted'
        data-testid='abyss-advisor-report'
      >
        <ShieldAlert size={15} aria-hidden />
        {t('games.wendao.abyssAdvisor.unavailable')}
      </p>
    );
  }
  const poolNames = getFloorPoolNames(t);
  const classNames = getClassText(t);
  return (
    <div className='wd-aaa-report' data-testid='abyss-advisor-report'>
      <div className='wd-aaa-summary'>
        <strong>
          {t('games.wendao.abyssAdvisor.floor', { n: report.floor })}
        </strong>
        <span>
          {report.step < 0
            ? t('games.wendao.abyssAdvisor.blessing')
            : t('games.wendao.abyssAdvisor.step', {
                current: report.stepNumber,
                total: report.totalSteps,
              })}
        </span>
        <span>{poolNames[report.pool] || report.pool}</span>
        {classNames[report.classId]?.name && (
          <span>{classNames[report.classId].name}</span>
        )}
      </div>
      <AffixBlock report={report} t={t} />
      <ThreatBlock report={report} t={t} />
      <RewardBlock report={report} t={t} />
      <StrategyBlock report={report} t={t} />
      <p className='wd-aaa-note'>{t('games.wendao.abyssAdvisor.note')}</p>
    </div>
  );
}

const AbyssAdvisorPanel = React.memo(function AbyssAdvisorPanel({
  snapshot,
  view,
  info,
  session,
  fightRoom,
  tribulation,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const input = useMemo(
    () => snapshot ?? view ?? { info, session, fightRoom },
    [snapshot, view, info, session, fightRoom],
  );
  const getReport = useMemo(() => {
    let report;
    return () => {
      if (report === undefined) report = deriveAbyssAdvisor(input);
      return report;
    };
  }, [input]);
  const camp =
    Number.isSafeInteger(tribulation) &&
    tribulation >= 0 &&
    tribulation <= 3 &&
    !snapshot &&
    !view &&
    !session;
  const report = expanded && !camp ? getReport() : null;

  return (
    <section
      className='wd-abyss-advisor'
      data-testid='abyss-advisor-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        className='wd-abyss-advisor-toggle'
        data-testid='abyss-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Castle size={17} aria-hidden />
        <strong id={`${id}-title`}>
          {t('games.wendao.abyssAdvisor.title')}
        </strong>
        <span>{t('games.wendao.abyssAdvisor.subtitle')}</span>
        <ChevronDown size={17} aria-hidden />
      </button>
      <div id={id} hidden={!expanded}>
        {expanded && camp && (
          <p className='wd-aaa-message' data-testid='abyss-advisor-camp'>
            {t('games.wendao.abyssAdvisor.camp', {
              level: tribulation,
              hp: 100 + 15 * tribulation,
              dmg: 100 + 12 * tribulation,
              bonus: 20 * tribulation,
            })}
          </p>
        )}
        {report && <Report report={report} t={t} />}
      </div>
    </section>
  );
});

export { AbyssAdvisorPanel, Report as AbyssAdvisorReport };
export default AbyssAdvisorPanel;
