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

const EMPTY_LOG_OTHER = Object.freeze({});
const LOG_OTHER_CACHE_MAX = 500;
const logOtherCache = new Map();

function normalizeLogModelName(value) {
  return typeof value === 'string' ? value.trim() || null : null;
}

export function getLogModelNames(modelName, other) {
  return {
    requestModel: normalizeLogModelName(modelName),
    channelModel: other?.is_model_mapped
      ? normalizeLogModelName(other.upstream_model_name)
      : null,
    responseModel: normalizeLogModelName(
      other?.admin_info?.response_model_name,
    ),
  };
}

export function getLogOther(otherStr) {
  if (otherStr === undefined || otherStr === null || otherStr === '') {
    return EMPTY_LOG_OTHER;
  }
  if (typeof otherStr === 'object') {
    return otherStr;
  }
  if (logOtherCache.has(otherStr)) {
    return logOtherCache.get(otherStr);
  }
  try {
    const parsed = JSON.parse(otherStr);
    if (logOtherCache.size >= LOG_OTHER_CACHE_MAX) {
      const oldestKey = logOtherCache.keys().next().value;
      logOtherCache.delete(oldestKey);
    }
    logOtherCache.set(otherStr, parsed);
    return parsed;
  } catch (e) {
    console.error(`Failed to parse record.other: "${otherStr}".`, e);
    return null;
  }
}
