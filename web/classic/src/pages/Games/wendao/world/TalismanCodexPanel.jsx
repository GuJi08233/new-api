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

import React, { useId, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getRelicText } from '../../dungeon/text';
import {
  getPathText,
  getRareText,
  getRealmNames,
  getResourceNames,
} from '../../sect/text';
import { formatGearAffix } from '../cave/text';
import {
  getSkillNames,
  getSkillText,
  getWeaponNames,
  getWeaponText,
} from '../doufa/text';
import { getNodeText } from '../journey/text';
import {
  deriveTalismanCodex,
  rankTalismans,
  readTalismanCollection,
  talismanView,
} from './talisman_codex';
import TalismanCodexAdvisorPanel from './TalismanCodexAdvisorPanel';
import './talisman_codex.css';

function Materials({ t, labels, budget }) {
  return (
    <div className='wd-tc-materials'>
      {budget.items.map(({ key, have, need, missing }) => (
        <span key={key} className={missing ? 'wd-tc-short' : ''}>
          {labels[key]} {have} / {need}
          {missing > 0 && (
            <> · {t('wendao.talismanCodex.missing', { n: missing })}</>
          )}
        </span>
      ))}
    </div>
  );
}

const MODIFIERS = [
  'damage',
  'vigor',
  'speed',
  'haste',
  'regen',
  'dodge',
  'focus',
  'reach',
  'pierce',
  'ward',
];

function modifiers(t, mods) {
  return MODIFIERS.filter(
    (stat) => Number.isSafeInteger(mods?.[stat]) && mods[stat] > 0,
  )
    .map((stat) => formatGearAffix(t, { stat, val: mods[stat] }))
    .join(' · ');
}

function refineStat(t, kind, n) {
  if (kind === 'guard') return t('开战护体 +{{n}}', { n });
  if (kind === 'edge') return t('开战力量 +{{n}}', { n });
  return t('最大生命 +{{n}}', { n });
}

