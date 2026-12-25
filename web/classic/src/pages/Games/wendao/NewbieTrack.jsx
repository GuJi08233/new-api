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

import React, { useEffect, useState } from 'react';
import ArrowRight from 'lucide-react/dist/esm/icons/arrow-right';
import ChevronUp from 'lucide-react/dist/esm/icons/chevron-up';
import Sparkles from 'lucide-react/dist/esm/icons/sparkles';
import { useTranslation } from 'react-i18next';
import './newbie_track.css';

// 仅在本次进入问道期间记住收起状态。首次加载已毕业的存档时不弹完成提示。
function NewbieTrack({ track, go, paused = false, children = null }) {
  const { t } = useTranslation();
  const active = Boolean(track && !track.completed);
  const [phase, setPhase] = useState(active && !paused ? 'started' : 'idle');

  useEffect(() => {
    // 活动结束后可以继续引导，但已显示过的完成提示不再重播。
    if (!paused && active && phase === 'idle') setPhase('started');
    if (!paused && !active && phase === 'started') setPhase('completed');
    if (paused && phase === 'completed') setPhase('hidden');
  }, [active, paused, phase]);

  useEffect(() => {
    if (phase !== 'completed') return;
    const timer = setTimeout(() => setPhase('hidden'), 2500);
    return () => clearTimeout(timer);
  }, [phase]);

  if (paused || phase === 'hidden') return children;
  if (phase === 'completed') {
    return (
      <div className='wd-newbie-track wd-newbie-complete' role='status'>
        <Sparkles size={16} aria-hidden />
        {t('wendao.newbie.completed')}
      </div>
    );
  }
  if (!active) return children;

  const {
    step,
    total,
    current_key: key,
    target_part: part,
    target_view: view,
  } = track;
  const progress = t('wendao.newbie.progress', { step, total });
  let hint = 'hint';
  if (key === 'craft_or_brew') {
    if (view === 'rooms') hint = 'build';
    if (view === 'forge') hint = 'refine';
  }

  return (
    <section className='wd-newbie-track' aria-label={progress}>
      <div className='wd-newbie-copy'>
        <div className='wd-newbie-heading'>
          <span
            className='wd-newbie-dots'
            role='progressbar'
            aria-label={progress}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={track.done_count}
          >
            {track.steps.map(({ key: id, done }) => (
              <span
                key={id}
                data-done={done}
                aria-current={id === key ? 'step' : undefined}
              />
            ))}
          </span>
          <span className='na-tabular-nums'>{progress}</span>
          <strong>{t(`wendao.newbie.${key}.title`)}</strong>
        </div>
        <p>{t(`wendao.newbie.${key}.${hint}`)}</p>
      </div>
      <button
        type='button'
        className='wd-newbie-go'
        onClick={() => go({ part, view })}
      >
        {t('wendao.newbie.go')}
        <ArrowRight size={14} aria-hidden />
      </button>
      <button
        type='button'
        className='wd-newbie-collapse'
        aria-label={t('wendao.newbie.collapse')}
        onClick={() => setPhase('hidden')}
      >
        <ChevronUp size={16} aria-hidden />
      </button>
    </section>
  );
}

export default React.memo(NewbieTrack);
