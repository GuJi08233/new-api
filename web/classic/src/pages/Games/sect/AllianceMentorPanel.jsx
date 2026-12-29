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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, RefreshCw, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './alliance_mentor.css';
import AllianceMentorAdvisorPanel from './AllianceMentorAdvisorPanel';
import { readAllianceMentorWall } from './alliance_mentor_advisor';

function AllianceMentorPanel({
  mentor,
  allianceId,
  memberContribution,
  hasHero,
  self,
  names,
  utcDay,
  busy = false,
  onAction,
  onRefresh,
}) {
  const { t } = useTranslation();
  const refreshedDay = useRef(null);
  const wall = useMemo(
    () =>
      readAllianceMentorWall({
        mentor,
        allianceId,
        self,
        names,
        utcDay,
        memberContribution,
        has_hero: hasHero,
      }),
    [mentor, allianceId, self, names, utcDay, memberContribution, hasHero],
  );
  const stale = wall.status === 'stale';
  useEffect(() => {
    if (!stale) {
      refreshedDay.current = null;
      return;
    }
    if (busy || !onRefresh || refreshedDay.current === utcDay) return;
    refreshedDay.current = utcDay;
    onRefresh();
  }, [stale, busy, utcDay, onRefresh]);

  if (!mentor) return null;
  const locked = wall.status !== 'ready' || !allianceId;
  return (
    <section
      className='sc-alliance-mentor'
      aria-label={t('wendao.allianceMentor.title')}
    >
      <header>
        <BookOpen size={28} aria-hidden='true' />
        <div>
          <h4>{t('wendao.allianceMentor.title')}</h4>
          {t('wendao.allianceMentor.rule')}
        </div>
        <button
          type='button'
          aria-label={t('wendao.allianceMentor.refresh')}
          disabled={busy}
          onClick={onRefresh}
        >
          <RefreshCw size={17} aria-hidden='true' />
        </button>
      </header>
      {locked ? (
        <p role='status'>{t('wendao.allianceMentor.locked')}</p>
      ) : (
        <MentorActions
          key={allianceId + '/' + self + '/' + wall.day}
          wall={wall}
          allianceId={allianceId}
          busy={busy}
          onAction={onAction}
          t={t}
        />
      )}
    </section>
  );
}

// Keep the choice only while this UTC wall is valid. A locked or unreadable
// snapshot unmounts the actions, even if a later refresh restores the same IDs.
function MentorActions({ wall, allianceId, busy, onAction, t }) {
  const [element, setElement] = useState(0);
  const [target, setTarget] = useState(null);
  const posts = wall.rows;
  const selected = posts.find(
    (post) => post !== wall.own && post.userId === target,
  );
  const advisorWall = useMemo(
    () => ({ ...wall, element, selected }),
    [wall, element, selected],
  );
  const matched = selected?.next === element;
  const preview = matched ? wall.bonus : wall.reward;
  const reward = wall.learned ? wall.gain : wall.canLearn ? preview : null;
  const contributionBlocked =
    !wall.learned && (wall.gap > 0 || (matched && wall.bonusGap > 0));
  const canLearn = !busy && wall.canLearn;
  const canPost = !busy && wall.canPost;
  const body = {
    element,
    expected_day: wall.day,
    expected_alliance_id: allianceId,
  };
  const elements = [
    t('wendao.allianceMentor.element.0'),
    t('wendao.allianceMentor.element.1'),
    t('wendao.allianceMentor.element.2'),
    t('wendao.allianceMentor.element.3'),
    t('wendao.allianceMentor.element.4'),
  ];

  return (
    <>
      {(wall.total != null || (wall.feedback && wall.taught > 0)) && (
        <div className='sc-mentor-record' role='status'>
          {wall.total != null && (
            <strong>
              {t('wendao.allianceMentor.taught', {
                today: wall.taught,
                total: wall.total,
              })}
            </strong>
          )}
          {wall.taught > 0 && wall.feedback && (
            <span>
              {t('wendao.allianceMentor.feedback', {
                stone: wall.feedback.stone,
                herb: wall.feedback.herb,
              })}
            </span>
          )}
        </div>
      )}
      <AllianceMentorAdvisorPanel wall={advisorWall} busy={busy} />
      <div className='sc-mentor-form'>
        <div
          className='sc-mentor-elements'
          role='group'
          aria-label={t('wendao.allianceMentor.choose')}
        >
          {[0, 2, 1, 3, 4].map((id) => (
            <button
              key={id}
              type='button'
              data-element={id}
              aria-pressed={element === id}
              disabled={!canPost && !canLearn}
              onClick={() => setElement(id)}
            >
              {elements[id]}
            </button>
          ))}
        </div>
        <button
          className='sc-mentor-action'
          type='button'
          disabled={!canPost}
          onClick={() => onAction('mentor_post', body)}
        >
          {wall.posted
            ? t('wendao.allianceMentor.posted')
            : t('wendao.allianceMentor.post', {
                element: elements[element],
              })}
        </button>
      </div>
      <h5>{t('wendao.allianceMentor.wall')}</h5>
      {posts.length ? (
        <ul
          className='sc-mentor-wall'
          aria-label={t('wendao.allianceMentor.wall')}
          tabIndex={0}
        >
          {posts.map((post) => {
            const own = post === wall.own;
            const next = post.next;
            return (
              <li key={post.userId}>
                <button
                  type='button'
                  aria-pressed={selected === post}
                  disabled={own || !canLearn}
                  onClick={() => setTarget(post.userId)}
                >
                  <strong>
                    {own ? t('wendao.allianceMentor.mine') : post.name}
                  </strong>
                  <span
                    className={
                      element === next && !own && canLearn && !wall.bonusGap
                        ? 'is-match'
                        : undefined
                    }
                  >
                    {elements[post.element]} → {elements[next]}
                  </span>
                  <span>
                    {t('wendao.allianceMentor.learners', {
                      n: post.learners,
                    })}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{t('wendao.allianceMentor.empty')}</p>
      )}
      <div className='sc-mentor-foot'>
        <div aria-live='polite'>
          {!wall.learned && wall.stockFull ? (
            <strong>{t('wendao.allianceMentor.full')}</strong>
          ) : contributionBlocked ? (
            <strong>
              {wall.gap
                ? t('games.wendao.allianceMentorAdvisor.limit', {
                    gap: wall.gap,
                  })
                : t('games.wendao.allianceMentorAdvisor.bonusLimit', {
                    gap: wall.bonusGap,
                  })}
            </strong>
          ) : (
            <>
              {reward?.bonus_pct > 0 && (
                <strong className='is-match'>
                  <Sparkles size={15} aria-hidden='true' />{' '}
                  {t('wendao.allianceMentor.bonus', {
                    pct: reward.bonus_pct,
                  })}
                </strong>
              )}
              {reward?.essence != null && (
                <span>{t('wendao.allianceMentor.reward', reward)}</span>
              )}
            </>
          )}
        </div>
        <button
          type='button'
          className='sc-mentor-action'
          disabled={!canLearn || !selected || contributionBlocked}
          onClick={() =>
            onAction('mentor_learn', {
              ...body,
              target_user_id: selected.userId,
            })
          }
        >
          {wall.learned
            ? t('wendao.allianceMentor.learned')
            : selected
              ? t('wendao.allianceMentor.learn', {
                  element: elements[element],
                })
              : t('wendao.allianceMentor.select')}
        </button>
      </div>
    </>
  );
}

export default React.memo(AllianceMentorPanel);
