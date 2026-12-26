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
import { ChevronDown, Droplets, Sprout, TreePine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  deriveSpiritTreeAdvisor,
  spiritTreeAdvisorView,
} from './spirit_tree_advisor';
import { getEquipQualityText } from './text';
import './spirit_tree_advisor.css';

const RESOURCE_NAMES = {
  stone: '灵石',
  herb: '灵草',
  ore: '玄铁',
};
const RARE_NAMES = {
  zhuguo: '朱果',
  lingzhi: '九叶灵芝',
  lotus: '七彩莲',
};

function resourceText(resources, t) {
  return Object.entries(resources)
    .filter(([, value]) => (Array.isArray(value) ? value[1] > 0 : value > 0))
    .map(([key, value]) => {
      const amount = Array.isArray(value)
        ? `${value[0]}–${value[1]}`
        : `+${value}`;
      return `${t(RESOURCE_NAMES[key] ?? key)} ${amount}`;
    })
    .join(' · ');
}

function dewRewardText(reward, t) {
  if (!reward) return '';
  const gains = [resourceText(reward.resources, t)];
  if (reward.nourishment) {
    gains.push(t('wendao.treeDew.nourishment', { n: reward.nourishment }));
  }
  if (reward.exp) gains.push(t('wendao.treeDew.exp', { n: reward.exp }));
  return gains.filter(Boolean).join(' · ');
}

function statusText(status, t) {
  switch (status) {
    case 'ready':
      return t('games.wendao.spiritTreeAdvisor.ready');
    case 'blocked':
      return t('games.wendao.spiritTreeAdvisor.blocked');
    case 'done':
      return t('games.wendao.spiritTreeAdvisor.done');
    default:
      return t('games.wendao.spiritTreeAdvisor.unknown');
  }
}

function dailyLabel(key, t) {
  switch (key) {
    case 'dew':
      return t('games.wendao.spiritTreeAdvisor.dew');
    case 'graft':
      return t('games.wendao.spiritTreeAdvisor.graft');
    default:
      return t('games.wendao.spiritTreeAdvisor.fortune');
  }
}

function tierLabel(key, t) {
  switch (key) {
    case 'common':
      return t('games.wendao.spiritTreeAdvisor.tier.common');
    case 'spirit':
      return t('games.wendao.spiritTreeAdvisor.tier.spirit');
    default:
      return t('games.wendao.spiritTreeAdvisor.tier.gold');
  }
}

function DailyList({ report, t }) {
  const { dew } = report;
  const lastDew = dewRewardText(dew.lastReward, t);
  const wateringInfo = [];
  if (dew.progress != null && dew.totalDays != null) {
    wateringInfo.push(
      t('games.wendao.spiritTreeAdvisor.dewProgress', {
        progress: dew.progress,
        max: dew.progressMax,
        total: dew.totalDays,
      }),
    );
  } else if (dew.streak != null) {
    wateringInfo.push(t('wendao.treeDew.streak', { n: dew.streak }));
  }
  if (lastDew) {
    wateringInfo.push(
      t('games.wendao.spiritTreeAdvisor.dewReward', { items: lastDew }),
    );
  }
  return (
    <section className='wd-sta-section'>
      <h4>
        <Droplets size={15} aria-hidden />
        {t('games.wendao.spiritTreeAdvisor.daily')}
      </h4>
      <ul className='wd-sta-daily'>
        {report.daily.map((item) => (
          <li key={item.key}>
            <span>{dailyLabel(item.key, t)}</span>
            <b className={`is-${item.status}`}>{statusText(item.status, t)}</b>
          </li>
        ))}
      </ul>
      {dew.snapshot && (
        <p className='wd-sta-note'>
          {t('games.wendao.spiritTreeAdvisor.dewRules', {
            days: dew.progressMax,
            base: dewRewardText(dew.base, t),
            grand: dewRewardText(dew.grand, t),
            exp: dew.maxGrandExp,
          })}
        </p>
      )}
      {wateringInfo.length > 0 && (
        <p className='wd-sta-note'>{wateringInfo.join(' · ')}</p>
      )}
      {report.graft.full && (
        <p className='wd-sta-note'>{t('games.wendao.spiritGraft.full')}</p>
      )}
      {report.graft.snapshot && report.graft.referenceMoves.length > 0 && (
        <p className='wd-sta-note'>
          {t('games.wendao.spiritTreeAdvisor.graftRoute', {
            par: report.graft.par,
            moves: report.graft.referenceMoves
              .map((move) => move + 1)
              .join(' → '),
          })}
        </p>
      )}
      {report.fortune.snapshot && (
        <p className='wd-sta-note'>
          {t('games.wendao.spiritTreeAdvisor.fortuneRemaining', {
            n: report.fortune.remaining,
          })}
        </p>
      )}
    </section>
  );
}

