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

import React, { useRef, useState } from 'react';
import { Check, RotateCcw, Undo2, Redo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getGameLevelNames } from '../../../constants/game.constants';
import { useMounted } from '../common/usePuzzleStorage';
import Board from './Board';
import {
  analyze,
  blankWalls,
  LEVELS,
  validReceipt,
  validSession,
  validWalls,
} from './engine';

export default function DbchocoGame({
  ready,
  verification,
  onStart,
  onResume,
  onFinish,
  onSaveDraft,
  onLeave,
}) {
  const { t } = useTranslation();
  const names = getGameLevelNames(t).dbchoco;
  const [level, setLevel] = useState(1);
  const [round, setRound] = useState(null);
  const [history, setHistory] = useState(null);
  const edits = useRef(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const mounted = useMounted();
  const locked = useRef(false);

  const begin = async (resume) => {
    if (!mounted.current || locked.current || (resume ? !onResume : !ready))
      return;
    locked.current = true;
    setBusy(true);
    setNotice('');
    try {
      const response = await (resume ? onResume() : onStart(level));
      if (!mounted.current) return;
      const puzzle = response?.data;
      if (!validSession(puzzle) || (!resume && puzzle.level !== level)) {
        setNotice(response?.error || t('games.dbchoco.invalid'));
        return;
      }
      const walls = validWalls(puzzle, response.walls)
        ? response.walls
        : blankWalls(puzzle.rows, puzzle.cols);
      edits.current = { walls, past: [], future: [] };
      setRound(puzzle);
      setHistory(edits.current);
    } catch {
      if (mounted.current) setNotice(t('games.dbchoco.invalid'));
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const edit = (action, r, c, stroke) => {
    if (!mounted.current || locked.current || !round || !edits.current) return;
    const { walls, past, future } = edits.current;
    let next;
    if (action === 'undo') {
      if (!past.length) return;
      next = {
        walls: past.at(-1),
        past: past.slice(0, -1),
        future: [...future, walls],
      };
    } else if (action === 'redo') {
      if (!future.length) return;
      next = {
        walls: future.at(-1),
        past: [...past, walls],
        future: future.slice(0, -1),
      };
    } else {
      const continued = stroke && edits.current.stroke === stroke;
      let updated;
      if (action === 'reset') updated = blankWalls(round.rows, round.cols);
      else {
        const key = action === 'h' ? 'hWalls' : 'vWalls';
        const rows = walls[key].slice();
        rows[r] = rows[r].slice();
        rows[r][c] ^= 1;
        updated = { ...walls, [key]: rows };
      }
      next = {
        walls: updated,
        past: continued ? past : [...past.slice(-99), walls],
        future: [],
        stroke,
      };
    }
    edits.current = next;
    setHistory(next);
    setNotice('');
    onSaveDraft?.(round.session_id, { puzzle: round, ...next.walls });
  };

  const leave = () => {
    edits.current = null;
    setRound(null);
    setHistory(null);
    onLeave?.();
  };
  const submit = async () => {
    if (!mounted.current || !round || !edits.current || locked.current) return;
    const { walls } = edits.current;
    if (!analyze(round, walls).valid) {
      setNotice(t('games.dbchoco.incomplete'));
      return;
    }
    locked.current = true;
    setBusy(true);
    setNotice('');
    const { session_id, level, rows, cols } = round;
    const payload = {
      session_id,
      level,
      rows,
      cols,
      hWalls: walls.hWalls,
      vWalls: walls.vWalls,
    };
    try {
      const response = await onFinish(payload);
      if (!mounted.current) return;
      if (response?.pending || response?.expired) {
        leave();
        if (response.expired) setNotice(t('games.dbchoco.expired'));
        return;
      }
      if (!validReceipt(response?.data, payload)) {
        setNotice(response?.error || t('games.dbchoco.invalid'));
        return;
      }
      setNotice(t('games.dbchoco.won'));
      leave();
    } catch {
      if (mounted.current) setNotice(t('games.dbchoco.invalid'));
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const shortcut = (event) => {
    if (
      event.isComposing ||
      event.nativeEvent?.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      locked.current
    )
      return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      edit(key === 'y' || event.shiftKey ? 'redo' : 'undo');
    } else if (key === 'escape') {
      event.preventDefault();
      edit('reset');
    }
  };
  if (round && history) {
    const { walls, past, future } = history;
    const result = analyze(round, walls);
    return (
      <section className='dbchoco-main' onKeyDown={shortcut}>
        <h2>{names[round.level - 1]}</h2>
        <p className='dbchoco-status' role='status'>
          {notice ||
            (result.valid
              ? t('games.dbchoco.ready')
              : t('games.dbchoco.drawWalls'))}
        </p>
        <Board
          puzzle={round}
          walls={walls}
          analysis={result}
          locked={busy}
          onToggle={edit}
        />
        <div className='dbchoco-controls'>
          <button
            type='button'
            onClick={() => edit('undo')}
            disabled={!past.length || busy}
          >
            <Undo2 size={17} />
            {t('撤销')}
          </button>
          <button
            type='button'
            onClick={() => edit('redo')}
            disabled={!future.length || busy}
          >
            <Redo2 size={17} />
            {t('games.dbchoco.redo')}
          </button>
          <button type='button' onClick={() => edit('reset')} disabled={busy}>
            <RotateCcw size={17} />
            {t('重置')}
          </button>
          <button
            type='button'
            onClick={submit}
            disabled={busy || !result.valid}
          >
            <Check size={17} />
            {t('提交')}
          </button>
          <button
            type='button'
            onClick={() => {
              if (!locked.current) leave();
            }}
            disabled={busy}
          >
            {t('games.dbchoco.menu')}
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className='dbchoco-main'>
      <div className='dbchoco-controls'>
        {LEVELS.map((item) => (
          <button
            key={item.level}
            type='button'
            disabled={busy || !ready}
            aria-pressed={level === item.level}
            onClick={() => setLevel(item.level)}
          >
            {names[item.level - 1]} · {item.rows}×{item.cols}
          </button>
        ))}
      </div>
      {verification}
      <div className='dbchoco-controls'>
        <button
          type='button'
          disabled={busy || !ready}
          onClick={() => begin(false)}
        >
          {t('开始游戏')}
        </button>
        {onResume && (
          <button type='button' disabled={busy} onClick={() => begin(true)}>
            {t('继续游戏')}
          </button>
        )}
      </div>
      <p className='dbchoco-status' role='status'>
        {notice}
      </p>
    </section>
  );
}
