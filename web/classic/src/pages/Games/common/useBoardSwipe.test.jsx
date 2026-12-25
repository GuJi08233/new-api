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

import React from 'react';
import { act, create } from 'react-test-renderer';
import { afterEach, expect, mock, test } from 'bun:test';
import { useBoardSwipe } from './useBoardSwipe';

let renderer;

function Board({ session, move }) {
  return <div {...useBoardSwipe(session, move)} />;
}

function mountBoard() {
  const move = mock();
  const capture = mock();
  act(() => {
    renderer = create(<Board session={1} move={move} />);
  });
  const pointer = {
    pointerId: 5,
    isPrimary: true,
    button: 0,
    clientX: 10,
    clientY: 20,
    currentTarget: { setPointerCapture: capture },
  };
  return {
    board: renderer.root.findByType('div').props,
    move,
    capture,
    pointer,
  };
}

afterEach(() => act(() => renderer.unmount()));

test('鼠标或触屏轻点保留格子的原生点击，达到 24px 才捕获并且只滑动一次', () => {
  const { board, move, capture, pointer } = mountBoard();
  const short = { ...pointer, clientX: 33 };
  const drag = { ...pointer, clientX: 34 };
  const click = { detail: 1, nativeEvent: pointer, stopPropagation: mock() };
  board.onPointerDown(pointer);
  board.onPointerMove(short);
  board.onPointerUp(short);
  board.onClickCapture(click);
  expect(capture).not.toHaveBeenCalled();
  expect(move).not.toHaveBeenCalled();
  expect(click.stopPropagation).not.toHaveBeenCalled();

  board.onPointerDown(pointer);
  board.onPointerMove(drag);
  board.onPointerMove(drag);
  expect(capture.mock.calls).toEqual([[5]]);
  board.onPointerUp(drag);
  board.onLostPointerCapture(pointer);
  expect(move.mock.calls).toEqual([[{ x: 24, y: 0 }]]);
  board.onClickCapture({ ...click, detail: 0 });
  board.onClickCapture({ ...click, nativeEvent: { pointerId: 6 } });
  expect(click.stopPropagation).not.toHaveBeenCalled();
  board.onClickCapture(click);
  board.onClickCapture(click);
  expect(click.stopPropagation).toHaveBeenCalledTimes(1);
});

test('副键、第二指和取消不走步，换局后不会沿用旧起点', () => {
  const { board, move, capture, pointer } = mountBoard();
  const drag = { ...pointer, clientY: 50 };
  const second = { ...drag, pointerId: 6, isPrimary: false };
  board.onPointerDown({ ...pointer, button: 2 });
  board.onPointerMove(drag);
  board.onPointerUp(drag);
  expect(capture).not.toHaveBeenCalled();
  for (const cancel of [board.onPointerCancel, board.onLostPointerCapture]) {
    board.onPointerDown(pointer);
    board.onPointerMove(drag);
    cancel(pointer);
    board.onPointerUp(drag);
  }
  board.onPointerDown(pointer);
  act(() => renderer.update(<Board session={2} move={move} />));
  const next = renderer.root.findByType('div').props;
  next.onPointerUp(drag);
  expect(move).not.toHaveBeenCalled();
  next.onPointerDown(pointer);
  next.onPointerDown(second);
  next.onPointerUp(second);
  next.onPointerCancel(second);
  next.onPointerUp(drag);
  expect(move.mock.calls).toEqual([[{ x: 0, y: 30 }]]);
});
