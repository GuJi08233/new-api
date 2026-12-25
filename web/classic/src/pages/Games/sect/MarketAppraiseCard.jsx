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
import {
  Award,
  ChevronDown,
  Hammer,
  Lock,
  Scale,
  ScanLine,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import './market_appraise.css';

const METHODS = { weigh: Scale, sense: ScanLine, tap: Hammer };
const CLUES = {
  weigh: ['heavier', 'lighter'],
  sense: ['brighter', 'dimmer'],
  tap: ['clear', 'dull'],
};
const SLOTS = [0, 1, 2];
const SEALS = [1, 3, 7, 21];

function validDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const timestamp = Date.parse(`${day}T00:00:00Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === day
  );
}

// 只按公开的手法和位置指出比较对象，听音不涉及另一枚原石。
function comparisonSlot(slot, method) {
  if (method === 'tap') return null;
  return (slot + (method === 'weigh' ? 1 : 2)) % 3;
}

function validBoard(view) {
  if (
    !view?.day ||
    view.clock_stale ||
    !Array.isArray(view.probes) ||
    !Array.isArray(view.milestones) ||
    view.milestones.length !== SEALS.length ||
    !view.milestones.every(
      (m, i) => m?.at === SEALS[i] && typeof m.lit === 'boolean',
    ) ||
    view.probes.length > 2 ||
    !validDay(view.day) ||
    !Number.isFinite(view.count) ||
    view.count < 0
  )
    return false;
  const [first, second] = view.probes;
  if (
    second &&
    (first?.slot === second.slot || first?.method === second.method)
  )
    return false;
  if (
    !view.probes.every(
      (p) => SLOTS.includes(p?.slot) && CLUES[p.method]?.includes?.(p.clue),
    )
  )
    return false;
  if (!view.done) return view.done === false;
  return (
    view.done === true &&
    SLOTS.includes(view.opened) &&
    view.reward?.gain &&
    Array.isArray(view.grades) &&
    view.grades.length === 3 &&
    ['common', 'fine', 'supreme'].every((grade) => view.grades.includes(grade))
  );
}

// 石皮的轮廓只随槽位变化。结案后才露出切面和晶簇。
function RoughStone({ slot, revealed }) {
  return (
    <svg className='sc-appraise-rock' viewBox='0 0 108 82' aria-hidden='true'>
      <ellipse cx='54' cy='69' rx='42' ry='7' fill='#121d20' opacity='.22' />
      <path fill='#603b2c' d='M16 60h76l-4 9H20zM25 69h9v5h-9zm49 0h9v5h-9z' />
      <ellipse
        cx='54'
        cy='60'
        rx='38'
        ry='5'
        fill='#a26a38'
        stroke='#e5c47a'
        strokeWidth='2'
      />
      <g
        transform={
          [
            'rotate(-6 54 56)',
            'translate(99 -8) scale(-.83 1.12)',
            'translate(-4 9) scale(1.1 .86) rotate(6 54 56)',
          ][slot]
        }
      >
        <path fill='#38454a' d='M19 47l6-21 23-15 25 4 15 20-3 20-20 8-33-2z' />
        <path fill='#82918b' d='M25 26l23-15 25 4-17 13-18 5z' />
        <path
          fill='#596c6b'
          d='M25 26l13 7-6 28-13-14zm31 2 17-13 15 20-20 3z'
        />
        <path fill='#26373a' d='M38 33l18-5 12 10-3 25-33-2z' />
        <path
          fill='none'
          stroke='#c6b48b'
          strokeWidth='1.4'
          d='M30 53l8-8 10-2 4-9 9-1 11-15m-24 25 7 6-3 11M38 33l6-9 6-1'
        />
        {revealed && (
          <g className='sc-appraise-crystal' fill='currentColor'>
            <path
              stroke='#fff2bf'
              strokeWidth='2'
              d='M25 46l9-17 18-11 21 5 10 17-7 14-26 5-17-4z'
            />
            <path
              fill='white'
              opacity='.52'
              d='M34 29l18-11 21 5-14 14zM25 46l19-7-11 16z'
            />
            <path
              fill='#132526'
              opacity='.35'
              d='M50 59l9-22 24 3-7 14zM34 29l25 8-15 2z'
            />
            <path
              fill='#fffce2'
              d='M65 8l2 13 11 3-11 2-2 12-3-12-10-2 10-3z'
            />
          </g>
        )}
      </g>
    </svg>
  );
}

function AppraisalTable({ view, busy, onAction }) {
  const { t } = useTranslation();
  const { probes, done, full, reward } = view;
  const [picked, setPicked] = useState(0);
  const [tool, setTool] = useState('weigh');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const selected = done ? view.opened : picked;
  const available = Object.keys(METHODS).filter(
    (key) => !probes.some((p) => p.method === key),
  );
  const method = available.includes(tool) ? tool : available[0];
  const inspected = probes.some((p) => p.slot === selected);
  const locked = Boolean(busy || sending || done || full);
  const canProbe = !locked && !inspected && probes.length < 2;
  const compared = comparisonSlot(selected, method);
  const first = probes[0];
  const samePair =
    first &&
    compared === first.slot &&
    comparisonSlot(first.slot, first.method) === selected;
  const submit = async (action) => {
    if (
      locked ||
      pending.current ||
      (action === 'probe' ? !canProbe : !confirming)
    )
      return;
    pending.current = true;
    setSending(true);
    try {
      await onAction({
        action,
        slot: selected,
        ...(action === 'probe' && { method }),
        expected_day: view.day,
      });
    } finally {
      pending.current = false;
      if (mounted.current) {
        setSending(false);
        setConfirming(false);
      }
    }
  };

  return (
    <div className='sc-appraise-table' aria-busy={busy || sending}>
      {!done && <p>{t('wendao.marketAppraise.rule')}</p>}
      <div
        className='sc-appraise-grid'
        role='group'
        aria-label={t('wendao.marketAppraise.stones')}
      >
        {SLOTS.map((slot) => {
          const probe = probes.find((p) => p.slot === slot);
          const grade = done ? view.grades[slot] : undefined;
          const other = probe && comparisonSlot(slot, probe.method);
          return (
            <button
              key={slot}
              type='button'
              data-slot={slot}
              data-grade={grade}
              disabled={locked || confirming}
              aria-pressed={selected === slot}
              onClick={() => setPicked(slot)}
            >
              <b>{t('wendao.marketAppraise.stone', { n: slot + 1 })}</b>
              <RoughStone slot={slot} revealed={done} />
              {done && (
                <strong>{t(`wendao.marketAppraise.grade.${grade}`)}</strong>
              )}
              {probe ? (
                <span className='sc-appraise-clue'>
                  {t(`wendao.marketAppraise.clue.${probe.clue}`, {
                    n: other === null ? undefined : other + 1,
                  })}
                </span>
              ) : (
                !done && <span>{t('wendao.marketAppraise.unknown')}</span>
              )}
              {done && slot === selected && (
                <em>{t('wendao.marketAppraise.chosen')}</em>
              )}
            </button>
          );
        })}
      </div>
      {done ? (
        <div className='sc-appraise-result' role='status'>
          <strong>
            {t('wendao.marketAppraise.result', {
              n: selected + 1,
              grade: t(`wendao.marketAppraise.grade.${view.grades[selected]}`),
            })}
          </strong>
          <span>
            {t('wendao.marketAppraise.gain', {
              stone: reward.gain.stone || 0,
              herb: reward.gain.herb || 0,
              ore: reward.gain.ore || 0,
            })}
          </span>
          {reward.capped && <span>{t('wendao.marketAppraise.capped')}</span>}
        </div>
      ) : full ? (
        <p role='status'>{t('wendao.marketAppraise.full')}</p>
      ) : confirming ? (
        <>
          <p role='alert'>
            {t('wendao.marketAppraise.question', { n: selected + 1 })}
          </p>
          <div className='sc-appraise-actions'>
            <button
              type='button'
              disabled={locked}
              onClick={() => setConfirming(false)}
            >
              {t('wendao.marketAppraise.cancel')}
            </button>
            <button
              type='button'
              className='sc-appraise-cut'
              disabled={locked}
              onClick={() => submit('open')}
            >
              {sending
                ? t('wendao.marketAppraise.wait')
                : t('wendao.marketAppraise.confirm')}
            </button>
          </div>
        </>
      ) : (
        <>
          {probes.length < 2 && (
            <div
              className='sc-appraise-grid'
              role='group'
              aria-label={t('wendao.marketAppraise.tools')}
            >
              {Object.entries(METHODS).map(([key, Icon]) => (
                <button
                  type='button'
                  key={key}
                  data-method={key}
                  disabled={locked || !available.includes(key)}
                  aria-pressed={key === method}
                  onClick={() => setTool(key)}
                >
                  <Icon size={18} aria-hidden='true' />
                  {t(`wendao.marketAppraise.method.${key}`)}
                </button>
              ))}
            </div>
          )}
          <p role='status'>
            {probes.length === 2
              ? t('wendao.marketAppraise.ready')
              : inspected
                ? t('wendao.marketAppraise.inspected')
                : t(`wendao.marketAppraise.hint.${method}`, {
                    n: compared === null ? undefined : compared + 1,
                  })}
            {probes.length === 1 && samePair && (
              <strong className='sc-appraise-repeat'>
                {t('wendao.marketAppraise.repeat')}
              </strong>
            )}
          </p>
          <div className='sc-appraise-actions'>
            {probes.length < 2 && (
              <button
                type='button'
                disabled={!canProbe}
                onClick={() => submit('probe')}
              >
                {sending
                  ? t('wendao.marketAppraise.wait')
                  : t('wendao.marketAppraise.probe', { n: selected + 1 })}
              </button>
            )}
            <button
              type='button'
              className='sc-appraise-cut'
              disabled={locked}
              onClick={() => setConfirming(true)}
            >
              {t('wendao.marketAppraise.open', { n: selected + 1 })}
            </button>
          </div>
        </>
      )}
      <div className='sc-appraise-ledger'>
        <b>{t('wendao.marketAppraise.seals', { n: view.count })}</b>
        <ul>
          {view.milestones.map(({ at, lit }) => {
            const Icon = lit ? Award : Lock;
            return (
              <li key={at} data-lit={lit}>
                <Icon size={16} aria-hidden='true' />
                <span>{t(`wendao.marketAppraise.seal.${at}`)}</span>
                <small>
                  {lit
                    ? t('wendao.marketAppraise.earned')
                    : t('wendao.marketAppraise.unlock', { n: at })}
                </small>
              </li>
            );
          })}
        </ul>
      </div>
      <small>{t('wendao.marketAppraise.reset')}</small>
    </div>
  );
}

const MarketAppraiseCard = React.memo(function MarketAppraiseCard({
  view,
  busy = false,
  onAction,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  if (!validBoard(view)) return null;
  return (
    <section
      className='sc-appraise'
      aria-label={t('wendao.marketAppraise.title')}
    >
      <button
        className='sc-appraise-toggle'
        type='button'
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <RoughStone slot={0} revealed={false} />
        <span>
          <strong>{t('wendao.marketAppraise.title')}</strong>
          <small>
            {view.done
              ? t('wendao.marketAppraise.complete')
              : t('wendao.marketAppraise.free')}
          </small>
        </span>
        {!view.done && (
          <b>
            {t('wendao.marketAppraise.left', { n: 2 - view.probes.length })}
          </b>
        )}
        <ChevronDown size={18} aria-hidden='true' />
      </button>
      {expanded && (
        <AppraisalTable
          key={view.day}
          view={view}
          busy={busy}
          onAction={onAction}
        />
      )}
    </section>
  );
});

export default MarketAppraiseCard;
