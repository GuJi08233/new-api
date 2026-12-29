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

import React, { memo, useCallback, useId, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  Gem,
  Leaf,
  Shield,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CLASSES } from '../../dungeon/text';
import {
  getBlessingText,
  getSkillNames,
  getWeaponNames,
  activeModsList,
} from './text';
import {
  MAX_CLEARED,
  RIFT_CODEX_CATEGORIES,
  deriveRiftCodex,
  riftCoinTier,
  riftSimulation,
} from './rift_codex';
import RiftCodexAdvisorPanel from './RiftCodexAdvisorPanel';
import './rift_codex.css';

const categories = ['all', ...RIFT_CODEX_CATEGORIES];
const categoryKey = (id) => `wendao.riftCodex.category.${id}`;
const icons = {
  output: Sparkles,
  sustain: Leaf,
  shield: Shield,
  burst: Gem,
  utility: BookOpen,
};

function FilterButton({ id, active, select, children }) {
  const choose = useCallback(() => select(id), [select, id]);
  return (
    <button
      type='button'
      aria-pressed={active}
      data-testid={`rift-codex-category-${id}`}
      className={`wd-rift-codex-filter${active ? ' is-active' : ''}`}
      onClick={choose}
    >
      {children}
    </button>
  );
}

function blessingEffects(t, { vigor, ward, ...mods }, roomHealPct = 0) {
  const effects = activeModsList(mods, t);
  if (vigor) effects.push(t('wendao.riftCodex.vigor', { n: vigor }));
  if (ward) effects.push(t('wendao.riftCodex.ward', { n: ward }));
  if (roomHealPct) effects.push(t('wendao.riftCodex.heal', { n: roomHealPct }));
  return effects.join(' · ');
}

function BlessingCard({ t, blessing, names, selected }) {
  const Icon = icons[blessing.category] || BookOpen;
  const text = names[blessing.id];
  const description =
    blessing.mods.vigor || blessing.mods.ward
      ? blessingEffects(t, blessing.mods)
      : text?.desc;
  return (
    <article
      className={`wd-rift-codex-blessing${selected ? ' is-core' : ''}`}
      data-category={blessing.category}
      data-score={blessing.score}
    >
      <div className='wd-rift-codex-blessing-head'>
        <span className='wd-rift-codex-blessing-name'>
          <Icon size={14} aria-hidden />
          <strong>{text?.name || t('wendao.riftCodex.unknown')}</strong>
        </span>
        <b className='wd-rift-codex-score'>
          {t('wendao.riftCodex.score', { n: blessing.score })}
        </b>
      </div>
      <div className='wd-rift-codex-blessing-meta'>
        <span>{t(categoryKey(blessing.category))}</span>
        <span>{t(`wendao.riftSynergy.${blessing.tag}`)}</span>
      </div>
      <p>{description || t('wendao.riftCodex.unknownEffect')}</p>
    </article>
  );
}

