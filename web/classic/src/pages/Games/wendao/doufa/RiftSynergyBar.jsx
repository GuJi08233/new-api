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

import React, { memo, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { content } from './engine';
import { activeModsList, getBlessingText } from './text';

const boonTags = new Map(content.blessings.map(({ id, tag }) => [id, tag]));
const rules = new Map(content.rift_synergies.map((rule) => [rule.tag, rule]));

function effectText(effects, t) {
  const parts = activeModsList(effects, t);
  if (effects.room_heal_pct) {
    parts.push(t('wendao.riftSynergy.heal', { n: effects.room_heal_pct }));
  }
  return parts.join(' · ');
}

// 件数和生效档位来自服务端，未解锁效果从两端共用的图鉴预览。
export const RiftSynergyBar = memo(function RiftSynergyBar({ synergies }) {
  const { t } = useTranslation();
  const barId = useId();
  const [open, setOpen] = useState(null);
  const visible = synergies?.filter((s) => s.count > 0 && rules.has(s.tag));
  if (!visible?.length) return null;

  return (
    <div
      className='df-synergies'
      role='group'
      aria-label={t('wendao.riftSynergy.title')}
    >
      {visible.map(({ tag, count, tier, active_effects }) => {
        const rule = rules.get(tag);
        const name = t(`wendao.riftSynergy.${tag}`);
        const progress = `${Math.min(count, 3)}/${tier === 0 ? 2 : 3}`;
        return (
          <div key={tag} className='df-synergy' data-school={tag}>
            <button
              type='button'
              className='df-school-chip'
              data-tier={tier}
              aria-expanded={open === tag}
              aria-controls={`${barId}-${tag}`}
              onClick={() => setOpen(open === tag ? null : tag)}
              onBlur={() => setOpen(null)}
              onKeyDown={(event) => {
                if (event.key === ' ') event.stopPropagation();
                if (event.key === 'Escape' && open === tag) {
                  event.stopPropagation();
                  setOpen(null);
                }
              }}
            >
              {`${name} ${progress}`}
            </button>
            <div id={`${barId}-${tag}`} className='df-synergy-tip'>
              <strong>{name}</strong>
              {[rule.two, rule.three].map((preview, i) => (
                <div key={i} className={tier === i + 1 ? 'is-current' : ''}>
                  {i === 0
                    ? t('wendao.riftSynergy.two')
                    : t('wendao.riftSynergy.three')}
                  {' · '}
                  {effectText(
                    tier === i + 1 && active_effects ? active_effects : preview,
                    t,
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
});

export const RiftBlessingBadge = memo(function RiftBlessingBadge({
  boon,
  synergies,
}) {
  const { t } = useTranslation();
  const tag = boonTags.get(boon);
  const school = synergies?.find((s) => s.tag === tag);
  if (!school || !rules.has(tag)) return null;

  return (
    <span className='df-boon-school' data-school={tag}>
      <span className='df-school-chip'>{t(`wendao.riftSynergy.${tag}`)}</span>
      {school.next_need === 1 && (
        <strong>
          {school.tier === 0
            ? t('wendao.riftSynergy.unlock')
            : t('wendao.riftSynergy.resonate')}
        </strong>
      )}
    </span>
  );
});

const CopyReport = memo(function CopyReport({ text }) {
  const { t } = useTranslation();
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (status !== 'copied') return;
    const timer = setTimeout(() => setStatus(''), 2200);
    return () => clearTimeout(timer);
  }, [status]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('manual');
    }
  };

  return (
    <div className='df-report-copy'>
      <button type='button' onClick={copy}>
        {t('wendao.riftSynergy.copy')}
      </button>
      <span role='status'>{status && t(`wendao.riftSynergy.${status}`)}</span>
      {status === 'manual' && (
        <textarea
          readOnly
          autoFocus
          aria-label={t('wendao.riftSynergy.report')}
          rows={5}
          value={text}
          onFocus={(event) => event.target.select()}
        />
      )}
    </div>
  );
});

export const RiftBuildReport = memo(function RiftBuildReport({ finished }) {
  const { t } = useTranslation();
  const { run, result, synergies, floors } = finished;
  const detail = result.detail || {};
  const tribulation =
    detail.tribulation ?? finished.tribulation ?? run.tribulation ?? 0;
  const crystals = detail.crystals ?? finished.crystals ?? 0;
  const title = t('wendao.riftSynergy.report');
  const outcome = detail.abandoned
    ? t('wendao.riftSynergy.abandoned')
    : floors > 0
      ? t('wendao.riftSynergy.cleared')
      : t('wendao.riftSynergy.stopped');
  const summary = [
    outcome,
    t('wendao.riftSynergy.floors', { n: floors }),
    t('wendao.riftSynergy.tribulation', { n: tribulation }),
    t('道韵 +{{n}}', { n: crystals }),
  ].join(' · ');
  const blessings = getBlessingText(t);
  const boons = run.blessings || [];
  const activeLabel = t('wendao.riftSynergy.active');
  const boonLabel = t('wendao.riftSynergy.boons');
  const schools = (synergies || [])
    .filter((s) => s.tier > 0 && rules.has(s.tag))
    .map(({ tag, tier }) => ({
      tag,
      label: [
        t(`wendao.riftSynergy.${tag}`),
        tier === 1
          ? t('wendao.riftSynergy.two')
          : t('wendao.riftSynergy.three'),
      ].join(' '),
    }));
  const text = [
    title,
    summary,
    `${activeLabel} · ${schools.map((s) => s.label).join(' / ') || '—'}`,
    `${boonLabel} · ${boons.map((id) => blessings[id]?.name || id).join(' / ') || '—'}`,
  ].join('\n');

  return (
    <section className='df-build-report' aria-label={title}>
      <strong>{title}</strong>
      <div className='df-report-summary na-tabular-nums'>{summary}</div>
      <div className='df-tags'>
        <span className='df-tag-label'>{activeLabel}</span>
        {schools.length === 0 && '—'}
        {schools.map(({ tag, label }) => (
          <span key={tag} className='df-school-chip' data-school={tag}>
            {label}
          </span>
        ))}
      </div>
      <div className='df-tags'>
        <span className='df-tag-label'>{boonLabel}</span>
        {boons.length === 0 && '—'}
        {boons.map((id) => (
          <span key={id} className='df-tag' title={blessings[id]?.desc}>
            {blessings[id]?.name || id}
          </span>
        ))}
      </div>
      <CopyReport text={text} />
    </section>
  );
});
