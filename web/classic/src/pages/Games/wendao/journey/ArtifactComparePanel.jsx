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
import { ArrowDown, ArrowUp, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  gearDisplayName,
  getEquipSetNames,
  getEquipSlotText,
} from '../cave/text';
import {
  ARTIFACT_COMPARE_SLOTS,
  artifactGearScore,
  compareArtifact,
} from './artifact_compare';
import './artifact_compare.css';

const METRICS = [
  ['damage', 'wendao.artifactCompare.stats.attack', '%'],
  ['vigor', 'wendao.artifactCompare.stats.hp'],
  ['speed', 'wendao.artifactCompare.stats.speed', '%'],
  ['ward', 'wendao.artifactCompare.stats.block'],
  ['haste', 'wendao.workbench.haste', '%'],
  ['focus', 'wendao.workbench.focus', '%'],
  ['dodge', 'wendao.workbench.dodge', '%'],
  ['regen', 'wendao.workbench.regen', '%'],
  ['reach', 'wendao.workbench.reach', '%'],
  ['pierce', 'wendao.workbench.pierce'],
];

function signed(value) {
  return value > 0 ? `+${value}` : String(value);
}

function SetPreview({ sets, names, t }) {
  if (!sets.length) {
    return (
      <span className='artifact-compare-no-set'>
        {t('wendao.artifactCompare.noSet')}
      </span>
    );
  }
  return sets.map(({ element, pieces }) => (
    <span className='artifact-compare-set' key={`${element}-${pieces}`}>
      <span className='artifact-compare-set-dot' aria-hidden='true' />
      {t('wendao.artifactCompare.setLabel', {
        element: names[element] ?? element,
        pieces,
      })}
    </span>
  ));
}