function BlessingGuide({ t, report, names }) {
  const [category, setCategory] = useState('all');
  const id = useId();
  const { core, avoid, build } = report.recommendation;
  const rows =
    category === 'all'
      ? report.blessings
      : report.blessings.filter((item) => item.category === category);
  const bonuses = blessingEffects(t, build.mods, build.roomHealPct);
  return (
    <section className='wd-rift-codex-section' aria-labelledby={id}>
      <div className='wd-rift-codex-section-head'>
        <h3 id={id}>{t('wendao.riftCodex.blessings')}</h3>
        <span role='status'>
          {t('wendao.riftCodex.blessingCount', { n: rows.length })}
        </span>
      </div>
      <p className='wd-rift-codex-note'>
        {t('wendao.riftCodex.offers')} {t('wendao.riftHistory.hint')}
      </p>
      <div className='wd-rift-codex-recommendation'>
        <strong>{t('wendao.riftCodex.core')}</strong>
        <span>
          {core
            .map(
              (item) => names[item.id]?.name || t('wendao.riftCodex.unknown'),
            )
            .join(' · ')}
        </span>
        <p>{t('wendao.riftCodex.coreHint')}</p>
        <p>
          <strong>{t('wendao.riftCodex.build')}</strong> {bonuses}
        </p>
        {build.synergies.map(({ tag, tier }) =>
          tier > 0 ? (
            <span key={tag}>
              {t(`wendao.riftSynergy.${tag}`)} ·{' '}
              {tier === 2
                ? t('wendao.riftSynergy.three')
                : t('wendao.riftSynergy.two')}
            </span>
          ) : null,
        )}
      </div>
      <div className='wd-rift-codex-recommendation is-caution'>
        <strong>{t('wendao.riftCodex.avoid')}</strong>
        <span>
          {avoid
            .map(
              (item) => names[item.id]?.name || t('wendao.riftCodex.unknown'),
            )
            .join(' · ')}
        </span>
        <p>{t('wendao.riftCodex.avoidHint')}</p>
      </div>
      <div
        className='wd-rift-codex-filters'
        role='group'
        aria-label={t('wendao.riftCodex.filter')}
      >
        <span className='wd-rift-codex-filter-note'>
          {t('wendao.riftCodex.filter')}
        </span>
        {categories.map((key) => (
          <FilterButton
            key={key}
            id={key}
            active={category === key}
            select={setCategory}
          >
            {key === 'all' ? t('wendao.riftCodex.all') : t(categoryKey(key))}
          </FilterButton>
        ))}
      </div>
      <div className='wd-rift-codex-blessing-grid'>
        {rows.map((blessing) => (
          <BlessingCard
            key={blessing.id}
            t={t}
            blessing={blessing}
            names={names}
            selected={core.includes(blessing)}
          />
        ))}
      </div>
    </section>
  );
}

function Rewards({ t, loot }) {
  return (
    <>
      <span>{t('道韵 +{{n}}', { n: loot.crystals })}</span>
      <span>{t('wendao.riftCodex.stone', { n: loot.stone })}</span>
      <span>{t('wendao.riftCodex.herb', { n: loot.herb })}</span>
      <span>{t('wendao.riftCodex.ore', { n: loot.ore })}</span>
    </>
  );
}