function Refinement({ t, labels, plan, view }) {
  const { active, kind, level, current, next, full, path } = plan;
  if (!plan.validLevel)
    return <p>{t('games.wendao.talismanCodexAdvisor.unknown')}</p>;
  const passive = modifiers(t, plan.passive);
  const targets = next === full ? [next] : [next, full];
  return (
    <>
      <p>
        {t('wendao.talismanCodex.equippedBonus')} ·{' '}
        {refineStat(t, kind, current)}
        {passive && <> · {passive}</>}
      </p>
      {!active && <p>{t('wendao.talismanCodex.inactive')}</p>}
      {kind === 'edge' && (
        <p>
          {t('wendao.talismanCodex.edge', {
            step: view.edgeStep,
            max: view.edgeCap,
          })}
        </p>
      )}
      {!plan.owned && (
        <strong>
          {t('wendao.talismanCodex.firstClear', {
            node: labels.nodes[plan.source]?.name ?? plan.source,
          })}
        </strong>
      )}
      {!plan.done && (
        <>
          <div className='wd-tc-line'>
            <strong>
              {t('wendao.talismanCodex.available', { n: plan.maxUpgrades })}
            </strong>
            {next && (
              <span>
                {t('wendao.talismanCodex.chance', {
                  n: next.chance,
                  bless: plan.bless,
                  attempts: next.attempts,
                })}
              </span>
            )}
          </div>
          {!full && <p>{t('wendao.talismanCodex.incomplete')}</p>}
          {targets.filter(Boolean).map((step) => (
            <div key={step.level} className='wd-tc-cost'>
              <strong>
                {step === full
                  ? t('wendao.talismanCodex.full')
                  : t('wendao.talismanCodex.next')}{' '}
                +{level} → +{step.level} · {refineStat(t, kind, step.delta)}
              </strong>
              {active && (
                <span className='wd-tc-gain'>
                  {t('wendao.talismanCodex.combat')} ·{' '}
                  {modifiers(t, step.gain) || t('wendao.talismanCodex.noGain')}
                </span>
              )}
              <Materials t={t} labels={labels} budget={step.total} />
              {view.forge < step.level && (
                <>
                  <span>
                    {t('wendao.talismanCodex.forgeGate', {
                      n: step.level,
                      current: view.forge,
                      cap: view.roomCap,
                    })}
                  </span>
                  {step.withForge && (
                    <>
                      <b>{t('wendao.talismanCodex.withForge')}</b>
                      <Materials
                        t={t}
                        labels={labels}
                        budget={step.withForge}
                      />
                    </>
                  )}
                </>
              )}
            </div>
          ))}
          {path.length > 1 && (
            <details>
              <summary>{t('wendao.talismanCodex.path')}</summary>
              {path.map((step) => (
                <div key={step.level} className='wd-tc-cost'>
                  <b>
                    +{step.level} · {step.chance}% ·{' '}
                    {refineStat(t, kind, step.delta)}
                  </b>
                  <div className='wd-tc-materials'>
                    {step.total.items.map(({ key, need }) => (
                      <span key={key}>
                        {labels[key]} {step.attempt[key] ?? 0} / {need}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </>
  );
}

const signed = (value) => (value > 0 ? '+' + value : String(value));

function Comprehension({ t, labels, plan }) {
  const { id, stats, difference, rule, next, sources } = plan;
  return (
    <>
      <p>{labels.effects[id]}</p>
      <b>{t('wendao.talismanCodex.stats', stats)}</b>
      {plan.splash > 0 && (
        <p>{t('wendao.talismanCodex.splash', { damage: plan.splash })}</p>
      )}
      {plan.support && <p>{t('wendao.talismanCodex.ward', plan.support)}</p>}
      {difference && id !== plan.baseline && (
        <p>
          {t('wendao.talismanCodex.compare', {
            name: labels.names[plan.baseline],
          })}{' '}
          ·{' '}
          {t('wendao.talismanCodex.stats', {
            damage: signed(difference.damage),
            cooldown: signed(difference.cooldown),
            cost: signed(difference.cost),
          })}
        </p>
      )}
      {next && (
        <div className='wd-tc-cost'>
          <strong>
            {t('wendao.talismanCodex.study')} ·{' '}
            {labels.realms[rule.min_realm] ?? rule.min_realm}
            {rule.alt_node && (
              <>
                {' '}
                {t('wendao.talismanCodex.orClear', {
                  node: labels.nodes[rule.alt_node]?.name ?? rule.alt_node,
                })}
              </>
            )}
          </strong>
          <span>
            {plan.gate
              ? t('wendao.talismanCodex.met')
              : t('wendao.talismanCodex.unmet')}
          </span>
          <Materials t={t} labels={labels} budget={next} />
        </div>
      )}
      {!plan.done &&
        sources.map((offer) => (
          <div className='wd-tc-cost' key={offer.sect}>
            <b>
              {t('wendao.talismanCodex.exchange')} ·{' '}
              {labels.path.sects[offer.sect]?.name ?? offer.sect} ·{' '}
              {labels.path.ranks[offer.rank] ?? offer.rank}
            </b>
            {offer.eligible ? (
              <Materials t={t} labels={labels} budget={plan.trade} />
            ) : (
              <span>
                {labels.merit} {offer.merit} · {t('wendao.talismanCodex.unmet')}
              </span>
            )}
          </div>
        ))}
    </>
  );
}

function Guide({ t, input, id: guideId }) {
  const view = useMemo(() => talismanView(input), [input]);
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('value');
  const [selection, setSelection] = useState(null);
  const { relics, worn, levels, rewards, steps, nodes } = view;
  const collection = useMemo(
    () =>
      readTalismanCollection({ relics, worn, levels, rewards, steps, nodes }),
    [relics, worn, levels, rewards, steps, nodes],
  );
  const codex = useMemo(
    () => deriveTalismanCodex(view, collection),
    [view, collection],
  );
  const labels = useMemo(
    () => ({
      ...getResourceNames(t),
      ...getRareText(t),
      merit: t('贡献'),
      path: getPathText(t),
      nodes: getNodeText(t),
      realms: getRealmNames(t),
      relics: getRelicText(t),
      names: { ...getWeaponNames(t), ...getSkillNames(t) },
      effects: { ...getWeaponText(t), ...getSkillText(t) },
    }),
    [t],
  );
  const categories = {
    relics: t('wendao.talismanCodex.relics'),
    weapons: t('wendao.talismanCodex.weapons'),
    skills: t('wendao.talismanCodex.skills'),
  };
  const sorts = {
    value: t('wendao.talismanCodex.value'),
    near: t('wendao.talismanCodex.near'),
    locked: t('wendao.talismanCodex.locked'),
  };
  const page =
    category || Object.keys(categories).find((key) => codex[key].length);
  const rows = useMemo(
    () => (page ? rankTalismans(codex[page], sort) : []),
    [codex, page, sort],
  );
  const advisor = <TalismanCodexAdvisorPanel collection={collection} />;
  if (!page)
    return (
      <div id={guideId} className='wd-tc-body'>
        {advisor}
        <p>{t('wendao.talismanCodex.empty')}</p>
      </div>
    );
  const refining = page === 'relics';
  const selected =
    selection === '' || rows.some((row) => row.id === selection)
      ? selection
      : rows[0]?.id;
  return (
    <div id={guideId} className='wd-tc-body'>
      {advisor}
      {[
        [categories, page, setCategory],
        [sorts, sort, setSort],
      ].map(([choices, active, choose], i) => (
        <div
          className='wd-tc-tabs'
          key={i}
          role='group'
          aria-label={
            i
              ? t('wendao.talismanCodex.sort')
              : t('wendao.talismanCodex.category')
          }
        >
          {Object.entries(choices).map(([key, label]) => (
            <button
              type='button'
              key={key}
              data-testid={'talisman-codex-' + key}
              aria-pressed={key === active}
              onClick={() => {
                choose(key);
                setSelection(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      ))}
      <div className='wd-tc-hints'>
        {view.inBattle && <strong>{t('历练斗法进行中')}</strong>}
        {refining ? (
          <p>{t('wendao.talismanCodex.refineHint', { n: view.blessStep })}</p>
        ) : (
          <p>{t('wendao.talismanCodex.armHint')}</p>
        )}
        {sort === 'value' && (
          <p>
            {refining
              ? t('wendao.talismanCodex.refineValue')
              : t('wendao.talismanCodex.armValue')}
          </p>
        )}
        <b>{t('wendao.talismanCodex.inventory')}</b>
      </div>
      {!rows.length && <p>{t('wendao.talismanCodex.empty')}</p>}
      {rows.map((plan, index) => {
        const { id, active, done, owned, level, max, maxUpgrades } = plan;
        const unknownRank = refining && !plan.validLevel;
        const open = selected === id;
        const detailId = guideId + '-' + page + '-' + id;
        const name = refining ? labels.relics[id]?.name : labels.names[id];
        let status = t('wendao.talismanCodex.locked');
        if (done) {
          status = refining
            ? t('wendao.talismanCodex.maxed')
            : t('wendao.talismanCodex.learned');
        } else if (maxUpgrades) {
          status = t('wendao.talismanCodex.ready');
        } else if (plan.eligible) {
          status = t('wendao.talismanCodex.short');
        } else if (owned) {
          status = t('wendao.talismanCodex.limited');
        }
        return (
          <article key={id} className='wd-tc-card'>
            <button
              className='wd-tc-row'
              type='button'
              data-testid={'talisman-codex-item-' + id}
              aria-expanded={open}
              aria-controls={open ? detailId : undefined}
              onClick={() => setSelection(open ? '' : id)}
            >
              <span className='wd-tc-line'>
                <strong>
                  {!index && maxUpgrades > 0 && plan.value > 0 && (
                    <em>{t('wendao.talismanCodex.priority')}</em>
                  )}
                  {name || id}
                </strong>
                <span>
                  {unknownRank ? (
                    t('games.wendao.talismanCodexAdvisor.unknown')
                  ) : (
                    <>
                      {level} / {max}
                    </>
                  )}{' '}
                  {active && <> · {t('wendao.talismanCodex.active')}</>}
                </span>
              </span>
              <span className='wd-tc-line'>
                <span>
                  {unknownRank
                    ? null
                    : refining
                      ? refineStat(t, plan.kind, plan.current) +
                        (plan.next
                          ? ' → +' + (plan.current + plan.next.delta)
                          : '')
                      : t('wendao.talismanCodex.stats', plan.stats)}
                </span>
                <b
                  className={
                    maxUpgrades
                      ? 'wd-tc-gain'
                      : plan.eligible
                        ? 'wd-tc-short'
                        : ''
                  }
                >
                  {status}
                </b>
              </span>
              <span className='wd-tc-track' aria-hidden>
                <span
                  style={{
                    width: (unknownRank ? 0 : (100 * level) / max) + '%',
                  }}
                />
              </span>
              {open ? (
                <ChevronUp size={16} aria-hidden />
              ) : (
                <ChevronDown size={16} aria-hidden />
              )}
            </button>
            {open && (
              <div id={detailId} className='wd-tc-detail'>
                {refining ? (
                  <Refinement t={t} labels={labels} plan={plan} view={view} />
                ) : (
                  <Comprehension t={t} labels={labels} plan={plan} />
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

const TalismanCodexPanel = React.memo(function TalismanCodexPanel(view) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const guideId = useId();
  return (
    <section
      className='wd-tc-panel'
      data-testid='talisman-codex-panel'
      aria-labelledby={guideId + '-title'}
    >
      <button
        className='wd-tc-toggle'
        type='button'
        aria-expanded={expanded}
        aria-controls={expanded ? guideId : undefined}
        data-testid='talisman-codex-toggle'
        onClick={() => setExpanded((value) => !value)}
      >
        <BookOpen size={17} aria-hidden />
        <strong id={guideId + '-title'}>
          {t('wendao.talismanCodex.title')}
        </strong>
        {expanded ? (
          <ChevronUp size={16} aria-hidden />
        ) : (
          <ChevronDown size={16} aria-hidden />
        )}
      </button>
      {expanded && <Guide t={t} input={view} id={guideId} />}
    </section>
  );
});

export default TalismanCodexPanel;
