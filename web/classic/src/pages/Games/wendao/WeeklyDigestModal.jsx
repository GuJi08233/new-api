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

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollText, Stamp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dailyField } from '../sect/daily';
import { getRealmNames } from '../sect/text';
import { useWendaoNow, useWendaoState } from './context';
import { getTitleNames } from './journey/text';
import { PhoneOverlay } from './Sheet';
import WeeklyDigestAdvisorPanel from './WeeklyDigestAdvisorPanel';
import { DIGEST_DEFAULTS, readWeeklyDigest } from './weekly_digest_advisor';
import './weekly_digest.css';

export const buildWeeklyDigestText = (digest, t) =>
  weeklyDigestView(readWeeklyDigest(digest), t).text;

function weeklyDigestView(snapshot, t) {
  const value = { ...DIGEST_DEFAULTS, ...snapshot };
  const realms = getRealmNames(t);
  const titles = value.title && getTitleNames(t);
  // The server can omit a long alliance name even for a current member.
  const hasAllianceData =
    value.alliance_level ||
    value.alliance_contribution ||
    value.alliance_week_damage ||
    value.alliance_week_attacks;
  const labels = {
    realm: Object.hasOwn(realms, value.realm)
      ? realms[value.realm]
      : t('wendao.digest.unknown'),
    title:
      titles && Object.hasOwn(titles, value.title)
        ? titles[value.title]
        : t('wendao.digest.noTitle'),
    alliance:
      value.alliance_name ||
      (hasAllianceData ? t('wendao.digest.unnamedAlliance') : ''),
    verdict: t(`wendao.digest.verdict.${value.verdict}`, {
      defaultValue: t('wendao.digest.verdict.steady'),
    }),
  };
  const lines = [
    t('wendao.digest.shareTitle'),
    t('wendao.digest.shareWeek', { week: value.week }),
    t('wendao.digest.shareRealm', {
      realm: labels.realm,
      layer: value.layer,
      title: labels.title,
    }),
    t('wendao.digest.shareVerdict', { verdict: labels.verdict }),
    t('wendao.digest.shareTower', {
      week: value.tower_week,
      best: value.tower_best,
    }),
    t('wendao.digest.shareCodex', {
      done: value.codex_done,
      total: value.codex_total || 50,
    }),
    t('wendao.digest.shareRoad', {
      points: value.road_points,
      max: value.road_max_points || 1000,
      tier: value.road_tier,
    }),
    t('wendao.digest.shareActivity', {
      points: value.activity,
      max: value.activity_max || 100,
      tree: value.spirit_tree_level,
    }),
  ];
  if (value.sect_name || value.sect_hall || value.sect_disciples) {
    lines.push(
      t('wendao.digest.shareSect', {
        sect: value.sect_name || t('wendao.digest.unnamedSect'),
        hall: value.sect_hall,
        disciples: value.sect_disciples,
        expeditions: value.expedition_clears,
        manuals: value.manuals,
      }),
    );
  }
  if (labels.alliance) {
    lines.push(
      t('wendao.digest.shareAlliance', {
        alliance: labels.alliance,
        level: value.alliance_level,
        contribution: value.alliance_contribution,
        damage: value.alliance_week_damage,
        attacks: value.alliance_week_attacks,
      }),
    );
  }
  return { value, labels, text: lines.join('\n') };
}

