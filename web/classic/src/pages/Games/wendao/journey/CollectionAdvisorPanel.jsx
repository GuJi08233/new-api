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
import { ChevronDown, Library } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getBeastText, getEquipSetNames } from '../cave/text';
import { activeModsList } from '../doufa/text';
import { getCodexCategoryNames, getCodexText } from './text';
import { deriveCollectionAdvisor } from './collection_advisor';
import './collection_advisor.css';

function ProgressRows({ rows, names }) {
  return (
    <ul className='jn-ca-rows'>
      {rows.map(({ key, collected, total, percent }) => (
        <li key={key}>
          <span>{names[key]}</span>
          <span>
            {percent == null
              ? `≥ ${collected}/${total}`
              : `${collected}/${total} · ${percent}%`}
          </span>
          {percent != null && (
            <progress aria-label={names[key]} value={collected} max={total} />
          )}
        </li>
      ))}
    </ul>
  );
}

function Museum({ museum, t }) {
  const { rows, collected, total, percent, rank, next, hints } = museum;
  const names = Object.fromEntries(
    rows.map(({ key }) => [key, t(`wendao.codexHub.dimension.${key}`)]),
  );
  const sources = {
    travel_atlas: t('games.wendao.collectionAdvisor.atlas'),
    gazette: t('games.wendao.collectionAdvisor.issue'),
    affix_codex: t('games.wendao.collectionAdvisor.affix'),
    beast_bonds: t('games.wendao.collectionAdvisor.bonds'),
    meridian: t('games.wendao.collectionAdvisor.meridian'),
    dao_titles: t('games.wendao.collectionAdvisor.titles'),
    garden_almanac: t('games.wendao.collectionAdvisor.garden'),
    manuals: t('games.wendao.collectionAdvisor.manuals'),
  };
  return (
    <section>
      <h4>{t('wendao.codexHub.entry')}</h4>
      {rank != null && (
        <div className='jn-ca-summary'>
          <strong>
            {t(`wendao.codexHub.rank.${rank}`)} · {collected}/{total} ·{' '}
            {percent}%
          </strong>
          <p>
            {next
              ? t('games.wendao.collectionAdvisor.next', {
                  name: t(`wendao.codexHub.rank.${next.rank}`),
                  n: next.gap,
                })
              : t('wendao.codexHub.allComplete')}
          </p>
        </div>
      )}
      <ProgressRows rows={rows} names={names} />
      {museum.bondLimit && (
        <p className='jn-ca-note'>
          {t('games.wendao.collectionAdvisor.bondLimit', museum.bondLimit)}
        </p>
      )}
      {hints.length > 0 && (
        <>
          <h5>{t('games.wendao.collectionAdvisor.priority')}</h5>
          <ol>
            {hints.map(({ key, gap, detail }) => (
              <li key={key}>
                <strong>
                  {names[key]} ·{' '}
                  {t('games.wendao.collectionAdvisor.gap', { n: gap })}
                </strong>
                <p>
                  {sources[key]}{' '}
                  {detail &&
                    key === 'gazette' &&
                    t(`wendao.gazette.article.${detail}.title`)}
                  {detail &&
                    key === 'affix_codex' &&
                    t(`wendao.transmog.affix.${detail}`)}
                  {detail &&
                    key === 'beast_bonds' &&
                    t(`wendao.beastBonds.bond.${detail}.condition`)}
                  {detail &&
                    key === 'dao_titles' &&
                    t(`wendao.titles.${detail}.name`)}
                  {detail &&
                    key === 'meridian' &&
                    t(`wendao.meridianResonance.node.${detail}`)}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

function Milestones({ achievements, t }) {
  const { rows, pending, done, total, claimed, percent, evergreenGap } =
    achievements;
  const names = getCodexCategoryNames(t);
  const entries = pending.length ? getCodexText(t) : null;
  return (
    <section>
      <h4>
        {t('仙途图鉴')}
        {done != null && ` · ${done}/${total} · ${percent}%`}
      </h4>
      {claimed != null && done != null && (
        <p>
          {t('games.wendao.collectionAdvisor.claims', {
            claimed,
            ready: done - claimed,
          })}
        </p>
      )}
      {evergreenGap != null && (
        <p className='jn-ca-summary'>
          {t('wendao.titles.dao_evergreen.name')} ·{' '}
          {evergreenGap
            ? t('games.wendao.collectionAdvisor.evergreen', { n: evergreenGap })
            : t('wendao.caveAdvisor.owned')}
        </p>
      )}
      <ProgressRows rows={rows} names={names} />
      {pending.length > 0 && (
        <>
          <h5>{t('games.wendao.collectionAdvisor.nearby')}</h5>
          <ol>
            {pending.map(({ key, id, progress, total }) => (
              <li key={id}>
                <strong>
                  {names[key]} · {entries[id].name} · {progress}/{total}
                </strong>
                <p>
                  {id === 's_found_sect'
                    ? t(
                        '修到{{realm}}、攒够 {{n}} 灵石可以开宗立派：建起主殿与灵田，收下两名弟子，之后经营自己的宗门',
                        { realm: t('金丹'), n: 1000 },
                      )
                    : entries[id].desc}
                </p>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

function modifierText(mods, t) {
  const labels = activeModsList(mods, t);
  if (mods.vigor) labels.unshift(t('生命 +{{n}}', { n: mods.vigor }));
  return labels.join(' · ');
}

function Bonuses({ report, t }) {
  const { equipment, beasts, damage } = report;
  const sets = getEquipSetNames(t);
  const kinds = getBeastText(t);
  const names = {
    element_trio: t('五行聚灵'),
    element_full: t('五行圆满'),
    fox_aura: t('九尾灵韵'),
    sage_chorus: t('圣兽齐鸣'),
  };
  return (
    <section>
      <h4>{t('games.wendao.collectionAdvisor.bonuses')}</h4>
      {damage != null && (
        <p>{t('games.wendao.collectionAdvisor.cards', { n: damage })}</p>
      )}
      {report.basinBonus > 0 && (
        <p>
          {t('灵脉聚宝盆')} · {t('洞天灵韵 +{{n}}%', { n: report.basinBonus })}
        </p>
      )}
      {equipment && (
        <>
          <h5>{t('games.wendao.collectionAdvisor.sets')}</h5>
          <p>
            {modifierText(equipment.mods, t) || t('wendao.workbench.noSet')}
          </p>
          {equipment.sets.map(({ element, count, gap }) => (
            <p key={element}>
              {sets[element]} ·{' '}
              {gap
                ? t('games.wendao.collectionAdvisor.pieces', {
                    countNow: count,
                    n: gap,
                    target: count + gap,
                  })
                : t('games.wendao.collectionAdvisor.four')}
            </p>
          ))}
        </>
      )}
      {beasts && (
        <>
          <h5>{t('games.wendao.collectionAdvisor.permanent')}</h5>
          {beasts.ids.length > 0 && (
            <p>{beasts.ids.map((id) => names[id]).join(' · ')}</p>
          )}
          <p>
            {[
              modifierText(beasts.mods, t),
              beasts.power > 0 &&
                t('灵兽灵技威力 +{{n}}%', { n: beasts.power }),
            ]
              .filter(Boolean)
              .join(' · ') || t('未激活')}
          </p>
          {beasts.missing?.length > 0 && (
            <p>
              {t('games.wendao.collectionAdvisor.missing', {
                names: beasts.missing.map((id) => kinds[id].name).join(' · '),
              })}
            </p>
          )}
          {(beasts.cultivation > 0 || beasts.travel > 0 || beasts.feed > 0) && (
            <>
              <h5>{t('games.wendao.collectionAdvisor.current')}</h5>
              <p>
                {[
                  beasts.cultivation > 0 &&
                    t('wendao.beastBonds.bonusCultivate', {
                      n: beasts.cultivation,
                    }),
                  beasts.travel > 0 &&
                    t('wendao.beastBonds.bonusTravel', { n: beasts.travel }),
                  beasts.feed > 0 &&
                    t('wendao.beastBonds.bonusFeed', { n: beasts.feed }),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </>
          )}
        </>
      )}
      <p className='jn-ca-note'>{t('games.wendao.collectionAdvisor.scope')}</p>
    </section>
  );
}

const CollectionAdvisorPanel = React.memo(
  function CollectionAdvisorPanel(view) {
    const { t } = useTranslation();
    const [expanded, setExpanded] = useState(false);
    const id = useId();
    const report = useMemo(
      () => (expanded ? deriveCollectionAdvisor(view) : null),
      [expanded, view],
    );
    return (
      <section
        className='jn-collection-advisor'
        data-testid='collection-advisor-panel'
        aria-labelledby={`${id}-title`}
      >
        <button
          type='button'
          data-testid='collection-advisor-toggle'
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded((open) => !open)}
        >
          <Library size={19} aria-hidden />
          <strong id={`${id}-title`}>
            {t('games.wendao.collectionAdvisor.title')}
          </strong>
          <ChevronDown size={17} aria-hidden />
        </button>
        <div id={id} hidden={!expanded}>
          {report && (
            <div
              className='jn-ca-report'
              data-testid='collection-advisor-report'
            >
              {(!report.museum ||
                report.museum.partial ||
                !report.achievements ||
                report.achievements.partial) && (
                <p className='jn-ca-note'>
                  {t('games.wendao.collectionAdvisor.partial')}
                </p>
              )}
              {report.museum && <Museum museum={report.museum} t={t} />}
              {(report.damage != null ||
                report.basinBonus > 0 ||
                report.equipment ||
                report.beasts) && <Bonuses report={report} t={t} />}
              {report.achievements && (
                <Milestones achievements={report.achievements} t={t} />
              )}
            </div>
          )}
        </div>
      </section>
    );
  },
);

export default CollectionAdvisorPanel;
