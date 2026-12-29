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

import React, { useContext, useMemo } from 'react';
import {
  BookOpen,
  ChevronRight,
  CircleHelp,
  Compass,
  Flame,
  Leaf,
  PawPrint,
  ScrollText,
  Shield,
  Sparkles,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PhoneOverlay } from './Sheet';
import { WendaoContext, useWendaoNow } from './context';
import CodexHubAdvisorPanel from './CodexHubAdvisorPanel';
import { codexHubField, readCodexHub } from './codex_hub_advisor';
import './codex_hub.css';

const DIMENSION_META = {
  travel_atlas: { icon: Compass, tone: 'jade' },
  gazette: { icon: ScrollText, tone: 'vermilion' },
  affix_codex: { icon: Sparkles, tone: 'gold' },
  beast_bonds: { icon: PawPrint, tone: 'violet' },
  meridian: { icon: Flame, tone: 'cinnabar' },
  dao_titles: { icon: Shield, tone: 'ink' },
  garden_almanac: { icon: Leaf, tone: 'moss' },
  manuals: { icon: BookOpen, tone: 'blue' },
};

const EMPTY_HUB = {
  dimensions: [],
  collected: 0,
  total: 0,
  percent: 0,
  rank: 0,
  next_hints: [],
};

const clampPercent = (value) =>
  Number.isFinite(Number(value))
    ? Math.max(0, Math.min(100, Number(value)))
    : 0;

const ProgressRing = ({ percent, t }) => {
  const radius = 51;
  const circumference = 2 * Math.PI * radius;
  const safePercent = clampPercent(percent);
  const offset = circumference * (1 - safePercent / 100);
  return (
    <div className='wd-codex-hub-ring-wrap'>
      <svg
        className='wd-codex-hub-ring'
        viewBox='0 0 120 120'
        role='img'
        aria-label={t('wendao.codexHub.percent', { percent: safePercent })}
      >
        <circle
          className='wd-codex-hub-ring-track'
          cx='60'
          cy='60'
          r={radius}
        />
        <circle
          className='wd-codex-hub-ring-value'
          cx='60'
          cy='60'
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className='wd-codex-hub-ring-label'>
        <strong>{safePercent}%</strong>
        <small>{t('wendao.codexHub.complete')}</small>
      </span>
    </div>
  );
};

const CodexHubModal = ({ open, ...props }) =>
  open ? <CodexHubContent {...props} /> : null;

