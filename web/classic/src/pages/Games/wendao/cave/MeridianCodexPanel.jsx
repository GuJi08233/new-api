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

import React, { useCallback, useId, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRealmNames } from '../../sect/text';
import { activeModsList } from '../doufa/text';
import { deriveMeridianCodex, MERIDIAN_IDS } from './meridian_codex';
import { readMeridianCodexSnapshot } from './meridian_codex_advisor';
import { meridianCodexText } from './text';
import './meridian_codex.css';
import MeridianCodexAdvisorPanel, {
  MeridianCodexContext,
} from './MeridianCodexAdvisorPanel';

const materialLabel = (t, key) =>
  key === 'stone'
    ? t('wendao.meridianCodex.stone')
    : t('wendao.meridianCodex.essence');

const amountText = (n) => (Number.isFinite(n) ? String(n) : '0');

function costText(t, cost) {
  if (!cost) return t('wendao.meridianCodex.unavailable');
  return [
    `${materialLabel(t, 'stone')} ×${amountText(cost.stone)}`,
    `${materialLabel(t, 'essence')} ×${amountText(cost.essence)}`,
  ].join(' · ');
}

function gainText(t, gain) {
  const parts = [];
  if (gain?.mods?.vigor) parts.push(t('生命 +{{n}}', { n: gain.mods.vigor }));
  parts.push(...activeModsList(gain?.mods, t));
  if (gain?.cultivate_pct)
    parts.push(
      t('wendao.meridianCodex.cultivateGain', {
        n: gain.cultivate_pct,
      }),
    );
  if (gain?.beast_pct)
    parts.push(t('wendao.meridianCodex.beastGain', { n: gain.beast_pct }));
  if (gain?.forge_luck_pct)
    parts.push(t('wendao.meridianCodex.forgeGain', { n: gain.forge_luck_pct }));
  return parts.length ? parts.join(' · ') : t('wendao.meridianCodex.noGain');
}

function resonanceBonusText(t, bonus) {
  const parts = [];
  if (bonus?.cultivate_pct)
    parts.push(
      t('wendao.meridianResonance.cultivateBonus', {
        n: bonus.cultivate_pct,
      }),
    );
  if (bonus?.travel_pct)
    parts.push(
      t('wendao.meridianResonance.travelBonus', { n: bonus.travel_pct }),
    );
  if (bonus?.feed_exp_pct)
    parts.push(
      t('wendao.meridianResonance.feedBonus', { n: bonus.feed_exp_pct }),
    );
  if (bonus?.basin_pct)
    parts.push(
      t('wendao.meridianResonance.basinBonus', { n: bonus.basin_pct }),
    );
  return parts.join(' · ');
}

function Materials({ t, budget }) {
  return (
    <div className='wd-mc-materials'>
      {(budget?.items || []).map((item) => (
        <span
          key={item.key}
          className={item.missing > 0 ? 'wd-mc-short' : 'wd-mc-good'}
        >
          {materialLabel(t, item.key)} {item.have} / {item.need}
          {item.missing > 0 &&
            ` · ${t('wendao.meridianCodex.missing', { n: item.missing })}`}
        </span>
      ))}
    </div>
  );
}

function MeridianName({ t, id }) {
  return <>{t(`wendao.meridianResonance.node.${id}`, { defaultValue: id })}</>;
}

function RecommendationList({ t, codex }) {
  const groups = codex?.recommendationGroups || {};
  const labels = [
    ['immediate', 'wendao.meridianCodex.immediate'],
    ['value', 'wendao.meridianCodex.value'],
    ['resonance', 'wendao.meridianCodex.resonance'],
  ];
  const entries = labels.flatMap(([key, label]) => {
    const item = groups[key]?.[0];
    return item ? [{ ...item, label, key }] : [];
  });
  if (!entries.length) {
    return (
      <p className='wd-mc-muted' data-testid='meridian-codex-no-recommendation'>
        {t('wendao.meridianCodex.noRecommendation')}
      </p>
    );
  }
  return (
    <div
      className='wd-mc-recommendations'
      data-testid='meridian-codex-recommendations'
    >
      {entries.map((item) => (
        <div className='wd-mc-recommendation' key={item.key}>
          <strong>{t(item.label)}</strong>
          <span>
            <MeridianName t={t} id={item.id} /> ·{' '}
            {t('wendao.meridianCodex.nextLevel', { n: item.next_level })}
          </span>
          {item.ready ? (
            <b className='wd-mc-good'>{t('wendao.meridianCodex.ready')}</b>
          ) : (
            <b className='wd-mc-short'>{t('wendao.meridianCodex.notReady')}</b>
          )}
        </div>
      ))}
    </div>
  );
}

