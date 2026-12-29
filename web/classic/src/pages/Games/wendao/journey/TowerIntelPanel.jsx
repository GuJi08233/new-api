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

import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import TowerIntelAdvisorPanel from './TowerIntelAdvisorPanel';
import { readIntelMilestones, readTowerIntel } from './tower_intel_advisor';
import './tower_intel.css';

const chest = (
  <svg
    viewBox='0 0 32 32'
    width='28'
    height='28'
    aria-hidden='true'
    fill='none'
    stroke='currentColor'
    strokeWidth='1.7'
    strokeLinejoin='round'
  >
    <path d='M3 15v-3a6 6 0 0 1 6-6h14a6 6 0 0 1 6 6v3H3Zm1 0v11h24V15M9 6v20M23 6v20' />
    <path d='m16 11 4 5-4 5-4-5Z' fill='var(--wd-paper)' />
  </svg>
);

function TowerIntelPanel({ tower, busy, act }) {
  const { t, i18n } = useTranslation();
  const view = useMemo(() => readTowerIntel(tower), [tower]);
  const milestones = useMemo(() => readIntelMilestones(view), [view]);
  if (!view || (!view.intel && !milestones.length)) return null;
  const { intel, week, floor: cleared } = view;

  return (
    <section className='jn-detail jn-tower-intel' data-testid='tower-intel'>
      {intel && (
        <div className='jn-intel-guide'>
          <header>
            <h4>{t('wendao.towerIntel.title', { floor: intel.floor })}</h4>
            {intel.tags.map((tag) => (
              <span key={tag}>{t(`wendao.towerIntel.tag.${tag}`)}</span>
            ))}
          </header>
          <p>{t(`wendao.towerIntel.tip.${intel.tip}`)}</p>
        </div>
      )}
      {view.hasPreview && <TowerIntelAdvisorPanel key={week} tower={view} />}
      {milestones.length > 0 && (
        <div>
          <h4>{t('wendao.towerIntel.weekly')}</h4>
          <ol aria-live='polite' aria-busy={busy}>
            {milestones.map((box) => {
              const { tier, floor, claimed, claimable, reward, exp } = box;
              // A missing claimed flag is an untrusted snapshot, not proof that
              // this reward is still available. Keep the action fail-closed.
              const ready =
                claimable === true && claimed === false && cleared >= floor;
              const disabled = !ready || busy || !act;
              const label = claimed
                ? t('wendao.towerIntel.claimed')
                : ready
                  ? t('wendao.towerIntel.claim')
                  : t('wendao.towerIntel.progress', {
                      current: Math.min(cleared, floor),
                      floor,
                    });
              return (
                <li key={tier}>
                  <button
                    type='button'
                    className={claimed ? 'is-claimed' : ready ? 'is-ready' : ''}
                    data-testid={`tower-milestone-${tier}`}
                    disabled={disabled}
                    onClick={() => {
                      if (disabled) return;
                      return act('tower_milestone_claim', {
                        tier,
                        expected_week: week,
                      });
                    }}
                  >
                    {chest}
                    <span className='jn-intel-box'>
                      <strong>{t('wendao.towerIntel.floor', { floor })}</strong>
                      {!claimed && (
                        <span>
                          {t('wendao.towerIntel.reward', {
                            stone:
                              Number.isSafeInteger(reward?.stone) &&
                              reward.stone >= 0
                                ? reward.stone
                                : 0,
                            herb:
                              Number.isSafeInteger(reward?.herb) &&
                              reward.herb >= 0
                                ? reward.herb
                                : 0,
                            exp: (Number.isFinite(exp) &&
                            exp >= 0 &&
                            exp <= Number.MAX_SAFE_INTEGER
                              ? exp
                              : 0
                            ).toLocaleString(i18n.language, {
                              maximumFractionDigits: 2,
                            }),
                          })}
                        </span>
                      )}
                    </span>
                    <span className='jn-intel-state'>{label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

export default React.memo(TowerIntelPanel);
