/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
*/

import React, { useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WendaoPanelContext, useWendaoNow, useWendaoState } from '../context';
import './fortune_tree.css';

const treeArt = (
  <svg viewBox='0 0 144 134' fill='none' aria-hidden='true'>
    <g stroke='var(--wd-gold)'>
      <circle cx='72' cy='64' r='55' opacity='.45' />
      <circle cx='72' cy='64' r='51' strokeDasharray='1 5' opacity='.55' />
      <circle cx='92' cy='37' r='19' fill='var(--wd-gold-soft)' />
      <path
        d='M5 87h23c7 0 7-7 2-7s-4 4-3 4H14m91-56h27m-19 4h12'
        opacity='.65'
      />
    </g>
    <path
      fill='var(--wd-jade-soft)'
      d='M12 104q12-3 26-23l16 14 21-20 11 11 13-6 10 9 11-10 18 25z'
    />
    <ellipse cx='71' cy='116' rx='52' ry='8' fill='var(--wd-jade-soft)' />
    <path
      fill='var(--wd-ink-2)'
      d='M38 113c27-5 34-18 26-32S42 77 29 61c17 11 24 3 36 13-2-10-19-17-18-33 4 12 15 17 21 21 0-12 15-15 9-35 13 18-7 27-3 43 13-14 31-4 38-23-2 21-22 15-34 31 11-5 21 6 35-3-7 13-24 3-33 10s-4 19 22 28c-19 0-25-8-33-6-12 2-15 7-31 6Z'
    />
    <path
      d='M51 112q34-10 19-36m2 8q2-13 22-20'
      stroke='var(--wd-gold)'
      strokeWidth='2'
    />
    {[
      [31, 63, -32],
      [49, 47, -12],
      [75, 34, 12],
      [103, 57, 28],
      [112, 77, 50],
    ].map(([x, y, angle]) => (
      <g key={x} transform={`translate(${x} ${y}) rotate(${angle})`}>
        <path
          fill='var(--wd-jade)'
          d='M0 0C-18-4-16-15-14-22-3-20 2-13 0 0M1 0C-2-14 5-25 18-26 20-11 13-2 1 0Z'
        />
        <path
          fill='var(--wd-tint)'
          d='M0 0q13-15 28-8Q17 6 0 0M0 0q-11-13-23-9Q-18 4 0 0'
        />
        <path
          d='M-10-16L0 0 13-19M0 0l17-6'
          stroke='var(--wd-paper)'
          opacity='.65'
        />
        <circle r='4' fill='var(--wd-gold)' stroke='var(--wd-paper)' />
      </g>
    ))}
    <g fill='var(--wd-gold)'>
      <path d='M77 31Q64 17 77 2q13 15 0 29M35 66v10l6 7-6 7-6-7zM108 79v8l5 6-5 6-5-6z' />
      <path d='M77 12v17m-42 51v6m73 5v4' stroke='var(--wd-paper)' />
      <path d='M19 28l2 6 6 2-6 2-2 6-2-6-6-2 6-2zm105 58 2 5 5 2-5 2-2 5-2-5-5-2 5-2z' />
    </g>
    <path
      d='M36 116h58m-35 4h53m-71 4h37'
      stroke='var(--wd-jade)'
      strokeLinecap='round'
      opacity='.65'
    />
  </svg>
);