export const WeeklyDigestModal = ({
  open,
  onClose,
  digest: providedDigest,
}) => {
  const { t, i18n } = useTranslation();
  const load = open && providedDigest === undefined;
  // The weekly report also contains today's activity. Never show or copy
  // yesterday's response while a new one is in flight.
  const shell = useWendaoState();
  const sect = load && shell?.sectState?.sect;
  const hero = load && shell?.heroState?.hero;
  const midnight = useMemo(() => {
    // Daily reset and weekly settlement both use server-local midnight.
    // Keep the offset stable when tomorrow's snapshot replaces today's.
    const reset = dailyField(dailyField(sect, 'daily'), 'reset_at');
    if (Number.isSafeInteger(reset) && reset > 0) return reset % 86400;
    for (const key of ['weekly', 'tower']) {
      const ends = dailyField(dailyField(hero, key), 'ends');
      if (Number.isSafeInteger(ends) && ends > 0) return ends % 86400;
    }
    return 0;
  }, [sect, hero]);
  const day = useWendaoNow((now) =>
    load && Number.isSafeInteger(now)
      ? Math.floor((now - midnight) / 86400)
      : null,
  );
  const [response, setResponse] = useState(null);
  const result = response?.day === day ? response : null;

  useEffect(() => {
    if (!load) {
      setResponse(null);
      return undefined;
    }
    let active = true;
    import('../common/api')
      .then(
        ({ gameGet }) => active && gameGet('/api/game/wendao/digest', i18n.t),
      )
      .then((response) => {
        if (!active) return;
        const { data, error } = response;
        setResponse({
          day,
          data,
          error: typeof error === 'string' ? error : '',
        });
      })
      .catch(() => {
        if (active) setResponse({ day });
      });
    return () => {
      active = false;
    };
  }, [load, day, i18n]);

  const digest = load ? result?.data : providedDigest;
  // React can replay a render in Strict Mode. Only the child invokes the
  // retained reader, so both passes and language changes share one snapshot.
  const getSnapshot = useMemo(() => {
    if (!open || !digest) return null;
    let snapshot;
    return () => (snapshot ??= readWeeklyDigest(digest));
  }, [open, digest]);

  if (!open) return null;

  return (
    <WeeklyDigestDialog
      getSnapshot={getSnapshot}
      loading={load && !result}
      error={load && result?.error}
      onClose={onClose}
      t={t}
    />
  );
};

// Keyed by the share text so a pending copy cannot update a different digest.
function WeeklyDigestCopy({ text, t }) {
  const [copyState, setCopyState] = useState('');
  const fallbackRef = useRef(null);
  const copy = async (event) => {
    const trigger = event?.currentTarget;
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopyState('copied');
        return;
      }
    } catch {
      // Clipboard permissions can be unavailable in embedded or older browsers.
    }
    const textarea = fallbackRef.current;
    if (!textarea) return;
    // Selection requires a visible field. Keep it visible only on failure.
    textarea.hidden = false;
    textarea.focus();
    textarea.select();
    try {
      if (globalThis.document?.execCommand?.('copy')) {
        textarea.hidden = true;
        trigger?.focus();
        setCopyState('copied');
        return;
      }
    } catch {
      // Keep the selection visible so the player can copy it manually.
    }
    textarea.scrollIntoView?.({ block: 'nearest' });
    setCopyState('manual');
  };

  return (
    <>
      <textarea
        ref={fallbackRef}
        className='wd-weekly-digest-copy-text'
        hidden={copyState !== 'manual'}
        value={text}
        readOnly
        tabIndex={copyState === 'manual' ? 0 : -1}
        aria-label={t('wendao.digest.copyText')}
      />
      <button
        type='button'
        className='wd-weekly-digest-copy'
        data-testid='weekly-digest-copy'
        onClick={copy}
      >
        {t('wendao.digest.copy')}
      </button>
      {copyState === 'copied' && (
        <p className='wd-weekly-digest-copy-status' role='status'>
          {t('wendao.digest.copied')}
        </p>
      )}
      {copyState === 'manual' && (
        <p className='wd-weekly-digest-copy-status' role='status'>
          {t('wendao.digest.manual')}
        </p>
      )}
    </>
  );
}

