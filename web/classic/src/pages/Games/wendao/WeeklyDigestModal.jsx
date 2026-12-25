import React, { useEffect, useRef, useState } from 'react';
import { ScrollText, Stamp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gameGet } from '../common/api';
import { getRealmNames } from '../sect/text';
import { getHeroTitle } from './journey/text';
import { PhoneOverlay } from './Sheet';
import './weekly_digest.css';

const EMPTY_DIGEST = {
  week: '',
  realm: 0,
  layer: 0,
  title: '',
  seals: 0,
  tower_week: 0,
  tower_best: 0,
  codex_done: 0,
  codex_total: 50,
  road_points: 0,
  road_max_points: 1000,
  road_tier: 0,
  activity: 0,
  activity_max: 100,
  spirit_tree_level: 0,
  sect_name: '',
  sect_hall: 0,
  sect_disciples: 0,
  expedition_clears: 0,
  manuals: 0,
  alliance_name: '',
  alliance_level: 0,
  alliance_contribution: 0,
  alliance_week_damage: 0,
  alliance_week_attacks: 0,
  verdict: 'steady',
};

const digestLabels = (value, t) => ({
  realm: getRealmNames(t)[value.realm] || t('wendao.digest.unknown'),
  title: getHeroTitle(t, value) || t('wendao.digest.noTitle'),
  verdict: t(`wendao.digest.verdict.${value.verdict}`, {
    defaultValue: t('wendao.digest.verdict.steady'),
  }),
});

export const buildWeeklyDigestText = (digest, t) => {
  const value = { ...EMPTY_DIGEST, ...digest };
  const labels = digestLabels(value, t);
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
  if (
    value.alliance_name ||
    value.alliance_contribution ||
    value.alliance_week_damage ||
    value.alliance_week_attacks
  ) {
    lines.push(
      t('wendao.digest.shareAlliance', {
        alliance: value.alliance_name || t('wendao.digest.unnamedAlliance'),
        level: value.alliance_level,
        contribution: value.alliance_contribution,
        damage: value.alliance_week_damage,
        attacks: value.alliance_week_attacks,
      }),
    );
  }
  return lines.join('\n');
};

export const WeeklyDigestModal = ({
  open,
  onClose,
  digest: providedDigest,
}) => {
  const { t } = useTranslation();
  const [digest, setDigest] = useState(providedDigest ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copyState, setCopyState] = useState('');
  const fallbackRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    if (providedDigest !== undefined) {
      setDigest(providedDigest);
      setError('');
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError('');
    gameGet('/api/game/wendao/digest', t).then((response) => {
      if (!active) return;
      if (response.data) setDigest(response.data);
      else setError(response.error || t('wendao.digest.loadFailed'));
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [open, providedDigest, t]);

  if (!open) return null;
  const value = { ...EMPTY_DIGEST, ...(digest || {}) };
  const labels = digestLabels(value, t);
  const text = buildWeeklyDigestText(value, t);

  const copy = async () => {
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
    textarea.focus();
    textarea.select();
    try {
      if (globalThis.document?.execCommand?.('copy')) {
        setCopyState('copied');
        return;
      }
    } catch {
      // Keep the selection visible so the player can copy it manually.
    }
    setCopyState('manual');
  };

  return (
    <PhoneOverlay
      open={open}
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
          ) : error || !digest ? (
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
                {(value.alliance_name || value.alliance_week_attacks > 0) && (
                  <p>
                    {t('wendao.digest.allianceSummary', {
                      name: value.alliance_name,
                      contribution: value.alliance_contribution,
                      damage: value.alliance_week_damage,
                      attacks: value.alliance_week_attacks,
                    })}
                  </p>
                )}
              </div>
              <textarea
                ref={fallbackRef}
                className={`wd-weekly-digest-copy-text${copyState === 'manual' ? ' is-manual' : ''}`}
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
          )}
        </section>
      </div>
    </PhoneOverlay>
  );
};

export default WeeklyDigestModal;
