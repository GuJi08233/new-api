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

import { useLayoutEffect, useRef } from 'react';

// 抽屉、沉浸层和确认框共享同一个 Portal，打开顺序不一定是显示层级。
const layers = [];
const background = [];

function tabStops(node) {
  return Array.from(
    node.querySelectorAll(
      'button, a[href], input, select, textarea, [tabindex]',
    ),
  ).filter(
    (el) =>
      el.tabIndex >= 0 &&
      !el.matches(':disabled') &&
      !el.closest('[inert], [aria-hidden="true"]') &&
      el.getClientRects().length &&
      getComputedStyle(el).visibility === 'visible',
  );
}

function trapTab(event) {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const { node } = layers.at(-1);
  const stops = tabStops(node);
  const first = stops[0];
  const last = stops.at(-1);
  const active = document.activeElement;
  if (!stops.includes(active) || active === (event.shiftKey ? first : last)) {
    event.preventDefault();
    const target = event.shiftKey ? last : first;
    (target || node).focus();
  }
}

function activateTopLayer(restore) {
  for (const el of background) el.inert = false;
  background.length = 0;

  const top = layers.at(-1);
  if (top) {
    const root = top.node.closest('.wd-phone') || document.body;
    for (
      let el = top.layer;
      el !== root && el.parentElement;
      el = el.parentElement
    ) {
      for (const sibling of el.parentElement.children) {
        if (sibling === el || sibling.inert) continue;
        sibling.inert = true;
        background.push(sibling);
      }
    }
  }

  if (
    restore?.isConnected &&
    (!top || top.node.contains(restore)) &&
    !restore.closest('[inert], [hidden]') &&
    restore.getClientRects().length
  ) {
    restore.focus({ preventScroll: true });
    if (document.activeElement === restore) return;
  }
  if (top) {
    const target = tabStops(top.node)[0] || top.node;
    target.focus({ preventScroll: true });
  }
}

export function useModalFocus(visible, zIndex, canPortal) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!visible || !node) return;
    const layer = node.closest(
      '.wd-sheet-layer, .wd-confirm-backdrop, .wd-immersive-overlay',
    );
    const entry = { node, layer, zIndex, trigger: document.activeElement };
    if (!layers.length) document.addEventListener('keydown', trapTab, true);
    layers.push(entry);
    layers.sort((a, b) => a.zIndex - b.zIndex);
    activateTopLayer(layers.at(-1) === entry ? null : entry.trigger);

    return () => {
      const wasTop = layers.at(-1) === entry;
      layers.splice(layers.indexOf(entry), 1);
      if (!layers.length)
        document.removeEventListener('keydown', trapTab, true);
      for (const other of layers) {
        if (node.contains(other.trigger)) other.trigger = entry.trigger;
      }
      if (wasTop) activateTopLayer(entry.trigger);
    };
  }, [visible, zIndex, canPortal]);
  return ref;
}