const WeeklyDigestDialog = React.memo(function WeeklyDigestDialog({
  getSnapshot,
  loading,
  error,
  onClose,
  t,
}) {
  const snapshot = getSnapshot?.();
  const view = useMemo(
    () => snapshot && weeklyDigestView(snapshot, t),
    [snapshot, t],
  );
  const { value, labels, text } = view || {};

  return (
    <PhoneOverlay
      open
      onBack={onClose}
      zIndex={181}
      testId='weekly-digest-modal'
      ariaLabel={t('wendao.digest.heading')}
      className='wd-weekly-digest-overlay'
    >
      <div
        className='wd-weekly-digest-layer'
        role='presentation'
        onClick={(event) => event.target === event.currentTarget && onClose?.()}
      >
        <section className='wd-weekly-digest-modal'>
          <button
            type='button'
            className='wd-weekly-digest-close'
            aria-label={t('关闭')}
            onClick={onClose}
          >
            ×
          </button>
          <div className='wd-weekly-digest-kicker'>
            <ScrollText size={13} aria-hidden />
            {t('wendao.digest.kicker')}
          </div>
          <h2>{t('wendao.digest.heading')}</h2>
          {loading ? (
            <p className='wd-weekly-digest-status'>{t('加载中')}</p>
          ) : !snapshot ? (
            <p className='wd-weekly-digest-status' role='alert'>
              {error || t('wendao.digest.loadFailed')}
            </p>
          ) : (
            <>
              <div className='wd-weekly-digest-identity'>
                <span className='wd-weekly-digest-seal' aria-hidden>
                  <Stamp size={25} />
                </span>
                <div>
                  <strong>{labels.verdict}</strong>
                  <span>
                    {labels.title} · {labels.realm} {value.layer}
                    {t('wendao.digest.layerSuffix')}
                  </span>
                </div>
              </div>
              <div className='wd-weekly-digest-grid'>
                <div>
                  <small>{t('wendao.digest.seals')}</small>
                  <strong>{value.seals}/6</strong>
                </div>
                <div>
                  <small>{t('wendao.digest.tower')}</small>
                  <strong>{value.tower_week}</strong>
                  <span>
                    {t('wendao.digest.best', { n: value.tower_best })}
                  </span>
                </div>
                <div>
                  <small>{t('wendao.digest.codex')}</small>
                  <strong>
                    {value.codex_done}/{value.codex_total || 50}
                  </strong>
                </div>
                <div>
                  <small>{t('wendao.digest.road')}</small>
                  <strong>
                    {value.road_points}/{value.road_max_points || 1000}
                  </strong>
                  <span>{t('wendao.digest.tier', { n: value.road_tier })}</span>
                </div>
                <div>
                  <small>{t('wendao.digest.activity')}</small>
                  <strong>
                    {value.activity}/{value.activity_max || 100}
                  </strong>
                </div>
                <div>
                  <small>{t('wendao.digest.tree')}</small>
                  <strong>
                    {t('wendao.digest.level', { n: value.spirit_tree_level })}
                  </strong>
                </div>
              </div>
              <div className='wd-weekly-digest-sect'>
                <div className='wd-weekly-digest-sect-heading'>
                  {t('wendao.digest.sect')}
                  {value.sect_name && <span>{value.sect_name}</span>}
                </div>
                <div className='wd-weekly-digest-sect-stats'>
                  <span>{t('wendao.digest.hall', { n: value.sect_hall })}</span>
                  <span>
                    {t('wendao.digest.disciples', { n: value.sect_disciples })}
                  </span>
                  <span>
                    {t('wendao.digest.expeditions', {
                      n: value.expedition_clears,
                    })}
                  </span>
                  <span>
                    {t('wendao.digest.manuals', { n: value.manuals })}
                  </span>
                </div>
                {labels.alliance && (
                  <p>
                    {t('wendao.digest.allianceSummary', {
                      name: labels.alliance,
                      contribution: value.alliance_contribution,
                      damage: value.alliance_week_damage,
                      attacks: value.alliance_week_attacks,
                    })}
                  </p>
                )}
              </div>
              <WeeklyDigestAdvisorPanel key={snapshot.week} digest={snapshot} />
              <WeeklyDigestCopy key={text} text={text} t={t} />
            </>
          )}
        </section>
      </div>
    </PhoneOverlay>
  );
});

export default WeeklyDigestModal;