function ResonancePlan({ t, plan, allMaxed }) {
  if (!plan) {
    return (
      <p className='wd-mc-muted'>
        {allMaxed
          ? t('wendao.meridianCodex.noNextResonance')
          : t('wendao.meridianCodex.unavailable')}
      </p>
    );
  }
  const current = resonanceBonusText(t, plan.bonus);
  const next = resonanceBonusText(t, plan.nextBonus);
  return (
    <div
      className='wd-mc-resonance-plan'
      data-testid='meridian-codex-resonance'
    >
      <div className='wd-mc-row'>
        <strong>{t('wendao.meridianCodex.resonancePlan')}</strong>
        <span className='wd-mc-number'>
          {t('wendao.meridianCodex.levelsAway', {
            n: plan.remaining_levels,
          })}
        </span>
      </div>
      <p className='wd-mc-muted'>
        {t('wendao.meridianCodex.resonanceTarget', {
          id: t(`wendao.meridianResonance.set.${plan.id}`, {
            defaultValue: plan.id,
          }),
          n: plan.next_target,
        })}
      </p>
      <p className='wd-mc-muted'>{t('wendao.meridianCodex.resonanceHint')}</p>
      {next && (
        <p className='wd-mc-good'>
          {current && <>{current} → </>}
          {next}
        </p>
      )}
      <p>
        {t('wendao.meridianCodex.planCost')} · {costText(t, plan.total_cost)}
      </p>
      <Materials t={t} budget={plan.materials} />
      {plan.locked ? (
        <b className='wd-mc-short'>
          {t('wendao.meridianCodex.resonanceLocked')}
        </b>
      ) : plan.materials.ready ? (
        <b className='wd-mc-good'>{t('wendao.meridianCodex.resonanceReady')}</b>
      ) : (
        <b className='wd-mc-short'>
          {t('wendao.meridianCodex.resonanceShort')}
        </b>
      )}
      <div className='wd-mc-plan-steps'>
        {plan.steps.map((step) => (
          <span key={`${step.id}-${step.level}`}>
            <MeridianName t={t} id={step.id} /> {step.from} → {step.level} ·{' '}
            {costText(t, step.cost)}
          </span>
        ))}
      </div>
    </div>
  );
}

function ChainBudget({ t, channel }) {
  const { chain } = channel;
  const unpaid = channel.steps[chain.levels];
  return (
    <div className='wd-mc-chain'>
      <span>{t('wendao.meridianCodex.chain', { n: chain.levels })}</span>
      {chain.ready && (
        <>
          <span>
            {t('wendao.meridianCodex.chainCost')} · {costText(t, chain.cost)}
          </span>
          <span>
            {t('wendao.meridianCodex.remaining')} ·{' '}
            {costText(t, chain.remaining)}
          </span>
        </>
      )}
      {chain.ready && unpaid && (
        <span className='wd-mc-short'>
          {t('wendao.meridianCodex.nextStep', { n: unpaid.level })} ·{' '}
          {unpaid.valid
            ? chain.missing
                .map(
                  ({ key, missing }) =>
                    materialLabel(t, key) +
                    ' ' +
                    t('wendao.meridianCodex.missing', { n: missing }),
                )
                .join(' · ')
            : t('wendao.meridianCodex.unavailable')}
        </span>
      )}
    </div>
  );
}

function ChannelCard({ t, channel, realms }) {
  const next = channel.next;
  return (
    <article
      className={`wd-mc-card${channel.locked ? ' is-locked' : ''}${channel.maxed ? ' is-maxed' : ''}`}
      data-testid={`meridian-codex-channel-${channel.id}`}
    >
      <div className='wd-mc-row'>
        <strong>
          <MeridianName t={t} id={channel.id} />
        </strong>
        <span className='wd-mc-number'>
          {channel.level}/{channel.max}
        </span>
      </div>
      {channel.locked ? (
        <p className='wd-mc-short'>
          {t('wendao.meridianCodex.requiredRealm', {
            n: realms[channel.minRealm] ?? channel.minRealm,
          })}
        </p>
      ) : channel.maxed ? (
        <p className='wd-mc-muted'>{t('wendao.meridianCodex.maxed')}</p>
      ) : next?.valid ? (
        <>
          <p>
            {t('wendao.meridianCodex.nextStep', { n: next.level })} ·{' '}
            {gainText(t, next.gain)}
            {next.gain.score > 0 && (
              <> · {t('wendao.meridianCodex.score', { n: next.gain.score })}</>
            )}
          </p>
          <p className='wd-mc-muted'>
            {t('wendao.meridianCodex.cost')} · {costText(t, next.cost)}
          </p>
          <Materials t={t} budget={next.materials} />
          <p className={next.ready ? 'wd-mc-good' : 'wd-mc-short'}>
            {!next.materials.ready
              ? t('wendao.meridianCodex.shortage')
              : next.ready
                ? t('wendao.meridianCodex.ready')
                : t('wendao.caveAdvisor.afterBattle')}
          </p>
          <ChainBudget t={t} channel={channel} />
        </>
      ) : (
        <p className='wd-mc-short'>{t('wendao.meridianCodex.unavailable')}</p>
      )}
    </article>
  );
}

