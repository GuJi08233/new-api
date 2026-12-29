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

import React, { useMemo, useState } from 'react';
import { BookOpen, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { deriveForgeCodex, readForgeInventory } from './forge_codex';
import ForgeCodexAdvisorPanel from './ForgeCodexAdvisorPanel';
import { readForgeQuotes } from './forge_codex_advisor';
import {
  formatGearAffix,
  getEquipCatalystText,
  getEquipElementText,
  getEquipQualityText,
  getEquipSetNames,
  getEquipSlotText,
} from './text';
import './forge_codex.css';

const Materials = ({ t, items, labels }) => (
  <div className='wd-fc-materials'>
    {items.map(({ key, need, have, missing }) => (
      <span key={key} className={missing ? 'wd-fc-short' : ''}>
        {labels[key] ?? key} {have} / {need}
        {missing > 0 && (
          <> · {t('wendao.forgeCodex.missing', { n: missing })}</>
        )}
      </span>
    ))}
  </div>
);

function OddsGuide({ t, view, codex, labels }) {
  const { plans, selected, toFill, guaranteedWithin, free } = codex;
  return (
    <>
      <div className='wd-fc-note'>
        <strong>
          {t('wendao.forgePity.title')} · {view.points} / {view.max}
        </strong>
        <p>
          {toFill === 0
            ? t('wendao.forgePity.guarantee')
            : t('wendao.forgeCodex.pity', {
                left: toFill,
                n: guaranteedWithin,
              })}
        </p>
      </div>
      <p>{t('wendao.forgeCodex.pickHint')}</p>
      <div className='wd-fc-plans'>
        {plans.map(({ key, odds, limit }) => (
          <button
            key={key}
            type='button'
            className='wd-fc-plan'
            data-testid={`forge-codex-catalyst-${key || 'none'}`}
            aria-pressed={selected.key === key}
            onClick={() => view.onSelect?.(key)}
          >
            <span className='wd-fc-row'>
              <strong>{labels[key]}</strong>
              <span>
                {t('wendao.forgeCodex.high', { n: odds[3] + odds[4] })}
              </span>
            </span>
            <span className='wd-fc-strip' aria-hidden>
              {odds.map((n, q) => (
                <span
                  key={q}
                  className={`wd-fc-q${q}`}
                  style={{ width: `${n}%` }}
                />
              ))}
            </span>
            <span className='wd-fc-odds'>
              {odds.map((n, q) => (
                <span key={q} className={`wd-fc-q${q}`}>
                  {t(`wendao.forgeCodex.grade.${q}`)} <b>{n}%</b>
                </span>
              ))}
            </span>
            <span className={limit ? 'wd-fc-muted' : 'wd-fc-short'}>
              {t('wendao.forgeCodex.limit', { n: limit })}
            </span>
          </button>
        ))}
      </div>
      <div className='wd-fc-note' aria-live='polite'>
        <div className='wd-fc-row'>
          <strong>
            {labels[selected.key]} · {t('wendao.forgeCodex.stock')}
          </strong>
          <strong>
            {view.level === 0
              ? t('wendao.forgeCodex.locked')
              : t('wendao.forgeCodex.available', {
                  free,
                  n: selected.availableNow,
                })}
          </strong>
        </div>
        <Materials t={t} items={selected.items} labels={labels} />
      </div>
    </>
  );
}

function SetGuide({ t, codex, quality }) {
  const slots = getEquipSlotText(t);
  const elements = getEquipElementText(t);
  const names = getEquipSetNames(t);
  return (
    <>
      <p>{t('wendao.forgeCodex.base', { quality })}</p>
      <div className='wd-fc-slots'>
        {codex.slots.map(({ key, stat, val, element }) => (
          <div key={key} className='wd-fc-card'>
            <div className='wd-fc-row'>
              <strong>{slots[key].name}</strong>
              <span>{elements[element] ?? t('wendao.forgeCodex.empty')}</span>
            </div>
            <span>{formatGearAffix(t, { stat, val })}</span>
          </div>
        ))}
      </div>
      <p>{t('wendao.forgeCodex.setHint')}</p>
      <div className='wd-fc-sets'>
        {codex.sets.map(
          ({ element, count, two, four, activeTwo, activeFour }) => (
            <div
              className='wd-fc-card'
              key={element}
              data-testid={`forge-codex-set-${element}`}
            >
              <div className='wd-fc-row'>
                <strong>
                  <span className={`eq-el-badge is-el${element}`}>
                    {elements[element]}
                  </span>{' '}
                  {names[element]}
                </strong>
                <b className={count ? 'wd-fc-lit' : 'wd-fc-muted'}>
                  {count} / 4
                </b>
              </div>
              {[
                [2, two, activeTwo],
                [4, four, activeFour],
              ].map(([n, mods, active]) => (
                <div key={n} className={active ? 'wd-fc-lit' : 'wd-fc-muted'}>
                  {active && (
                    <Check
                      size={14}
                      aria-label={t('wendao.forgeCodex.active')}
                    />
                  )}
                  {t('wendao.forgeCodex.pieces', { n })} ·{' '}
                  {Object.entries(mods ?? {})
                    .map(([stat, val]) => formatGearAffix(t, { stat, val }))
                    .join(' · ')}
                </div>
              ))}
            </div>
          ),
        )}
      </div>
    </>
  );
}

function UpgradeGuide({ t, codex, labels, quality, pct }) {
  const { steps, total, ascend, toImmortal } = codex;
  return (
    <>
      <p>{t('wendao.forgeCodex.enhance', { quality, pct })}</p>
      <table className='wd-fc-costs'>
        <thead>
          <tr>
            <th scope='col'>+0 → +5</th>
            {total.items.map(({ key }) => (
              <th key={key} scope='col'>
                {labels[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope='row'>{t('wendao.forgeCodex.owned')}</th>
            {total.items.map(({ key, have }) => (
              <td key={key}>{have}</td>
            ))}
          </tr>
          {[...steps, total].map(({ from, items }) => (
            <tr key={from ?? 'total'}>
              <th scope='row'>
                {from == null
                  ? t('wendao.forgeCodex.total')
                  : `+${from} → +${from + 1}`}
              </th>
              {items.map(({ key, need, missing }) => (
                <td key={key} className={missing ? 'wd-fc-short' : ''}>
                  {need}
                  {missing > 0 && (
                    <small>
                      {t('wendao.forgeCodex.missing', { n: missing })}
                    </small>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <div className='wd-fc-note'>
        <strong>{t('wendao.forgeCodex.ascend')}</strong>
        <p>{t('wendao.forgeCodex.ascendHint')}</p>
        <strong>{t('wendao.forgeCodex.stock')}</strong>
        <Materials t={t} items={ascend.items} labels={labels} />
        <b>
          {t('wendao.forgeCodex.eligible', {
            count: ascend.eligible,
            n: ascend.availableNow,
          })}
        </b>
        {toImmortal && (
          <>
            <strong>{t('wendao.forgeCodex.fromZero')}</strong>
            <Materials t={t} items={toImmortal.items} labels={labels} />
          </>
        )}
      </div>
    </>
  );
}

const ForgeCodexPanel = React.memo(function ForgeCodexPanel(props) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState('odds');
  const [quality, setQuality] = useState(3);
  // Reopening the same snapshot must not retry a failed getter.
  const { gearBag, equipped, equip, odds: quotes } = props;
  const getInventory = useMemo(() => {
    let inventory;
    return () => (inventory ??= readForgeInventory(gearBag, equipped, equip));
  }, [gearBag, equipped, equip]);
  const odds = useMemo(() => readForgeQuotes(quotes), [quotes]);
  const inventory = expanded ? getInventory() : null;
  const codex = useMemo(
    () =>
      expanded
        ? deriveForgeCodex(
            { ...props, odds },
            props.catalyst,
            quality,
            inventory,
          )
        : null,
    [expanded, props, inventory, odds, quality],
  );
  let blocked = null;
  if (props.level === 0) blocked = 'locked';
  else if (codex?.free === 0) blocked = 'full';
  else if (codex?.selected.availableNow === 0) blocked = 'materials';
  const catalysts = expanded && getEquipCatalystText(t);
  const labels = expanded && {
    '': t('wendao.forgeCodex.normal'),
    stone: t('灵石'),
    ore: t('玄铁'),
    essence: t('器魂'),
    zhuguo: catalysts.zhuguo.name,
    lingzhi: catalysts.lingzhi.name,
    lotus: catalysts.lotus.name,
  };
  const qualities = expanded && getEquipQualityText(t);
  const pages = expanded && {
    odds: t('wendao.forgeCodex.odds'),
    sets: t('wendao.forgeCodex.sets'),
    upgrade: t('wendao.forgeCodex.upgrade'),
  };
  return (
    <section className='wd-fc-panel' data-testid='forge-codex-panel'>
      <button
        type='button'
        className='wd-fc-toggle'
        aria-expanded={expanded}
        data-testid='forge-codex-toggle'
        onClick={() => setExpanded((open) => !open)}
      >
        <BookOpen size={17} aria-hidden />
        <strong>{t('wendao.forgeCodex.title')}</strong>
        <span>{t('wendao.forgeCodex.level', { n: props.level })}</span>
        {expanded ? (
          <ChevronUp size={16} aria-hidden />
        ) : (
          <ChevronDown size={16} aria-hidden />
        )}
      </button>
      {codex && (
        <div className='wd-fc-body'>
          <ForgeCodexAdvisorPanel
            gearBag={inventory.gearBag}
            odds={odds}
            catalyst={codex.selected.key}
            blocked={blocked}
          />
          <div
            className='wd-fc-picks'
            role='group'
            aria-label={t('wendao.forgeCodex.title')}
          >
            {Object.entries(pages).map(([id, name]) => (
              <button
                type='button'
                key={id}
                aria-pressed={page === id}
                data-testid={`forge-codex-${id}`}
                onClick={() => setPage(id)}
              >
                {name}
              </button>
            ))}
          </div>
          {page === 'odds' ? (
            <OddsGuide t={t} view={props} codex={codex} labels={labels} />
          ) : (
            <>
              <div
                className='wd-fc-picks'
                role='group'
                aria-label={t('wendao.forgeCodex.quality')}
              >
                {qualities.map((name, q) => (
                  <button
                    key={q}
                    type='button'
                    aria-pressed={quality === q}
                    data-testid={`forge-codex-quality-${q}`}
                    onClick={() => setQuality(q)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {page === 'sets' ? (
                <SetGuide t={t} codex={codex} quality={qualities[quality]} />
              ) : (
                <UpgradeGuide
                  t={t}
                  codex={codex}
                  labels={labels}
                  quality={qualities[quality]}
                  pct={props.rules?.enhance_pct ?? 12}
                />
              )}
            </>
          )}
          <p className='wd-fc-muted'>{t('wendao.forgeCodex.zeroCoins')}</p>
        </div>
      )}
    </section>
  );
});

export default ForgeCodexPanel;
