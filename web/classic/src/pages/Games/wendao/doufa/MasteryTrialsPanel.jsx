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

import React, { useMemo, useState } from 'react';
import {
  Award,
  Check,
  ChevronDown,
  Flame,
  Footprints,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  MASTERY_GRADUATION_INDEX,
  MASTERY_TRIAL_RULES,
  isMasteryMask,
  masteryAdvisorView,
  passesMasteryTrial,
} from './mastery_advisor';
import MasteryAdvisorPanel from './MasteryAdvisorPanel';
import './mastery_trials.css';

// 奖励与位序来自主角视图。这里只定义本地靶场、技巧和单局达标条件。
export const MASTERY_TRIALS = {
  footwork: {
    Icon: Footprints,
    ...MASTERY_TRIAL_RULES.footwork,
    passed: (run) => passesMasteryTrial('footwork', 'armored', run),
  },
  combo: {
    Icon: Flame,
    ...MASTERY_TRIAL_RULES.combo,
    passed: (run) => passesMasteryTrial('combo', 'dummy', run),
  },
  burst: {
    Icon: Zap,
    ...MASTERY_TRIAL_RULES.burst,
    passed: (run) => passesMasteryTrial('burst', 'dummy', run),
  },
  cleave: {
    Icon: Users,
    ...MASTERY_TRIAL_RULES.cleave,
    passed: (run) => passesMasteryTrial('cleave', 'swarm', run),
  },
};

export function masteryTrialPassed(key, target, run) {
  return passesMasteryTrial(key, target, run);
}

function MasteryTrialsPanel({
  view,
  snapshot: saved,
  qualifiedMask = 0,
  onStart,
  onClaim,
  busy,
  result,
  index,
  target,
}) {
  const { t } = useTranslation();
  const snapshot = useMemo(
    () => saved ?? masteryAdvisorView({ view }),
    [saved, view],
  );
  const { mask, rewards, graduated, graduationClaimed: giftClaimed } = snapshot;
  const [open, setOpen] = useState(
    Boolean(qualifiedMask || (graduated && !giftClaimed)),
  );
  const advisor = (
    <MasteryAdvisorPanel snapshot={snapshot} qualifiedMask={qualifiedMask} />
  );
  if (!snapshot.valid || !isMasteryMask(qualifiedMask)) return advisor;
  const pending = qualifiedMask & ~mask;
  const trials = rewards.slice(0, MASTERY_GRADUATION_INDEX);
  const gift = rewards[MASTERY_GRADUATION_INDEX];
  const count = trials.filter((_, i) => mask & (1 << i)).length;
  return (
    <section className='df-mastery' data-testid='mastery-trials'>
      {advisor}
      {!result && (
        <button
          type='button'
          className='df-mastery-toggle'
          data-testid='mastery-toggle'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Swords size={18} aria-hidden />
          <strong>{t('wendao.masteryTrials.title', { n: count })}</strong>
          {graduated ? (
            <span className='df-mastery-mark'>
              {t('wendao.masteryTrials.seal')}
            </span>
          ) : (
            <span className='df-mastery-track' aria-hidden>
              {trials.map(({ key }, i) => (
                <i
                  key={key}
                  className={
                    mask & (1 << i)
                      ? 'is-lit'
                      : pending & (1 << i)
                        ? 'is-ready'
                        : ''
                  }
                />
              ))}
            </span>
          )}
          <ChevronDown size={16} aria-hidden />
        </button>
      )}
      {(open || result) && (
        <div className='df-mastery-body'>
          {!result && <p>{t('wendao.masteryTrials.intro')}</p>}
          {trials.map((reward, i) => {
            if (result && i !== index) return null;
            const { key } = reward;
            const { Icon, goal } = MASTERY_TRIALS[key];
            const name = t(`wendao.masteryTrials.${key}`);
            const claimed = Boolean(mask & (1 << i));
            const ready = Boolean(pending & (1 << i));
            const passed = result && masteryTrialPassed(key, target, result);
            return (
              <div
                className='df-mastery-row'
                key={key}
                role='group'
                aria-label={name}
              >
                <span className='df-mastery-emblem' aria-hidden>
                  <Icon size={17} />
                </span>
                <div className='df-mastery-copy'>
                  <strong>
                    {name}
                    {claimed && (
                      <span className='df-mastery-mark'>
                        <Check size={13} aria-hidden />
                        {t('wendao.masteryTrials.claimed')}
                      </span>
                    )}
                  </strong>
                  <span>{t(`wendao.masteryTrials.goal.${key}`, goal)}</span>
                  {result && (
                    <b role='status' className={passed ? 'is-passed' : ''}>
                      {passed
                        ? t('wendao.masteryTrials.passed')
                        : t('wendao.masteryTrials.retry')}
                      {key === 'footwork' &&
                        ` · ${t('wendao.masteryTrials.hitsTaken', { n: result.hitsTaken })}`}
                    </b>
                  )}
                  <small>{t('wendao.masteryTrials.reward', reward)}</small>
                </div>
                {(ready || !result) && (
                  <button
                    type='button'
                    className={
                      ready ? 'df-mastery-btn is-claim' : 'df-mastery-btn'
                    }
                    disabled={busy}
                    data-testid={`mastery-${ready ? 'claim' : 'start'}-${key}`}
                    onClick={() => (ready ? onClaim(i) : onStart(i))}
                  >
                    {ready
                      ? t('wendao.masteryTrials.claim')
                      : claimed
                        ? t('wendao.masteryTrials.replay')
                        : t('wendao.masteryTrials.start')}
                  </button>
                )}
              </div>
            );
          })}
          {(!result || graduated) && (
            <div
              className={`df-mastery-row df-mastery-gift ${graduated ? 'is-lit' : ''}`}
            >
              <span className='df-mastery-emblem' aria-hidden>
                <Award size={19} />
              </span>
              <div className='df-mastery-copy'>
                <strong>{t('wendao.masteryTrials.seal')}</strong>
                {!graduated && <span>{t('wendao.masteryTrials.locked')}</span>}
                <small>{t('wendao.masteryTrials.gift', gift)}</small>
              </div>
              {giftClaimed ? (
                <span className='df-mastery-mark'>
                  <Check size={13} aria-hidden />
                  {t('wendao.masteryTrials.claimed')}
                </span>
              ) : (
                graduated && (
                  <button
                    type='button'
                    className='df-mastery-btn is-claim'
                    data-testid='mastery-claim-graduation'
                    disabled={busy}
                    onClick={() => onClaim(MASTERY_GRADUATION_INDEX)}
                  >
                    {t('wendao.masteryTrials.claimGift')}
                  </button>
                )
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default React.memo(MasteryTrialsPanel);