// The panel receives decomposed primitive props from MeridianPanel. It never
// subscribes to Wendao's clock. While collapsed, no codex calculation runs.
const MeridianCodexPanel = React.memo(function MeridianCodexPanel(view) {
  const t = meridianCodexText(useTranslation().t);
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const codexToggle = useRef(null);
  const advisorToggle = useRef(null);
  // A partial rules refresh can remove the focused disclosure button.
  const trackAdvisorToggle = useCallback((button) => {
    const previous = advisorToggle.current;
    if (
      !button &&
      previous &&
      previous.ownerDocument?.activeElement === previous
    )
      codexToggle.current?.focus();
    advisorToggle.current = button;
  }, []);
  const advisor = useMemo(() => {
    let snapshot;
    return {
      toggleRef: trackAdvisorToggle,
      getSnapshot() {
        if (snapshot === undefined)
          snapshot = readMeridianCodexSnapshot(view, { effects: true });
        return snapshot;
      },
    };
  }, [view, trackAdvisorToggle]);
  const snapshot = expanded ? advisor.getSnapshot() : null;
  const codex = useMemo(
    () => snapshot && deriveMeridianCodex(snapshot),
    [snapshot],
  );
  const realms = expanded ? getRealmNames(t) : null;
  return (
    <section
      className='wd-mc-panel'
      data-testid='meridian-codex-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        ref={codexToggle}
        type='button'
        className='wd-mc-toggle'
        data-testid='meridian-codex-toggle'
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={() => setExpanded((open) => !open)}
      >
        <BookOpen size={17} aria-hidden />
        <strong id={`${id}-title`}>{t('wendao.meridianCodex.title')}</strong>
        {expanded ? (
          <ChevronUp size={16} aria-hidden />
        ) : (
          <ChevronDown size={16} aria-hidden />
        )}
      </button>
      {expanded && (
        <div id={id} className='wd-mc-body'>
          {!codex || codex.empty ? (
            <p className='wd-mc-muted'>{t('wendao.meridianCodex.noSpecs')}</p>
          ) : (
            <>
              <p className='wd-mc-note'>{t('wendao.meridianCodex.subtitle')}</p>
              <div className='wd-mc-stock' data-testid='meridian-codex-stock'>
                <span>
                  {t('wendao.meridianCodex.stock')} ·{' '}
                  {materialLabel(t, 'stone')} {codex.stock.stone} ·{' '}
                  {materialLabel(t, 'essence')} {codex.stock.essence}
                </span>
                <span className='wd-mc-number'>
                  {t('wendao.meridianCodex.totalProgress', {
                    current: codex.totalLevel,
                    max: codex.maxLevels,
                  })}
                </span>
              </div>
              {codex.channels.length === MERIDIAN_IDS.length && (
                <MeridianCodexContext.Provider value={advisor}>
                  <MeridianCodexAdvisorPanel />
                </MeridianCodexContext.Provider>
              )}
              {codex.allMaxed ? (
                <strong className='wd-mc-good'>
                  {t('wendao.meridianCodex.allMaxed')}
                </strong>
              ) : (
                <div className='wd-mc-card'>
                  <strong>{t('wendao.meridianCodex.recommendation')}</strong>
                  <RecommendationList t={t} codex={codex} />
                  <p className='wd-mc-muted'>
                    {t('wendao.meridianCodex.power')}
                  </p>
                </div>
              )}
              <ResonancePlan
                t={t}
                plan={codex.nextResonance}
                allMaxed={codex.allMaxed}
              />
              <div className='wd-mc-grid'>
                {codex.channels.map((channel) => (
                  <ChannelCard
                    t={t}
                    realms={realms}
                    channel={channel}
                    key={channel.id}
                  />
                ))}
              </div>
              <p className='wd-mc-muted'>
                {t('wendao.meridianCodex.zeroCoins')}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
});

export default MeridianCodexPanel;
