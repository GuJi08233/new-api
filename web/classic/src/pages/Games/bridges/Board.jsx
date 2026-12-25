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

import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CircleCheck,
  Network,
  RotateCcw,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { shouldIgnoreGameKey } from '../common/gameKeys';
import { analyze, cycleBridge, verify } from './engine';
import { Lagoon, Island } from './Artwork';

const directions = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

// Leave a shared water square neutral while both paths are empty. Once a
// bridge exists the entire deck belongs to it and can be tapped to cycle.
function laneTargets(lanes) {
  const water = new Set();
  const crossings = new Set();
  for (const { cells, blocked } of lanes) {
    if (blocked) continue;
    for (const cell of cells) {
      if (water.has(cell)) crossings.add(cell);
      water.add(cell);
    }
  }

  const areas = [];
  for (const lane of lanes) {
    let start = 0;
    for (let end = 0; end <= lane.cells.length; end++) {
      if (end < lane.cells.length && !crossings.has(lane.cells[end])) continue;
      if (start < end) areas.push({ lane, start, end });
      start = end + 1;
    }
  }
  return areas;
}

export default function Board({
  puzzle,
  initial = [],
  active,
  onSolved,
  clock,
  onChange,
}) {
  const { t } = useTranslation();
  const [bridges, setBridges] = useState(initial);
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(null);
  const [blocked, setBlocked] = useState(false);
  const [overview, setOverview] = useState(false);
  const interactive = active && !overview;
  const buttons = useRef([]);
  const { size, islands } = puzzle;
  const { lanes, degrees, components, satisfied, solved } = useMemo(
    () => analyze(puzzle, bridges),
    [puzzle, bridges],
  );
  const targets = new Set();
  for (const lane of lanes) {
    if (lane.blocked) continue;
    if (lane.from === selected) targets.add(lane.to);
    if (lane.to === selected) targets.add(lane.from);
  }
  const pos = (v) => `${((v + 0.5) * 100) / size}%`;

  function change(next) {
    setSelected(null);
    setBlocked(false);
    setHistory([...history, bridges]);
    setBridges(next);
    if (verify(puzzle, next)) onSolved(next);
  }

  function undo() {
    if (!history.length) return;
    setSelected(null);
    setBlocked(false);
    setBridges(history.at(-1));
    setHistory(history.slice(0, -1));
  }

  function cycle(lane) {
    if (!interactive) return;
    if (lane.blocked) {
      setBlocked(true);
      return;
    }
    change(cycleBridge(bridges, lane));
  }

  function choose(i) {
    if (!interactive) return;
    const lane = lanes.find(
      ({ from, to }) =>
        (from === selected && to === i) || (to === selected && from === i),
    );
    if (lane) {
      cycle(lane);
      return;
    }
    setBlocked(false);
    setSelected(i === selected ? null : i);
  }

  function navigate(event, i) {
    if (
      !interactive ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      shouldIgnoreGameKey(event)
    )
      return;
    if (event.key === 'Escape') {
      setSelected(null);
      setBlocked(false);
      return;
    }
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    if (event.repeat) return;
    const origin = selected ?? i;
    for (const lane of lanes) {
      if (lane.from !== origin && lane.to !== origin) continue;
      const other = lane.from === origin ? lane.to : lane.from;
      if (
        Math.sign(islands[other].x - islands[origin].x) !== direction[0] ||
        Math.sign(islands[other].y - islands[origin].y) !== direction[1]
      )
        continue;
      if (selected !== null) cycle(lane);
      if (selected === null || !lane.blocked) buttons.current[other]?.focus();
      return;
    }
  }

  let note = t('games.bridges.controls');
  if (solved) note = t('games.bridges.won');
  else if (active && overview) note = t('games.bridges.zoom');
  else if (blocked) note = t('games.bridges.crossing');
  else if (selected !== null)
    note = t('games.bridges.selected', {
      current: degrees[selected],
      goal: islands[selected].degree,
    });
  else if (satisfied === islands.length) note = t('games.bridges.split');
  else if (degrees.some((degree, i) => degree > islands[i].degree))
    note = t('games.bridges.excess');

  return (
    <>
      <div className='hashi-stats'>
        <span>
          <CircleCheck size={17} />
          {t('games.bridges.matched', {
            done: satisfied,
            total: islands.length,
          })}
        </span>
        <span data-connected={components === 1}>
          <Network size={17} />
          {components === 1
            ? t('games.bridges.connected')
            : t('games.bridges.groups', { groups: components })}
        </span>
        {clock}
      </div>
      <div className='hashi-viewport'>
        <div
          className='hashi-chart'
          role='group'
          aria-label={t('games.bridges.name')}
          data-fit={!interactive}
          style={{ '--size': size }}
        >
          <Lagoon puzzle={puzzle} lanes={lanes} selected={selected} />
          {laneTargets(lanes).map(({ lane, start, end }) => {
            const { from, to, count } = lane;
            const a = islands[from];
            const b = islands[to];
            const horizontal = a.y === b.y;
            const center = (start + end + 1) / 2;
            return (
              <button
                type='button'
                key={from + '-' + to + '-' + start}
                className='hashi-lane'
                data-lane={from + '-' + to}
                aria-hidden={start > 0 || undefined}
                data-count={count}
                disabled={!interactive || lane.blocked}
                tabIndex={-1}
                aria-label={t('games.bridges.lane', {
                  from: from + 1,
                  to: to + 1,
                  bridges: count,
                })}
                onClick={() => cycle(lane)}
                style={{
                  left: pos(horizontal ? a.x + center : a.x),
                  top: pos(horizontal ? a.y : a.y + center),
                  [horizontal ? 'width' : 'height']:
                    `${((end - start) * 100) / size}%`,
                }}
              />
            );
          })}
          {islands.map(({ x, y, degree }, i) => (
            <button
              type='button'
              key={i}
              className='hashi-island'
              ref={(node) => {
                buttons.current[i] = node;
              }}
              data-island={i}
              data-target={targets.has(i)}
              data-state={
                degree === degrees[i]
                  ? 'full'
                  : degrees[i] > degree
                    ? 'over'
                    : 'open'
              }
              style={{ left: pos(x), top: pos(y) }}
              aria-label={t('games.bridges.island', {
                id: i + 1,
                current: degrees[i],
                goal: degree,
              })}
              aria-pressed={selected === i}
              disabled={!interactive}
              onClick={() => choose(i)}
              onKeyDown={(event) => navigate(event, i)}
            >
              <Island goal={degree} degree={degrees[i]} />
            </button>
          ))}
          {active && overview && (
            <button
              type='button'
              className='hashi-resume'
              aria-label={t('games.bridges.zoom')}
              onClick={() => setOverview(false)}
            />
          )}
        </div>
      </div>
      <p className='hashi-note' role='status'>
        {note}
      </p>
      {active && (
        <div className='hashi-tools'>
          <button type='button' disabled={!history.length} onClick={undo}>
            <Undo2 size={17} />
            {t('games.bridges.undo')}
          </button>
          <button
            type='button'
            disabled={!bridges.length}
            onClick={() => change([])}
          >
            <RotateCcw size={17} />
            {t('games.bridges.reset')}
          </button>
          <button
            type='button'
            className='hashi-fit'
            data-size={size}
            onClick={() => setOverview(!overview)}
            aria-pressed={overview}
            aria-label={
              overview ? t('games.bridges.zoom') : t('games.bridges.fit')
            }
          >
            {overview ? <ZoomIn size={18} /> : <ZoomOut size={18} />}
          </button>
          <button type='button' onClick={onChange}>
            {t('games.bridges.new')}
          </button>
        </div>
      )}
    </>
  );
}
