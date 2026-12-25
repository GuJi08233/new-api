/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
*/

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import './spirit_tree_dew.css';

const RESOURCE_KEYS = [
  ['stone', '灵石'],
  ['herb', '灵草'],
];

const DewLeaf = () => (
  <svg
    className='wd-tree-dew-leaf'
    viewBox='0 0 72 72'
    role='img'
    aria-label=''
  >
    <path
      d='M36 61C27 48 13 39 14 19c16 1 27 11 27 27 7-12 14-17 22-20 0 18-9 28-27 35Z'
      fill='var(--wd-jade)'
      stroke='var(--wd-ink-2)'
      strokeWidth='2'
      strokeLinejoin='round'
    />
    <path
      d='M18 23c9 9 15 18 19 34M39 45c6-8 12-13 20-17'
      fill='none'
      stroke='var(--wd-gold)'
      strokeWidth='2'
      strokeLinecap='round'
    />
    <circle
      cx='25'
      cy='17'
      r='4'
      fill='var(--wd-paper)'
      stroke='var(--wd-gold)'
      strokeWidth='2'
    />
    <path
      d='M25 9v-5M18 12l-3-3M32 12l3-3'
      stroke='var(--wd-gold)'
      strokeWidth='1.5'
      strokeLinecap='round'
    />
  </svg>
);

const ProgressBeads = ({ progress, t }) => (
  <div
    className='wd-tree-dew-beads'
    role='progressbar'
    aria-label={t('wendao.treeDew.progressLabel')}
    aria-valuemin='0'
    aria-valuemax='5'
    aria-valuenow={progress}
  >
    {Array.from({ length: 5 }, (_, index) => {
      const day = index + 1;
      return (
        <span
          key={day}
          className={`wd-tree-dew-bead${day <= progress ? ' is-filled' : ''}`}
          aria-label={t('wendao.treeDew.day', { n: day })}
        >
          <i />
          <b>{day}</b>
        </span>
      );
    })}
  </div>
);

const RewardLine = ({ reward, t }) => {
  if (!reward) return null;
  const gains = RESOURCE_KEYS.filter(([key]) => reward.resources?.[key]).map(
    ([key, label]) =>
      t('wendao.treeDew.gain', { name: t(label), n: reward.resources[key] }),
  );
  if (reward.nourishment) {
    gains.push(t('wendao.treeDew.nourishment', { n: reward.nourishment }));
  }
  if (reward.exp) gains.push(t('wendao.treeDew.exp', { n: reward.exp }));
  return <span className='wd-tree-dew-reward-line'>{gains.join(' · ')}</span>;
};

const SpiritTreeDewCard = ({ dew, busy = false, act }) => {
  const { t } = useTranslation();
  const [receipt, setReceipt] = useState(null);
  const [claimSeq, setClaimSeq] = useState(0);
  if (!dew?.day) return null;

  const progress = Math.max(0, Math.min(5, Number(dew.progress || 0)));
  const currentReceipt = receipt?.day === dew.day ? receipt : null;
  const reward = currentReceipt || dew.last_reward;
  const claimed = Boolean(dew.claimed_today) || Boolean(currentReceipt);
  const fortune = reward?.fortune || dew.fortune;

  const claim = async () => {
    if (busy || claimed || typeof act !== 'function') return;
    const data = await act('tree_dew', { expected_day: dew.day });
    const event = data?.events?.find(
      (item) => item.k === 'tree_dew' && item.dew,
    );
    if (event?.dew) {
      setReceipt({ ...event.dew, day: dew.day });
      setClaimSeq((value) => value + 1);
    }
  };

  return (
    <section
      className='wd-tree-dew'
      data-motion='lite'
      aria-label={t('wendao.treeDew.title')}
    >
      <div className='wd-tree-dew-head'>
        <div className='wd-tree-dew-heading'>
          <DewLeaf />
          <div>
            <h3>{t('wendao.treeDew.title')}</h3>
            <p>{t('wendao.treeDew.subtitle')}</p>
          </div>
        </div>
        <span className='wd-tree-dew-day'>
          {t('wendao.treeDew.dayLabel', { day: dew.day })}
        </span>
      </div>
      <ProgressBeads progress={progress} t={t} />
      <div className='wd-tree-dew-meta'>
        <span>{t('wendao.treeDew.streak', { n: dew.streak || 0 })}</span>
        <span>{t('wendao.treeDew.total', { n: dew.total_days || 0 })}</span>
      </div>
      <button
        type='button'
        className='wd-tree-dew-claim'
        disabled={busy || claimed}
        onClick={claim}
      >
        {claimed ? t('wendao.treeDew.claimed') : t('wendao.treeDew.claim')}
      </button>
      {fortune && (
        <div
          className={`wd-tree-dew-fortune${claimSeq ? ' is-new' : ''}`}
          key={claimSeq}
          role='status'
        >
          <small>{t('wendao.treeDew.fortuneLabel')}</small>
          <strong>{t(`wendao.treeDew.fortune.${fortune}`)}</strong>
          <RewardLine reward={reward} t={t} />
          {reward?.grand && (
            <b className='wd-tree-dew-badge'>
              {t('wendao.treeDew.grand', { n: reward.cycle })}
            </b>
          )}
        </div>
      )}
    </section>
  );
};

export default SpiritTreeDewCard;
