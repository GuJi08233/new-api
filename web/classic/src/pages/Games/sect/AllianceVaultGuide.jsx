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
import {
  AlertTriangle,
  Check,
  Gem,
  PackageCheck,
  Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AllianceVaultAdvisorPanel from './AllianceVaultAdvisorPanel';
import { buildAllianceVaultGuide } from './alliance_vault_guide';
import './alliance_vault_guide.css';

const ITEM_TEXT = {
  essence: 'wendao.allianceVaultGuide.item.essence',
  qi: 'wendao.allianceVaultGuide.item.qi',
  break: 'wendao.allianceVaultGuide.item.break',
  zhuguo: 'wendao.allianceVaultGuide.item.fruit',
  lotus: 'wendao.allianceVaultGuide.item.lotus',
};

const SOURCE_TEXT = {
  donate: 'wendao.allianceVaultGuide.source.donate',
  assist: 'wendao.allianceVaultGuide.source.assist',
  gift: 'wendao.allianceVaultGuide.source.gift',
  mentor: 'wendao.allianceVaultGuide.source.mentor',
  wish: 'wendao.allianceVaultGuide.source.wish',
  astrolabe: 'wendao.allianceVaultGuide.source.astrolabe',
  bounty: 'wendao.allianceVaultGuide.source.bounty',
  banquet: 'wendao.allianceVaultGuide.source.banquet',
  attack: 'wendao.allianceVaultGuide.source.attack',
};

const formatNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number)
    ? Math.max(0, Math.floor(number)).toLocaleString()
    : '0';
};

const itemTextKey = (item) =>
  ITEM_TEXT[item.item] ||
  ITEM_TEXT[item.kind] ||
  'wendao.allianceVaultGuide.item.unknown';

function itemLabel(item, t) {
  return t(itemTextKey(item));
}

function sourceLabel(source, t) {
  return t(
    SOURCE_TEXT[source.id] || 'wendao.allianceVaultGuide.source.unknown',
  );
}

function stockLabel(item, t) {
  if (item.needHero) return t('wendao.allianceVaultGuide.item.needHero');
  if (item.stockUnknown)
    return t('wendao.allianceVaultGuide.item.stockUnknown');
  if (item.stockFull) return t('wendao.allianceVaultGuide.item.full');
  if (item.stockOverflow) return t('wendao.allianceVaultGuide.item.overflow');
  if (item.stock == null || item.stockCapacity == null)
    return t('wendao.allianceVaultGuide.item.stockUnknown');
  return t('wendao.allianceVaultGuide.item.stock', {
    have: formatNumber(item.stock),
    cap: formatNumber(item.stockCapacity),
  });
}

function sourceDetail(source, t) {
  if (!source.available)
    return t('wendao.allianceVaultGuide.source.unavailable');
  if (source.totalContribution <= 0)
    return t('wendao.allianceVaultGuide.source.noDirect');
  return t('wendao.allianceVaultGuide.source.contribution', {
    n: formatNumber(source.totalContribution),
  });
}

