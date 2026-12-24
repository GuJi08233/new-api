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

export const SPEED_TIER_RATIO_OPTION_KEY = 'billing_setting.speed_tier_ratio';
export const MAX_SPEED_TIER_RATIO = 1000;

export const SPEED_TIER_PRESETS = [
  { key: 'openai:priority', defaultRatio: 2 },
  { key: 'openai:fast', defaultRatio: 2 },
  { key: 'openai:ultrafast', defaultRatio: 4 },
  { key: 'openai:flex', defaultRatio: 0.5 },
  { key: 'claude:fast', defaultRatio: 6 },
];

export function isValidSpeedTierKey(key) {
  const trimmed = String(key || '').trim();
  if (!trimmed) {
    return false;
  }
  const parts = trimmed.split(':');
  return (
    (parts.length === 2 || parts.length === 3) &&
    parts.every((part) => part.trim().length > 0 && !/\s/.test(part))
  );
}

export function isValidSpeedTierRatio(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 && num <= MAX_SPEED_TIER_RATIO;
}

export function validateSpeedTierRows(rows, t = (s) => s) {
  const result = {};
  const seen = new Set();

  for (const row of rows) {
    const key = String(row?.key || '').trim();
    const rawRatio = row?.ratio;

    if (!key) {
      return {
        valid: false,
        error: t('速度档键名不能为空，请填写或删除空行'),
        data: null,
      };
    }
    if (!isValidSpeedTierKey(key)) {
      return {
        valid: false,
        error: t(
          '无效的速度档键名：{{key}}（格式应为 provider:tier 或 provider:model:tier）',
          {
            key,
          },
        ),
        data: null,
      };
    }
    const normalizedKey = key.toLowerCase();
    if (seen.has(normalizedKey)) {
      return {
        valid: false,
        error: t('存在重复的速度档键名：{{key}}', { key: normalizedKey }),
        data: null,
      };
    }
    if (
      rawRatio === '' ||
      rawRatio === null ||
      rawRatio === undefined ||
      !isValidSpeedTierRatio(rawRatio)
    ) {
      return {
        valid: false,
        error: t('{{key}} 的倍率必须是大于 0 且不超过 1000 的有限数字', {
          key: normalizedKey,
        }),
        data: null,
      };
    }
    seen.add(normalizedKey);
    result[normalizedKey] = Number(rawRatio);
  }

  return { valid: true, error: '', data: result };
}
