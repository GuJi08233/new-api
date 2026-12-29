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

import { validDiscipleName } from './mission_advisor';
import { MAX_DISCIPLES } from './mentor_advisor';

// pkg/wendao/{content,sect,lineage}.go. Generations can outlive the roster.
const MIN_REALM = 2;
export const LINEAGE_SLOTS = 2;
const BONUS = 15;
const invalid = Symbol('invalid field');
const valid = (n, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && !Object.is(n, -0) && n >= min && n <= max;

// Aliased objects and sparse arrays must not re-read a getter or inherit a
// field. A throwing getter is distinct from an omitted zero.
function snapshotReader() {
  const cache = new WeakMap();
  function read(source, key, fallback) {
    if (!source || typeof source !== 'object') return invalid;
    let values = cache.get(source);
    if (!values) {
      values = new Map();
      cache.set(source, values);
    }
    if (!values.has(key)) {
      try {
        values.set(key, Object.hasOwn(source, key) ? source[key] : undefined);
      } catch {
        values.set(key, invalid);
      }
    }
    const value = values.get(key);
    return value === undefined ? fallback : value;
  }
  function list(source, limit) {
    try {
      if (!Array.isArray(source)) return null;
    } catch {
      // A revoked proxy also throws on the array brand check.
      return null;
    }
    const length = read(source, 'length');
    if (!valid(length, 0, limit)) return null;
    return Array.from({ length }, (_, i) => read(source, i));
  }
  return { read, list };
}

// LineageView can lag behind Sect.View. A new direct disciple still takes a
// seat, even when teaching is paused or the disciple has caught up in realm.
function successionPlan({ read, list }, sect, lineage, roster) {
  const teachers = list(read(lineage, 'teachers'), MAX_DISCIPLES);
  if (
    !teachers ||
    read(lineage, 'min_realm') !== MIN_REALM ||
    read(lineage, 'slots') !== LINEAGE_SLOTS ||
    read(lineage, 'bonus_pct') !== BONUS
  )
    return null;

  const at = read(sect, 'now');
  const cap = read(sect, 'cap');
  const busy = list(read(lineage, 'busy'), MAX_DISCIPLES);
  const seen = new Set();
  const eligible = [];
  let free = 0;
  for (const entry of teachers) {
    const id = read(entry, 'id');
    const teacher = roster.get(id);
    const students = list(read(entry, 'students'), LINEAGE_SLOTS);
    if (!teacher || teacher.realm < MIN_REALM || seen.has(id) || !students)
      return null;
    seen.add(id);
    if (
      new Set(students).size !== students.length ||
      students.some((student) => roster.get(student)?.teacherId !== id)
    )
      return null;
    if (teacher.studentCount > LINEAGE_SLOTS) return null;
    const seats = LINEAGE_SLOTS - teacher.studentCount;
    free += seats;
    if (
      seats &&
      teacher.generation < Number.MAX_SAFE_INTEGER &&
      !busy?.includes(id) &&
      Object.is(teacher.mission, 0) &&
      Object.is(teacher.outpost, 0) &&
      valid(at) &&
      valid(teacher.injured, 0, at)
    )
      eligible.push({
        id,
        name: teacher.name,
        generation: teacher.generation,
        seats,
      });
  }
  for (const row of roster.values()) {
    if (row.realm >= MIN_REALM && !seen.has(row.id)) return null;
  }

  const plan = { total: teachers.length * LINEAGE_SLOTS, free, teacher: null };
  if (!teachers.length) return { ...plan, reason: 'noTeacher' };
  if (!free) return { ...plan, reason: 'noSeat' };
  if (
    !valid(cap, 2, MAX_DISCIPLES) ||
    cap < roster.size ||
    !valid(at) ||
    !busy ||
    new Set(busy).size !== busy.length ||
    !busy.every((id) => valid(id, 1))
  )
    return null;
  if (cap === roster.size)
    return { ...plan, reason: cap === MAX_DISCIPLES ? 'maxCapacity' : 'full' };
  if (!eligible.length) return { ...plan, reason: 'away' };
  const until = read(sect, 'recruit_at');
  const recruits = list(read(sect, 'recruits'), 3);
  if (
    !valid(until) ||
    until <= at ||
    !recruits?.some((candidate) => {
      const sum = read(candidate, 'sum');
      return (
        typeof sum === 'string' &&
        sum.trim().length > 0 &&
        validDiscipleName(list(read(candidate, 'name'), 3)) &&
        valid(read(candidate, 'talent'), 1, 5) &&
        valid(read(candidate, 'layer'), 1, 3)
      );
    })
  )
    return { ...plan, reason: 'noCandidate' };
  // Extend the deepest branch, preferring a first student, then stable ID.
  eligible.sort(
    (a, b) => b.generation - a.generation || b.seats - a.seats || a.id - b.id,
  );
  return { ...plan, teacher: eligible[0] };
}

export function deriveLineageAdvisor(snapshot) {
  const reader = snapshotReader();
  const { read, list } = reader;
  const sect = read(snapshot, 'sect', snapshot);
  const raw = read(sect, 'disciples');
  // A founded sect with no disciples serializes its nil Go slice as null.
  const disciples = raw === null ? [] : list(raw, MAX_DISCIPLES);
  if (!disciples) return null;

  const roster = new Map();
  for (const d of disciples) {
    const id = read(d, 'id');
    const realm = read(d, 'realm');
    const generation = read(d, 'generation', 1);
    const teacherId = read(d, 'teacher_id', 0);
    const pct = read(d, 'teaching_pct', 0);
    if (
      !valid(id, 1) ||
      roster.has(id) ||
      !valid(realm, 0, 6) ||
      !valid(generation, 1) ||
      !valid(teacherId) ||
      teacherId === id ||
      (generation === 1) !== (teacherId === 0) ||
      (!Object.is(pct, 0) && pct !== BONUS) ||
      (!teacherId && pct)
    )
      return null;
    const name = list(read(d, 'name'), 3);
    const saved = list(read(d, 'teacher_name'), 3);
    roster.set(id, {
      id,
      generation,
      realm,
      teacherId,
      pct,
      studentCount: 0,
      name: validDiscipleName(name) ? name : null,
      teacherName: validDiscipleName(saved) ? saved : null,
      mission: read(d, 'mission'),
      outpost: read(d, 'outpost', 0),
      injured: read(d, 'injured'),
    });
  }

  const counts = { active: 0, graduated: 0, waiting: 0, departed: 0 };
  const groups = new Map();
  let depth = 0;
  for (const row of roster.values()) {
    const { generation, teacherId, pct } = row;
    const teacher = roster.get(teacherId);
    // Each edge goes back exactly one generation. This excludes every cycle
    // without walking ancestors or allocating an array up to the deepest generation.
    if (teacher && teacher.generation !== generation - 1) return null;
    if (teacher) teacher.studentCount++;
    let status = 'origin';
    if (teacherId) {
      if (!teacher) {
        if (pct) return null;
        status = 'departed';
      } else if (pct) {
        if (teacher.realm <= row.realm) return null;
        status = 'active';
      } else {
        // There is no graduation flag. Only infer parity for a live pair.
        status = row.realm >= teacher.realm ? 'graduated' : 'waiting';
      }
      counts[status]++;
    }
    depth = Math.max(depth, generation);
    if (!groups.has(generation)) groups.set(generation, []);
    groups.get(generation).push({
      id: row.id,
      name: row.name,
      teacherId,
      teacherName: row.teacherName ?? teacher?.name ?? null,
      status,
      pct,
    });
  }
  const generations = Array.from(groups, ([generation, members]) => ({
    generation,
    members,
  })).sort((a, b) => a.generation - b.generation);
  return {
    depth,
    enrolled: roster.size,
    ...counts,
    missing: depth - groups.size,
    generations,
    plan: successionPlan(reader, sect, read(snapshot, 'lineage'), roster),
  };
}
