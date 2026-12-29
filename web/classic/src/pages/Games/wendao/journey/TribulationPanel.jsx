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

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Check,
  ChevronDown,
  CloudLightning,
  Orbit,
  Shield,
  Snowflake,
  Star,
  Sun,
  Zap,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import TribulationPrepCard from './TribulationPrepCard';
import './tribulation.css';
import { tribulationPanelSnapshot } from './tribulation_advisor';
import TribulationAdvisorPanel from './TribulationAdvisorPanel';
import TribulationWardCard from './TribulationWardCard';

const sigils = [CloudLightning, Zap, Sun, Snowflake, Star, Orbit];

function Preparation({ view, pills, stone, busy, onStart }) {
  const { t } = useTranslation();
  const [item, setItem] = useState('');
  const heal = pills?.heal;
  const noPill = !heal || !view.ward_bonus;
  const noStone =
    !view.ward_bonus ||
    !Number.isSafeInteger(stone) ||
    !view.ward_stone ||
    stone < view.ward_stone;
  const unavailable =
    (item === 'heal' && noPill) || (item === 'stone' && noStone);
  return (
    <>
      <p>{t('wendao.tribulation.ward', { bonus: view.ward_bonus })}</p>
      <div className='jn-thunder-pair'>
        <button
          type='button'
          data-prep='heal'
          aria-pressed={item === 'heal'}
          disabled={busy || (noPill && item !== 'heal')}
          onClick={() => setItem(item === 'heal' ? '' : 'heal')}
        >
          {t('wendao.tribulation.pill', { n: heal ?? 0 })}
        </button>
        <button
          type='button'
          data-prep='stone'
          aria-pressed={item === 'stone'}
          disabled={busy || (noStone && item !== 'stone')}
          onClick={() => setItem(item === 'stone' ? '' : 'stone')}
        >
          {t('wendao.tribulation.stone', { n: view.ward_stone })}
        </button>
      </div>
      <button
        className='jn-thunder-start'
        data-prep='steady'
        type='button'
        disabled={busy || unavailable}
        onClick={() => onStart(item)}
      >
        {item
          ? t('wendao.tribulation.startWard')
          : t('wendao.tribulation.start')}
      </button>
    </>
  );
}

function StrikeChoices({ trial, busy, onStrike }) {
  const { t } = useTranslation();
  const choices = [
    {
      option: 'body',
      label: t('wendao.tribulation.body'),
      Icon: Zap,
      pct: trial.body_chance,
      gain: 2,
    },
    {
      option: 'steady',
      label: t('wendao.tribulation.steady'),
      Icon: Shield,
      pct: 100,
      gain: 1,
    },
  ];
  return (
    <>
      <div className='jn-thunder-sky' key={trial.strike}>
        <div className='jn-thunder-bolt' aria-hidden>
          <svg viewBox='0 0 320 56' preserveAspectRatio='none'>
            <path d='M22 0 59 21 51 23 110 50 70 22 79 20Z M311 0 247 17 260 23 211 50 277 22 269 18Z' />
            <path
              d='M61 24 34 26 38 33 4 49M252 21 286 29 279 32 309 51'
              fill='none'
              stroke='currentColor'
            />
          </svg>
        </div>
        <strong>{t(`wendao.tribulation.strike.${trial.strike}`)}</strong>
      </div>
      {trial.warded && (
        <span className='jn-thunder-ward'>
          <Shield size={13} aria-hidden />
          {t('wendao.tribulation.warded')}
        </span>
      )}
      <div className='jn-thunder-pair'>
        {choices.map(({ option, label, Icon, pct, gain }) => (
          <button
            key={option}
            type='button'
            className={`is-${option}`}
            data-prep={option}
            disabled={busy}
            onClick={() => onStrike(option)}
          >
            <Icon size={18} aria-hidden />
            <strong>{label}</strong>
            {t('wendao.tribulation.odds', { pct, n: gain })}
          </button>
        ))}
      </div>
    </>
  );
}

