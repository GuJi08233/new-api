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

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Fighter, Glyph, Skyline } from './art';
import { FLOORS, MAX_HP, UPGRADE, cardFor, damageFor, intent } from './engine';

const relicMarks = ['attack', 'block', 'poison', 'hp', 'charge', 'thorns'];

function Relic({ id }) {
  const { t } = useTranslation();
  return (
    <span className='sp-relic'>
      <Glyph name={relicMarks[id]} />
      <span>{t('games.spire.relic' + id)}</span>
    </span>
  );
}

function Card({ id, game, slot, onClick }) {
  const { t } = useTranslation();
  const c = cardFor(id);
  const base = id % UPGRADE;
  const mark =
    base === 2
      ? 'charge'
      : base >= 15
        ? 'poison'
        : base === 1 || base >= 9
          ? 'block'
          : 'attack';
  const disabled = game && c.cost > game.energy;
  const name = t('games.spire.card' + base) + (id >= UPGRADE ? ' +' : '');
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      className={'sp-card sp-' + mark}
      disabled={disabled}
      onClick={onClick}
      aria-keyshortcuts={game ? String(slot + 1) : undefined}
    >
      <span className='sp-price' title={t('games.spire.energy')}>
        {c.cost}
      </span>
      {game && <kbd>{slot + 1}</kbd>}
      <span className='sp-sigil'>
        <Glyph name={mark} />
      </span>
      <strong>{name}</strong>
      <span className='sp-effects'>
        {Object.entries(c).map(
          ([key, value]) =>
            key !== 'cost' && (
              <span key={key}>
                {t('games.spire.effect.' + key, { n: value })}
              </span>
            ),
        )}
      </span>
      {game && c.damage && damageFor(game, c) !== c.damage ? (
        <b className='sp-hit'>
          {t('games.spire.now', { n: damageFor(game, c) })}
        </b>
      ) : null}
    </Tag>
  );
}

function Vital({ name, hp, max, stats }) {
  const { t } = useTranslation();
  return (
    <div className='sp-vital'>
      <strong>{name}</strong>
      <div className='sp-bar'>
        <i style={{ width: (hp / max) * 100 + '%' }} />
        <b>
          {hp} / {max}
        </b>
      </div>
      <div className='sp-status'>
        {Object.entries(stats).map(
          ([key, n]) =>
            n > 0 && (
              <span
                key={key}
                title={t('games.spire.' + key)}
                aria-label={t('games.spire.' + key) + ' ' + n}
                className={'sp-' + key}
              >
                <Glyph name={key} />
                {n}
              </span>
            ),
        )}
      </div>
    </div>
  );
}

function Impact({ hp, block }) {
  if (hp < 0) return <span className='sp-impact sp-attack'>{hp}</span>;
  if (block > 0) return <span className='sp-impact sp-block'>+{block}</span>;
  return null;
}

function Combat({ game: g, previous, act }) {
  const { t } = useTranslation();
  const room = g.tower[g.floor - 1];
  const next = intent(g);
  const before = previous?.floor === g.floor ? previous : g;
  return (
    <>
      <div className='sp-duel'>
        <Skyline />
        <div className='sp-party'>
          <Vital
            name={t('games.spire.hero')}
            hp={g.hp}
            max={MAX_HP}
            stats={{
              block: g.block,
              poison: g.poison,
              thorns: g.thorns,
              combo: g.combo,
            }}
          />
          <Fighter />
          <Impact
            key={g.moves}
            hp={g.hp - before.hp}
            block={g.block - before.block}
          />
        </div>
        <div className='sp-forecast' aria-live='polite'>
          <small>{t('games.spire.turn', { n: g.turn })}</small>
          <div className={'sp-intent sp-' + next.type}>
            <Glyph name={next.type} />
            <b>
              {t('games.spire.' + next.type)} {next.value}
            </b>
          </div>
          <small>{t('games.spire.intent')}</small>
        </div>
        <div className='sp-party'>
          <Vital
            name={t('games.spire.enemy' + room.enemy)}
            hp={g.enemyHP}
            max={room.hp}
            stats={{
              block: g.enemyBlock,
              poison: g.enemyPoison,
              weak: g.weak,
              vulnerable: g.vulnerable,
              charge: g.charge,
            }}
          />
          <Fighter enemy={room.enemy} />
          <Impact
            key={g.moves}
            hp={g.enemyHP - before.enemyHP}
            block={g.enemyBlock - before.enemyBlock}
          />
        </div>
      </div>
      <div className='sp-cards sp-hand' key={g.turn}>
        {g.hand.map((id, i) => (
          <Card
            key={i + '-' + id}
            id={id}
            slot={i}
            game={g}
            onClick={() => act({ type: 'play', index: i })}
          />
        ))}
      </div>
      <div className='sp-command'>
        <span className='sp-energy'>
          <Glyph name='charge' />
          {t('games.spire.energy')} <b>{g.energy}</b>
        </span>
        <button
          className='sp-primary'
          aria-keyshortcuts='E'
          onClick={() => act({ type: 'end_turn' })}
        >
          {t('games.spire.end')} <kbd>E</kbd>
        </button>
      </div>
    </>
  );
}

