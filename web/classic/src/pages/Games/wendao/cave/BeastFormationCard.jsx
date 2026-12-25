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

import React, { useContext, useEffect, useRef, useState } from 'react';
import {
  Check,
  Droplet,
  Flame,
  Gem,
  Leaf,
  Mountain,
  PawPrint,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { WendaoPanelContext, useWendaoNow, useWendaoState } from '../context';
import './beast_formation.css';

const glyphs = [Gem, Leaf, Droplet, Flame, Mountain];
// 金克木、木克土、土克水、水克火、火克金。阵眼编号仍按金木水火土排列。
const cycle = [0, 1, 4, 2, 3, 0];
const bonuses = [0, 20, 45, 80];
const emptyPicks = [null, null, null];

function validTrio(elements) {
  return (
    Array.isArray(elements) &&
    elements.length === 3 &&
    new Set(elements).size === 3 &&
    elements.every((e) => Number.isInteger(e) && e >= 0 && e < glyphs.length)
  );
}

const FormationBoard = React.memo(function FormationBoard({ view, act, busy }) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState(emptyPicks);
  const pending = useRef(false);
  const { day, enemies, claimed, full, milestones, result } = view;
  const lanes = [
    t('wendao.beastFormation.front'),
    t('wendao.beastFormation.middle'),
    t('wendao.beastFormation.rear'),
  ];
  const names = glyphs.map((_, i) => t(`wendao.beastFormation.element.${i}`));
  const picks = result?.picks ?? selection;
  const broken =
    result?.broken ??
    enemies.map(
      (enemy, lane) =>
        picks[lane] !== null && cycle[cycle.indexOf(picks[lane]) + 1] === enemy,
    );
  const wins = result?.wins ?? broken.filter(Boolean).length;
  const bonus = result?.bonus_pct ?? bonuses[wins];
  const count = picks.filter((pick) => pick !== null).length;
  const locked = busy || claimed || full || typeof act !== 'function';
  const ready = !locked && validTrio(picks);

  const submit = async () => {
    if (!ready || pending.current) return;
    pending.current = true;
    try {
      await act('beast_formation', {
        expected_day: day,
        picks,
        request_id: `beast-formation:${day}:${picks.join('')}`,
      });
    } finally {
      pending.current = false;
    }
  };

  return (
    <>
      {!claimed && (
        <div className='cv-formation-guide'>
          <span>{t('wendao.beastFormation.rule')}</span>
          <strong>
            {t('wendao.beastFormation.chain')}{' '}
            {cycle.map((e) => names[e]).join(' → ')}
          </strong>
        </div>
      )}
      <div className='cv-formation-lanes'>
        {enemies.map((enemy, lane) => {
          const Enemy = glyphs[enemy];
          const pick = picks[lane];
          const Ally = glyphs[pick];
          const pair = { pick: names[pick], enemy: names[enemy] };
          return (
            <div
              key={lane}
              role='group'
              aria-label={lanes[lane]}
              className={`cv-formation-lane${broken[lane] ? ' is-broken' : ''}`}
            >
              <div className='cv-formation-enemy'>
                <span className='cv-formation-banner' data-element={enemy}>
                  <Enemy size={23} aria-hidden='true' />
                </span>
                <div>
                  <strong>{lanes[lane]}</strong>
                  <span>
                    {t('wendao.beastFormation.enemy', {
                      element: names[enemy],
                    })}
                  </span>
                </div>
              </div>
              {claimed ? (
                <div className='cv-formation-ally' data-element={pick}>
                  <Ally size={22} aria-hidden='true' />
                  {t('wendao.beastFormation.ally', { element: names[pick] })}
                </div>
              ) : (
                <div className='cv-formation-options'>
                  {glyphs.map((Glyph, e) => {
                    const selected = e === pick;
                    const disabled = locked || (!selected && picks.includes(e));
                    return (
                      <button
                        key={e}
                        type='button'
                        data-element={e}
                        aria-label={t('wendao.beastFormation.pick', {
                          lane: lanes[lane],
                          element: names[e],
                        })}
                        aria-pressed={selected}
                        disabled={disabled}
                        onClick={() => {
                          if (disabled || pending.current) return;
                          setSelection((prev) => {
                            if (prev[lane] !== e && prev.includes(e))
                              return prev;
                            const next = prev.slice();
                            next[lane] = prev[lane] === e ? null : e;
                            return next;
                          });
                        }}
                      >
                        <Glyph size={18} aria-hidden='true' />
                        {names[e]}
                      </button>
                    );
                  })}
                </div>
              )}
              <span className='cv-formation-edge'>
                {pick === null ? (
                  t('wendao.beastFormation.waiting')
                ) : broken[lane] ? (
                  <>
                    <Check size={16} aria-hidden='true' />
                    {t('wendao.beastFormation.counter', pair)}
                  </>
                ) : (
                  t('wendao.beastFormation.miss', pair)
                )}
              </span>
            </div>
          );
        })}
      </div>
      <div className='cv-formation-summary'>
        <div role='status' aria-atomic='true'>
          <strong>
            {claimed
              ? t('wendao.beastFormation.report', { wins })
              : t('wendao.beastFormation.preview', { wins })}
            <b>+{bonus}%</b>
            {result?.perfect && <em>{t('wendao.beastFormation.perfect')}</em>}
          </strong>
          {result && (
            <span>
              {t('wendao.beastFormation.reward', {
                stone: result.gain.stone ?? 0,
                herb: result.gain.herb ?? 0,
                ore: result.gain.ore ?? 0,
                essence: result.essence,
              })}
            </span>
          )}
          {result?.capped && <span>{t('wendao.beastFormation.capped')}</span>}
          {full && <span>{t('wendao.beastFormation.full')}</span>}
        </div>
        {!claimed && (
          <div className='cv-formation-actions'>
            <button
              type='button'
              disabled={locked || !count}
              onClick={() => {
                if (!locked && !pending.current) setSelection(emptyPicks);
              }}
            >
              {t('wendao.beastFormation.reset')}
            </button>
            <button type='button' disabled={!ready} onClick={submit}>
              <Swords size={16} aria-hidden='true' />
              {t('wendao.beastFormation.submit', { n: count })}
            </button>
          </div>
        )}
      </div>
      <footer>
        <span>
          {t('wendao.beastFormation.progress', {
            total: view.count,
            perfect: view.perfect,
          })}
        </span>
        <div className='cv-formation-seals'>
          {milestones.map(({ at, lit }) => (
            <span
              key={at}
              role='img'
              className={lit ? 'is-lit' : undefined}
              aria-label={
                lit
                  ? t('wendao.beastFormation.lit', { n: at })
                  : t('wendao.beastFormation.locked', { n: at })
              }
            >
              {lit ? '◆' : '◇'} {at}
            </span>
          ))}
        </div>
      </footer>
    </>
  );
});

