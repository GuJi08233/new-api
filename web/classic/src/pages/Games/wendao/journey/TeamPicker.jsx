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

import React from 'react';
import { Button } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { REGION_IDS } from '../duel/text';
import { ElementTag, realmLabel, useSectText } from '../../sect/parts';
import { bestCompanions, companionBonusSummary } from './text';

// readyTeam 是开战时真正带得上的弟子：选了以后又外出或受伤的去掉。
export const readyTeam = (team, companions) =>
  team.filter((id) => companions.some((d) => d.id === id && d.ready));

// 随行弟子：最多 max 名，给本场斗法加成；外出或受伤的不能选。地图节点、问心阶与周天试炼共用。
const TeamPicker = ({ companions, max, team, onChange }) => {
  const { t } = useTranslation();
  const sectText = useSectText();
  const best = bestCompanions(companions, max);
  const active = readyTeam(team, companions);
  const bonus = companionBonusSummary(active, companions);
  const isBestPicked =
    best.length > 0 &&
    active.length === best.length &&
    best.every((id) => active.includes(id));

  const toggle = (id) => {
    if (team.includes(id)) {
      onChange(team.filter((member) => member !== id));
      return;
    }
    if (team.length < max) onChange([...team, id]);
  };
  return (
    <div className='jn-team'>
      <span className='jn-reward-label'>
        {t('随行弟子（最多 {{n}} 名，提供斗法加成）', { n: max })}
      </span>
      {best.length > 0 && (
        <Button
          size='small'
          type='tertiary'
          onClick={() => onChange(isBestPicked ? [] : best)}
        >
          {isBestPicked ? t('清空') : t('选最强')}
        </Button>
      )}
      {active.length > 0 && bonus && (
        <span className='jn-team-bonus'>
          {t('随行加成：伤害 +{{damage}}% · 生命 +{{hp}}', bonus)}
        </span>
      )}
      {companions.length === 0 && (
        <span className='jn-muted'>{t('宗门里还没有弟子')}</span>
      )}
      {companions.map((d) => {
        const picked = team.includes(d.id);
        const outpost =
          d.outpost && sectText.regions[REGION_IDS[d.outpost]]?.name;
        return (
          <button
            type='button'
            key={d.id}
            className={picked ? 'jn-member is-picked' : 'jn-member'}
            disabled={!d.ready}
            aria-pressed={picked}
            onClick={() => toggle(d.id)}
          >
            {d.element != null && <ElementTag element={d.element} />}
            <strong>{sectText.name(d.name).trim() || `#${d.id}`}</strong>
            <span>
              {d.ready
                ? d.realm == null
                  ? '—'
                  : realmLabel(sectText, t, d.realm, d.layer ?? '—')
                : outpost
                  ? t('驻守{{region}}下院', { region: outpost })
                  : t('外出或受伤')}
            </span>
          </button>
        );
      })}
    </div>
  );
};

export default TeamPicker;
