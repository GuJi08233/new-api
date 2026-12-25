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

import React, { useEffect } from 'react';
import { Button } from '@douyinfe/semi-ui';
import { ArrowUpCircle, Compass, Map, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CostChips, canAfford, realmLabel, useSectText } from './parts';
import { REGION_IDS } from '../wendao/duel/text';
import OutpostAdvisorPanel from './OutpostAdvisorPanel';
import { outpostAdvisorView } from './outpost_advisor';

const list = (value) => (Array.isArray(value) ? value : []);

const formattedRate = (value) =>
  (Number.isFinite(value) && value >= 0 ? value : 0).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  });

const OutpostCard = ({ outpost, sect, now, busy, act, text, t }) => {
  const region = outpost.region;
  const regionId = REGION_IDS[region];
  const regionText = text.regions[regionId];
  const reachHint =
    regionId === 'guixu'
      ? t('归墟海下院（需主殿 5 级并过退潮礁滩）')
      : t('先在历练中通过这个地域的任意节点');
  const slots = outpost.slots || 2;
  const level = outpost.built ? outpost.level || 1 : 0;
  const maxLevel = outpost.max_level || 3;
  const yieldPct = outpost.yield_pct || 100;
  const disciples = list(sect.disciples);
  const members = list(outpost.members)
    .map((id) => disciples.find((d) => d?.id === id))
    .filter(Boolean);
  const hall =
    list(sect.buildings).find((building) => building?.key === 'hall')?.level ||
    0;
  const currentNow = Number.isSafeInteger(now) ? now : 0;
  const candidates = disciples.filter(
    (d) =>
      d?.mission === 0 &&
      (d.outpost === undefined || d.outpost === 0) &&
      Number.isSafeInteger(d.injured) &&
      d.injured >= 0 &&
      d.injured <= currentNow &&
      d.realm >= (outpost.min_realm || 1) &&
      !list(outpost.busy).includes(d.id),
  );
  const canBuild =
    outpost.reached &&
    !outpost.built &&
    hall >= outpost.hall_need &&
    outpost.cost &&
    canAfford(outpost.cost, sect.res);
  const hasUpgrade =
    outpost.built && level < maxLevel && Boolean(outpost.upgrade_cost);
  const hallBlocked =
    hasUpgrade && outpost.upgrade_hall && hall < outpost.upgrade_hall;
  const canUpgrade =
    hasUpgrade && !hallBlocked && canAfford(outpost.upgrade_cost, sect.res);

  return (
    <section
      id={`sc-outpost-${region}`}
      className={`sc-outpost${outpost.built ? ' is-built' : ''}`}
    >
      <header className='sc-outpost-head'>
        <div>
          <h3>
            <Map size={16} /> {regionText?.name}
          </h3>
          <p className='sc-muted'>
            {outpost.reached ? t('已到达，可在这里经营下院') : reachHint}
          </p>
        </div>
        {outpost.built && (
          <span className='sc-outpost-lv'>
            {t('{{level}}/{{max}} 级', { level, max: maxLevel })} ·{' '}
            {t('产出 {{pct}}%', { pct: yieldPct })}
          </span>
        )}
      </header>
      {!outpost.built ? (
        <div className='sc-outpost-build'>
          <p className='sc-building-desc'>
            {t(
              '主殿 {{hall}} 级后可建一座下院，最多驻守 {{slots}} 名筑基弟子。',
              {
                hall: outpost.hall_need,
                slots,
              },
            )}
          </p>
          <CostChips cost={outpost.cost} have={sect.res} />
          <Button
            size='small'
            theme='solid'
            disabled={busy || !canBuild}
            onClick={() => act('build', { region })}
          >
            {outpost.reached ? t('建起下院') : t('尚未到达')}
          </Button>
        </div>
      ) : (
        <>
          <div className='sc-outpost-rate'>
            <span>{t('下院每小时产出')}</span>
            <span className='na-tabular-nums'>
              {t('灵石 {{stone}} · 灵草 {{herb}} · 玄铁 {{ore}}', {
                stone: formattedRate(outpost.rate?.stone),
                herb: formattedRate(outpost.rate?.herb),
                ore: formattedRate(outpost.rate?.ore),
              })}
            </span>
          </div>

          <div className='sc-outpost-upgrade'>
            {hasUpgrade ? (
              <>
                <div className='sc-outpost-upgrade-diff'>
                  <ArrowUpCircle size={14} />
                  <span>
                    {t(
                      '扩建至 {{next}} 级：驻守 {{curSlots}} → {{nextSlots}} 名 · 产出 {{curYield}}% → {{nextYield}}%',
                      {
                        next: level + 1,
                        curSlots: slots,
                        nextSlots: outpost.next_slots || slots + 1,
                        curYield: yieldPct,
                        nextYield: outpost.next_yield_pct || yieldPct,
                      },
                    )}
                  </span>
                </div>
                <CostChips cost={outpost.upgrade_cost} have={sect.res} />
                <Button
                  size='small'
                  theme='solid'
                  disabled={busy || !canUpgrade}
                  onClick={() =>
                    act('upgrade', { region, target_level: level + 1 })
                  }
                >
                  {t('升至 {{level}} 级', { level: level + 1 })}
                </Button>
                {hallBlocked && (
                  <span className='sc-hint'>
                    {t('先把主殿升到 {{level}} 级', {
                      level: outpost.upgrade_hall,
                    })}
                  </span>
                )}
              </>
            ) : (
              <span className='sc-muted'>{t('下院已满级')}</span>
            )}
          </div>

          <div className='sc-outpost-members'>
            <h4>
              <Users size={15} />{' '}
              {t('驻守 {{n}} / {{slots}}', {
                n: members.length,
                slots,
              })}
            </h4>
            {members.map((d) => (
              <div className='sc-outpost-member' key={d.id}>
                <span>
                  {text.name(d.name)} · {realmLabel(text, t, d.realm, d.layer)}
                </span>
                <Button
                  size='small'
                  theme='borderless'
                  disabled={busy}
                  onClick={() =>
                    act('recall', {
                      region,
                      disciple: d.id,
                      token: d.outpost_token,
                    })
                  }
                >
                  {t('召回')}
                </Button>
              </div>
            ))}
            {members.length === 0 && (
              <p className='sc-muted'>{t('暂无驻守弟子，不产生下院资源。')}</p>
            )}
          </div>
          {members.length < slots && (
            <div className='sc-outpost-station'>
              <h4>
                <Users size={15} /> {t('可驻守弟子')}
              </h4>
              {candidates.length === 0 ? (
                <p className='sc-hint'>
                  {t(
                    '需要空闲、未受伤且已筑基的弟子；正在斗法的弟子需等结束。',
                  )}
                </p>
              ) : (
                candidates.map((d) => (
                  <div className='sc-outpost-member' key={d.id}>
                    <span>
                      {text.name(d.name)} ·{' '}
                      {realmLabel(text, t, d.realm, d.layer)}
                    </span>
                    <Button
                      size='small'
                      theme='solid'
                      disabled={busy}
                      onClick={() => act('station', { region, disciple: d.id })}
                    >
                      {t('派驻')}
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}
          <p className='sc-hint'>
            {t(
              '驻守弟子半速修炼，资源并入本宗；普通差事、服丹、突破和出战需先召回。',
            )}
          </p>
        </>
      )}
    </section>
  );
};

export default function Outposts({
  outposts,
  sect,
  occupied,
  now,
  busy,
  act,
  focus,
}) {
  const { t } = useTranslation();
  const text = useSectText();
  const ready = !!outposts;
  useEffect(() => {
    if (!ready || focus?.tab !== 'outposts' || !focus.region) return;
    document
      .getElementById(`sc-outpost-${focus.region}`)
      ?.scrollIntoView({ block: 'center' });
  }, [ready, focus]);
  if (!outposts || !sect || sect.founded === false) {
    return <p className='sc-hint'>{t('开宗立派后才能经营下院。')}</p>;
  }
  return (
    <div className='sc-outposts'>
      <div className='sc-heading'>
        <Compass size={16} />
        {t('异地下院')}
        <span className='sc-muted'>
          {t('建院后永久保留；驻守资源统一进入本宗库房。')}
        </span>
      </div>
      <div className='sc-outpost-total'>
        <strong>{t('下院合计')}</strong>
        <span className='na-tabular-nums'>
          {t('灵石 {{stone}} · 灵草 {{herb}} · 玄铁 {{ore}}', {
            stone: formattedRate(outposts.total?.stone),
            herb: formattedRate(outposts.total?.herb),
            ore: formattedRate(outposts.total?.ore),
          })}
        </span>
        <span className='sc-muted'>{t('每小时')}</span>
      </div>
      <OutpostAdvisorPanel
        {...outpostAdvisorView({ sect, outposts, occupied })}
      />
      {list(outposts.regions)
        .filter(
          (entry) =>
            Number.isInteger(entry?.region) &&
            entry.region > 0 &&
            REGION_IDS[entry.region],
        )
        .map((region) => (
          <OutpostCard
            key={region.region}
            outpost={{
              ...region,
              hall_need: region.build_hall ?? outposts.hall_need,
              min_realm: outposts.min_realm,
              slots: region.slots || outposts.slots,
              max_level: region.max_level || outposts.max_level || 3,
              busy: outposts.busy,
            }}
            sect={sect}
            now={now}
            busy={busy}
            act={act}
            text={text}
            t={t}
          />
        ))}
    </div>
  );
}
