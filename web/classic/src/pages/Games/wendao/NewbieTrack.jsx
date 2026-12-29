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
import ArrowRight from 'lucide-react/dist/esm/icons/arrow-right';
import ChevronUp from 'lucide-react/dist/esm/icons/chevron-up';
import Sparkles from 'lucide-react/dist/esm/icons/sparkles';
import { useTranslation } from 'react-i18next';
import NewbieTrackAdvisorPanel from './NewbieTrackAdvisorPanel';
import { agendaNewbieTrack, readNewbieTrack } from './newbie_track_advisor';
import './newbie_track.css';

// 仅在本次进入问道期间记住收起状态。首次加载已毕业的存档时不弹完成提示。
function NewbieTrack(props) {
  const { t } = useTranslation();
  const { agenda, go, children = null } = props;
  const track = Object.hasOwn(props, 'track') ? props.track : undefined;
  // A pending agenda has no completion information. The legacy track-only
  // caller still signals graduation by omitting its track.
  const paused =
    props.paused ||
    (track === undefined && Object.hasOwn(props, 'agenda') && agenda == null);
  const source = useMemo(
    () => (track === undefined ? agendaNewbieTrack(agenda) : track),
    [track, agenda],
  );
  const snapshot = useMemo(() => readNewbieTrack(source), [source]);
  const invalid = source !== undefined && !snapshot;
  const active = Boolean(snapshot && !snapshot.completed);
  const [phase, setPhase] = useState(active && !paused ? 'started' : 'idle');

  useEffect(() => {
    // 活动结束后可以继续引导，但已显示过的完成提示不再重播。
    if (!paused && active && phase === 'idle') setPhase('started');
    if (!paused && !active && !invalid && phase === 'started')
      setPhase('completed');
    if (paused && phase === 'completed') setPhase('hidden');
  }, [active, invalid, paused, phase]);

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
  if (invalid) {
    return (
      <div className='wd-newbie-track'>
        <NewbieTrackAdvisorPanel track={null} />
        {children}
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
    hint,
  } = snapshot;
  const progress = t('wendao.newbie.progress', { step, total });

  return (
    <section className='wd-newbie-track' aria-label={progress}>
      <div className='wd-newbie-row'>
        <div className='wd-newbie-copy'>
          <div className='wd-newbie-heading'>
            <span
              className='wd-newbie-dots'
              role='progressbar'
              aria-label={t('games.wendao.newbieTrackAdvisor.done')}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={snapshot.done_count}
              aria-valuetext={`${snapshot.done_count} / ${total}`}
            >
              {snapshot.steps.map(({ key: id, done }) => (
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
      </div>
      <NewbieTrackAdvisorPanel track={snapshot} agenda={agenda} />
    </section>
  );
}

export default React.memo(NewbieTrack);
