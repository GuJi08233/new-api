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

import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Stamp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getClassText } from '../dungeon/text';
import { getElementNames, getPathText, getRealmNames } from '../sect/text';
import { getBeastStageNames } from './cave/text';
import { getBeastNames } from './doufa/text';
import { getTitleNames } from './journey/text';
import { TransmogBadge, transmogName } from './journey/TransmogCodexPanel';
import { DaoTitleSeal, isDaoTitle } from './DaoTitlePanel';
import DaoCardAdvisorPanel from './DaoCardAdvisorPanel';
import { readDaoCardField } from './dao_card_advisor';
import { PhoneOverlay } from './Sheet';
import './dao_card.css';

const PUBLIC_CARD_DEFAULTS = {
  realm: 0,
  layer: 0,
  class: '',
  title: '',
  seals: 0,
  gear_score: 0,
  active_set: -1,
  transmog: '',
  beast_kind: '',
  beast_stage: 0,
  beast_awaken: 0,
  beast_resonance: false,
  tower_best: 0,
  tower_week: 0,
  codex_done: 0,
  codex_total: 50,
  spirit_tree_level: 0,
  wins: 0,
  sect_name: '',
};

// Share a single read of the public fields with the advisor. Only the modal
// gets display defaults and the owner's optional affiliation.
function daoCardView(card, isSelf) {
  const snapshot = Object.create(null);
  for (const [key, fallback] of Object.entries(PUBLIC_CARD_DEFAULTS)) {
    const field = readDaoCardField(card, key);
    if (typeof field !== typeof fallback) continue;
    if (
      typeof field === 'number' &&
      (!Number.isSafeInteger(field) || field < (key === 'active_set' ? -1 : 0))
    )
      continue;
    snapshot[key] = field;
  }
  const value = { ...PUBLIC_CARD_DEFAULTS, ...snapshot };
  const name = isSelf ? readDaoCardField(card, 'alliance_name') : null;
  const allianceName = typeof name === 'string' ? name : '';
  return { snapshot, value, allianceName };
}

const labelAt = (labels, id) =>
  Object.hasOwn(labels, id) ? labels[id] : undefined;

const daoCardLabels = (value, t) => ({
  className:
    labelAt(getClassText(t), value.class)?.name || t('wendao.daoCard.unknown'),
  realm: labelAt(getRealmNames(t), value.realm) || t('wendao.daoCard.unknown'),
  title: labelAt(getTitleNames(t), value.title) || t('wendao.daoCard.noTitle'),
  sect: labelAt(getPathText(t).sects, value.sect_name)?.name || '',
  skin: transmogName(t, value.transmog),
  beast:
    labelAt(getBeastNames(t), value.beast_kind) || t('wendao.daoCard.none'),
  stage:
    labelAt(getBeastStageNames(t), value.beast_stage) ||
    t('wendao.daoCard.stage', { n: value.beast_stage }),
});

export const buildDaoCardText = (card, t, target) => {
  const view = daoCardView(card, target === 'self');
  return formatDaoCardText(view, t, daoCardLabels(view.value, t));
};

const formatDaoCardText = (view, t, labels) => {
  const { value, allianceName } = view;
  const lines = [
    t('wendao.daoCard.shareTitle'),
    t('wendao.daoCard.shareRealm', { realm: labels.realm, layer: value.layer }),
    t('wendao.daoCard.shareClass', { className: labels.className }),
    t('wendao.daoCard.shareTitleLine', { title: labels.title }),
    t('wendao.daoCard.shareSeals', { n: value.seals }),
    t('wendao.daoCard.shareGear', { score: value.gear_score }),
    value.beast_kind
      ? t('wendao.daoCard.shareBeast', {
          kind: labels.beast,
          stage: labels.stage,
          awaken: value.beast_awaken,
        })
      : `${t('wendao.daoCard.beast')} · ${labels.beast}`,
    t('wendao.daoCard.shareTower', {
      best: value.tower_best,
      week: value.tower_week,
    }),
    t('wendao.daoCard.shareCodex', {
      done: value.codex_done,
      total: value.codex_total || 50,
    }),
    t('wendao.daoCard.shareWins', { n: value.wins }),
  ];
  if (labels.skin)
    lines.push(t('wendao.transmog.share', { skin: labels.skin }));
  if (allianceName) {
    const affiliation = [labels.sect, allianceName].filter(Boolean).join(' · ');
    lines.push(t('wendao.daoCard.shareAffiliation', { affiliation }));
  } else if (labels.sect) {
    lines.push(`${t('宗门')} · ${labels.sect}`);
  }
  return lines.join('\n');
};