function VaultDetails({
  allianceLevel = 0,
  contribution = 0,
  vault,
  sectRes,
  sectPills,
  sectRare,
  heroEssence,
  hasHero = true,
  assistUsed = 0,
  assistLimit = 3,
  assistedIds,
  members,
  self,
  gift,
  mentor,
  wish,
  astrolabe,
  bounties,
  banquet,
  boss,
  attackDay,
  day,
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const guide = useMemo(() => {
    if (!open) return null;
    return buildAllianceVaultGuide({
      allianceLevel,
      contribution,
      vault,
      res: sectRes,
      pills: sectPills,
      rare: sectRare,
      heroEssence,
      hasHero,
      assistUsed,
      assistLimit,
      assistedIds,
      members,
      self,
      gift,
      mentor,
      wish,
      astrolabe,
      bounties,
      banquet,
      boss,
      member: { attack_day: attackDay },
      day,
    });
  }, [
    open,
    allianceLevel,
    contribution,
    vault,
    sectRes,
    sectPills,
    sectRare,
    heroEssence,
    hasHero,
    assistUsed,
    assistLimit,
    assistedIds,
    members,
    self,
    gift,
    mentor,
    wish,
    astrolabe,
    bounties,
    banquet,
    boss,
    attackDay,
    day,
  ]);

  const joined =
    Number.isFinite(Number(allianceLevel)) && Number(allianceLevel) > 0;
  const summaryContribution = Number(contribution);
  const statusText = !joined
    ? t('wendao.allianceVaultGuide.notJoined')
    : guide?.allRedeemed
      ? t('wendao.allianceVaultGuide.allRedeemed')
      : (guide?.contribution ??
            (Number.isFinite(summaryContribution) && summaryContribution > 0
              ? summaryContribution
              : 0)) === 0
        ? t('wendao.allianceVaultGuide.zeroContribution')
        : t('wendao.allianceVaultGuide.statusReady');
  const activeSources =
    guide?.sources.filter((source) => source.available) || [];
  const directSources = activeSources.filter(
    (source) => source.totalContribution > 0 && source.direct !== false,
  );

  return (
    <details
      className='sc-alliance-vault-guide'
      data-testid='alliance-vault-guide'
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className='sc-alliance-vault-guide-title'>
          <Gem size={16} aria-hidden='true' />
          <span>
            <strong>{t('wendao.allianceVaultGuide.title')}</strong>
            <small>{t('wendao.allianceVaultGuide.subtitle')}</small>
          </span>
        </span>
        <span className='sc-alliance-vault-guide-summary'>
          {guide?.joined
            ? t('wendao.allianceVaultGuide.coverage', {
                covered: formatNumber(guide.coveredContribution),
                total: formatNumber(guide.totalCost),
                pct: guide.coveragePercent,
              })
            : statusText}
        </span>
      </summary>

      {open && guide && (
        <div className='sc-alliance-vault-guide-body'>
          {!guide.joined ? (
            <p className='sc-alliance-vault-guide-empty' role='status'>
              {t('wendao.allianceVaultGuide.notJoined')}
            </p>
          ) : (
            <>
              <div className='sc-alliance-vault-guide-stats'>
                <div>
                  <span>{t('wendao.allianceVaultGuide.contribution')}</span>
                  <strong>{formatNumber(guide.contribution)}</strong>
                </div>
                <div>
                  <span>{t('wendao.allianceVaultGuide.totalCost')}</span>
                  <strong>{formatNumber(guide.totalCost)}</strong>
                </div>
                <div>
                  <span>{t('wendao.allianceVaultGuide.shortfall')}</span>
                  <strong className={guide.shortfall ? 'is-short' : ''}>
                    {formatNumber(guide.shortfall)}
                  </strong>
                </div>
              </div>
              <div
                className='sc-alliance-vault-guide-progress'
                role='progressbar'
                aria-label={t('wendao.allianceVaultGuide.progress')}
                aria-valuemin='0'
                aria-valuemax='100'
                aria-valuenow={guide.coveragePercent}
              >
                <span style={{ width: `${guide.coveragePercent}%` }} />
              </div>
              <p className='sc-alliance-vault-guide-status'>{statusText}</p>

              <section>
                <h5>{t('wendao.allianceVaultGuide.recommendations')}</h5>
                {guide.recommendations.length === 0 ? (
                  <p className='sc-alliance-vault-guide-empty'>
                    {t('wendao.allianceVaultGuide.recommendationEmpty')}
                  </p>
                ) : (
                  <ol className='sc-alliance-vault-guide-items'>
                    {guide.recommendations.map((item) => (
                      <li
                        key={item.id}
                        className={
                          item.redeemable
                            ? ''
                            : item.stockFull || item.stockOverflow
                              ? 'is-full'
                              : 'is-blocked'
                        }
                      >
                        <div className='sc-alliance-vault-guide-item-main'>
                          <span className='sc-alliance-vault-guide-rank'>
                            {item.rank}
                          </span>
                          <div>
                            <strong>
                              {itemLabel(item, t)} × {formatNumber(item.amount)}
                            </strong>
                            <span>
                              {t('wendao.allianceVaultGuide.itemRemaining', {
                                remaining: formatNumber(item.remaining),
                                limit: formatNumber(item.weeklyLimit),
                              })}
                            </span>
                          </div>
                        </div>
                        <div className='sc-alliance-vault-guide-item-meta'>
                          <span>
                            {t('wendao.allianceVaultGuide.itemCost', {
                              n: formatNumber(item.cost),
                            })}
                          </span>
                          <span
                            className={
                              item.stockFull || item.stockOverflow
                                ? 'is-full'
                                : ''
                            }
                          >
                            {stockLabel(item, t)}
                          </span>
                          {item.redeemable ? (
                            <Check
                              size={15}
                              aria-label={t(
                                'wendao.allianceVaultGuide.itemAffordable',
                              )}
                            />
                          ) : (
                            <AlertTriangle
                              size={15}
                              aria-label={t(
                                'wendao.allianceVaultGuide.itemNeedContribution',
                              )}
                            />
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section>
                <h5>
                  <Sparkles size={15} aria-hidden='true' />
                  {t('wendao.allianceVaultGuide.sourcesTitle')}
                </h5>
                <p className='sc-alliance-vault-guide-note'>
                  {t('wendao.allianceVaultGuide.sourcesSubtitle')}
                </p>
                <ul className='sc-alliance-vault-guide-sources'>
                  {guide.sources.map((source) => (
                    <li
                      key={source.id}
                      className={
                        source.available ? 'is-available' : 'is-unavailable'
                      }
                    >
                      <span className='sc-alliance-vault-guide-source-icon'>
                        {source.available ? (
                          <PackageCheck size={15} aria-hidden='true' />
                        ) : (
                          <AlertTriangle size={15} aria-hidden='true' />
                        )}
                      </span>
                      <span className='sc-alliance-vault-guide-source-copy'>
                        <strong>{sourceLabel(source, t)}</strong>
                        <small>{sourceDetail(source, t)}</small>
                      </span>
                      <span className='sc-alliance-vault-guide-source-count'>
                        {source.available
                          ? source.unit === 'contribution'
                            ? t(
                                'wendao.allianceVaultGuide.sourceContribution',
                                {
                                  n: formatNumber(source.totalContribution),
                                },
                              )
                            : t('wendao.allianceVaultGuide.sourceTimes', {
                                n: formatNumber(source.remaining),
                              })
                          : t('wendao.allianceVaultGuide.sourceUnavailable')}
                      </span>
                    </li>
                  ))}
                </ul>
                {!directSources.length && guide.shortfall > 0 && (
                  <p className='sc-alliance-vault-guide-empty'>
                    {t('wendao.allianceVaultGuide.sourceNoAvailable')}
                  </p>
                )}
              </section>
            </>
          )}
        </div>
      )}
    </details>
  );
}

const AllianceVaultGuide = React.memo(function AllianceVaultGuide(props) {
  return (
    <>
      <AllianceVaultAdvisorPanel
        allianceLevel={props.allianceLevel}
        contribution={props.contribution}
        vault={props.vault}
        vaultBought={props.vaultBought}
        week={props.week}
        day={props.day}
        gameDay={props.gameDay}
        gameDayExpired={props.gameDayExpired}
        refreshRequired={props.refreshRequired}
        sectPills={props.sectPills}
        sectRare={props.sectRare}
        heroEssence={props.heroEssence}
        hasHero={props.hasHero}
      />
      <VaultDetails {...props} />
    </>
  );
});

export default AllianceVaultGuide;