const BeastFormationCard = React.memo(function BeastFormationCard({
  view,
  now,
  busy = false,
  act,
}) {
  const { t } = useTranslation();
  const { isActive } = useContext(WendaoPanelContext);
  const { syncTravelHero, heroState } = useWendaoState() ?? {};
  const start = typeof view?.day === 'string' ? Date.parse(view.day) : NaN;
  const validDay =
    Number.isFinite(start) &&
    new Date(start).toISOString().slice(0, 10) === view.day;
  const stale = useWendaoNow((time) => {
    const current = now ?? time;
    return (
      validDay && (current < start / 1000 || current >= start / 1000 + 86400)
    );
  });
  useEffect(() => {
    if (stale && isActive && !busy) syncTravelHero?.({ summary: true });
  }, [stale, isActive, busy, syncTravelHero]);

  if (
    !validDay ||
    !validTrio(view.enemies) ||
    typeof view.claimed !== 'boolean' ||
    !Number.isInteger(view.count) ||
    view.count < 0 ||
    !Number.isInteger(view.perfect) ||
    view.perfect < 0 ||
    !Array.isArray(view.milestones) ||
    view.milestones.length !== 3 ||
    !view.milestones.every(
      (m) => Number.isInteger(m?.at) && typeof m.lit === 'boolean',
    )
  )
    return null;

  const { claimed, result } = view;
  // 结算记录不完整时不开放重排，也不把旧日战报拼进今日阵面。
  if (claimed !== Boolean(result)) return null;
  if (
    result &&
    (result.day !== view.day ||
      !validTrio(result.picks) ||
      !validTrio(result.enemies) ||
      !result.enemies.every((e, i) => e === view.enemies[i]) ||
      !Array.isArray(result.broken) ||
      result.broken.length !== 3 ||
      !result.broken.every((win) => typeof win === 'boolean') ||
      result.wins !== result.broken.filter(Boolean).length ||
      result.perfect !== (result.wins === 3) ||
      result.bonus_pct !== bonuses[result.wins] ||
      !result.gain ||
      typeof result.gain !== 'object' ||
      Array.isArray(result.gain) ||
      ![
        result.gain.stone ?? 0,
        result.gain.herb ?? 0,
        result.gain.ore ?? 0,
        result.essence,
      ].every((n) => Number.isInteger(n) && n >= 0))
  )
    return null;

  const title = t('wendao.beastFormation.title');
  return (
    <section className='cv-formation' aria-label={title}>
      <header>
        <h3>
          <PawPrint size={19} aria-hidden='true' />
          {title}
        </h3>
        {!stale && (
          <span>
            {claimed
              ? t('wendao.beastFormation.done')
              : t('wendao.beastFormation.daily')}
          </span>
        )}
      </header>
      {stale ? (
        <button
          type='button'
          disabled={busy || heroState?.loading || !syncTravelHero}
          onClick={() => syncTravelHero?.({ summary: true })}
        >
          {t('wendao.beastFormation.refresh')}
        </button>
      ) : (
        <FormationBoard key={view.day} view={view} act={act} busy={busy} />
      )}
    </section>
  );
});

export default BeastFormationCard;
