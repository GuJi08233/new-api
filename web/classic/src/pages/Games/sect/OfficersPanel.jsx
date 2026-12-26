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

import React, { useMemo } from 'react';
import { Button, Select } from '@douyinfe/semi-ui';
import {
  Award,
  BookOpen,
  FlaskConical,
  Shield,
  Sprout,
  UserMinus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OFFICER_POSTS } from './text';
import { realmLabel, useSectText } from './parts';
import OfficersAdvisorPanel from './OfficersAdvisorPanel';
import {
  hasOfficerRealm,
  officerAtHome,
  officerNameIndices,
  officerRoster,
  officersAdvisorView,
  snapshotOfficerBonus,
} from './officers_advisor';

const POST_ICONS = {
  teaching: BookOpen,
  alchemy: FlaskConical,
  garden: Sprout,
  guardian: Shield,
};

function bonusReadout(view, t) {
  const slot = snapshotOfficerBonus(view.post, view);
  switch (view.post) {
    case 'teaching':
      return slot.teaching_pct
        ? t('全宗修炼 +{{pct}}%', { pct: slot.teaching_pct })
        : '';
    case 'alchemy':
      return slot.alchemy_score || slot.alchemy_disc
        ? t('丹室品质 +{{score}} · 丹房折扣 -{{disc}}%', {
            score: slot.alchemy_score ?? '—',
            disc: slot.alchemy_disc ?? '—',
          })
        : '';
    case 'garden':
      return slot.garden_time_pct || slot.garden_yield
        ? t('生长 -{{time}}% · 收成 +{{yield}}%', {
            time: slot.garden_time_pct ?? '—',
            yield: slot.garden_yield ?? '—',
          })
        : '';
    case 'guardian':
      return slot.mission_pct || slot.combat_pct
        ? t('历练 +{{mission}}% · 斗法战力 +{{combat}}%', {
            mission: slot.mission_pct ?? '—',
            combat: slot.combat_pct ?? '—',
          })
        : '';
    default:
      return '';
  }
}

// 执事堂四席任命条：筑基以上、在宗且未受伤、未兼任其他执事的弟子可获任命；受伤或历练期间自动暂停。
const OfficersPanel = ({ sect, now, busy, act }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const view = officersAdvisorView(sect);
  const { disciples, officers, expeditionTeam, snapshotAt } = view;
  const { roster, slots, occupied, away } = useMemo(
    () => officerRoster({ disciples, officers, expeditionTeam, snapshotAt }),
    [disciples, officers, expeditionTeam, snapshotAt],
  );
  // Keep appointment controls independent of the advisor's scoring inputs.
  const options = [];
  for (const d of roster.values()) {
    if (
      !hasOfficerRealm(d) ||
      occupied.has(d.id) ||
      !officerAtHome(d, now ?? snapshotAt, away)
    )
      continue;
    const name = text.name(officerNameIndices(d.name)) || `#${d.id}`;
    options.push({
      value: d.id,
      label: `${name} · ${text.realms[d.realm] ?? '—'}`,
    });
  }
  const activeCount = slots.filter((slot) => slot.active).length;

  return (
    <section className='sc-officers' data-testid='sect-officers-panel'>
      <h4 className='sc-heading'>
        <Award size={16} />
        {t('执事堂')}
        <span className='sc-muted'>
          {t('在任 {{n}} / {{total}} · 筑基以上在宗弟子可任', {
            n: activeCount,
            total: OFFICER_POSTS.length,
          })}
        </span>
      </h4>
      <OfficersAdvisorPanel {...view} />
      <div className='sc-officers-grid'>
        {slots.map((slot) => {
          const Icon = POST_ICONS[slot.post] || Award;
          const meta = text.officers?.[slot.post];
          const holder = roster.get(slot.disciple_id);
          const readout = bonusReadout(slot, t);
          const stateCls = slot.active
            ? 'is-active'
            : slot.suspended
              ? 'is-suspended'
              : 'is-vacant';
          return (
            <div
              key={slot.post}
              className={`sc-officer-card ${stateCls}`}
              data-testid={`sect-officer-${slot.post}`}
            >
              <div className='sc-officer-head'>
                <span className='sc-officer-title'>
                  <Icon size={15} />
                  <strong>{meta?.name}</strong>
                </span>
                <span className={`sc-officer-state ${stateCls}`}>
                  {slot.active
                    ? t('生效中')
                    : slot.suspended
                      ? t('暂离暂停')
                      : t('空缺')}
                </span>
              </div>
              {slot.disciple_id ? (
                <>
                  <div className='sc-officer-holder'>
                    <strong>
                      {text.name(officerNameIndices(holder?.name)) ||
                        `#${slot.disciple_id}`}
                    </strong>
                    <span className='sc-muted'>
                      {Number.isSafeInteger(holder?.realm) &&
                        text.realms[holder.realm] &&
                        (Number.isSafeInteger(holder.layer) &&
                        holder.layer >= 1 &&
                        holder.layer <= 9
                          ? realmLabel(text, t, holder.realm, holder.layer)
                          : text.realms[holder.realm])}
                    </span>
                  </div>
                  {readout && (
                    <p
                      className={`sc-officer-bonus${slot.suspended ? ' is-paused' : ''}`}
                    >
                      {slot.suspended
                        ? t('（暂停）{{bonus}}', { bonus: readout })
                        : readout}
                    </p>
                  )}
                </>
              ) : (
                <p className='sc-muted sc-officer-desc'>{meta?.desc}</p>
              )}
              <div className='sc-officer-foot'>
                {!!slot.disciple_id && (
                  <Button
                    size='small'
                    type='tertiary'
                    theme='borderless'
                    icon={<UserMinus size={13} />}
                    disabled={busy}
                    onClick={() => act('vacate_officer', { post: slot.post })}
                  >
                    {t('卸任')}
                  </Button>
                )}
                {!holder && options.length > 0 && (
                  <Select
                    size='small'
                    className='sc-full-select'
                    aria-label={t('任命{{post}}', { post: meta?.name })}
                    placeholder={t('任命执事…')}
                    value={undefined}
                    disabled={busy}
                    onChange={(disciple) =>
                      act('appoint_officer', {
                        post: slot.post,
                        disciple: Number(disciple),
                      })
                    }
                    optionList={options}
                  />
                )}
                {!slot.disciple_id && !options.length && (
                  <span className='sc-muted'>{t('暂无可任筑基弟子')}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

export default OfficersPanel;