export const DaoCardModal = (props) => {
  const { t } = useTranslation();
  const open = readDaoCardField(props, 'open') === true;
  const onClose = readDaoCardField(props, 'onClose');
  const switching = readDaoCardField(props, 'switching') === true;
  const loading = switching || readDaoCardField(props, 'loading', true);
  const error = readDaoCardField(props, 'error', true);
  const target = readDaoCardField(props, 'target');
  const card = open && !loading && !error && readDaoCardField(props, 'card');
  const isSelf = target === 'self';
  const view = useMemo(() => {
    if (!card) return null;
    const projection = daoCardView(card, isSelf);
    // Contribution is displayed only in the owner's modal, never copied.
    const amount = projection.allianceName
      ? readDaoCardField(card, 'alliance_contribution')
      : 0;
    return {
      ...projection,
      contribution: Number.isSafeInteger(amount) && amount > 0 ? amount : 0,
    };
  }, [card, isSelf]);

  // Replacing the loading message can move the focused toggle below the
  // scrollport on short screens. Keep it visible without moving focus.
  const closeRef = useRef(null);
  useLayoutEffect(() => {
    const close = closeRef.current;
    if (!close?.ownerDocument) return;
    const { activeElement, body } = close.ownerDocument;
    if (activeElement === body) {
      close.focus();
    } else if (close.parentElement?.contains(activeElement)) {
      activeElement.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }, [view, target, loading]);
  if (!open) return null;

  const value = view?.value;
  const allianceName = view?.allianceName;
  const contribution = view?.contribution;
  const labels = view && daoCardLabels(value, t);
  const hasSeal = view && isDaoTitle(value.title);
  const elements = view && getElementNames(t);
  const copyTarget = isSelf || Number.isSafeInteger(target) ? target : 'public';

  return (
    <PhoneOverlay
      open={open}
      onBack={onClose}
      zIndex={180}
      testId='dao-card-modal'
      ariaLabel={t('wendao.daoCard.heading')}
      className='wd-dao-card-overlay'
    >
      <div
        className='wd-dao-card-layer'
        role='presentation'
        onClick={(event) => event.target === event.currentTarget && onClose?.()}
      >
        <section className='wd-dao-card-modal'>
          <button
            type='button'
            ref={closeRef}
            className='wd-dao-card-close'
            aria-label={t('关闭')}
            onClick={onClose}
          >
            ×
          </button>
          <div className='wd-dao-card-kicker'>{t('wendao.daoCard.kicker')}</div>
          <h2>{t('wendao.daoCard.heading')}</h2>
          {loading ? (
            <p className='wd-dao-card-status'>{t('加载中')}</p>
          ) : error || !card ? (
            <p className='wd-dao-card-status' role='alert'>
              {typeof error === 'string' && error
                ? error
                : t('wendao.daoCard.loadFailed')}
            </p>
          ) : (
            <>
              <div
                className={`wd-dao-card-identity${hasSeal ? ' wd-title-banner' : ''}`}
              >
                {hasSeal ? (
                  <DaoTitleSeal id={value.title} />
                ) : (
                  <span className='wd-dao-card-seal' aria-hidden>
                    <Stamp size={26} />
                  </span>
                )}
                <div>
                  <strong>{labels.title}</strong>
                  <span>
                    {labels.className} · {labels.realm} {value.layer || 0}
                    {t('wendao.daoCard.layerSuffix')}
                  </span>
                </div>
              </div>
              <div
                className='wd-dao-card-seals'
                aria-label={t('wendao.daoCard.seals', { n: value.seals })}
              >
                {Array.from({ length: 6 }, (_, index) => (
                  <span
                    key={index}
                    className={`wd-dao-card-seal-slot${index < value.seals ? ' is-lit' : ''}`}
                    data-testid={`dao-card-seal-${index}`}
                    aria-label={
                      index < value.seals
                        ? t('wendao.daoCard.sealLit')
                        : t('wendao.daoCard.sealEmpty')
                    }
                  />
                ))}
              </div>
              {labels.skin && (
                <div className='wd-tm-card'>
                  <TransmogBadge id={value.transmog} />
                  {t('wendao.transmog.share', { skin: labels.skin })}
                </div>
              )}
              <div className='wd-dao-card-grid'>
                <div>
                  <small>{t('wendao.daoCard.gear')}</small>
                  <strong>{value.gear_score}</strong>
                  <span>
                    {value.active_set >= 0
                      ? t('wendao.daoCard.set', {
                          element:
                            labelAt(elements, value.active_set) ||
                            value.active_set,
                        })
                      : t('wendao.daoCard.noSet')}
                  </span>
                </div>
                <div>
                  <small>{t('wendao.daoCard.beast')}</small>
                  <strong>
                    {value.beast_kind
                      ? `${labels.beast} · ${labels.stage}`
                      : labels.beast}
                  </strong>
                  {value.beast_kind && (
                    <span>
                      {t('wendao.daoCard.awaken', { n: value.beast_awaken })}
                      {value.beast_resonance
                        ? ` · ${t('wendao.daoCard.resonance')}`
                        : ''}
                    </span>
                  )}
                </div>
                <div>
                  <small>{t('wendao.daoCard.tower')}</small>
                  <strong>
                    {t('wendao.daoCard.floor', { n: value.tower_best })}
                  </strong>
                  <span>
                    {t('wendao.daoCard.weekFloor', { n: value.tower_week })}
                  </span>
                </div>
                <div>
                  <small>{t('wendao.daoCard.codex')}</small>
                  <strong>
                    {value.codex_done}/{value.codex_total || 50}
                  </strong>
                  <span>
                    {t('wendao.daoCard.spiritTree', {
                      n: value.spirit_tree_level,
                    })}
                  </span>
                </div>
              </div>
              {(labels.sect || allianceName) && (
                <p className='wd-dao-card-affiliation'>
                  {[
                    labels.sect,
                    allianceName,
                    contribution > 0
                      ? t('wendao.daoCard.contribution', {
                          n: contribution,
                        })
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
            </>
          )}
          {(view || switching) && (
            <DaoCardAdvisorPanel
              target={target}
              pending={!view}
              card={view?.snapshot}
              isSelf={isSelf}
            />
          )}
          {view && (
            <DaoCardCopy
              key={copyTarget}
              text={formatDaoCardText(view, t, labels)}
              t={t}
            />
          )}
        </section>
      </div>
    </PhoneOverlay>
  );
};

// A pending clipboard request owns only this target's fallback and status.
// Switching cards detaches its textarea without remounting the advisor.
function DaoCardCopy({ text, t }) {
  const [copyState, setCopyState] = useState('');
  const fallbackRef = useRef(null);

  const copy = async () => {
    try {
      if (globalThis.navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopyState('copied');
        return;
      }
    } catch {
      // 剪贴板权限被拒时，继续尝试选区复制。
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
      // 旧版浏览器也可能禁用复制命令，保留文本选区供手动复制。
    }
    setCopyState('manual');
  };

  return (
    <>
      <textarea
        ref={fallbackRef}
        className={`wd-dao-card-copy-text${copyState === 'manual' ? ' is-manual' : ''}`}
        value={text}
        readOnly
        tabIndex={copyState === 'manual' ? 0 : -1}
        aria-label={t('wendao.daoCard.copyText')}
      />
      <button
        type='button'
        className='wd-dao-card-copy'
        onClick={copy}
        data-testid='dao-card-copy'
      >
        {t('wendao.daoCard.copy')}
      </button>
      {copyState === 'copied' && (
        <p className='wd-dao-card-copy-status' role='status'>
          {t('wendao.daoCard.copied')}
        </p>
      )}
      {copyState === 'manual' && (
        <p className='wd-dao-card-copy-status' role='status'>
          {t('wendao.daoCard.manual')}
        </p>
      )}
    </>
  );
}

export default DaoCardModal;