function LootSimulator({ t, simulation, tiers, core, blessings }) {
  const id = useId();
  const [floors, setFloors] = useState(String(simulation.floors));
  const [cleared, setCleared] = useState(String(simulation.cleared));
  const [level, setLevel] = useState(simulation.tribulation);
  const changeFloors = useCallback(
    (event) => setFloors(event.target.value),
    [],
  );
  const changeCleared = useCallback(
    (event) => setCleared(event.target.value),
    [],
  );
  const chooseLevel = useCallback(
    (event) => setLevel(Number(event.currentTarget.value)),
    [],
  );
  const validFloors = /^\d+$/.test(floors) && Number(floors) < MAX_CLEARED;
  const validCleared = /^\d+$/.test(cleared) && Number(cleared) <= MAX_CLEARED;
  const result = useMemo(() => {
    if (!validFloors || !validCleared) return null;
    if (
      Number(floors) === simulation.floors &&
      Number(cleared) === simulation.cleared
    ) {
      return simulation;
    }
    return riftSimulation(
      Number(cleared),
      Number(floors),
      simulation.tribulation,
    );
  }, [floors, cleared, validFloors, validCleared, simulation]);
  const preview = result?.reachable ? result.byTribulation[level] : null;
  const coins = preview ? riftCoinTier(preview.floors, tiers) : null;

  return (
    <section className='wd-rift-codex-section' aria-labelledby={id}>
      <div className='wd-rift-codex-section-head'>
        <h3 id={id}>{t('wendao.riftCodex.simulator')}</h3>
        <span>{t('wendao.riftCodex.readOnly')}</span>
      </div>
      <p className='wd-rift-codex-note' id={`${id}-rules`}>
        {t('wendao.riftCodex.roomsHint')}
      </p>
      <div className='wd-rift-codex-controls'>
        <label>
          {t('wendao.riftCodex.floors')}
          <input
            type='number'
            min='0'
            max={MAX_CLEARED - 1}
            step='1'
            inputMode='numeric'
            value={floors}
            onChange={changeFloors}
            aria-invalid={!validFloors}
            aria-describedby={`${id}-rules ${id}-result`}
          />
        </label>
        <label>
          {t('wendao.riftCodex.rooms')}
          <input
            type='number'
            min='0'
            max={MAX_CLEARED}
            step='1'
            inputMode='numeric'
            value={cleared}
            onChange={changeCleared}
            aria-invalid={!validCleared || result?.reachable === false}
            aria-describedby={`${id}-rules ${id}-result`}
          />
        </label>
        <label>
          {t('wendao.riftCodex.tribulation')}
          <select value={level} onChange={chooseLevel}>
            {simulation.byTribulation.map(({ tribulation }) => (
              <option key={tribulation} value={tribulation}>
                {tribulation}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        className='wd-rift-codex-loot-preview'
        id={`${id}-result`}
        role='status'
        aria-atomic='true'
      >
        {preview ? (
          <>
            <strong>{t('wendao.riftCodex.preview')}</strong>
            <Rewards t={t} loot={preview} />
            <strong>
              {t('wendao.riftCodex.enemy', {
                floor: preview.floors + 1,
                hp: preview.hpPct,
                dmg: preview.dmgPct,
              })}
            </strong>
            {coins !== null && (
              <span>{t('wendao.riftCodex.coinTier', { n: coins })}</span>
            )}
          </>
        ) : result ? (
          t('wendao.riftCodex.range', {
            min: result.minRooms,
            max: result.maxRooms,
          })
        ) : (
          t('wendao.riftCodex.invalid')
        )}
      </div>
      {preview && (
        <div
          className='wd-rift-codex-loot-table'
          role='group'
          aria-label={t('wendao.riftCodex.tribulation')}
        >
          {result.byTribulation.map((loot) => (
            <button
              type='button'
              key={loot.tribulation}
              value={loot.tribulation}
              aria-pressed={loot.tribulation === level}
              className={loot.tribulation === level ? 'is-active' : ''}
              onClick={chooseLevel}
            >
              <strong>
                {t('wendao.riftCodex.tribulationLevel', {
                  n: loot.tribulation,
                })}
              </strong>
              <Rewards t={t} loot={loot} />
            </button>
          ))}
        </div>
      )}
      <p className='wd-rift-codex-note'>
        {t('wendao.riftCodex.simulatorNote')}
      </p>
      <p className='wd-rift-codex-note'>{t('wendao.riftCodex.settlement')}</p>
      <p className='wd-rift-codex-note'>{t('wendao.riftCodex.strategy')}</p>
      <RiftCodexAdvisorPanel
        simulation={result}
        level={level}
        core={core}
        blessings={blessings}
      />
    </section>
  );
}

function HistoryInsight({ t, history, names }) {
  const id = useId();
  return (
    <section className='wd-rift-codex-section' aria-labelledby={id}>
      <div className='wd-rift-codex-section-head'>
        <h3 id={id}>{t('wendao.riftCodex.history')}</h3>
        <span>
          {t('wendao.riftCodex.historyCount', { n: history.records })}
        </span>
      </div>
      {history.records === 0 ? (
        <p className='wd-rift-codex-empty'>
          {t('wendao.riftCodex.historyEmpty')}
        </p>
      ) : (
        <>
          <p className='wd-rift-codex-best'>
            {t('wendao.riftCodex.bestFloor', { n: history.maxFloor })}
          </p>
          <div className='wd-rift-codex-class-grid'>
            {history.rows.map((row) => (
              <article key={row.classId}>
                <strong>{t(`wendao.riftCodex.class.${row.classId}`)}</strong>
                <span>
                  {t('wendao.riftCodex.classRuns', { n: row.attempts })}
                </span>
                {row.attempts > 0 && (
                  <>
                    <span>
                      {t('wendao.riftCodex.winRate', { n: row.winRate })}
                    </span>
                    <span>
                      {t('wendao.riftCodex.avgFloor', { n: row.avgFloor })}
                    </span>
                  </>
                )}
              </article>
            ))}
          </div>
          <div className='wd-rift-codex-bottleneck'>
            {history.bottleneck.kind === 'none'
              ? t('wendao.riftCodex.noBottleneck')
              : t(`wendao.riftCodex.loss.${history.bottleneck.kind}`, {
                  n: history.bottleneck.count,
                })}
          </div>
          <p className='wd-rift-codex-next'>
            <strong>{t('wendao.riftCodex.nextOpening')}</strong>{' '}
            {history.opening
              .map(
                (item) => names[item.id]?.name || t('wendao.riftCodex.unknown'),
              )
              .join(' · ')}
          </p>
        </>
      )}
    </section>
  );
}

function CodexBody({
  t,
  classId,
  history,
  floors,
  cleared,
  tribulation,
  tiers,
}) {
  const report = useMemo(
    () => deriveRiftCodex({ classId, history, floors, cleared, tribulation }),
    [classId, history, floors, cleared, tribulation],
  );
  const names = useMemo(() => getBlessingText(t), [t]);
  const { classInfo, simulation } = report;
  const skillNames = getSkillNames(t);
  const weaponNames = getWeaponNames(t);
  return (
    <div className='wd-rift-codex-body'>
      <div className='wd-rift-codex-profile'>
        <strong>
          {t('wendao.riftCodex.stats', {
            class: t(`wendao.riftCodex.class.${report.classId}`),
            hp: classInfo.hp,
            mp: classInfo.mp,
          })}
        </strong>
        <span>
          {t('wendao.riftCodex.loadout', {
            skill: skillNames[classInfo.skill.kind],
            weapons: classInfo.weapons
              .map((weapon) => weaponNames[weapon])
              .join(' · '),
          })}
        </span>
      </div>
      <LootSimulator
        key={`${simulation.floors}-${simulation.cleared}-${simulation.tribulation}`}
        t={t}
        simulation={simulation}
        tiers={tiers}
        core={report.recommendation.core}
        blessings={report.blessings}
      />
      <BlessingGuide t={t} report={report} names={names} />
      <HistoryInsight t={t} history={report.history} names={names} />
    </div>
  );
}

function RiftCodexPanel({
  classId,
  history,
  floors,
  cleared,
  tribulation,
  tiers,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((value) => !value), []);
  const id = useId();
  const school = CLASSES.includes(classId) ? classId : 'warrior';
  return (
    <section
      className='wd-rift-codex-panel'
      data-testid='rift-codex-panel'
      aria-labelledby={`${id}-title`}
    >
      <button
        type='button'
        className='wd-rift-codex-toggle'
        data-testid='rift-codex-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
      >
        <BookOpen size={18} aria-hidden />
        <strong id={`${id}-title`}>{t('wendao.riftCodex.title')}</strong>
        <span>
          {t('wendao.riftCodex.subtitle', {
            class: t(`wendao.riftCodex.class.${school}`),
          })}
        </span>
        <ChevronDown size={16} aria-hidden />
      </button>
      <div id={id} hidden={!open}>
        {open && (
          <CodexBody
            t={t}
            classId={school}
            history={history}
            floors={floors}
            cleared={cleared}
            tribulation={tribulation}
            tiers={tiers}
          />
        )}
      </div>
    </section>
  );
}

export default memo(RiftCodexPanel);
