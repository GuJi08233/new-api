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

import React, { useContext, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getEquipQualityText } from '../cave/text';
import { WendaoPanelContext } from '../context';
import TransmogAdvisorPanel from './TransmogAdvisorPanel';
import TransmogCodexAdvisorPanel from './TransmogCodexAdvisorPanel';
import {
  readAffixCodex,
  readGearField,
  readTransmogView,
} from './transmog_advisor';
import './transmog_codex.css';

// Each motif is one side of the blade, reflected across the fuller.
const motifs = {
  azure_frost:
    'M39 17 28 45 25 31 21 49 31 66 28 53 32 56ZM16 36l-4 9 4 9 2-10Z',
  crimson_flame:
    'M37 12C41 34 21 34 26 53Q31 42 37 41Q29 56 40 66C14 60 10 44 20 27Q19 40 23 40Q34 24 37 12Z',
  violet_thunder: 'M39 12 14 49 26 46 19 68 39 39 28 41ZM24 17 13 31 20 29Z',
  abyss_mist:
    'M40 14A29 29 0 0 0 31 72Q7 48 40 14ZM6 57Q20 41 40 47Q16 48 6 57ZM14 61Q29 48 42 54Q28 53 14 61Z',
  jade_bamboo:
    'M34 76Q26 39 14 29Q33 44 36 76ZM30 49Q32 32 39 22Q39 38 30 49ZM27 50Q15 48 9 38Q25 42 27 50ZM29 60Q14 61 9 53Q24 52 29 60ZM24 38Q15 32 16 19Q25 28 24 38Z',
  star_river:
    'M26 17 29 30 39 33 29 36 26 49 23 36 13 33 23 30ZM17 47 19 53 24 55 19 57 17 64 15 57 10 55 15 53ZM12 71Q19 61 43 50Q25 62 12 71Z',
};

export function transmogName(t, id) {
  if (typeof id !== 'string' || !Object.hasOwn(motifs, id)) return '';
  return t(`wendao.transmog.skin.${id}`);
}

export function TransmogBadge({ id }) {
  if (typeof id !== 'string' || !Object.hasOwn(motifs, id)) return null;
  return (
    <span className='wd-tm-badge' data-skin={id} aria-hidden='true'>
      <svg viewBox='0 0 96 96' fill='currentColor'>
        <g fill='none' stroke='currentColor'>
          <circle cx='48' cy='48' r='44' opacity='.42' />
          <circle cx='48' cy='48' r='39' strokeDasharray='1 4' opacity='.65' />
          <path d='M6 48 48 6 90 48 48 90Z' opacity='.27' />
        </g>
        <path d={motifs[id]} />
        <path d={motifs[id]} transform='translate(96 0) scale(-1 1)' />
        <path d='M48 4 41 24 43 63H53L55 24Z' />
        <path d='M48 4 41 24 43 63H48Z' fill='#fff' />
        <path d='M48 19 51 27 48 54 45 27Z' fill='#112539' />
        <path d='M45 66H51V83L48 89 45 83Z' fill='#ffe3a6' />
        <path
          d='M27 59 42 63 48 57 54 63 69 59 60 68 54 67 48 73 42 67 36 68Z'
          fill='#ffe3a6'
        />
        <path d='M48 61 52 65 48 69 44 65Z' fill='#17314a' />
        <path d='M45 75H51M45 79H51' stroke='#875931' strokeWidth='2' />
      </svg>
    </span>
  );
}