const FortuneTreeCard = React.memo(function FortuneTreeCard({
  tree,
  busy,
  act,
}) {
  const { t, i18n } = useTranslation();
  const [shake, setShake] = useState(0);
  const pending = useRef(false);
  const art = useRef(null);
  const { isActive } = useContext(WendaoPanelContext);
  const { syncTravelHero, heroState } = useWendaoState() || {};
  // 只在跨过 UTC 零点时重绘。同步失败时保留手动刷新入口，绝不按本机日期发奖。
  const resetAt = tree?.day ? Date.parse(tree.day) / 1000 + 86400 : Infinity;
  const expired = useWendaoNow((now) => now >= resetAt);
  useEffect(() => {
    if (expired && isActive && !busy) syncTravelHero?.();
  }, [expired, isActive, busy, syncTravelHero]);

  // 轻量模式下没有动画，切换设置也会取消正在播放的动画。收回触发类，避免恢复动效时重播旧摇次。
  useEffect(() => {
    if (!shake) return;
    const animations = art.current?.getAnimations?.({ subtree: true });
    if (!animations) return;
    let active = true;
    Promise.allSettled(animations.map((animation) => animation.finished)).then(
      () => {
        if (active) setShake(0);
      },
    );
    return () => {
      active = false;
    };
  }, [shake]);

  if (!tree?.day) return null;
  const { used, remaining, limit } = tree;
  const reward = !expired && used > 0 ? tree.last_reward : null;
  const disabled =
    busy ||
    (expired
      ? !syncTravelHero || heroState?.loading
      : !remaining || typeof act !== 'function');
  let buttonText = remaining
    ? t('wendao.fortuneTree.shake')
    : t('wendao.fortuneTree.done');
  if (expired) {
    buttonText = heroState?.loading
      ? t('wendao.fortuneTree.syncing')
      : t('wendao.fortuneTree.refresh');
  }
  const onClick = async () => {
    if (disabled || pending.current) return;
    pending.current = true;
    try {
      if (expired) {
        await syncTravelHero();
        return;
      }
      setShake((n) => n + 1);
      await act('shake_fortune_tree', { expected_day: tree.day });
    } finally {
      pending.current = false;
    }
  };

  return (
    <section
      className='wd-fortune-tree'
      aria-label={t('wendao.fortuneTree.title')}
    >
      <div ref={art} className='wd-ft-art' aria-hidden='true'>
        <div
          key={shake}
          className={shake && !expired ? 'wd-ft-shaking' : undefined}
        >
          {treeArt}
        </div>
      </div>
      <div className='wd-ft-body'>
        <h3>{t('wendao.fortuneTree.title')}</h3>
        {!expired && (
          <>
            <span className={`wd-ft-badge${remaining === 1 ? ' is-next' : ''}`}>
              {reward?.golden
                ? t('wendao.fortuneTree.golden')
                : remaining === 1
                  ? t('wendao.fortuneTree.next')
                  : t('wendao.fortuneTree.preview')}
            </span>
            <div className='wd-ft-progress'>
              <span className='wd-ft-beads' aria-hidden='true'>
                {[1, 2, 3].map((n) => (
                  <i
                    key={n}
                    className={`wd-ft-leaf${n <= used ? ' is-spent' : ''}`}
                  />
                ))}
              </span>
              <span>
                {t('wendao.fortuneTree.remaining', { n: remaining, limit })}
              </span>
            </div>
          </>
        )}
        <button
          type='button'
          className='wd-ft-shake'
          disabled={disabled}
          onClick={onClick}
        >
          {buttonText}
        </button>
      </div>
      <div className='wd-ft-footer'>
        <div role='status' aria-atomic='true' className='wd-ft-receipt'>
          {reward && (
            <>
              <span>{t('wendao.fortuneTree.receipt', { n: used })}</span>
              {reward.amount > 0 && (
                <strong>
                  {t(`wendao.fortuneTree.drop.${reward.kind}`, {
                    n:
                      reward.amount < 0.01
                        ? '<' + (0.01).toLocaleString(i18n.language)
                        : reward.amount.toLocaleString(i18n.language, {
                            maximumFractionDigits: 2,
                            roundingMode: 'trunc',
                          }),
                  })}
                </strong>
              )}
              {reward.capped && (
                <span>
                  {reward.kind === 'exp'
                    ? t('wendao.fortuneTree.bottleneck')
                    : t('wendao.fortuneTree.full')}
                </span>
              )}
            </>
          )}
        </div>
        <span>{t('wendao.fortuneTree.reset')}</span>
      </div>
    </section>
  );
});

export default FortuneTreeCard;