const ArtifactComparePanel = React.memo(function ArtifactComparePanel({
  hero,
  info,
  busy,
  equip,
}) {
  const { t } = useTranslation();
  const [selectedId, setSelectedId] = useState(0);
  const gearBag = hero?.gear_bag;
  const equipped = hero?.equip;
  const rules = info?.equip;
  const candidates = useMemo(() => {
    if (!Array.isArray(gearBag)) return [];
    return gearBag
      .filter(
        (gear) =>
          Number.isSafeInteger(gear?.id) &&
          gear.id > 0 &&
          ARTIFACT_COMPARE_SLOTS.includes(gear.slot) &&
          equipped?.[gear.slot] !== gear.id,
      )
      .map((gear) => ({
        id: gear.id,
        score: artifactGearScore(gear, rules),
        name:
          gearDisplayName(t, gear) + (gear.enhance ? ` +${gear.enhance}` : ''),
      }))
      .sort((a, b) => b.score - a.score || b.id - a.id);
  }, [gearBag, equipped, rules, t]);
  const validSelectedId = candidates.some((gear) => gear.id === selectedId)
    ? selectedId
    : 0;
  const preview = useMemo(
    () =>
      validSelectedId
        ? compareArtifact(
            { gear_bag: gearBag, equip: equipped },
            validSelectedId,
            { equip: rules },
          )
        : null,
    [gearBag, equipped, validSelectedId, rules],
  );
  const selected = preview?.candidate;
  const setNames = selected ? getEquipSetNames(t) : null;

  const equipCandidate = () => {
    if (selected && !busy && equip) equip(selected.id);
  };

  return (
    <section
      className='artifact-compare-panel'
      data-testid='artifact-compare-panel'
      aria-label={t('wendao.artifactCompare.title')}
    >
      <div className='artifact-compare-heading'>
        <div>
          <p className='artifact-compare-kicker'>
            {t('wendao.artifactCompare.kicker')}
          </p>
          <h4>{t('wendao.artifactCompare.title')}</h4>
          <p className='artifact-compare-subtitle'>
            {t('wendao.artifactCompare.scope')}
          </p>
        </div>
        <Sparkles size={20} aria-hidden='true' />
      </div>

      <label className='artifact-compare-picker'>
        <span>{t('wendao.artifactCompare.choose')}</span>
        <select
          value={validSelectedId}
          onChange={(event) => setSelectedId(Number(event.target.value))}
          disabled={!candidates.length}
          data-testid='artifact-compare-select'
          aria-label={t('wendao.artifactCompare.choose')}
        >
          <option value={0}>{t('wendao.artifactCompare.empty')}</option>
          {candidates.map((gear) => (
            <option value={gear.id} key={gear.id}>
              {gear.name} · {t('wendao.artifactCompare.bagId', { id: gear.id })}
            </option>
          ))}
        </select>
      </label>

      {selected ? (
        <>
          <div className='artifact-compare-versus'>
            <div>
              <small>{t('wendao.artifactCompare.current')}</small>
              <strong>
                {preview.current
                  ? gearDisplayName(t, preview.current)
                  : t('wendao.artifactCompare.emptySlot')}
              </strong>
              <span>
                {t('wendao.artifactCompare.score', {
                  score: preview.current?.score ?? 0,
                })}
              </span>
            </div>
            <span className='artifact-compare-arrow' aria-hidden='true'>
              →
            </span>
            <div className='is-preview'>
              <small>{t('wendao.artifactCompare.preview')}</small>
              <strong>{gearDisplayName(t, selected)}</strong>
              <span>
                {t('wendao.artifactCompare.score', {
                  score: selected.score,
                })}
              </span>
            </div>
          </div>

          <div
            className='artifact-compare-stats'
            data-testid='artifact-compare-stats'
          >
            {METRICS.map(([key, label, unit = '']) => {
              const current = preview.currentMods[key];
              const next = preview.previewMods[key];
              const value = preview.modDelta[key];
              const className =
                value > 0
                  ? 'is-positive'
                  : value < 0
                    ? 'is-negative'
                    : 'is-flat';
              return (
                <div
                  className='artifact-compare-stat'
                  key={key}
                  data-testid={`artifact-compare-stat-${key}`}
                >
                  <span>{t(label)}</span>
                  <span className='artifact-compare-stat-values'>
                    <span>
                      {current}
                      {unit} → {next}
                      {unit}
                    </span>
                    <b className={className}>
                      {signed(value)}
                      {unit}
                    </b>
                  </span>
                  <span className={`artifact-compare-diff-bar ${className}`}>
                    <span
                      style={{
                        width: `${Math.min(100, Math.abs(value) * 4)}%`,
                      }}
                    />
                  </span>
                </div>
              );
            })}
          </div>

          <small className='artifact-compare-unavailable'>
            {t('wendao.artifactCompare.stats.defense')} /{' '}
            {t('wendao.artifactCompare.stats.crit')} ·{' '}
            {t('wendao.workbench.unavailable')}
          </small>
          <div
            className='artifact-compare-score'
            data-testid='artifact-compare-score-delta'
          >
            <span>
              {t('wendao.artifactCompare.scoreDelta')} · {preview.currentScore}{' '}
              → {preview.previewScore}
            </span>
            <strong
              className={
                preview.scoreDelta >= 0 ? 'is-positive' : 'is-negative'
              }
            >
              {signed(preview.scoreDelta)}
            </strong>
            <span>
              {t('wendao.artifactCompare.ratingDelta', {
                delta: signed(preview.ratingScoreDelta),
              })}
            </span>
          </div>

          <div
            className='artifact-compare-builds'
            data-testid='artifact-compare-builds'
          >
            {preview.currentRating.builds.map(({ key, fit_pct }, index) => (
              <div key={key}>
                <span>{t(`wendao.gearRating.build.${key}`)}</span>
                <strong>
                  {fit_pct}% → {preview.previewRating.builds[index].fit_pct}%
                </strong>
              </div>
            ))}
          </div>
          <div
            className='artifact-compare-sets'
            data-testid='artifact-compare-sets'
          >
            <div className='artifact-compare-sets-column'>
              <small>{t('wendao.artifactCompare.setCurrent')}</small>
              <SetPreview sets={preview.currentSets} names={setNames} t={t} />
            </div>
            <div className='artifact-compare-sets-column'>
              <small>{t('wendao.artifactCompare.setPreview')}</small>
              <SetPreview sets={preview.previewSets} names={setNames} t={t} />
            </div>
          </div>

          {preview.setChanges.map((change) => (
            <p
              className={`artifact-compare-set-change ${change.preview ? 'is-positive' : 'is-negative'}`}
              key={`${change.element}-${change.pieces}`}
            >
              {change.preview ? (
                <ArrowUp size={14} aria-hidden='true' />
              ) : (
                <ArrowDown size={14} aria-hidden='true' />
              )}
              {t(
                change.preview
                  ? 'wendao.artifactCompare.setGain'
                  : 'wendao.artifactCompare.setLoss',
                {
                  element: setNames[change.element] || change.element,
                  pieces: change.pieces,
                },
              )}
            </p>
          ))}

          {preview.recommendedUpgrade && (
            <p
              className='artifact-compare-recommend'
              data-testid='artifact-compare-recommend'
            >
              ✦ {t('wendao.artifactCompare.recommend')}
            </p>
          )}

          <div className='artifact-compare-actions'>
            <button
              type='button'
              className='artifact-compare-primary'
              disabled={busy || !equip}
              onClick={equipCandidate}
              data-testid='artifact-compare-equip'
            >
              {t('wendao.artifactCompare.equip', {
                slot: getEquipSlotText(t)[selected.slot].name,
              })}
            </button>
            <button
              type='button'
              className='artifact-compare-secondary'
              onClick={() => setSelectedId(0)}
              data-testid='artifact-compare-clear'
            >
              {t('wendao.artifactCompare.clear')}
            </button>
          </div>
        </>
      ) : (
        <p
          className='artifact-compare-empty'
          data-testid='artifact-compare-empty'
        >
          {candidates.length
            ? t('wendao.artifactCompare.emptyHint')
            : t('wendao.artifactCompare.noCandidates')}
        </p>
      )}
    </section>
  );
});

export default ArtifactComparePanel;
