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
import { Compass, Droplet, Gem, RotateCcw, Sparkle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from '../context';
import './realm_compass.css';

const cells = Array.from({ length: 16 }, (_, i) => ({
  row: Math.floor(i / 4),
  col: i % 4,
}));
const arrows = {
  N: '↑',
  NE: '↗',
  E: '→',
  SE: '↘',
  S: '↓',
  SW: '↙',
  W: '←',
  NW: '↖',
};
const indexOfCell = ({ row, col }) => row * 4 + col;
const validCell = (cell) =>
  [cell?.row, cell?.col].every((n) => Number.isInteger(n) && n >= 0 && n < 4);

function validBoard({
  attempts,
  done,
  solved,
  solves,
  milestones,
  full,
  treasure,
  veins,
  reward,
}) {
  if (!Array.isArray(attempts) || attempts.length > 4) return false;
  const springs = attempts.filter((a) => a?.vein_hit).length;
  if (
    !attempts.every(
      (a, i) =>
        validCell(a) &&
        typeof a.vein_hit === 'boolean' &&
        typeof a.dir === 'string' &&
        Number.isInteger(a.dist) &&
        (a.dist === 0
          ? i === attempts.length - 1 && a.dir === 'HIT' && !a.vein_hit
          : a.dist > 0 && a.dist <= 6 && Object.hasOwn(arrows, a.dir)),
    ) ||
    new Set(attempts.map(indexOfCell)).size !== attempts.length ||
    springs > 2 ||
    solved !== (attempts.at(-1)?.dist === 0) ||
    done !== (solved || attempts.length === 4) ||
    (full !== undefined && typeof full !== 'boolean') ||
    !Number.isInteger(solves) ||
    solves < 0 ||
    !Array.isArray(milestones) ||
    milestones.length !== 3 ||
    !milestones.every((m, i) => {
      const at = [3, 10, 25][i];
      const lit = solves >= at;
      return m?.at === at && m.lit === lit;
    })
  )
    return false;
  // 未结案时忽略一切额外字段。只有完整且与线索一致的终局才可点亮宝物。
  if (!done) return true;
  if (
    full ||
    !validCell(treasure) ||
    !Array.isArray(veins) ||
    veins.length !== 2 ||
    !veins.every(validCell) ||
    new Set([treasure, ...veins].map(indexOfCell)).size !== 3 ||
    !reward?.gain ||
    typeof reward.gain !== 'object' ||
    Array.isArray(reward.gain) ||
    Object.keys(reward.gain).some(
      (k) => !['stone', 'herb', 'ore'].includes(k),
    ) ||
    (reward.capped !== undefined && typeof reward.capped !== 'boolean')
  )
    return false;
  const bonus = solved ? [70, 70, 35, 0][attempts.length - 1] : 0;
  const totalBonus = bonus + 15 * springs;
  const percent = (solved ? 100 : 50) + totalBonus;
  const { stone = 0, herb = 0, ore = 0 } = reward.gain;
  const stored = [stone, herb, ore, reward.essence];
  const limits = [40, 20, 12, 5].map((n) => Math.round((n * percent) / 100));
  return (
    reward.bonus_pct === totalBonus &&
    stored.every((n, i) => Number.isInteger(n) && n >= 0 && n <= limits[i]) &&
    stored.some((n) => n > 0) &&
    Boolean(reward.capped) === stored.some((n, i) => n < limits[i]) &&
    attempts.every((a) => {
      const dr = treasure.row - a.row;
      const dc = treasure.col - a.col;
      const dir =
        (dr < 0 ? 'N' : dr > 0 ? 'S' : '') + (dc < 0 ? 'W' : dc > 0 ? 'E' : '');
      return (
        a.dist === Math.abs(dr) + Math.abs(dc) &&
        a.dir === (dir || 'HIT') &&
        a.vein_hit === veins.some((v) => indexOfCell(v) === indexOfCell(a))
      );
    })
  );
}

async function refreshCompass(onRefresh) {
  try {
    await onRefresh?.({ summary: true });
  } catch {
    // 刷新也断网时保留原格和重试入口，不能把失败当作已确认。
  }
}

function CompassGrid({ view, act, busy, onRefresh }) {
  const { t } = useTranslation();
  const pending = useRef(false);
  const [selected, setSelected] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const { day, attempts, full, done } = view;
  const locked = Boolean(!act || full || done || busy || submitting);
  const explored = new Map(attempts.map((a) => [indexOfCell(a), a]));

  const probe = async (i) => {
    if (locked || pending.current || explored.has(i)) return;
    pending.current = true;
    setSelected(i);
    setSubmitting(true);
    try {
      // 每天每格只能探一次。响应丢失或腾仓后再点同一格，编号保持不变。
      const data = await act('realm_compass', {
        expected_day: day,
        ...cells[i],
        request_id: `compass:${day}:${i}`,
      });
      if (data) setSelected(null);
    } catch {
      // 未收到确认时保留当前格，先核对服务端是否已落盘。
      await refreshCompass(onRefresh);
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className='wd-compass-map'>
      <div
        className='wd-compass-grid'
        role='group'
        aria-label={t('wendao.realmCompass.grid')}
        aria-busy={submitting}
      >
        {cells.map(({ row, col }, i) => {
          const clue = explored.get(i);
          const gold = done && indexOfCell(view.treasure) === i;
          const spring =
            clue?.vein_hit ||
            (done && view.veins.some((v) => indexOfCell(v) === i));
          const active = selected === i;
          const MistIcon = !active ? Sparkle : submitting ? Compass : RotateCcw;
          const label = [
            t('wendao.realmCompass.cell', { row: row + 1, col: col + 1 }),
          ];
          if (gold) label.push(t('wendao.realmCompass.treasure'));
          if (spring) label.push(t('wendao.realmCompass.spring'));
          if (clue) {
            label.push(
              t('wendao.realmCompass.clue', {
                n: clue.dist,
                dir: t(`wendao.realmCompass.dir.${clue.dir}`),
              }),
            );
          } else if (!done) {
            label.push(t('wendao.realmCompass.probe'));
          }
          return (
            <button
              key={i}
              type='button'
              data-cell={i}
              data-kind={
                gold ? 'treasure' : spring ? 'spring' : clue ? 'clue' : 'mist'
              }
              aria-label={label.join(' · ')}
              aria-pressed={active}
              disabled={locked || Boolean(clue)}
              onClick={() => probe(i)}
            >
              {gold && <Gem size={20} aria-hidden='true' />}
              {spring && <Droplet size={clue ? 12 : 21} aria-hidden='true' />}
              {clue && (
                <b aria-hidden='true'>
                  {arrows[clue.dir]}
                  {clue.dist}
                </b>
              )}
              {!clue && !gold && !spring && (
                <MistIcon size={active ? 21 : 15} aria-hidden='true' />
              )}
            </button>
          );
        })}
      </div>
      {selected !== null && !full && (
        <p role='status'>
          {submitting
            ? t('wendao.realmCompass.scanning')
            : t('wendao.realmCompass.retry')}
        </p>
      )}
    </div>
  );
}

function CompassReport({ view }) {
  const { t } = useTranslation();
  const { solved, attempts, reward } = view;
  const tier = !solved
    ? t('wendao.realmCompass.consolation')
    : attempts.length <= 2
      ? t('wendao.realmCompass.grand')
      : attempts.length === 3
        ? t('wendao.realmCompass.fine')
        : t('wendao.realmCompass.base');
  return (
    <div className='wd-compass-report' role='status'>
      <strong>
        {tier}
        {reward.bonus_pct > 0 && ` +${reward.bonus_pct}%`}
      </strong>
      <p>
        {t('wendao.realmCompass.reward', {
          stone: reward.gain.stone ?? 0,
          herb: reward.gain.herb ?? 0,
          ore: reward.gain.ore ?? 0,
          essence: reward.essence,
        })}
      </p>
      {reward.capped && <small>{t('wendao.realmCompass.capped')}</small>}
    </div>
  );
}

const RealmCompassCard = React.memo(function RealmCompassCard({
  view,
  act,
  busy = false,
  onRefresh,
}) {
  const { t } = useTranslation();
  const day = view?.day;
  const start = typeof day === 'string' ? Date.parse(day) : NaN;
  const validDay =
    Number.isFinite(start) &&
    new Date(start).toISOString().slice(0, 10) === day;
  const stale = useWendaoNow(
    (now) => validDay && (now < start / 1000 || now >= start / 1000 + 86400),
  );
  const refreshed = useRef(null);
  useEffect(() => {
    if (!stale || !onRefresh) {
      refreshed.current = null;
      return;
    }
    if (busy || refreshed.current === day) return;
    refreshed.current = day;
    refreshCompass(onRefresh);
  }, [stale, day, busy, onRefresh]);

  if (!validDay || !validBoard(view)) return null;
  const { done, attempts, full, solves, milestones } = view;
  const title = t('wendao.realmCompass.title');
  const refresh = (
    <button
      type='button'
      className='wd-compass-refresh'
      disabled={busy || !onRefresh}
      onClick={() => refreshCompass(onRefresh)}
    >
      {t('wendao.realmCompass.refresh')}
    </button>
  );
  if (stale)
    return (
      <section className='wd-compass' aria-label={title}>
        {refresh}
      </section>
    );

  return (
    <section className='wd-compass' aria-label={title}>
      <header>
        <h3>
          <Compass size={22} aria-hidden='true' />
          {title}
        </h3>
        <span>
          {done
            ? view.solved
              ? t('wendao.realmCompass.solved', { n: attempts.length })
              : t('wendao.realmCompass.failed')
            : t('wendao.realmCompass.left', { n: 4 - attempts.length })}
        </span>
      </header>
      <div className='wd-compass-body'>
        <CompassGrid
          key={`${day}:${attempts.length}`}
          view={view}
          act={act}
          busy={busy}
          onRefresh={onRefresh}
        />
        <div className='wd-compass-notes'>
          {done ? (
            <CompassReport view={view} />
          ) : (
            <p>{t('wendao.realmCompass.rule')}</p>
          )}
          <div className='wd-compass-legend'>
            <span>
              <Gem size={15} aria-hidden='true' />
              {t('wendao.realmCompass.treasure')}
            </span>
            <span>
              <Droplet size={15} aria-hidden='true' />
              {t('wendao.realmCompass.spring')} +15%
            </span>
          </div>
          {!done && full && (
            <div role='status'>
              <p>{t('wendao.realmCompass.full')}</p>
              {onRefresh && refresh}
            </div>
          )}
          <ol aria-label={t('wendao.realmCompass.history')} aria-live='polite'>
            {attempts.map(({ row, col, dist, dir, vein_hit }, i) => (
              <li key={i}>
                <b>{i + 1}</b>
                <span>
                  {t('wendao.realmCompass.cell', {
                    row: row + 1,
                    col: col + 1,
                  })}
                </span>
                <strong>
                  {arrows[dir]}{' '}
                  {t('wendao.realmCompass.clue', {
                    dir: t(`wendao.realmCompass.dir.${dir}`),
                    n: dist,
                  })}
                </strong>
                {vein_hit && (
                  <span className='wd-compass-bonus'>
                    <Droplet size={13} aria-hidden='true' />
                    +15%
                  </span>
                )}
              </li>
            ))}
          </ol>
          {!done && (
            <p className='wd-compass-rule'>
              {t('wendao.realmCompass.bonusRule')}
            </p>
          )}
        </div>
      </div>
      <div className='wd-compass-seals'>
        <span>{t('wendao.realmCompass.progress', { n: solves })}</span>
        {milestones.map(({ at, lit }) => (
          <b
            key={at}
            role='img'
            className={lit ? 'is-lit' : ''}
            aria-label={
              lit
                ? t('wendao.realmCompass.lit', { n: at })
                : t('wendao.realmCompass.locked', { n: at })
            }
          >
            {lit ? '◆' : '◇'} {at}
          </b>
        ))}
      </div>
    </section>
  );
});

export default RealmCompassCard;
