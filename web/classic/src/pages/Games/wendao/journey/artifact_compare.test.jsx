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
import i18next from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import zh from '../../../../i18n/locales/zh-CN.json';
import vectors from '../../../../../../../pkg/wendao/testdata/artifact_compare.json';
import {
  ARTIFACT_COMPARE_SLOTS,
  artifactGearMods,
  artifactGearScore,
  compareArtifact,
  scaleArtifactValue,
} from './artifact_compare';
import ArtifactComparePanel from './ArtifactComparePanel';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({
    lng: 'zh-CN',
    resources: { 'zh-CN': zh },
    interpolation: { escapeValue: false },
  });
});

const hero = vectors[0].hero;

describe('artifact compare projection', () => {
  for (const vector of vectors) {
    test(`matches Go equipment and ratings: ${vector.name}`, () => {
      const { hero, candidate_id, current, preview, set_changes } = vector;
      const before = structuredClone(hero);
      const result = compareArtifact(hero, candidate_id);
      for (const [summary, rating, expected] of [
        [result.currentSummary, result.currentRating, current],
        [result.previewSummary, result.previewRating, preview],
      ]) {
        // doufa.Mods omits zeroes on the wire.
        const mods = Object.fromEntries(
          Object.entries(summary.totalMods).filter(([, value]) => value !== 0),
        );
        expect(mods).toEqual(expected.total_mods);
        expect(summary.sets).toEqual(expected.sets);
        expect(summary.score).toBe(expected.score);
        expect(rating).toEqual(expected.rating);
      }
      expect(result.setChanges).toEqual(set_changes);
      for (const key of Object.keys({
        ...current.total_mods,
        ...preview.total_mods,
      })) {
        expect(result.modDelta[key]).toBe(
          (preview.total_mods[key] ?? 0) - (current.total_mods[key] ?? 0),
        );
      }
      expect(result.scoreDelta).toBe(preview.score - current.score);
      expect(result.ratingScoreDelta).toBe(
        preview.rating.score - current.rating.score,
      );
      expect(hero).toEqual(before);
    });
  }

  test('preserves the original golden projection and upgrade recommendation', () => {
    const result = compareArtifact(hero, 5);
    expect(result.currentStats).toEqual({
      attack: 25,
      defense: 75,
      hp: 75,
      speed: 8,
      crit: 4,
      block: 1,
    });
    expect(result.previewStats).toEqual({
      attack: 32,
      defense: 135,
      hp: 135,
      speed: 8,
      crit: 4,
      block: 0,
    });
    expect(result.delta).toEqual({
      attack: 7,
      defense: 60,
      hp: 60,
      speed: 0,
      crit: 0,
      block: -1,
    });
    expect(result.scoreDelta).toBe(163);
    expect(result.ratingScoreDelta).toBe(14);
    expect(result.recommendedUpgrade).toBe(true);
  });

  test('legacy numeric gear, partial rule tables and raw enchants retain the comparison contract', () => {
    expect(ARTIFACT_COMPARE_SLOTS).toEqual([
      'weapon_charm',
      'robe',
      'pendant',
      'boots',
    ]);
    const weapon = {
      ...hero.gear_bag[0],
      quality: '2',
      enhance: '1',
      base: { stat: 'damage', val: '10' },
    };
    const rules = {
      sets: [null],
      enchants: [null, { key: 'edge', mods: { damage: 7 } }],
      enchant_score: 19,
    };
    expect(scaleArtifactValue('10', '1')).toBe(11);
    expect(artifactGearScore(weapon, rules)).toBe(60 + 25 + 44 + 8 + 19);
    expect(artifactGearScore({ ...weapon, score: '155' }, rules)).toBe(155);
    expect(artifactGearMods(weapon, rules)).toMatchObject({
      damage: 18,
      haste: 2,
      ward: 0,
    });
    const result = compareArtifact(
      { ...hero, gear_bag: [weapon, ...hero.gear_bag.slice(1)] },
      5,
      { equip: { sets: {}, enchants: 'invalid' } },
    );
    expect(result.currentScore).toBe(vectors[0].current.score);
    expect(result.previewScore).toBe(vectors[0].preview.score);
    expect(result.currentRating).toEqual(vectors[0].current.rating);
    expect(result.previewRating).toEqual(vectors[0].preview.rating);
  });

  test('invalid IDs and slots preserve current equipment and ratings', () => {
    const invalid = {
      ...hero,
      gear_bag: [
        ...hero.gear_bag,
        null,
        { id: 0, slot: 'boots' },
        { id: 6, slot: 'invalid' },
      ],
    };
    for (const id of [0, 6, 404]) {
      const result = compareArtifact(invalid, id);
      expect(result.candidateId).toBe(0);
      expect(result.currentScore).toBe(586);
      expect(result.previewRating).toEqual(vectors[0].current.rating);
      expect(result.scoreDelta).toBe(0);
      expect(result.ratingScoreDelta).toBe(0);
      expect(result.setChanges).toEqual([]);
      expect(result.recommendedUpgrade).toBe(false);
    }
    expect(compareArtifact(null, 0).previewRating.grade).toBe('C');
  });

  test('empty slot and server scores count each enchant only once', () => {
    const gear = { ...hero.gear_bag[0], score: 155 };
    const result = compareArtifact({ gear_bag: [gear] }, gear.id, {
      equip: {
        enchants: [{ key: 'edge', mods: { damage: 6 } }],
        enchant_score: 18,
      },
    });
    expect(result.current).toBeNull();
    expect(result.previewSummary.totalMods.damage).toBe(17);
    expect(result.scoreDelta).toBe(155);
    expect(result.previewRating.equipped_slots).toBe(1);
  });
});

