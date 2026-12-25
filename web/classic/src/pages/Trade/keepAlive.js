/*
Copyright (C) 2025 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

export function marketQuotePrice(quote, side, ready) {
  if (!ready) return 0;
  const value = Number(side === 'long' ? quote?.ask : quote?.bid);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function mergeCandleBars(existing, incoming, realtime = []) {
  const byOpen = new Map();
  existing.forEach((bar) => byOpen.set(bar.openMs, bar));
  incoming.forEach((bar) => byOpen.set(bar.openMs, bar));
  realtime.forEach((bar) => {
    const current = byOpen.get(bar.openMs);
    if (!current) {
      byOpen.set(bar.openMs, bar);
      return;
    }
    byOpen.set(bar.openMs, {
      ...current,
      high: Math.max(Number(current.high), Number(bar.high)),
      low: Math.min(Number(current.low), Number(bar.low)),
      close: bar.close,
      volume: Math.max(Number(current.volume), Number(bar.volume)),
      quote:
        current.quote == null || bar.quote == null
          ? (current.quote ?? bar.quote)
          : Math.max(Number(current.quote), Number(bar.quote)),
    });
  });
  return [...byOpen.values()].sort((a, b) => a.openMs - b.openMs);
}

export function sameOrderIds(left, right) {
  if (left.length !== right.length) return false;
  const ids = new Set(left);
  return right.every((id) => ids.has(id));
}

export function panelModalVisible(active, visible) {
  return Boolean(active && visible);
}

export function transferModalVisible(active, direction) {
  return Boolean(active && direction);
}
