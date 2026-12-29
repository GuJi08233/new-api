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
import {
  Check,
  ChevronDown,
  Gem,
  Leaf,
  Snowflake,
  Sparkles,
  Star,
  Sunset,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import SectThemeAdvisorPanel from './SectThemeAdvisorPanel';
import { readSectThemeHeader, readSectThemeView } from './sect_theme_advisor';

const SEALS = {
  bamboo: Leaf,
  crimson: Sunset,
  frost: Snowflake,
  starlight: Sparkles,
};

const SectThemeOption = ({ spec, view, busy, act }) => {
  const { t } = useTranslation();
  const detailsId = useId();
  const { key, owned, minHall, cost } = spec;
  const name = t(`wendao.sectTheme.name.${key}`);
  const current = view.active === key;
  const hallLocked = !owned && view.canCompare && view.hall < minHall;
  const shortStone = !owned && view.canCompare && view.res.stone < cost.stone;
  const shortRep = !owned && view.canCompare && view.res.rep < cost.rep;
  const short = shortStone || shortRep;
  const disabled =
    busy || current || (!owned && (!view.canCompare || hallLocked || short));
  let label = t('wendao.sectTheme.unlock');
  if (current) label = t('wendao.sectTheme.current');
  else if (owned) label = t('wendao.sectTheme.apply');
  else if (short && !hallLocked) label = t('wendao.sectTheme.short');
  return (
    <div className='sc-theme-option' data-swatch={key} aria-current={current}>
      <span className='sc-theme-landscape' aria-hidden='true' />
      <strong>{name}</strong>
      <div id={detailsId} className='sc-theme-details'>
        {owned ? (
          <span>{t(`wendao.sectTheme.scene.${key}`)}</span>
        ) : (
          <>
            <span className={hallLocked ? 'is-short' : undefined}>
              {t('wendao.sectTheme.hall', { level: minHall })}
            </span>
            <span className='sc-theme-cost na-tabular-nums'>
              <span
                className={shortStone ? 'is-short' : undefined}
                title={t('灵石')}
              >
                <Gem size={13} aria-hidden />
                <span className='sr-only'>{t('灵石')}</span>
                {cost.stone}
              </span>
              <span
                className={shortRep ? 'is-short' : undefined}
                title={t('声望')}
              >
                <Star size={13} aria-hidden />
                <span className='sr-only'>{t('声望')}</span>
                {cost.rep}
              </span>
            </span>
          </>
        )}
      </div>
      <button
        className='sc-theme-action'
        type='button'
        aria-label={`${label} · ${name}`}
        aria-describedby={detailsId}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          act(owned ? 'set_sect_theme' : 'unlock_sect_theme', { key });
        }}
      >
        {current && <Check size={14} aria-hidden />}
        {label}
      </button>
    </div>
  );
};

const SectThemePanel = ({ sect, themeHeader, hall, busy, act }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const header = useMemo(
    () => (themeHeader === undefined ? readSectThemeHeader(sect) : themeHeader),
    [sect, themeHeader],
  );
  const view = useMemo(
    () => (open ? readSectThemeView(sect, hall, header) : null),
    [open, sect, hall, header],
  );
  if (!header) return null;

  const active = header.active;
  const Seal = SEALS[active];

  return (
    <section className='sc-theme-panel'>
      <button
        type='button'
        className='sc-theme-toggle'
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((expanded) => !expanded)}
      >
        <span className='sc-theme-seal' aria-hidden='true'>
          <Seal size={19} />
        </span>
        <span className='sc-theme-title'>
          <strong>{t('wendao.sectTheme.title')}</strong>
          <span>{t(`wendao.sectTheme.name.${active}`)}</span>
        </span>
        <span className='sc-theme-landscape' aria-hidden='true' />
        <ChevronDown className='sc-theme-chevron' size={16} aria-hidden />
      </button>
      <div id={panelId} hidden={!open}>
        {open && (
          <>
            <p className='sc-theme-hint'>{t('wendao.sectTheme.hint')}</p>
            <SectThemeAdvisorPanel sect={view} />
            <div className='sc-theme-grid'>
              {view.options.map((spec) => (
                <SectThemeOption
                  key={spec.key}
                  spec={spec}
                  view={view}
                  busy={busy}
                  act={act}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
};

export default React.memo(SectThemePanel);