function Report({ report, t }) {
  if (!report.hasSnapshot)
    return (
      <div className='wd-sta-report' data-testid='spirit-tree-advisor-report'>
        <p>{t('games.wendao.spiritTreeAdvisor.missing')}</p>
      </div>
    );

  return (
    <div className='wd-sta-report' data-testid='spirit-tree-advisor-report'>
      <section className='wd-sta-section wd-sta-overview'>
        <div className='wd-sta-line'>
          <strong>
            {t('games.wendao.spiritTreeAdvisor.level', {
              level: report.level,
              max: report.maxLevel,
            })}
          </strong>
          <span>
            {report.maxed
              ? t('games.wendao.spiritTreeAdvisor.maxed')
              : `${report.exp}/${report.expNeed}`}
          </span>
        </div>
        {!report.maxed && (
          <progress
            aria-label={t('games.wendao.spiritTreeAdvisor.level', {
              level: report.level,
              max: report.maxLevel,
            })}
            value={report.exp}
            max={report.expNeed}
          />
        )}
        <div className='wd-sta-line'>
          <span>
            {t('games.wendao.spiritTreeAdvisor.charges', {
              have: report.charges,
              max: report.maxCharges,
            })}
          </span>
          <span>
            {report.canShake
              ? t('games.wendao.spiritTreeAdvisor.chargesReady')
              : t('games.wendao.spiritTreeAdvisor.chargesEmpty')}
          </span>
        </div>
        <p className='wd-sta-note'>
          {t('wendao.spiritTree.rules', {
            minutes: report.rechargeSeconds / 60,
            limit: report.pityLimit,
          })}
        </p>
        <div className='wd-sta-line'>
          <span>
            {t('games.wendao.spiritTreeAdvisor.pity', {
              have: report.pity,
              max: report.pityLimit,
            })}
          </span>
          {report.guaranteed && (
            <b className='is-ready'>
              {t('games.wendao.spiritTreeAdvisor.guaranteed')}
            </b>
          )}
        </div>
      </section>

      <section className='wd-sta-section'>
        <h4>
          <Sprout size={15} aria-hidden />
          {t('games.wendao.spiritTreeAdvisor.next')}
        </h4>
        {report.nextLevel ? (
          <>
            <p>
              {t('games.wendao.spiritTreeAdvisor.threshold', {
                level: report.nextLevel.level,
                total: report.nextLevel.threshold,
                remaining: report.nextLevel.remaining,
              })}
            </p>
            <p className='wd-sta-note'>
              {report.canShake
                ? t('games.wendao.spiritTreeAdvisor.nextReady')
                : t('games.wendao.spiritTreeAdvisor.nextLocked')}
            </p>
          </>
        ) : (
          <p>{t('games.wendao.spiritTreeAdvisor.maxed')}</p>
        )}
      </section>

      <section className='wd-sta-section'>
        <h4>
          <TreePine size={15} aria-hidden />
          {t('games.wendao.spiritTreeAdvisor.rewards')}
        </h4>
        <p className='wd-sta-note'>
          {t('games.wendao.spiritTreeAdvisor.yield', {
            pct: report.pool.yieldPct,
          })}
          {' · '}
          {t('games.wendao.spiritTreeAdvisor.noCost')}
        </p>
        {report.roadPoints > 0 && (
          <p>{t('wendao.spiritTree.road', { n: report.roadPoints })}</p>
        )}
        <ul className='wd-sta-rewards'>
          {report.rewardProfiles.map((profile) => (
            <li key={profile.key}>
              <div className='wd-sta-line'>
                <strong>{tierLabel(profile.key, t)}</strong>
                <span>
                  {t('games.wendao.spiritTreeAdvisor.odds', {
                    pct: profile.probability,
                  })}
                </span>
              </div>
              <p>{resourceText(profile.resources, t)}</p>
              {profile.essence > 0 && (
                <p>
                  {t('器魂')} +{profile.essence}
                </p>
              )}
              {profile.rare.length > 0 && (
                <p>
                  {t('wendao.spiritTree.rare', {
                    herbs: profile.rare
                      .map((key) =>
                        Object.hasOwn(RARE_NAMES, key)
                          ? t(RARE_NAMES[key])
                          : t('games.wendao.spiritTreeAdvisor.unknown'),
                      )
                      .join(' · '),
                  })}
                </p>
              )}
              {profile.gearPct > 0 && (
                <p>
                  {t('wendao.spiritTree.gearOdds', {
                    pct: profile.gearPct,
                    quality: getEquipQualityText(t)[profile.minQuality],
                  })}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>

      <DailyList report={report} t={t} />
      <p className='wd-sta-note wd-sta-readonly'>
        {t('games.wendao.spiritTreeAdvisor.readOnly')}
      </p>
    </div>
  );
}

const SpiritTreeAdvisorPanel = React.memo(
  function SpiritTreeAdvisorPanel(input) {
    const { t } = useTranslation();
    const id = useId();
    const [expanded, setExpanded] = useState(false);
    const report = useMemo(
      () =>
        expanded ? deriveSpiritTreeAdvisor(spiritTreeAdvisorView(input)) : null,
      [expanded, input],
    );
    return (
      <section
        className='wd-sta-advisor'
        data-testid='spirit-tree-advisor-panel'
        aria-labelledby={id + '-title'}
      >
        <button
          type='button'
          data-testid='spirit-tree-advisor-toggle'
          aria-controls={id}
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
        >
          <TreePine size={18} aria-hidden />
          <strong id={id + '-title'}>
            {t('games.wendao.spiritTreeAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && <Report report={report} t={t} />}
        </div>
      </section>
    );
  },
);

export default SpiritTreeAdvisorPanel;
