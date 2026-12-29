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

import React from 'react';
import { Button } from '@douyinfe/semi-ui';
import { BookMarked, ScrollText, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatAgo, useSectText } from './parts';
import ChronicleAdvisorPanel from './ChronicleAdvisorPanel';
import { chronicleDay, STORY_CHOICES } from './chronicle_advisor';

// 弟子奇遇抉择卡片：当 PendingStory 触发时展示在宗门总览顶部，支持双路线随时完成且不阻断日常经营。
export const PendingStoryCard = ({ sect, busy, act }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const story = sect?.pending_story;
  if (!story) return null;
  const meta = text.chronicles?.[story.key];
  const choiceKeys = STORY_CHOICES[story.key] || [];
  if (!meta || choiceKeys.length === 0) return null;
  const who = text.name(story.name) || t('弟子');

  return (
    <section
      className='sc-story-card'
      data-testid='sect-pending-story'
      aria-label={t('弟子奇遇')}
    >
      <div className='sc-story-head'>
        <span className='sc-story-badge'>
          <Sparkles size={14} />
          {t('弟子奇遇')}
        </span>
        <strong>{meta.name}</strong>
        <span className='sc-muted'>{who}</span>
      </div>
      <p className='sc-story-desc'>{meta.desc(who)}</p>
      <div className='sc-story-choices'>
        {choiceKeys.map((choiceKey, index) => {
          const choice = meta.choices?.[choiceKey];
          if (!choice) return null;
          const showRoadNote =
            story.key === 'herbal_codex' &&
            choiceKey === 'visit_outpost' &&
            !sect.has_outpost &&
            choice.roadNote;
          return (
            <div key={choiceKey} className='sc-story-choice'>
              <Button
                theme={index === 0 ? 'solid' : 'light'}
                disabled={busy}
                onClick={() => act('resolve_chronicle', { option: choiceKey })}
              >
                {choice.label}
              </Button>
              <span className='sc-story-reward'>{choice.reward}</span>
              {showRoadNote && (
                <span className='sc-muted'>{choice.roadNote}</span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

// 山门纪事碑：永久记录所有弟子奇遇抉择及赋予宗门的永久增益。
export const ChroniclesStele = ({ sect, now }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const list = sect?.chronicles;
  const bonus = sect?.chronicle_bonus || {};
  const perks = [];
  if (bonus.alchemy_score > 0) {
    perks.push(t('丹室品质 +{{n}}', { n: bonus.alchemy_score }));
  }
  if (bonus.combat_pct > 0) {
    perks.push(t('历练/论剑战力 +{{pct}}%', { pct: bonus.combat_pct }));
  }
  if (bonus.garden_yield > 0) {
    perks.push(t('灵田收成 +{{pct}}%', { pct: bonus.garden_yield }));
  }

  return (
    <section className='sc-chronicles' data-testid='sect-chronicles-stele'>
      <h4 className='sc-heading'>
        <ScrollText size={16} />
        {t('山门纪事碑')}
        <span className='sc-muted'>
          {t('已刻录 {{n}} / 3', { n: list?.length ?? '—' })}
        </span>
      </h4>
      {perks.length > 0 && (
        <div className='sc-chronicle-perks'>
          {perks.map((line) => (
            <span key={line} className='sc-chip is-gold'>
              <BookMarked size={12} />
              {line}
            </span>
          ))}
        </div>
      )}
      {!list?.length ? (
        <p className='sc-muted'>
          {list
            ? t(
                '尚未刻录弟子奇遇；随着弟子历练、破境与扩建灵田，山门故事将陆续展开。',
              )
            : t('暂无数据')}
        </p>
      ) : (
        <ul className='sc-chronicle-list'>
          {[...list].reverse().map((entry, idx) => {
            const meta = text.chronicles?.[entry.key];
            const choice = meta?.choices?.[entry.choice];
            const who = text.name(entry.name);
            return (
              <li
                key={`${entry.key}-${entry.at}-${idx}`}
                className='sc-chronicle-item'
              >
                <div className='sc-chronicle-top'>
                  <strong>{meta?.name || entry.key}</strong>
                  {choice && <span className='sc-chip'>{choice.label}</span>}
                  <span className='sc-spacer' />
                  <span className='sc-muted'>
                    {entry.at && Number.isSafeInteger(now) && now >= entry.at
                      ? formatAgo(now - entry.at, t)
                      : '—'}
                  </span>
                </div>
                {(choice || who) && (
                  <p className='sc-chronicle-summary'>
                    {choice?.summary
                      ? choice.summary(who || t('弟子'), entry.used_road)
                      : who}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ChronicleAdvisorPanel sect={sect} utcDay={chronicleDay(now)} />
    </section>
  );
};
