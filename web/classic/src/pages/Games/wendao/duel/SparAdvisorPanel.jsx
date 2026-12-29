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

import React, {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ChevronDown, Swords } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText } from '../../dungeon/text';
import { getRealmNames } from '../../sect/text';
import { useWendaoNow } from '../context';
import { deriveSparAdvisor } from './spar_advisor';
import './spar_advisor.css';

const utcDay = (seconds) =>
  Number.isSafeInteger(seconds) && seconds >= 0
    ? Math.floor(seconds / 86400)
    : null;
const signed = (n) => (n > 0 ? '+' + n : String(n));

function SparReport({ getReport, toggle, setExpanded, t }) {
  const day = useWendaoNow(utcDay);
  const [openedDay] = useState(day);
  const report = day === openedDay ? getReport(day) : null;
  const resetAt = report?.resetAt;
  const expired = useWendaoNow(
    (seconds) =>
      resetAt != null &&
      (!Number.isSafeInteger(seconds) ||
        seconds >= resetAt ||
        resetAt - seconds > 25 * 3600),
  );
  const [selection, setSelection] = useState(null);
  const picker = useRef(null);
  // The rankings can also discard their rows at the weekly boundary. Move
  // focus before the selected control is detached, even on a simultaneous refresh.
  const attachPicker = useCallback(
    (node) => {
      const previous = picker.current;
      if (
        !node &&
        previous &&
        previous.ownerDocument?.activeElement === previous
      ) {
        toggle.current?.focus();
      }
      picker.current = node;
    },
    [toggle],
  );
  useLayoutEffect(() => {
    if (day !== openedDay) setExpanded(false);
  }, [day, openedDay, setExpanded]);

  if (day !== openedDay) return null;
  const { player, candidates, partial, conflicts, uncertain } = report;
  const daily = expired ? null : report.daily;
  const match =
    (selection?.report === report &&
      candidates.find((item) => item.rank === selection.rank)) ||
    (!expired && candidates.find((item) => item.current)) ||
    candidates[0];
  const classes = getClassText(t);
  const realms = getRealmNames(t);
  const activities = {
    battle: t('games.wendao.sparAdvisor.battle'),
    travel: t('games.wendao.sparAdvisor.travel'),
    meditation: t('games.wendao.sparAdvisor.meditation'),
  };

  return (
    <div className='wd-spar-report' data-testid='spar-advisor-report'>
      {daily ? (
        <div className='wd-spar-totals'>
          <strong>
            {t('games.wendao.sparAdvisor.wins', {
              wins: daily.wins,
              limit: daily.limit,
            })}
          </strong>
          <strong>
            {t('games.wendao.sparAdvisor.left', { n: daily.remaining })}
          </strong>
        </div>
      ) : (
        <p className='wd-spar-warning'>
          {t('games.wendao.sparAdvisor.unknown')}
        </p>
      )}
      {daily?.remaining === 0 && (
        <strong className='wd-spar-warning'>
          {t('games.wendao.sparAdvisor.spent')}
        </strong>
      )}
      {conflicts.map((kind) => {
        if (expired && kind === 'battle' && report.duelOnly) return null;
        return (
          <strong className='wd-spar-warning' key={kind}>
            {activities[kind]}
          </strong>
        );
      })}
      {(uncertain || expired) && (
        <p>{t('games.wendao.sparAdvisor.occupied')}</p>
      )}
      {match && (
        <>
          <label>
            {t('games.wendao.sparAdvisor.pick')}
            <select
              ref={attachPicker}
              value={match.rank}
              onChange={(event) =>
                setSelection({ report, rank: Number(event.target.value) })
              }
            >
              {candidates.map(({ rank, current }) => (
                <option key={rank} value={rank}>
                  {current && !expired
                    ? t('games.wendao.sparAdvisor.current', { rank })
                    : t('games.wendao.sparAdvisor.rank', { rank })}
                </option>
              ))}
            </select>
          </label>
          <div className='wd-spar-match' aria-live='polite' aria-atomic='true'>
            {player && (
              <p>
                {t('games.wendao.sparAdvisor.you', {
                  realm: realms[player.realm],
                  layer: player.layer,
                  style: classes[player.style].name,
                })}
              </p>
            )}
            <strong>
              {t('games.wendao.sparAdvisor.mirror', {
                realm: realms[match.target.realm],
                layer: match.target.layer,
                style: classes[match.target.style].name,
              })}
            </strong>
            {match.gap && (
              <p>
                {t('games.wendao.sparAdvisor.gap', {
                  realms: signed(match.gap.realms),
                  layers: signed(match.gap.layers),
                })}{' '}
                ·{' '}
                {player.style === match.target.style
                  ? t('games.wendao.sparAdvisor.sameStyle')
                  : t('games.wendao.sparAdvisor.otherStyle')}
              </p>
            )}
            <p>{t('games.wendao.sparAdvisor.scale', match.scale)}</p>
            {daily?.remaining > 0 && (
              <strong className='wd-spar-reward'>
                {t('games.wendao.sparAdvisor.reward', match.reward)}
              </strong>
            )}
            {match.gap ? (
              <p className={match.gap.risk > 0 ? 'wd-spar-warning' : undefined}>
                {match.gap.risk > 0
                  ? t('games.wendao.sparAdvisor.high')
                  : match.gap.risk < 0
                    ? t('games.wendao.sparAdvisor.low')
                    : t('games.wendao.sparAdvisor.even')}
              </p>
            ) : (
              <p>{t('games.wendao.sparAdvisor.noPlayer')}</p>
            )}
          </div>
        </>
      )}
      {(!match || partial) && <p>{t('games.wendao.sparAdvisor.missing')}</p>}
      <p className='wd-spar-note'>{t('games.wendao.sparAdvisor.reset')}</p>
      <p className='wd-spar-note'>{t('games.wendao.sparAdvisor.basis')}</p>
    </div>
  );
}

const SparAdvisorPanel = React.memo(function SparAdvisorPanel(props) {
  const { t } = useTranslation();
  const id = useId();
  const toggle = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const getReport = useMemo(() => {
    let cached;
    return (day) => {
      if (!cached || cached.day !== day) {
        cached = { day, report: deriveSparAdvisor(props, day) };
      }
      return cached.report;
    };
  }, [props]);

  return (
    <section
      className='wd-spar-advisor'
      data-testid='spar-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        ref={toggle}
        type='button'
        data-testid='spar-advisor-toggle'
        aria-expanded={expanded}
        aria-controls={id}
        onClick={() => setExpanded((open) => !open)}
      >
        <Swords size={18} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.sparAdvisor.title')}
        </strong>
        <ChevronDown size={18} aria-hidden />
      </button>
      <div hidden={!expanded} id={id}>
        {expanded && (
          <SparReport
            getReport={getReport}
            toggle={toggle}
            setExpanded={setExpanded}
            t={t}
          />
        )}
      </div>
    </section>
  );
});

export default SparAdvisorPanel;
