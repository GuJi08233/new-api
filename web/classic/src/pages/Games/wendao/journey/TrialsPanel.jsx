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

import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  CalendarDays,
  Check,
  Crown,
  FlaskConical,
  Gift,
  Lock,
  Skull,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import EnemyArt from '../art/EnemyArt';
import { getEnemyNames } from '../../dungeon/text';
import { CostChips, formatLeft, pillName, useSectText } from '../../sect/parts';
import TrialsAdvisorPanel from './TrialsAdvisorPanel';
import {
  WEEKLY_TRIALS,
  trialCardData,
  trialCompanions,
  trialsAdvisorView,
  weeklyTimeLeft,
} from './trials_advisor';
import TeamPicker, { readyTeam } from './TeamPicker';
import { getChapterText, getNodeKindNames, getSignText } from './text';

const KIND_ICONS = { combat: Swords, elite: Skull, boss: Crown };

const TrialCard = React.memo(function TrialCard({
  companions,
  max,
  week,
  trial,
  index,
  cleared,
  busy,
  onTrial,
}) {
  const { t } = useTranslation();
  const sectText = useSectText();
  const kinds = getNodeKindNames(t);
  const enemyNames = getEnemyNames(t);
  const { sign } = trial;
  const signText = getSignText(t, {
    strength: sign.strength ?? '—',
    block: sign.block ?? '—',
  })[sign.key];
  const [selected, setTeam] = useState([]);
  const team = sign.bare ? [] : readyTeam(selected, companions).slice(0, max);
  const Icon = KIND_ICONS[trial.kind];
  const number = index + 1;
  const disabled = busy || !week || !onTrial;
  return (
    <section
      className={`jn-detail jn-trial is-${trial.kind}${cleared ? ' is-cleared' : ''}`}
    >
      <header>
        <Icon size={18} />
        <h4>{t('第 {{n}} 关', { n: number })}</h4>
        <span className='jn-kind'>{kinds[trial.kind]}</span>
        <span className={`jn-trial-sign is-${sign.key}`}>
          {signText?.name ?? t('games.wendao.trialsAdvisor.unknown')}
        </span>
        {cleared && (
          <span className='jn-trial-done'>
            <Check size={14} />
            {t('已过')}
          </span>
        )}
      </header>
      <p className='jn-desc'>{signText?.desc}</p>
      <div className='jn-enemies'>
        {trial.enemies
          .filter((id) => Object.hasOwn(enemyNames, id))
          .map((id, slot) => (
            <span key={slot} className='jn-enemy'>
              <span className='jn-enemy-art'>
                <EnemyArt id={id} />
              </span>
              {enemyNames[id]}
            </span>
          ))}
        <span className='jn-muted'>
          {t('生命 ×{{hp}}% · 伤害 ×{{dmg}}%', {
            hp: trial.hp ?? '—',
            dmg: trial.dmg ?? '—',
          })}
        </span>
      </div>
      <div className='jn-rewards'>
        <span className='jn-reward-label'>{t('首次奖励')}</span>
        <CostChips cost={trial.reward} sign='+' />
        {trial.pill && (
          <span className='jn-reward is-key'>
            <FlaskConical size={13} />
            {pillName(sectText, trial.pill)}
          </span>
        )}
      </div>
      {!cleared && !sign.bare && max > 0 && (
        <TeamPicker
          companions={companions}
          max={max}
          team={team}
          onChange={setTeam}
        />
      )}
      {!cleared && (
        <div className='jn-detail-actions'>
          <Button
            theme='solid'
            type={trial.kind === 'boss' ? 'danger' : 'primary'}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              return onTrial({
                index: number,
                team,
                expected_week: week,
              });
            }}
          >
            {t('挑战')}
          </Button>
        </div>
      )}
    </section>
  );
});

const WeekCountdown = ({ ends, now, snapshotNow }) => {
  const { t } = useTranslation();
  const left = useWendaoNow((time) =>
    weeklyTimeLeft(ends, now ?? time, snapshotNow),
  );
  return left > 0
    ? t('{{time}}后换下一周的三关', { time: formatLeft(left, t) })
    : t('下一次操作时换到新的一周');
};

