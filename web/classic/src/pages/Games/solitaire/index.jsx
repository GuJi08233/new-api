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
import { Clock3, Layers, RotateCcw, Sparkles, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { RANK_LABELS, isRedSuit } from '../common/cards';
import GameLayout from '../common/GameLayout';
import { RuleList, SideBox, StageMessage } from '../common/SideBox';
import {
  formatClock,
  GameClock,
  playSkillFeedback,
  SkillSide,
  skillResultMessage,
} from '../common/skill';
import { playSound } from '../common/sound';
import { PlayTurnstile } from '../common/usePlayTurnstile';
import { useStepPuzzle } from '../common/useStepPuzzle';
import {
  FOUNDATION,
  WASTE,
  rankOf,
  suitOf,
  legalTargets,
  canAutoComplete,
} from './engine';
import './solitaire.css';

const SUITS = ['♠', '♥', '♦', '♣'];
const cardName = (card) => RANK_LABELS[rankOf(card) - 1] + SUITS[suitOf(card)];
const preview = {
  stock_count: 24,
  waste: [],
  foundations: [0, 0, 0, 0],
  tableau: [13, 25, 4, 27, 50, 20, 42].map((card, i) => [
    ...Array(i).fill(0),
    card,
  ]),
};

// Symbols share a single definition per table. Numerals use traditional pip
// layouts, and the court cards carry a mirrored, gold-inlaid crest.
function CardArt({ id }) {
  return (
    <svg className='sol-art' aria-hidden='true' width='0' height='0'>
      <defs>
        <path
          id={id + '0'}
          d='M0-10C-2-6-9-3-9 2A5 5 0 0 0-1 6Q-1 8-4 10H4Q1 8 1 6A5 5 0 0 0 9 2C9-3 2-6 0-10Z'
        />
        <path
          id={id + '1'}
          d='M0 10C-3 5-10 1-10-4A5.3 5.3 0 0 1 0-6A5.3 5.3 0 0 1 10-4C10 1 3 5 0 10Z'
        />
        <path id={id + '2'} d='M0-11 8.3 0 0 11-8.3 0Z' />
        <path
          id={id + '3'}
          d='M-3-1A5.1 5.1 0 1 1 3-1A5 5 0 1 1 1 6Q1 8 4 10H-4Q-1 8-1 6A5 5 0 1 1-3-1Z'
        />
        <linearGradient id={id + 'ink'} x2='0.8' y2='1'>
          <stop stopColor='#275186' />
          <stop offset='1' stopColor='#0e2140' />
        </linearGradient>
        <linearGradient id={id + 'gold'} x2='0.25' y2='1'>
          <stop stopColor='#fff4b6' />
          <stop offset='.6' stopColor='#d4a14d' />
          <stop offset='1' stopColor='#ffe197' />
        </linearGradient>
        <pattern
          id={id + 'mesh'}
          width='16'
          height='20'
          patternUnits='userSpaceOnUse'
        >
          <path
            d='M0 10 8 0 16 10 8 20Z'
            fill='none'
            stroke='#c4e6ff'
            strokeOpacity='.45'
            strokeWidth='1.4'
          />
          <circle cx='8' cy='10' r='1.7' fill='#ddecff' opacity='.65' />
        </pattern>
        <g id={id + 'back'}>
          <rect
            x='3'
            y='3'
            width='94'
            height='134'
            rx='7'
            fill={'url(#' + id + 'ink)'}
          />
          <rect
            x='7'
            y='7'
            width='86'
            height='126'
            rx='5'
            fill={'url(#' + id + 'mesh)'}
            stroke={'url(#' + id + 'gold)'}
            strokeWidth='2'
          />
          <path
            d='M50 26 83 70 50 114 17 70Z'
            stroke={'url(#' + id + 'gold)'}
            strokeWidth='3'
            fill='#18345d'
          />
          <path d='M50 35 75 70 50 105 25 70Z' stroke='#ebc882' fill='none' />
          <use
            href={'#' + id + '0'}
            transform='translate(50 69) scale(1.65)'
            fill={'url(#' + id + 'gold)'}
          />
          <path
            d='M11 12h16L11 28ZM89 12H73l16 16ZM11 128h16l-16-16ZM89 128H73l16-16Z'
            fill='#f9d990'
          />
        </g>
        <g id={id + 'crown'}>
          <path
            d='M27 39 40 48 50 34 60 48 73 39 67 59H33Z'
            fill={'url(#' + id + 'gold)'}
            stroke='#996623'
            strokeWidth='1.3'
          />
          <path d='m50 43 4 6-4 5-4-5Z' />
          <path d='M34 55H66' fill='none' stroke='#9a6323' strokeWidth='1.5' />
        </g>
      </defs>
    </svg>
  );
}

const pipRows = [
  [],
  [],
  [42, 98],
  [42, 70, 98],
  [42, 98],
  [42, 98],
  [42, 70, 98],
  [42, 70, 98],
  [42, 70, 98],
  [40, 60, 80, 100],
  [40, 60, 80, 100],
];
const centerPips = { 5: [70], 7: [56], 8: [56, 84], 9: [70], 10: [46, 94] };

const Card = React.memo(function Card({ id, card }) {
  if (!card)
    return (
      <svg viewBox='0 0 100 140' aria-hidden='true'>
        <use href={'#' + id + 'back'} />
      </svg>
    );
  const rank = rankOf(card);
  const suit = suitOf(card);
  const symbol = '#' + id + suit;
  return (
    <svg
      viewBox='0 0 100 140'
      aria-hidden='true'
      fill={isRedSuit(suit) ? '#c51d3d' : '#142338'}
    >
      {[0, 180].map((angle) => (
        <g key={angle} transform={'rotate(' + angle + ' 50 70)'}>
          <text
            x='6'
            y='29'
            fontSize={rank === 10 ? 26 : 31}
            fontWeight='800'
            fontFamily='Arial, sans-serif'
            letterSpacing='-1'
          >
            {RANK_LABELS[rank - 1]}
          </text>
          <use
            href={symbol}
            transform={
              rank === 10 ? 'translate(41 19) scale(.8)' : 'translate(40 18)'
            }
          />
          {rank > 10 && <use href={'#' + id + 'crown'} />}
        </g>
      ))}
      {rank === 1 || rank > 10 ? (
        <use
          href={symbol}
          transform={
            rank === 1 ? 'translate(50 70) scale(2.7)' : 'translate(50 70)'
          }
        />
      ) : (
        <>
          {pipRows[rank].map((y) => (
            <g
              key={y}
              transform={
                'translate(50 ' + y + ') scale(' + (y > 70 ? -0.87 : 0.87) + ')'
              }
            >
              {rank < 4 ? (
                <use href={symbol} />
              ) : (
                <>
                  <use href={symbol} x='-27' />
                  <use href={symbol} x='27' />
                </>
              )}
            </g>
          ))}
          {centerPips[rank]?.map((y) => (
            <use
              key={y}
              href={symbol}
              transform={
                'translate(50 ' + y + ') scale(' + (y > 70 ? -0.87 : 0.87) + ')'
              }
            />
          ))}
        </>
      )}
    </svg>
  );
});

function Table({ board, active, send }) {
  const { t } = useTranslation();
  const id = 'sol' + useId().replace(/:/g, '') + '-';
  const [picked, setPicked] = useState(null);
  const selection = picked?.version === board.version ? picked : null;
  const targets = legalTargets(board, selection);

  const select = (source) => {
    if (!active) return;
    if (targets.includes(source.from)) {
      return send('move', {
        from: selection.from,
        count: selection.count,
        to: source.from,
      });
    }
    const same =
      selection?.from === source.from && selection?.count === source.count;
    setPicked(
      same || !source.card ? null : { ...source, version: board.version },
    );
  };

  const collect = (source) => {
    if (
      !active ||
      !source.card ||
      (source.from >= FOUNDATION && source.from !== WASTE)
    )
      return;
    const to = FOUNDATION + suitOf(source.card);
    if (legalTargets(board, source).includes(to)) {
      return send('move', { from: source.from, count: 1, to });
    }
    setPicked({ ...source, version: board.version, blocked: true });
  };

  const slot = (from, card, count, label, empty) => {
    const source = { from, card, count };
    const selected = selection?.from === from && count <= selection.count;
    const target = targets.includes(from) && count === 1;
    return (
      <button
        type='button'
        key={from + '-' + count}
        className={`sol-card${card ? '' : ' sol-space'}${selected ? ' is-picked' : ''}${target ? ' is-target' : ''}`}
        disabled={!active || (!card && !target)}
        aria-label={card ? label + ' · ' + cardName(card) : label}
        aria-pressed={selected}
        onClick={() => select(source)}
        onDoubleClick={() => collect(source)}
      >
        {card ? <Card card={card} id={id} /> : empty}
      </button>
    );
  };

  const hasStock = board.stock_count > 0;
  return (
    <>
      <CardArt id={id} />
      <div className='sol-board'>
        <button
          type='button'
          className={'sol-card sol-stock' + (hasStock ? '' : ' sol-space')}
          disabled={!active || (!hasStock && !board.waste.length)}
          aria-label={
            hasStock
              ? t('games.solitaire.draw', { left: board.stock_count })
              : t('games.solitaire.recycle')
          }
          onClick={() => send('draw')}
        >
          {hasStock ? (
            <>
              <Card id={id} />
              <span>{board.stock_count}</span>
            </>
          ) : (
            <RotateCcw aria-hidden='true' />
          )}
        </button>
        <div className='sol-waste'>
          {board.waste.slice(0, -1).map((card) => (
            <div key={card} className='sol-card'>
              <Card id={id} card={card} />
            </div>
          ))}
          {slot(WASTE, board.waste.at(-1), 1, t('games.solitaire.waste'), null)}
        </div>
        {board.foundations.map((rank, suit) =>
          slot(
            FOUNDATION + suit,
            rank ? 13 * suit + rank : 0,
            1,
            t('games.solitaire.foundation', { suit: SUITS[suit] }),
            <svg viewBox='0 0 100 140' fill='currentColor' aria-hidden='true'>
              <text x='9' y='30' fontSize='26' fontFamily='Georgia,serif'>
                A
              </text>
              <use
                href={'#' + id + suit}
                transform='translate(50 70) scale(2.55)'
              />
            </svg>,
          ),
        )}
        {board.tableau.map((pile, col) => {
          const label = t('games.solitaire.column', { index: col + 1 });
          return (
            <div className='sol-column' key={col}>
              {pile.length === 0 &&
                slot(col, 0, 1, label, <span aria-hidden='true'>K</span>)}
              {pile.map((card, i) =>
                card ? (
                  slot(col, card, pile.length - i, label)
                ) : (
                  <div key={'back' + i} className='sol-card sol-back'>
                    <Card id={id} />
                  </div>
                ),
              )}
            </div>
          );
        })}
      </div>
      <div className='sol-hint' role='status'>
        {selection?.blocked
          ? t('games.solitaire.blocked')
          : selection
            ? targets.length
              ? t('games.solitaire.target')
              : t('games.solitaire.noTarget')
            : board.won
              ? t('games.solitaire.won')
              : t('games.solitaire.hint')}
      </div>
    </>
  );
}

export default function Solitaire() {
  const { t } = useTranslation();
  const levels = useMemo(() => getGameLevelNames(t).solitaire, [t]);
  const [choosing, setChoosing] = useState(false);
  const [since, setSince] = useState(0);
  const {
    info,
    loading,
    unavailable,
    turnstile,
    round,
    playing,
    difficulty,
    setDifficulty,
    busy,
    checked,
    error,
    send,
    restore,
  } = useStepPuzzle('solitaire', {
    actionPath: 'move',
    onStep: (previous, next) => {
      setChoosing(false);
      if (!next) return;
      // A duplicate final move returns the settlement alone. Restore the
      // finished board instead of keeping the last playable position.
      if (previous?.status === 'playing' && next.result && !next.won)
        restore(next.session_id);
      if (previous?.session_id !== next.session_id) {
        setSince(Date.now() - next.elapsed * 1000);
        if (!next.moves) playSound('deal');
      } else if (previous.status === 'playing' && next.result) {
        playSkillFeedback(next.result, true);
      } else if (next.moves !== previous.moves) {
        playSound(next.moves < previous.moves ? 'click' : 'place');
      }
    },
  });
  const result =
    round?.result &&
    skillResultMessage(round.result, t, info?.symbol, { byLevel: true });
  const showDeal = !playing || choosing;
  return (
    <GameLayout
      className='sol-page'
      title={t('games.solitaire.name')}
      loading={loading}
      unavailable={unavailable}
      balance={info?.balance}
      symbol={info?.symbol}
      side={
        info && (
          <SkillSide
            info={info}
            symbol={info.symbol}
            scoreName={t('难度')}
            levelNames={levels}
            extra={
              <SideBox label={t('操作说明')}>
                <RuleList
                  items={[
                    t('games.solitaire.rules.build'),
                    t('games.solitaire.rules.draw'),
                    t('games.solitaire.rules.collect'),
                    t('games.solitaire.rules.auto'),
                  ]}
                />
              </SideBox>
            }
          />
        )
      }
    >
      <section className='games-stage sol-stage'>
        <div className='sol-tools'>
          {round ? (
            <div className='sol-stats'>
              <span>
                <Layers size={16} aria-hidden='true' />
                {t('games.solitaire.moves', { moves: round.moves })}
              </span>
              <span>
                <Clock3 size={16} aria-hidden='true' />
                {playing ? (
                  <GameClock since={since} />
                ) : (
                  formatClock(round.elapsed)
                )}
              </span>
              <span>
                {round.foundations.reduce((sum, n) => sum + n, 0)} / 52
              </span>
            </div>
          ) : (
            <div className='sol-title'>
              <span aria-hidden='true'>♠</span>
              {t('games.solitaire.name')}
              <span aria-hidden='true'>♥</span>
            </div>
          )}
          {playing && !choosing && (
            <>
              <div className='sol-actions'>
                <span className='sol-mode'>{levels[round.difficulty - 1]}</span>
                <button
                  type='button'
                  className='sol-btn'
                  disabled={busy || !round.can_undo}
                  onClick={() => send('undo')}
                >
                  <Undo2 size={15} aria-hidden='true' />
                  {t('games.solitaire.undo')}
                </button>
                <button
                  type='button'
                  className='sol-btn'
                  disabled={busy}
                  onClick={() => setChoosing(true)}
                >
                  {t('games.solitaire.new')}
                </button>
              </div>
              {round.can_auto_complete && canAutoComplete(round) && (
                <button
                  type='button'
                  className='sol-btn sol-gold'
                  disabled={busy}
                  onClick={() => send('auto_complete')}
                >
                  <Sparkles size={17} aria-hidden='true' />
                  {t('games.solitaire.auto')}
                </button>
              )}
            </>
          )}
          {showDeal && (
            <>
              {choosing && (
                <div className='sol-notice'>{t('games.solitaire.replace')}</div>
              )}
              <div className='sol-actions'>
                <div className='sol-levels' role='group' aria-label={t('难度')}>
                  {levels.map((name, i) => (
                    <button
                      key={i}
                      type='button'
                      disabled={busy}
                      aria-pressed={difficulty === i + 1}
                      onClick={() => setDifficulty(i + 1)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <button
                  type='button'
                  className='sol-btn sol-gold'
                  disabled={busy || !turnstile.ready || !checked}
                  onClick={() => send('start')}
                >
                  {t('games.solitaire.deal')}
                </button>
                {choosing && (
                  <button
                    type='button'
                    className='sol-btn'
                    disabled={busy}
                    onClick={() => {
                      setDifficulty(round.difficulty);
                      setChoosing(false);
                    }}
                  >
                    {t('取消')}
                  </button>
                )}
              </div>
              <PlayTurnstile turnstile={turnstile} />
            </>
          )}
        </div>
        <Table
          key={round?.session_id ?? 'preview'}
          board={round || preview}
          active={playing && !choosing && !busy}
          send={send}
        />
      </section>
      {result && (
        <StageMessage kind={result.kind} note={result.note}>
          {result.text}
        </StageMessage>
      )}
      {error && (
        <StageMessage kind='error'>
          {error}{' '}
          <button
            type='button'
            disabled={busy}
            onClick={() => restore(round?.session_id)}
          >
            {t('重新读取对局')}
          </button>
        </StageMessage>
      )}
    </GameLayout>
  );
}
