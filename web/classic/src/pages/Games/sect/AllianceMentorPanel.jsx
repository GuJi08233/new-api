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

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, RefreshCw, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './alliance_mentor.css';

function AllianceMentorPanel({
  mentor,
  allianceId,
  self,
  names,
  utcDay,
  busy = false,
  onAction,
  onRefresh,
}) {
  const { t } = useTranslation();
  const [element, setElement] = useState(0);
  const [target, setTarget] = useState(null);
  const refreshedDay = useRef(null);
  const stale = Boolean(mentor?.day && utcDay && utcDay !== mentor.day);
  useEffect(() => {
    if (!stale || busy || !onRefresh || refreshedDay.current === utcDay) return;
    refreshedDay.current = utcDay;
    onRefresh();
  }, [stale, busy, utcDay, onRefresh]);

  if (!mentor) return null;
  const locked = stale || mentor.locked || !mentor.day || !(allianceId > 0);
  const posts = locked ? [] : (mentor.posts ?? []);
  const selected = posts.find(
    (post) => post.user_id === target && target !== self,
  );
  const matched = selected && mentor.generates[selected.element] === element;
  const reward = mentor.learned
    ? mentor.gain
    : matched
      ? mentor.bonus_reward
      : mentor.reward;
  const canLearn =
    !busy && mentor.learnable && !mentor.learned && !mentor.stock_full;
  const canPost = !busy && mentor.postable && !mentor.posted;
  const body = {
    element,
    expected_day: mentor.day,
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
        <>
          <div className='sc-mentor-record' role='status'>
            <strong>
              {t('wendao.allianceMentor.taught', {
                today: mentor.taught_today,
                total: mentor.total_taught,
              })}
            </strong>
            {mentor.taught_today > 0 && (
              <span>
                {t('wendao.allianceMentor.feedback', {
                  stone: mentor.feedback?.stone ?? 0,
                  herb: mentor.feedback?.herb ?? 0,
                })}
              </span>
            )}
          </div>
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
              {mentor.posted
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
                const own = post.user_id === self;
                const next = mentor.generates[post.element];
                return (
                  <li key={post.user_id}>
                    <button
                      type='button'
                      aria-pressed={selected === post}
                      disabled={own || !canLearn}
                      onClick={() => setTarget(post.user_id)}
                    >
                      <strong>
                        {own
                          ? t('wendao.allianceMentor.mine')
                          : names?.[post.user_id] || `#${post.user_id}`}
                      </strong>
                      <span
                        className={
                          element === next && !own && canLearn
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
              {!mentor.learned && mentor.stock_full ? (
                <strong>{t('wendao.allianceMentor.full')}</strong>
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
                  {reward && (
                    <span>
                      {t('wendao.allianceMentor.reward', {
                        stone: reward.stone ?? 0,
                        herb: reward.herb ?? 0,
                        ore: reward.ore ?? 0,
                        essence: reward.essence,
                        contribution: reward.contribution,
                      })}
                    </span>
                  )}
                </>
              )}
            </div>
            <button
              type='button'
              className='sc-mentor-action'
              disabled={!canLearn || !selected}
              onClick={() =>
                onAction('mentor_learn', {
                  ...body,
                  target_user_id: selected.user_id,
                })
              }
            >
              {mentor.learned
                ? t('wendao.allianceMentor.learned')
                : selected
                  ? t('wendao.allianceMentor.learn', {
                      element: elements[element],
                    })
                  : t('wendao.allianceMentor.select')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export default React.memo(AllianceMentorPanel);