// 周天试炼：每周三关，敌人取自打败了首领的最后一章，每关一种天象。过了的关这一周不能再打；三关全过另有宝箱。
const TrialsPanel = ({ info, hero, now, busy, onTrial, onRefresh }) => {
  const { t } = useTranslation();
  const sectText = useSectText();
  const chapters = getChapterText(t);
  const weekly = hero?.weekly;
  const view = trialsAdvisorView({ info, hero });
  const companions = useMemo(
    () =>
      view.unlocked && view.companionMax
        ? trialCompanions(view.companions)
        : [],
    [view.unlocked, view.companionMax, view.companions],
  );
  const cards = useMemo(
    () =>
      view.unlocked
        ? view.trials
            .slice(0, WEEKLY_TRIALS)
            .map((trial, index) => trialCardData(trial, view.signs, index))
        : [],
    [view.unlocked, view.trials, view.signs],
  );
  const ends = weekly?.ends;
  const current = Number.isSafeInteger(now) && now >= 0 ? now : null;
  const expired = useWendaoNow(
    (time) =>
      view.unlocked && weeklyTimeLeft(ends, current ?? time, hero?.now) === 0,
  );
  const pendingTrial = Boolean(hero?.battle?.trial);
  useEffect(() => {
    if (expired && !pendingTrial) onRefresh?.();
  }, [expired, pendingTrial, onRefresh]);

  if (!view.unlocked) {
    return (
      <section className='jn-detail jn-steps-locked'>
        <header>
          <Lock size={18} />
          <h4>{t('周天试炼')}</h4>
        </header>
        <p className='jn-desc'>
          {t(
            '每周三关：遭遇、强敌、首领，敌人取自你打完的最后一章，每关有一种天象改一改规则。',
          )}
        </p>
        <p className='jn-muted'>{t('打败第一章的首领以后开放。')}</p>
      </section>
    );
  }

  const cleared = view.cleared.slice(0, WEEKLY_TRIALS);
  const done = cleared.filter((value) => value === true).length;
  const week = typeof weekly.week === 'string' ? weekly.week.trim() : '';
  const blocked =
    busy || expired || !!hero.battle || view.traveling || view.meditating;
  const chapter =
    Number.isInteger(weekly.chapter) && chapters[weekly.chapter]?.name;

  return (
    <div className='jn-map-wrap'>
      <section className='jn-detail jn-steps-head'>
        <div>
          <h4>{t('周天试炼')}</h4>
          <p className='jn-desc'>
            {t(
              '每周三关，敌人取自{{chapter}}，每关有一种天象。可以一直重试，每关第一次打赢有奖励，过了的关这一周不能再打。',
              { chapter: chapter || '—' },
            )}
          </p>
          <p className='jn-muted jn-trial-ends'>
            <CalendarDays size={13} aria-hidden />
            {!expired ? (
              <WeekCountdown ends={ends} now={current} snapshotNow={hero.now} />
            ) : pendingTrial ? (
              t('wendao.roadGuard.weekPending')
            ) : (
              t('已过期')
            )}
            {expired && !pendingTrial && (
              <Button size='small' onClick={onRefresh} disabled={busy}>
                {t('刷新')}
              </Button>
            )}
          </p>
        </div>
        <span className='jn-steps-count'>
          <strong>{done}</strong> / {WEEKLY_TRIALS}
        </span>
      </section>
      {!expired && <TrialsAdvisorPanel key={week} {...view} />}
      <div className='jn-trials-grid'>
        {cards.map((trial, index) => {
          if (!trial) return null;
          return (
            <TrialCard
              key={`${week}-${index}`}
              week={week}
              max={view.companionMax}
              companions={companions}
              trial={trial}
              index={index}
              cleared={cleared[index] === true}
              busy={blocked || typeof cleared[index] !== 'boolean'}
              onTrial={onTrial}
            />
          );
        })}
      </div>
      <section className='jn-detail jn-trial-chest'>
        <header>
          <Gift size={18} />
          <h4>{t('三关全过')}</h4>
          {done === WEEKLY_TRIALS && (
            <span className='jn-trial-done'>
              <Check size={14} />
              {t('已领')}
            </span>
          )}
        </header>
        {view.chest && (
          <p className='jn-desc'>
            {t('另得{{pill}}一颗、灵药一份。', {
              pill: pillName(sectText, view.chest),
            })}
          </p>
        )}
        {Number.isSafeInteger(weekly.weeks) && weekly.weeks > 0 && (
          <p className='jn-muted'>
            {t('已有 {{n}} 周三关全过', { n: weekly.weeks })}
          </p>
        )}
      </section>
    </div>
  );
};

export default TrialsPanel;