export default function TribulationPanel({
  realm,
  view: rawView,
  prep: rawPrep,
  wardApi,
  onWardRefresh,
  onGo,
  pills: rawPills,
  stone,
  now,
  busy,
  act,
}) {
  const { t } = useTranslation();
  const [selection, setSelection] = useState(null);
  const rite = useRef(null);
  const open = Boolean(selection);
  const snapshot = useMemo(
    () => tribulationPanelSnapshot(realm, rawView, rawPrep, rawPills),
    [realm, rawView, rawPrep, rawPills],
  );
  const { view, prep, pills, earned } = snapshot ?? {};
  const nextRealm = prep && !prep.locked && !prep.complete ? prep.realm : realm;
  const selected = selection?.realm || nextRealm;
  const prepare = useCallback(
    (tip) => setSelection({ realm: nextRealm, tip }),
    [nextRealm],
  );
  // 建议只定位操作，布阵、开劫与应雷仍由玩家确认。
  useEffect(() => {
    if (selection?.tip) {
      rite.current?.querySelector(`[data-prep="${selection.tip}"]`)?.focus();
    }
  }, [selection]);
  if (!snapshot) return null;
  const trial = view.trials[selected - 1];
  const seal = trial?.seal;
  const strike = trial?.strike;
  const readyAt = trial?.ready_at;
  const passed = seal ? 3 : strike ? strike - 1 : 0;
  const validClock = Number.isSafeInteger(now) && now >= 0;
  const waiting = readyAt > 0 && (!validClock || readyAt > now);
  const actionable =
    open &&
    !seal &&
    selected <= realm &&
    trial &&
    trial.step !== null &&
    trial.temper !== null &&
    strike !== null &&
    readyAt !== null &&
    typeof trial.warded === 'boolean' &&
    (strike ? !readyAt && trial.body_chance !== null : !trial.warded);
  const quote = {
    expected_realm: realm,
    expected_step: trial?.step,
    index: selected,
  };
  return (
    <section className='jn-thunder' aria-label={t('wendao.tribulation.title')}>
      <button
        type='button'
        className='jn-thunder-heading'
        aria-expanded={open}
        disabled={!realm}
        onClick={() => setSelection(open ? null : { realm: nextRealm })}
      >
        <Zap size={20} aria-hidden />
        <strong>{t('wendao.tribulation.title')}</strong>
        <span>{t('wendao.tribulation.seals', { n: earned })}</span>
        {realm > 0 && <ChevronDown size={16} aria-hidden />}
      </button>
      <div className='jn-thunder-sigils'>
        {view.trials.map((entry, i) => {
          const Sigil = sigils[i];
          const name = t(`wendao.tribulation.realm.${i + 1}`);
          const label = entry.seal
            ? t('wendao.tribulation.lit', { name })
            : name;
          return (
            <button
              key={i}
              type='button'
              title={label}
              aria-label={label}
              aria-pressed={selected === i + 1}
              disabled={i >= realm || busy}
              className={entry.seal ? 'is-lit' : ''}
              onClick={() => setSelection({ realm: i + 1 })}
            >
              <Sigil size={18} aria-hidden />
              {entry.seal && <Check size={11} aria-hidden />}
            </button>
          );
        })}
      </div>
      {!realm ? (
        <p>{t('wendao.tribulation.unlock')}</p>
      ) : (
        <div className='jn-thunder-status' aria-live='polite'>
          <strong>{t(`wendao.tribulation.realm.${selected}`)}</strong>
          <span>{t('wendao.tribulation.temper', { n: trial?.temper })}</span>
          <div
            className='jn-thunder-track'
            role='progressbar'
            aria-label={t('wendao.tribulation.title')}
            aria-valuemin={0}
            aria-valuenow={passed}
            aria-valuemax={3}
          >
            {[1, 2, 3].map((n) => (
              <i key={n} className={n <= passed ? 'is-passed' : ''} />
            ))}
          </div>
        </div>
      )}
      {prep && (!open || selected === prep.realm || prep.complete) && (
        <TribulationPrepCard
          prep={prep}
          wardBonus={view.ward_bonus}
          busy={busy}
          waiting={waiting}
          onPrepare={prepare}
          onGo={onGo}
        />
      )}
      {open && (seal || actionable) && (
        <div className='jn-thunder-rite' ref={rite}>
          {seal ? (
            <div role='status' className='jn-thunder-victory'>
              <strong>
                {seal.perfect
                  ? t('wendao.tribulation.perfect')
                  : t('wendao.tribulation.complete')}
              </strong>
              <span>
                {t('wendao.tribulation.loot', {
                  stone: seal.stone,
                  essence: seal.essence,
                  rare: seal.lingzhi,
                })}
              </span>
            </div>
          ) : (
            <>
              <p>{t('wendao.tribulation.rule')}</p>
              {readyAt > 0 && (
                <p role='status' className='jn-thunder-failed'>
                  {t('wendao.tribulation.failed')}{' '}
                  {waiting &&
                    validClock &&
                    t('wendao.tribulation.cooldown', { n: readyAt - now })}
                </p>
              )}
              {strike > 0 ? (
                <StrikeChoices
                  trial={trial}
                  busy={busy}
                  onStrike={(option) =>
                    act('tribulation_strike', { ...quote, option })
                  }
                />
              ) : (
                !waiting && (
                  <Preparation
                    key={selected}
                    view={view}
                    pills={pills}
                    stone={stone}
                    busy={busy}
                    onStart={(item) =>
                      act('tribulation_start', { ...quote, item })
                    }
                  />
                )
              )}
            </>
          )}
          <p>
            {t('wendao.tribulation.perSeal')} ·{' '}
            {t('wendao.tribulation.bonus', {
              hp: view.seal_hp,
              damage: view.seal_damage,
            })}
          </p>
        </div>
      )}
      <TribulationAdvisorPanel
        realm={realm}
        selected={selected}
        view={view}
        prep={prep}
        pills={pills}
        stone={stone}
        waiting={waiting}
      />
      <TribulationWardCard
        get={wardApi?.get}
        post={wardApi?.post}
        onRefresh={onWardRefresh}
        busy={busy}
      />
    </section>
  );
}