function AffixCodex({ codex, done, total }) {
  const { t } = useTranslation();
  const qualities = getEquipQualityText(t);
  const rareTotal = codex.families.filter((family) => family.rare).length;
  return (
    <div className='wd-tm-codex'>
      <div className='wd-tm-row'>
        <strong>{t('wendao.transmog.codex')}</strong>
        <b>
          {done} / {total}
        </b>
      </div>
      <progress
        value={done}
        max={total}
        aria-label={t('wendao.transmog.codex')}
      />
      <p>{t('wendao.transmog.scope')}</p>
      <div className='wd-tm-row'>
        <span>
          {t('wendao.transmog.families')} · {codex.family_count}/
          {codex.families.length}
        </span>
        <span className='wd-tm-rare'>
          ✦ {t('wendao.transmog.rare')} · {codex.rare_count}/{rareTotal}
        </span>
      </div>
      <ul>
        {codex.families.map(({ stat, count, rare }) => (
          <li key={stat} className={count > 0 ? 'is-found' : ''}>
            <span>
              {rare && (
                <span
                  className='wd-tm-rare'
                  aria-label={t('wendao.transmog.rare')}
                >
                  ✦{' '}
                </span>
              )}
              {t(`wendao.transmog.affix.${stat}`)}
            </span>
            <b>{count}</b>
          </li>
        ))}
      </ul>
      <div>
        {t('wendao.transmog.qualities')} · {codex.quality_count}/
        {codex.qualities.length}
      </div>
      <ul>
        {codex.qualities.map((count, index) => (
          <li key={index} className={count > 0 ? 'is-found' : ''}>
            <span>{qualities[index]}</span>
            <b>{count}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function TransmogCodexPanel(props) {
  const rawView = readGearField(props, 'view');
  const rawCodex = readGearField(props, 'codex');
  const balance = readGearField(props, 'stone');
  const busy = readGearField(props, 'busy');
  const act = readGearField(props, 'act');
  const { t } = useTranslation();
  const panel = useContext(WendaoPanelContext);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const page = useMemo(() => {
    if (!open) return null;
    return {
      pageKey: readGearField(panel, 'panelKey'),
      isActive: readGearField(panel, 'isActive') === true,
    };
  }, [open, panel]);
  const { view, skinSources } = useMemo(() => {
    const skinSources = new Set();
    return { view: readTransmogView(rawView, skinSources), skinSources };
  }, [rawView]);
  const codex = useMemo(
    () => readAffixCodex(rawCodex, skinSources),
    [rawCodex, skinSources],
  );
  if (!view.skins.length) return null;

  const { equipped, skins } = view;
  const stone = Number.isSafeInteger(balance) && balance >= 0 ? balance : 0;
  const selected =
    skins.find((skin) => skin.id === (preview || equipped)) || skins[0];
  const wearing = selected.id === equipped;
  const paid = !selected.unlocked && selected.stone > 0;
  const short = paid && stone < selected.stone;
  const blocked =
    pending || busy || typeof act !== 'function' || wearing || short;
  const done = codex && codex.family_count + codex.quality_count;
  const total = codex && codex.families.length + codex.qualities.length;

  let label;
  if (pending) label = t('wendao.transmog.pending');
  else if (wearing) label = t('wendao.transmog.equipped');
  else if (selected.unlocked) label = t('wendao.transmog.equip');
  else if (paid) label = t('wendao.transmog.buy', { n: selected.stone });
  else label = t('wendao.transmog.unlock');

  const apply = async () => {
    if (blocked || inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      const fields = { item: selected.id };
      if (paid) fields.option = 'stone';
      await act(
        selected.unlocked ? 'transmog_equip' : 'transmog_unlock',
        fields,
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  return (
    <section className='wd-tm'>
      <button
        type='button'
        className='wd-tm-toggle'
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <TransmogBadge id={equipped} />
        <span>
          <strong>{t('wendao.transmog.title')}</strong>
          <span>
            {transmogName(t, equipped)}
            {codex && (
              <>
                {equipped && ' · '}
                {t('wendao.transmog.codex')} {done}/{total}
              </>
            )}
          </span>
        </span>
        <span aria-hidden='true'>{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className='wd-tm-body'>
          <div className='wd-tm-preview' aria-live='polite'>
            <TransmogBadge key={selected.id} id={selected.id} />
            <div>
              <strong>{transmogName(t, selected.id)}</strong>
              {selected.target > 0 ? (
                <p>
                  {t(`wendao.transmog.goal.${selected.id}`)} ·{' '}
                  {selected.progress ?? '—'}/{selected.target}
                </p>
              ) : (
                <p>{t('wendao.transmog.default')}</p>
              )}
              {short && (
                <p className='wd-tm-short'>
                  {t('wendao.transmog.short', { n: selected.stone - stone })}
                </p>
              )}
              <button
                type='button'
                className='wd-tm-apply'
                disabled={blocked}
                onClick={apply}
              >
                {label}
              </button>
            </div>
          </div>
          <div
            className='wd-tm-gallery'
            role='group'
            aria-label={t('wendao.transmog.preview')}
          >
            {skins.map((skin) => {
              let status;
              if (skin.id === equipped) status = t('wendao.transmog.equipped');
              else if (skin.unlocked) status = t('wendao.transmog.owned');
              else if (skin.stone === 0) status = t('wendao.transmog.free');
              else status = `${skin.progress}/${skin.target}`;
              return (
                <button
                  key={skin.id}
                  type='button'
                  aria-pressed={skin.id === selected.id}
                  disabled={pending}
                  onClick={() => setPreview(skin.id)}
                >
                  <TransmogBadge id={skin.id} />
                  <span>{transmogName(t, skin.id)}</span>
                  <small>{status}</small>
                </button>
              );
            })}
          </div>
          <p>{t('wendao.transmog.hint')}</p>
          <TransmogAdvisorPanel view={view} codex={codex} stone={stone} />
          <TransmogCodexAdvisorPanel
            view={view}
            codex={codex}
            skinId={selected.id}
            pageKey={page.pageKey}
            isActive={page.isActive}
          />
          {codex && <AffixCodex codex={codex} done={done} total={total} />}
        </div>
      )}
    </section>
  );
}