const CodexHubContent = ({ onClose, hub: providedHub }) => {
  const { t } = useTranslation();
  const shell = useContext(WendaoContext);
  // Never combine a standalone hub with another hero's claim status.
  const heroState = useMemo(
    () => (providedHub ? null : codexHubField(shell, 'heroState')),
    [providedHub, shell],
  );
  const hero = useMemo(() => codexHubField(heroState, 'hero'), [heroState]);
  const { source, achieves, deferredHero } = useMemo(() => {
    if (!hero) return { source: providedHub };
    const source = codexHubField(hero, 'codex_hub');
    // Keep plain snapshots referentially stable across unrelated hero updates.
    // An accessor must wait until the advisor actually opens.
    try {
      const field = Object.getOwnPropertyDescriptor(hero, 'achieves');
      if (!field) return { source };
      return Object.hasOwn(field, 'value')
        ? { source, achieves: field.value }
        : { source, deferredHero: hero };
    } catch {
      return { source };
    }
  }, [providedHub, hero]);
  const hub = useMemo(() => readCodexHub(source, true) ?? EMPTY_HUB, [source]);
  const { dimensions, next_hints: hints } = hub;
  const rank = Math.min(4, hub.rank ?? 0);
  const day = useWendaoNow((seconds) =>
    Number.isSafeInteger(seconds) && seconds >= 0
      ? Math.floor(seconds / 86400)
      : null,
  );
  const labelFor = useMemo(
    () => (key) => t(`wendao.codexHub.dimension.${key}`),
    [t],
  );

  const openTarget = (row) => {
    const target = codexHubField(row, 'target');
    const part = codexHubField(target, 'part');
    if (typeof part !== 'string' || !part) return;
    // The router may read a field more than once. Pass only plain values.
    const next = { __proto__: null, part };
    for (const key of ['tab', 'view']) {
      const value = codexHubField(target, key);
      if (value === undefined) continue;
      if (typeof value !== 'string') return;
      next[key] = value;
    }
    onClose?.();
    shell?.go?.(next);
  };

  return (
    <PhoneOverlay
      open
      onBack={onClose}
      ariaLabel={t('wendao.codexHub.heading')}
      zIndex={183}
      className='wd-codex-hub-overlay'
      testId='codex-hub-modal'
    >
      <div
        className='wd-codex-hub-layer'
        onClick={(event) => event.target === event.currentTarget && onClose?.()}
      >
        <section
          className='wd-codex-hub-modal'
          aria-labelledby='codex-hub-title'
        >
          <header className='wd-codex-hub-header'>
            <div className='wd-codex-hub-kicker'>
              <CircleHelp size={13} aria-hidden />
              <span>{t('wendao.codexHub.kicker')}</span>
            </div>
            <h2 id='codex-hub-title'>{t('wendao.codexHub.heading')}</h2>
            <button
              type='button'
              className='wd-codex-hub-close'
              aria-label={t('关闭')}
              onClick={onClose}
            >
              <X size={19} aria-hidden />
            </button>
          </header>

          <div className='wd-codex-hub-summary'>
            <ProgressRing percent={hub.percent} t={t} />
            <div className='wd-codex-hub-summary-copy'>
              <span className='wd-codex-hub-summary-label'>
                {t('wendao.codexHub.summary')}
              </span>
              <strong className='na-tabular-nums'>
                {Number(hub.collected) || 0} / {Number(hub.total) || 0}
              </strong>
              <span className='wd-codex-hub-rank'>
                <span>{t('wendao.codexHub.rankLabel')}</span>
                <b>{t(`wendao.codexHub.rank.${rank}`)}</b>
              </span>
            </div>
            <div className={`wd-codex-hub-seal is-rank-${rank}`} aria-hidden>
              <span>{rank + 1}</span>
              <small>{t('wendao.codexHub.seal')}</small>
            </div>
          </div>

          <CodexHubAdvisorPanel
            hub={hub}
            achieves={achieves}
            deferredHero={deferredHero}
            day={day}
          />

          <section
            className='wd-codex-hub-dimensions'
            aria-label={t('wendao.codexHub.dimensions')}
          >
            {dimensions.map((dimension) => {
              const meta = DIMENSION_META[dimension.key] || {
                icon: BookOpen,
                tone: 'ink',
              };
              const Icon = meta.icon;
              const percent = clampPercent(dimension.percent);
              return (
                <button
                  type='button'
                  key={dimension.key}
                  className={`wd-codex-hub-card is-${meta.tone}`}
                  data-testid={`codex-hub-dimension-${dimension.key}`}
                  onClick={() => openTarget(dimension.navigation)}
                >
                  <span className='wd-codex-hub-card-icon' aria-hidden>
                    <Icon size={16} />
                  </span>
                  <span className='wd-codex-hub-card-main'>
                    <strong>{labelFor(dimension.key)}</strong>
                    <span className='wd-codex-hub-card-count na-tabular-nums'>
                      {dimension.collected || 0} / {dimension.total || 0}
                    </span>
                    <span className='wd-codex-hub-card-track' aria-hidden>
                      <span style={{ width: `${percent}%` }} />
                    </span>
                  </span>
                  <span className='wd-codex-hub-card-percent na-tabular-nums'>
                    {percent}%
                  </span>
                  <ChevronRight size={15} aria-hidden />
                </button>
              );
            })}
            {dimensions.length === 0 && (
              <p className='wd-codex-hub-empty'>{t('wendao.codexHub.empty')}</p>
            )}
          </section>

          <section
            className='wd-codex-hub-hints'
            aria-label={t('wendao.codexHub.hints')}
          >
            <div className='wd-codex-hub-section-head'>
              <Sparkles size={14} aria-hidden />
              <strong>{t('wendao.codexHub.hints')}</strong>
              <span>{t('wendao.codexHub.hintsCaption')}</span>
            </div>
            {hints.length > 0 ? (
              <div className='wd-codex-hub-hint-list'>
                {hints.map((hint) => (
                  <button
                    type='button'
                    key={hint.key}
                    className='wd-codex-hub-hint'
                    data-testid={`codex-hub-hint-${hint.key}`}
                    onClick={() => openTarget(hint.navigation)}
                  >
                    <span>
                      {labelFor(hint.key)} ·{' '}
                      <b className='na-tabular-nums'>
                        {hint.collected || 0}/{hint.total || 0}
                      </b>
                    </span>
                    <ChevronRight size={15} aria-hidden />
                  </button>
                ))}
              </div>
            ) : hub.complete ? (
              <p className='wd-codex-hub-hint-complete'>
                {t('wendao.codexHub.allComplete')}
              </p>
            ) : null}
          </section>
        </section>
      </div>
    </PhoneOverlay>
  );
};

export { CodexHubModal, DIMENSION_META };
export default CodexHubModal;
