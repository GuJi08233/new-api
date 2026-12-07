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

function safeDecode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// 解析 /trade/* 路径为单页内视图状态，保持 URL 深链与浏览器前进后退完全兼容。
export function parseTradePath(pathname = '/trade') {
  const clean = String(pathname || '/trade').replace(/\/+$/, '') || '/trade';
  if (clean === '/trade') {
    return { tab: 'spot', symbol: '', shortSubTab: 'pk' };
  }
  if (!clean.startsWith('/trade/')) {
    return { tab: 'spot', symbol: '', shortSubTab: 'pk' };
  }
  const rest = clean.slice('/trade/'.length);
  const parts = rest.split('/').filter(Boolean);
  const head = parts[0] || '';
  switch (head) {
    case 'assets':
      return { tab: 'assets', symbol: '', shortSubTab: 'pk' };
    case 'leaderboard':
      return { tab: 'leaderboard', symbol: '', shortSubTab: 'pk' };
    case 'insights':
      return { tab: 'insights', symbol: '', shortSubTab: 'pk' };
    case 'short':
      return { tab: 'short', symbol: '', shortSubTab: 'pk' };
    case 'prediction':
      return { tab: 'short', symbol: '', shortSubTab: 'prediction' };
    case 'baskets':
      return { tab: 'baskets', symbol: '', shortSubTab: 'pk' };
    case 'arena':
      return { tab: 'arena', symbol: '', shortSubTab: 'pk' };
    case 'futures':
      return {
        tab: 'futures',
        symbol: parts[1] ? safeDecode(parts[1]) : '',
        shortSubTab: 'pk',
      };
    default:
      return {
        tab: 'spot',
        symbol: safeDecode(head),
        shortSubTab: 'pk',
      };
  }
}
