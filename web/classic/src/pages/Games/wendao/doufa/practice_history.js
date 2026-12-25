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
export const MAX_PRACTICE_RECORDS = 5;

export const appendPracticeRecord = (records, record) =>
  [record, ...(Array.isArray(records) ? records : [])].slice(
    0,
    MAX_PRACTICE_RECORDS,
  );

export const clearPracticeHistory = () => [];

export const selectPracticeBaseline = (records) => {
  const list = Array.isArray(records) ? records : [];
  return (
    list
      .filter((record) => record?.complete)
      .sort((a, b) => (b.dps || 0) - (a.dps || 0))[0]?.id ??
    list[0]?.id ??
    null
  );
};

export const choosePracticeBaseline = (records, id) =>
  (Array.isArray(records) ? records : []).some((record) => record?.id === id)
    ? id
    : selectPracticeBaseline(records);

export const calcPracticeDpsDelta = (dps, baselineDps) => {
  const value = Number(dps);
  const baseline = Number(baselineDps);
  if (!Number.isFinite(value) || !Number.isFinite(baseline) || baseline <= 0) {
    return null;
  }
  return ((value - baseline) / baseline) * 100;
};