describe('artifact compare panel', () => {
  let renderer;
  const find = (id) =>
    renderer.root.findByProps({ 'data-testid': 'artifact-compare-' + id });
  const panel = (value, equip, busy = false) => (
    <I18nextProvider i18n={i18n}>
      <ArtifactComparePanel hero={value} busy={busy} equip={equip} />
    </I18nextProvider>
  );

  afterEach(() => {
    act(() => renderer?.unmount());
  });

  test('only an explicit click equips the selected, unequipped item', () => {
    const equip = mock();
    renderer = create(panel(hero, equip));
    expect(
      find('select')
        .findAllByType('option')
        .map((option) => option.props.value),
    ).toEqual([0, 5]);
    act(() => find('select').props.onChange({ target: { value: '5' } }));
    expect(find('stat-damage').findByType('b').children.join('')).toBe('+7%');
    expect(find('stat-vigor').findByType('b').children.join('')).toBe('+60');
    expect(find('stat-ward').findByType('b').children.join('')).toBe('-1');
    expect(find('stat-pierce').findByType('b').children.join('')).toBe('-1');
    expect(find('stat-focus').findAllByType('span')[0].children.join('')).toBe(
      '法术冷却缩减',
    );
    expect(
      find('builds')
        .findAllByType('strong')
        .map((item) => item.children.join('')),
    ).toEqual(['28% → 34%', '24% → 41%', '19% → 19%']);
    expect(find('score-delta').findByType('strong').children).toEqual(['+163']);
    expect(equip).not.toHaveBeenCalled();
    act(() => renderer.update(panel(hero, equip, true)));
    expect(find('equip').props.disabled).toBe(true);
    act(() => find('equip').props.onClick());
    expect(equip).not.toHaveBeenCalled();
    act(() => renderer.update(panel(hero, equip)));
    act(() => find('equip').props.onClick());
    expect(equip).toHaveBeenCalledWith(5);
    act(() => find('clear').props.onClick());
    expect(find('select').props.value).toBe(0);
    expect(equip).toHaveBeenCalledTimes(1);
  });

  test('drops a stale selection when the bag or equipment changes', () => {
    const equip = mock();
    renderer = create(panel(hero, equip));
    act(() => find('select').props.onChange({ target: { value: '5' } }));
    act(() =>
      renderer.update(
        panel({ ...hero, equip: { ...hero.equip, robe: 5 } }, equip),
      ),
    );
    expect(find('select').props.value).toBe(0);
    act(() => find('select').props.onChange({ target: { value: '2' } }));
    act(() => renderer.update(panel({ gear_bag: [] }, equip)));
    expect(find('select').props.disabled).toBe(true);
    expect(find('empty').children).toEqual([
      i18n.t('wendao.artifactCompare.noCandidates'),
    ]);
    expect(equip).not.toHaveBeenCalled();
  });
});

test('missing elements never form a phantom metal set in a compact comparison', () => {
  const result = compareArtifact(
    {
      gear_bag: [
        { id: 1, slot: 'robe', element: 0 },
        { id: 2, slot: 'boots' },
      ],
      equip: { robe: 1 },
    },
    2,
  );
  expect(result.previewSets).toEqual([]);
  expect(result.previewMods.damage).toBe(0);
  expect(result.previewRating.best_set_pieces).toBe(1);
  expect(result.scoreDelta).toBe(20);
});