export default function Board({ game: g, previous, act }) {
  const { t } = useTranslation();
  const [panel, setPanel] = useState('');
  const room = g.tower[g.floor - 1];
  const combat = g.phase === 'combat';
  useEffect(() => {
    function keyDown(e) {
      if (
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.shiftKey ||
        e.target?.isContentEditable ||
        /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName)
      )
        return;
      if (panel) {
        if (e.key === 'Escape') setPanel('');
        return;
      }
      if (!combat) return;
      if (/^[1-9]$/.test(e.key))
        act({ type: 'play', index: Number(e.key) - 1 });
      else if (e.key.toLowerCase() === 'e') act({ type: 'end_turn' });
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  }, [act, combat, panel]);
  const upgrading = panel === 'upgrade';
  const pile = upgrading ? g.deck : g[panel];
  const tools = combat ? ['deck', 'draw', 'discard'] : ['deck'];
  return (
    <section className='sp-run'>
      <ol className='sp-climb' aria-label={t('games.spire.name')}>
        {FLOORS.map((kind, i) => (
          <li
            key={i}
            title={t('games.spire.' + kind)}
            className={i < g.cleared ? 'sp-past' : ''}
            aria-current={i === g.floor - 1 ? 'step' : undefined}
          >
            <Glyph name={kind} />
            <span>{i + 1}</span>
          </li>
        ))}
      </ol>
      <div className='sp-room'>
        <div className='sp-strip'>
          <strong>
            {t('games.spire.floor', { n: g.floor })} ·{' '}
            {t('games.spire.' + room.kind)}
          </strong>
          <span>
            <Glyph name='hp' />
            {g.hp}/{MAX_HP}
          </span>
          <span>
            <Glyph name='score' />
            {g.score}
          </span>
        </div>
        {panel ? (
          <div className='sp-panel'>
            <div className='sp-strip'>
              <strong>{t('games.spire.' + panel)}</strong>
              <button
                onClick={() => setPanel('')}
                aria-label={t('games.spire.close')}
              >
                <Glyph name='close' />
              </button>
            </div>
            {upgrading && <p>{t('games.spire.upgradeHint')}</p>}
            {!pile.length && <p>{t('games.spire.empty')}</p>}
            <div className='sp-cards'>
              {(panel === 'draw' ? [...pile].reverse() : pile).map((id, i) => {
                if (upgrading && id >= UPGRADE) return null;
                return (
                  <Card
                    key={i}
                    id={upgrading ? id + UPGRADE : id}
                    onClick={
                      upgrading
                        ? () => {
                            act({ type: 'upgrade', index: i });
                            setPanel('');
                          }
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </div>
        ) : combat ? (
          <Combat game={g} previous={previous} act={act} />
        ) : (
          <div className='sp-event' key={g.phase}>
            <Glyph name={g.phase === 'camp' ? 'camp' : 'treasure'} />
            <h2>{t('games.spire.' + g.phase + 'Title')}</h2>
            {g.phase === 'draft' && (
              <>
                {room.kind === 'elite' && <Relic id={g.relics.at(-1)} />}
                <div className='sp-cards'>
                  {room.draft.map((id, index) => (
                    <Card
                      key={id}
                      id={id}
                      onClick={() => act({ type: 'draft', index })}
                    />
                  ))}
                </div>
                <button
                  className='sp-secondary'
                  onClick={() => act({ type: 'skip_draft' })}
                >
                  {t('games.spire.skip')}
                </button>
              </>
            )}
            {g.phase === 'treasure' &&
              g.pool.slice(2, 5).map((id, index) => (
                <button
                  className='sp-secondary'
                  key={id}
                  onClick={() => act({ type: 'draft', index })}
                >
                  <Relic id={id} />
                </button>
              ))}
            {g.phase === 'camp' && (
              <>
                <button
                  className='sp-primary'
                  onClick={() => act({ type: 'rest' })}
                >
                  <Glyph name='hp' />
                  {t('games.spire.rest', {
                    n: Math.min(MAX_HP - g.hp, (MAX_HP * 3) / 10),
                  })}
                </button>
                <button
                  className='sp-secondary'
                  onClick={() => setPanel('upgrade')}
                >
                  <Glyph name='vulnerable' />
                  {t('games.spire.upgrade')}
                </button>
              </>
            )}
          </div>
        )}
        <div className='sp-piles'>
          {tools.map((name) => (
            <button
              key={name}
              aria-pressed={panel === name}
              onClick={() => setPanel(panel === name ? '' : name)}
            >
              <Glyph name={name} />
              {t('games.spire.' + name)} <b>{g[name].length}</b>
            </button>
          ))}
        </div>
        {g.relics.length > 0 && (
          <div className='sp-relics'>
            {g.relics.map((id) => (
              <Relic key={id} id={id} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
