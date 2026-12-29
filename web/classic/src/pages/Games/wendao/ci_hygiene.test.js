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

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { list, parse } from 'postcss';

const games = join(import.meta.dir, '..');
const parser = new Bun.Transpiler({ loader: 'jsx' });
const imports = new Map();
const isSemi = (path) => /^@douyinfe\/semi-ui(?:\/|$)/.test(path);

function gameFiles(pattern, scope = '{wendao,sect}') {
  return new Bun.Glob(`${scope}/**/${pattern}`).scanSync({ cwd: games });
}

// 只解析导入声明，避免执行组件、测试或它们的依赖。
function importsOf(file) {
  if (!imports.has(file)) {
    const code = readFileSync(join(games, file));
    imports.set(file, parser.scanImports(code));
  }
  return imports.get(file);
}

function importsSemi(file) {
  return importsOf(file).some(({ path }) => isSemi(path));
}

test.each([
  [
    'cave',
    'AlchemyCodexAdvisorPanel',
    'alchemy_codex_advisor',
    '.wd-aca-panel',
    'button',
  ],
  [
    'cave',
    'ForgeCodexAdvisorPanel',
    'forge_codex_advisor',
    '.wd-fca-panel',
    'button',
  ],
  [
    'sect',
    'SectStewardAdvisorPanel',
    'sect_steward_advisor',
    '.sc-steward-advisor',
    'button',
  ],
  [
    'journey',
    'TowerIntelAdvisorPanel',
    'tower_intel_advisor',
    '.wd-tower-intel-advisor',
    'button',
  ],
  [
    '.',
    'DaoCardAdvisorPanel',
    'dao_card_advisor',
    '.wd-dao-card-advisor',
    'button',
  ],
  [
    '.',
    'DaoTitleAdvisorPanel',
    'dao_title_advisor',
    '.wd-dao-title-advisor',
    'button',
  ],
  [
    'world',
    'DivinationAdvisorPanel',
    'divination_advisor',
    '.wd-divination-advisor',
    'button',
  ],
  ['world', 'ArmsAdvisorPanel', 'arms_advisor', '.wd-arms-advisor', 'button'],
  [
    'world',
    'TreasurePavilionAdvisorPanel',
    'treasure_pavilion_advisor',
    '.wd-treasure-advisor',
    'button',
  ],
  [
    'world',
    'TravelAtlasAdvisorPanel',
    'atlas_advisor',
    '.wd-atlas-advisor',
    'button',
  ],
  [
    'world',
    'TravelAdvisorPanel',
    'travel_advisor',
    '.wd-travel-advisor',
    'button',
  ],
  [
    'world',
    'MeditationAdvisorPanel',
    'meditation_advisor',
    '.wd-meditation-advisor',
    'button',
  ],
  [
    'world',
    'TalismanCodexAdvisorPanel',
    'talisman_codex_advisor',
    '.wd-talisman-advisor',
    'button',
  ],
  [
    'world',
    'TalismanCodexPanel',
    'talisman_codex',
    '.wd-tc-panel',
    ':is(button, summary)',
  ],
  [
    'sect',
    'ArenaDrillCard',
    'arena_drill',
    '.sc-drill',
    'button',
    'arena_drill.css',
  ],
  ['cave', 'GearSetCodexPanel', 'gear_set_codex', '.wd-gsc-panel', 'button'],
  [
    'cave',
    'GearSetCodexAdvisorPanel',
    'gear_set_advisor',
    '.wd-gsa-panel',
    'button',
  ],
  ['cave', 'MeridianCodexPanel', 'meridian_codex', '.wd-mc-panel', 'button'],
  [
    'cave',
    'MeridianCodexAdvisorPanel',
    'meridian_codex_advisor',
    '.wd-mca-panel',
    'button',
  ],
  ['cave', 'PillRefineCard', 'pill_refine', '.wd-pill-refine', 'button'],
  [
    'sect',
    'SectArrayAdvisorPanel',
    'array_advisor',
    '.sc-array-advisor',
    'button',
  ],
  [
    'sect',
    'OutpostAdvisorPanel',
    'outpost_advisor',
    '.sc-outpost-advisor',
    'button',
  ],
  [
    'sect',
    'AllianceAdvisorPanel',
    'alliance_advisor',
    '.sc-alliance-advisor',
    'button',
  ],
  [
    'sect',
    'AllianceBossAdvisorPanel',
    'alliance_boss_advisor',
    '.sc-alliance-boss-advisor',
    'button',
  ],
  [
    'sect',
    'AllianceMentorAdvisorPanel',
    'alliance_mentor_advisor',
    '.sc-alliance-mentor-advisor',
    'button',
  ],
  ['sect', 'GiftAdvisorPanel', 'gift_advisor', '.sc-gift-advisor', 'button'],
  ['sect', 'WishAdvisorPanel', 'wish_advisor', '.sc-wish-advisor', 'button'],
  [
    'sect',
    'BountyAdvisorPanel',
    'bounty_advisor',
    '.sc-bounty-advisor',
    'button',
  ],
  [
    'sect',
    'BanquetAdvisorPanel',
    'banquet_advisor',
    '.sc-banquet-advisor',
    'button',
  ],
  [
    'sect',
    'AstrolabeAdvisorPanel',
    'astrolabe_advisor',
    '.sc-astrolabe-advisor',
    'button',
  ],
  [
    'sect',
    'SectAlchemyAdvisorPanel',
    'sect_alchemy_advisor',
    '.sc-sect-alchemy-advisor',
    'button',
  ],
  [
    'sect',
    'GardenAlmanacAdvisorPanel',
    'garden_almanac_advisor',
    '.sc-garden-almanac-advisor',
    'button',
  ],
  [
    'sect',
    'AlmanacAdvisorPanel',
    'almanac_advisor',
    '.sc-almanac-advisor',
    'button',
  ],
  [
    'sect',
    'SectGardenAdvisorPanel',
    'sect_garden_advisor',
    '.sc-garden-advisor',
    'button',
  ],
  [
    'sect',
    'OfficersAdvisorPanel',
    'officers_advisor',
    '.sc-officers-advisor',
    'button',
  ],
  [
    'sect',
    'SectBuildAdvisorPanel',
    'sect_build_advisor',
    '.sc-build-advisor',
    'button',
  ],
  [
    'sect',
    'SectEconomyAdvisorPanel',
    'sect_economy_advisor',
    '.sc-economy-advisor',
    'button',
  ],
  [
    'sect',
    'SectShopAdvisorPanel',
    'sect_shop_advisor',
    '.sc-shop-advisor',
    'button',
  ],
  [
    'sect',
    'ChronicleAdvisorPanel',
    'chronicle_advisor',
    '.sc-chronicle-advisor',
    'button',
  ],
  ['sect', 'TomeAdvisorPanel', 'tome_advisor', '.sc-tome-advisor', 'button'],
  [
    'sect',
    'SectManualAdvisorPanel',
    'sect_manual_advisor',
    '.sc-manual-advisor',
    'button',
  ],
  [
    'sect',
    'MentorAdvisorPanel',
    'mentor_advisor',
    '.sc-mentor-advisor',
    'button',
  ],
  [
    'sect',
    'ExpeditionAdvisorPanel',
    'expedition_advisor',
    '.sc-expedition-advisor',
    'button',
  ],
  [
    'sect',
    'SectDailyAdvisorPanel',
    'sect_daily_advisor',
    '.sc-daily-advisor',
    'button',
  ],
  [
    'sect',
    'SectPathAdvisorPanel',
    'sect_path_advisor',
    '.sc-path-advisor',
    'button',
  ],
  [
    'sect',
    'MissionAdvisorPanel',
    'mission_advisor',
    '.sc-mission-advisor',
    'button',
  ],
  [
    'sect',
    'HaggleAdvisorPanel',
    'haggle_advisor',
    '.sc-haggle-advisor',
    'button',
  ],
  [
    'sect',
    'SectMarketAdvisorPanel',
    'sect_market_advisor',
    '.sc-sect-market-advisor',
    'button',
  ],
  [
    'sect',
    'SectArenaAdvisorPanel',
    'sect_arena_advisor',
    '.sc-sect-arena-advisor',
    ':is(button, summary)',
  ],
  [
    'sect',
    'TournamentAdvisorPanel',
    'tournament_advisor',
    '.sc-tournament-advisor',
    'button',
  ],
  [
    'cave',
    'FurnaceAdvisorPanel',
    'furnace_advisor',
    '.cv-furnace-advisor',
    'button',
  ],
  [
    'cave',
    'BeastBondsAdvisorPanel',
    'beast_bonds_advisor',
    '.wd-bba-panel',
    'button',
  ],
  ['cave', 'BeastAdvisorPanel', 'beast_advisor', '.wd-ba-panel', 'button'],
  [
    'cave',
    'BeastPatrolAdvisorPanel',
    'beast_patrol_advisor',
    '.wd-bpa-panel',
    'button',
  ],
  [
    '.',
    'RankingsAdvisorPanel',
    'rankings_advisor',
    '.wd-rankings-advisor',
    'button',
  ],
  ['doufa', 'RiftCodexPanel', 'rift_codex', '.wd-rift-codex-panel', 'button'],
  [
    'doufa',
    'RiftCodexAdvisorPanel',
    'rift_codex_advisor',
    '.wd-rift-codex-advisor',
    'button',
  ],
  [
    'doufa',
    'BuildGuideAdvisorPanel',
    'build_guide_advisor',
    '.wd-build-guide-advisor',
    'button',
  ],
  [
    'doufa',
    'RiftHistoryAdvisorPanel',
    'rift_history_advisor',
    '.wd-rift-history-advisor',
    'button',
  ],
  [
    'doufa',
    'MasteryAdvisorPanel',
    'mastery_advisor',
    '.wd-mastery-advisor',
    'button',
  ],
  [
    'journey',
    'ArtifactCompareAdvisorPanel',
    'artifact_compare_advisor',
    '.jn-artifact-compare-advisor',
    'button',
  ],
  ['', 'RoadAdvisorPanel', 'road_advisor', '.rd-road-advisor', 'button'],
  [
    'doufa',
    'DamageBreakdownAdvisorPanel',
    'damage_breakdown_advisor',
    '.wd-damage-advisor',
    'button',
  ],
  [
    '.',
    'NewbieTrackAdvisorPanel',
    'newbie_track_advisor',
    '.wd-newbie-track-advisor',
    'button',
  ],
  [
    '.',
    'DailyPlannerAdvisorPanel',
    'daily_planner_advisor',
    '.wd-daily-planner-advisor',
    'button',
  ],
  [
    '.',
    'AgendaReportAdvisorPanel',
    'agenda_report_advisor',
    '.wd-agenda-report-advisor',
    'button',
  ],
  [
    '.',
    'WeeklyDigestAdvisorPanel',
    'weekly_digest_advisor',
    '.wd-weekly-digest-advisor',
    'button',
  ],
  [
    '.',
    'JourneyMemoirAdvisorPanel',
    'journey_memoir_advisor',
    '.wd-memoir-advisor',
    'button',
  ],
  [
    'doufa',
    'AbyssAdvisorPanel',
    'abyss_advisor',
    '.wd-abyss-advisor',
    'button',
  ],
  [
    'doufa',
    'BeastSynergyAdvisorPanel',
    'beast_synergy_advisor',
    '.df-bsa',
    'button',
  ],
  [
    'journey',
    'DefeatReviewAdvisorPanel',
    'defeat_review_advisor',
    '.wd-defeat-review-advisor',
    'button',
  ],
  [
    'sect',
    'SectThemeAdvisorPanel',
    'sect_theme_advisor',
    '.sc-theme-advisor',
    'button',
  ],
  [
    'sect',
    'AllianceVaultAdvisorPanel',
    'alliance_vault_advisor',
    '.sc-alliance-vault-advisor',
    'button',
  ],
  [
    'sect',
    'LineageAdvisorPanel',
    'lineage_advisor',
    '.sc-lineage-advisor',
    'button',
  ],
  [
    'sect',
    'SectWeeklyExamAdvisorPanel',
    'sect_weekly_exam_advisor',
    '.sc-exam-advisor',
    'summary',
  ],
  [
    'sect',
    'SectDailyGapAdvisorPanel',
    'sect_daily_gap_advisor',
    '.sc-daily-gap-advisor',
    'button',
  ],
  [
    'duel',
    'ContractsAdvisorPanel',
    'contracts_advisor',
    '.wd-contracts-advisor',
    'button',
  ],
  [
    '.',
    'CodexOverviewAdvisorPanel',
    'codex_overview_advisor',
    '.wd-codex-overview-advisor',
    'button',
  ],
  [
    '.',
    'CodexHubAdvisorPanel',
    'codex_hub_advisor',
    '.wd-codex-hub-advisor',
    'button',
  ],
  ['cave', 'ForgeAdvisorPanel', 'forge_advisor', '.wd-fa-panel', 'button'],
  [
    'cave',
    'MeridianAdvisorPanel',
    'meridian_advisor',
    '.wd-ma-panel',
    'button',
  ],
  [
    'journey',
    'TribulationAdvisorPanel',
    'tribulation_advisor',
    '.wd-tribulation-advisor',
    'button',
  ],
  [
    'cave',
    'MeridianResonanceAdvisorPanel',
    'meridian_resonance_advisor',
    '.wd-mra-panel',
    'button',
  ],
  ['cave', 'CaveAdvisorPanel', 'cave_advisor', '.wd-ca-panel', 'button'],
  [
    'cave',
    'SpiritTreeAdvisorPanel',
    'spirit_tree_advisor',
    '.wd-sta-advisor',
    'button',
  ],
  [
    'journey',
    'TrialsAdvisorPanel',
    'trials_advisor',
    '.jn-trials-advisor',
    'button',
  ],
  ['journey', 'StatAdvisorPanel', 'stat_advisor', '.jn-stat-advisor', 'button'],
  [
    'journey',
    'BuildAdvisorPanel',
    'build_advisor',
    '.jn-build-advisor',
    'button',
  ],
  ['journey', 'GearAdvisorPanel', 'gear_advisor', '.jn-gear-advisor', 'button'],
  [
    'journey',
    'GearRatingAdvisorPanel',
    'gear_rating_advisor',
    '.jn-gear-rating-advisor',
    'button',
  ],
  [
    'journey',
    'TransmogAdvisorPanel',
    'transmog_advisor',
    '.jn-transmog-advisor',
    'button',
  ],
  [
    'journey',
    'TransmogCodexAdvisorPanel',
    'transmog_codex_advisor',
    '.jn-transmog-codex-advisor',
    'button',
  ],
  ['journey', 'MapAdvisorPanel', 'map_advisor', '.jn-map-advisor', 'button'],
  [
    'journey',
    'StepsAdvisorPanel',
    'steps_advisor',
    '.jn-steps-advisor',
    'button',
  ],
  [
    'journey',
    'ActivityAdvisorPanel',
    'activity_advisor',
    '.jn-activity-advisor',
    'button',
  ],
  [
    'journey',
    'CollectionAdvisorPanel',
    'collection_advisor',
    '.jn-collection-advisor',
    'button',
  ],
])(
  '%s/%s 保留版权声明、布局隔离和 44px 触控区域',
  (area, component, name, selector, control, companion = name + '.js') => {
    const directory =
      area === 'sect' ? join(games, area) : join(games, 'wendao', area);
    const header =
      readFileSync(join(games, 'common/GameIcons.jsx'), 'utf8').split(
        '*/',
        1,
      )[0] + '*/';
    const files = [component + '.jsx', companion, name + '.test.jsx'];
    if (name === 'sect_weekly_exam_advisor') files.push(name + '.css');
    if (name === 'defeat_review_advisor') files.push('DefeatReview.jsx');
    if (name === 'dao_title_advisor') files.push('dao_titles.css');
    if (name === 'meridian_resonance_advisor')
      files.push('MeridianResonancePanel.jsx', 'meridian_resonance.css');
    if (name === 'road_advisor') files.push('advisor_report.js');
    if (name === 'travel_advisor') files.push('travel_snapshot.js');
    if (name === 'sect_path_advisor') files.push('daily.js');
    for (const file of files) {
      const source = readFileSync(join(directory, file), 'utf8');
      expect(source, file).toStartWith(header);
      if (name === 'activity_advisor') {
        expect(source, file).not.toMatch(
          /\b(?:WendaoClockContext|useWendao\w*|now|gameGet|gamePost\w*|fetch|localStorage|sessionStorage)\b/,
        );
      }
      if (
        ['array_advisor', 'expedition_advisor', 'mentor_advisor'].includes(name)
      ) {
        expect(source, file).not.toMatch(
          /\b(?:WendaoClockContext|useWendao\w*|Date\.now|gameGet|gamePost\w*|fetch|localStorage)\b/,
        );
      }
      if (
        name === 'cave_advisor' ||
        name === 'mission_advisor' ||
        name === 'sect_alchemy_advisor' ||
        name === 'sect_garden_advisor'
      ) {
        expect(source, file).not.toMatch(
          /\b(?:WendaoClockContext|useWendaoDeadline|Date\.now)\b/,
        );
      }
      if (file.endsWith('.test.jsx')) {
        expect(source, file).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
      } else {
        if (
          name === 'divination_advisor' ||
          name === 'sect_daily_gap_advisor' ||
          name === 'sect_weekly_exam_advisor' ||
          name === 'contracts_advisor' ||
          name === 'codex_overview_advisor' ||
          name === 'codex_hub_advisor' ||
          name === 'sect_theme_advisor' ||
          name === 'alliance_vault_advisor' ||
          name === 'weekly_digest_advisor' ||
          name === 'journey_memoir_advisor' ||
          name === 'abyss_advisor' ||
          name === 'beast_synergy_advisor' ||
          name === 'beast_bonds_advisor' ||
          name === 'defeat_review_advisor' ||
          name === 'artifact_compare_advisor' ||
          name === 'road_advisor' ||
          name === 'damage_breakdown_advisor' ||
          name === 'newbie_track_advisor' ||
          name === 'daily_planner_advisor' ||
          name === 'transmog_codex_advisor' ||
          name === 'garden_almanac_advisor' ||
          name === 'agenda_report_advisor' ||
          name === 'tribulation_advisor' ||
          name === 'dao_card_advisor' ||
          name === 'dao_title_advisor' ||
          name === 'tower_intel_advisor' ||
          name === 'build_guide_advisor' ||
          name === 'rift_history_advisor' ||
          name === 'rift_codex_advisor' ||
          name === 'forge_codex_advisor' ||
          name === 'talisman_codex_advisor' ||
          name === 'gear_set_advisor' ||
          name === 'gear_rating_advisor' ||
          name === 'meridian_resonance_advisor' ||
          name === 'meridian_codex_advisor' ||
          name === 'alchemy_codex_advisor'
        ) {
          expect(source, file).not.toMatch(
            /\b(?:WendaoClockContext|useWendao\w*|Date\.now|setTimeout|gameGet|gamePost\w*|fetch|localStorage|sessionStorage)\b/,
          );
        }
        if (
          [
            'alliance_advisor',
            'tournament_advisor',
            'mission_advisor',
            'map_advisor',
            'officers_advisor',
            'sect_alchemy_advisor',
            'sect_garden_advisor',
            'sect_arena_advisor',
          ].includes(name)
        ) {
          expect(source, file).not.toMatch(
            /\b(?:WendaoClockContext|useWendao|gameGet|gamePostOnce|fetch|localStorage)\b/,
          );
        }
        if (
          [
            'almanac_advisor',
            'haggle_advisor',
            'astrolabe_advisor',
            'alliance_boss_advisor',
            'banquet_advisor',
            'bounty_advisor',
            'alliance_mentor_advisor',
            'wish_advisor',
            'gift_advisor',
            'collection_advisor',
            'transmog_advisor',
            'gear_advisor',
            'build_advisor',
            'sect_manual_advisor',
            'tome_advisor',
            'travel_advisor',
            'atlas_advisor',
            'sect_shop_advisor',
            'spirit_tree_advisor',
            'sect_path_advisor',
            'furnace_advisor',
            'meridian_advisor',
            'forge_advisor',
            'sect_build_advisor',
            'treasure_pavilion_advisor',
            'stat_advisor',
          ].includes(name)
        )
          expect(source, file).not.toMatch(
            /\b(?:WendaoClockContext|useWendao\w*|now|gameGet|gamePost\w*|fetch|localStorage|sessionStorage)\b/,
          );
        if (
          ['arms_advisor', 'meditation_advisor', 'sect_daily_advisor'].includes(
            name,
          )
        ) {
          expect(source, file).not.toMatch(
            /\b(?:WendaoClockContext|useWendao\w*|gameGet|gamePost\w*|fetch|localStorage|sessionStorage|now)\b/,
          );
        }
        if (name === 'chronicle_advisor' || name === 'sect_economy_advisor') {
          expect(source, file).not.toMatch(
            /\b(?:WendaoClockContext|useWendao\w*|Date\.now|gameGet|gamePost\w*|fetch|localStorage|sessionStorage)\b/,
          );
        }
        if (name === 'trials_advisor')
          expect(source, file).not.toContain('WendaoClockContext');
        expect(source, file).not.toMatch(
          /\b(?:requestAnimationFrame|setInterval|useWendaoNow)\s*\(/,
        );
        if (name === 'rankings_advisor') {
          expect(source, file).not.toMatch(
            /\b(?:WendaoClockContext|useWendao|Date\.now|setTimeout|gameGet|gamePost\w*|fetch|localStorage|sessionStorage)\b/,
          );
        }
        if (
          name === 'beast_patrol_advisor' ||
          name === 'lineage_advisor' ||
          name === 'artifact_compare_advisor' ||
          name === 'road_advisor' ||
          name === 'gear_set_advisor' ||
          name === 'beast_bonds_advisor'
        )
          expect(source, file).not.toMatch(
            /\b(?:gameGet|gamePost\w*|fetch|localStorage|sessionStorage|Date\.now|setTimeout)\b|@douyinfe\/semi-/,
          );
        if (name === 'steps_advisor') {
          expect(source, file).not.toContain('WendaoClockContext');
        }
      }
    }
    const stylesheet = readFileSync(join(directory, name + '.css'), 'utf8');
    if (
      [
        'rift_codex',
        'rift_codex_advisor',
        'abyss_advisor',
        'rift_history_advisor',
        'trials_advisor',
        'mission_advisor',
        'map_advisor',
        'meditation_advisor',
        'treasure_pavilion_advisor',
        'beast_patrol_advisor',
      ].includes(name)
    )
      expect(stylesheet).toStartWith(header);
    const css = parse(stylesheet);
    if (name === 'build_guide_advisor') expect(stylesheet).toStartWith(header);
    if (name === 'codex_overview_advisor') {
      expect(stylesheet).toStartWith(header);
      expect(unguardedAnimations(css)).toEqual([]);
    }
    if (name === 'beast_synergy_advisor') {
      expect(stylesheet).toStartWith(header);
      expect(unguardedAnimations(css)).toEqual([]);
    }
    if (name === 'damage_breakdown_advisor') {
      expect(stylesheet).toStartWith(header);
      expect(unguardedAnimations(css)).toEqual([]);
    }
    if (name === 'rift_history_advisor')
      expect(unguardedAnimations(css)).toEqual([]);
    if (
      name === 'collection_advisor' ||
      name === 'beast_advisor' ||
      name === 'alliance_advisor' ||
      name === 'mission_advisor' ||
      name === 'meditation_advisor' ||
      name === 'rift_codex' ||
      name === 'rift_codex_advisor' ||
      name === 'build_guide_advisor' ||
      name === 'sect_weekly_exam_advisor' ||
      name === 'abyss_advisor' ||
      name === 'cave_advisor' ||
      name === 'trials_advisor' ||
      name === 'map_advisor' ||
      name === 'steps_advisor' ||
      name === 'haggle_advisor' ||
      name === 'sect_market_advisor' ||
      name === 'treasure_pavilion_advisor' ||
      name === 'bounty_advisor' ||
      name === 'road_advisor' ||
      name === 'beast_patrol_advisor'
    ) {
      expect(unguardedAnimations(css)).toEqual([]);
      expect(css.toString()).toMatch(/prefers-reduced-motion:\s*reduce/);
    }
    if (name === 'banquet_advisor' || name === 'tome_advisor') {
      const [parentFile, buttonSelector] =
        name === 'tome_advisor'
          ? ['tome_study.css', '.sc-tome button']
          : ['alliance_banquet.css', '.sc-banquet button'];
      const parentCss = readFileSync(join(directory, parentFile), 'utf8');
      expect(parentCss).toStartWith(header);
      const original = parse(parentCss);
      expect(unguardedAnimations(original)).toEqual([]);
      const buttons = {};
      original.walkRules(buttonSelector, (rule) => {
        rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
          buttons[prop] = value;
        });
        if (name === 'tome_advisor') {
          // Theme changes must swap text and background together.
          rule.walkDecls('transition', ({ value }) => {
            expect(value).not.toMatch(/\b(?:all|background(?:-color)?)\b/);
          });
        }
      });
      for (const property of ['min-width', 'min-height']) {
        expect(buttons[property]).toMatch(/^\d+px$/);
        expect(parseInt(buttons[property], 10)).toBeGreaterThanOrEqual(44);
      }
    }
    if (name === 'almanac_advisor') {
      const original = parse(
        readFileSync(join(directory, 'garden_almanac.css'), 'utf8'),
      );
      for (const selector of [
        '.wendao-almanac-toggle',
        '.wendao-almanac-milestone button',
      ]) {
        const sizes = {};
        original.walkRules((rule) => {
          if (!rule.selectors.includes(selector)) return;
          rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
            sizes[prop] = value;
          });
        });
        for (const prop of ['min-width', 'min-height']) {
          expect(sizes[prop], selector).toMatch(/^\d+px$/);
          expect(parseInt(sizes[prop], 10), selector).toBeGreaterThanOrEqual(
            44,
          );
        }
      }
    }
    if (
      name === 'banquet_advisor' ||
      name === 'alliance_mentor_advisor' ||
      name === 'almanac_advisor' ||
      name === 'gift_advisor'
    ) {
      // A more specific transition can otherwise override the reduce rule.
      css.walkDecls('transition', (decl) => {
        if (decl.value === 'none') return;
        const media = decl.parent.parent;
        expect(media.name).toBe('media');
        expect(media.params).toMatch(motionAllowed);
      });
    }
    if (name === 'collection_advisor') expect(stylesheet).toStartWith(header);
    const panel = {};
    const controls = {};
    css.walkRules((rule) => {
      if (rule.selector === selector)
        rule.walkDecls('contain', ({ value }) => {
          panel.contain = value;
        });
      if (rule.selector === selector + ' ' + control)
        rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
          controls[prop] = value;
        });
    });
    if (
      [
        'almanac_advisor',
        'astrolabe_advisor',
        'mentor_advisor',
        'alliance_boss_advisor',
        'banquet_advisor',
        'bounty_advisor',
        'alliance_mentor_advisor',
        'wish_advisor',
        'gift_advisor',
        'expedition_advisor',
        'tournament_advisor',
        'officers_advisor',
        'arms_advisor',
        'sect_alchemy_advisor',
        'sect_garden_advisor',
        'sect_arena_advisor',
        'gear_advisor',
        'transmog_advisor',
        'build_advisor',
        'sect_manual_advisor',
        'chronicle_advisor',
        'sect_theme_advisor',
        'sect_economy_advisor',
        'tome_advisor',
        'travel_advisor',
        'atlas_advisor',
        'sect_shop_advisor',
        'spirit_tree_advisor',
        'sect_path_advisor',
        'furnace_advisor',
        'meridian_advisor',
        'forge_advisor',
        'sect_build_advisor',
        'stat_advisor',
      ].includes(name)
    ) {
      expect(css.toString()).toStartWith(header);
      expect(unguardedAnimations(css)).toEqual([]);
      const reduced = [];
      css.walkAtRules('media', (media) => {
        if (!reducedMotion.test(media.params)) return;
        media.walkRules(selector + ' button svg', (rule) => {
          rule.walkDecls('transition', ({ value }) => reduced.push(value));
        });
      });
      expect(reduced).toContain('none');
    }
    if (name === 'array_advisor') {
      for (const target of ['.sc-ga-panel .sc-ga-stance', '.sc-ga-upgrade']) {
        const sizes = {};
        css.walkRules((rule) => {
          if (!rule.selectors.includes(target)) return;
          rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
            sizes[prop] = value;
          });
        });
        for (const prop of ['min-width', 'min-height']) {
          expect(sizes[prop], target).toMatch(/^\d+px$/);
          expect(parseInt(sizes[prop], 10), target).toBeGreaterThanOrEqual(44);
        }
      }
    }
    if (
      name === 'array_advisor' ||
      name === 'activity_advisor' ||
      name === 'mastery_advisor' ||
      name === 'dao_card_advisor' ||
      name === 'dao_title_advisor' ||
      name === 'tower_intel_advisor' ||
      name === 'rankings_advisor' ||
      name === 'alchemy_codex_advisor' ||
      name === 'forge_codex_advisor' ||
      name === 'sect_steward_advisor' ||
      name === 'talisman_codex_advisor' ||
      name === 'gear_set_advisor' ||
      name === 'gear_rating_advisor' ||
      name === 'beast_bonds_advisor' ||
      name === 'meridian_resonance_advisor' ||
      name === 'meridian_codex_advisor' ||
      name === 'artifact_compare_advisor' ||
      name === 'road_advisor' ||
      name === 'newbie_track_advisor' ||
      name === 'daily_planner_advisor' ||
      name === 'transmog_codex_advisor' ||
      name === 'garden_almanac_advisor' ||
      name === 'agenda_report_advisor' ||
      name === 'weekly_digest_advisor' ||
      name === 'journey_memoir_advisor' ||
      name === 'codex_hub_advisor' ||
      name === 'defeat_review_advisor' ||
      name === 'alliance_vault_advisor' ||
      name === 'lineage_advisor' ||
      name === 'sect_daily_gap_advisor' ||
      name === 'contracts_advisor' ||
      name === 'tribulation_advisor' ||
      name === 'divination_advisor'
    ) {
      expect(stylesheet).toStartWith(header);
      expect(unguardedAnimations(css)).toEqual([]);
      const reduced = [];
      css.walkRules(selector + ' button svg', (rule) => {
        if (!reducedMotion.test(rule.parent.params)) return;
        rule.walkDecls('transition', ({ value }) => {
          reduced.push(value);
        });
      });
      expect(reduced).toContain('none');
    }
    if (
      name === 'sect_market_advisor' ||
      name === 'sect_daily_advisor' ||
      name === 'haggle_advisor'
    ) {
      expect(stylesheet).toStartWith(header);
      expect(unguardedAnimations(css)).toEqual([]);
      const reduced = [];
      css.walkRules(selector + ' button svg', (rule) => {
        if (!reducedMotion.test(rule.parent.params)) return;
        rule.walkDecls('transition', ({ value }) => reduced.push(value));
      });
      expect(reduced).toContain('none');
    }
    expect(panel.contain).toBe('layout style');
    if (name === 'bounty_advisor') {
      const actions = {};
      css.walkRules('.sc-bounty-action', (rule) => {
        rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
          actions[prop] = value;
        });
      });
      for (const prop of ['min-width', 'min-height']) {
        expect(actions[prop]).toMatch(/^\d+px$/);
        expect(parseInt(actions[prop], 10)).toBeGreaterThanOrEqual(44);
      }
    }
    if (name === 'haggle_advisor') {
      const summary = {};
      css.walkRules(selector + ' summary', (rule) => {
        rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
          summary[prop] = value;
        });
      });
      for (const property of ['min-width', 'min-height']) {
        expect(summary[property]).toMatch(/^\d+px$/);
        expect(parseInt(summary[property], 10)).toBeGreaterThanOrEqual(44);
      }
      const booth = readFileSync(join(directory, 'haggle_booth.css'), 'utf8');
      expect(booth).toStartWith(header);
      expect(unguardedAnimations(parse(booth))).toEqual([]);
      const boothTest = readFileSync(
        join(directory, 'haggle_booth.test.jsx'),
        'utf8',
      );
      expect(boothTest).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
    }
    for (const property of ['min-width', 'min-height']) {
      expect(controls[property]).toMatch(/^\d+px$/);
      expect(parseInt(controls[property], 10)).toBeGreaterThanOrEqual(44);
    }
  },
);

function relativeLuminance(value) {
  expect(value).toMatch(/^#[0-9a-f]{6}$/i);
  const [r, g, b] = value
    .slice(1)
    .match(/../g)
    .map((hex) => {
      const channel = parseInt(hex, 16) / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('R33-FB 器谱顾问在两种主题的面板、卡片与按钮上保持 4.5:1 对比度', () => {
  const theme = parse(readFileSync(join(games, 'wendao/wendao.css'), 'utf8'));
  const css = parse(
    readFileSync(join(games, 'wendao/cave/forge_codex_advisor.css'), 'utf8'),
  );
  const styles = {};
  css.walkRules((rule) => {
    for (const selector of rule.selectors) {
      const style = (styles[selector] ??= {});
      rule.walkDecls(({ prop, value }) => {
        style[prop] = value;
      });
    }
  });
  let themes = 0;
  theme.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(/^--wd-(paper|ink)(-2)?$/, ({ prop, value }) => {
      colors['var(' + prop + ')'] = value;
    });
    if (!colors['var(--wd-paper)']) return;
    themes++;
    for (const [text, surface] of [
      ['.wd-fca-panel', '.wd-fca-panel'],
      ['.wd-fca-panel button', '.wd-fca-panel button'],
      ['.wd-fca-note', '.wd-fca-panel'],
      ['.wd-fca-panel', '.wd-fca-qualities div'],
      ['.wd-fca-panel', '.wd-fca-slots li'],
      ['.wd-fca-note', '.wd-fca-slots li'],
    ]) {
      const fg = relativeLuminance(colors[styles[text].color]);
      const bg = relativeLuminance(colors[styles[surface].background]);
      expect(
        (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05),
        text + ' on ' + surface,
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
  expect(themes).toBe(2);
});

test('道号顾问两种主题的标题、统计与解锁提示对比度至少为 4.5:1', () => {
  const theme = parse(readFileSync(join(games, 'wendao/wendao.css'), 'utf8'));
  const css = parse(
    readFileSync(join(games, 'wendao/dao_title_advisor.css'), 'utf8'),
  );
  const styles = {};
  css.walkRules((rule) => {
    rule.walkDecls(/^(color|background)$/, ({ prop, value }) => {
      (styles[rule.selector] ??= {})[prop] = value;
    });
  });
  const panel = styles['.wd-dao-title-advisor'];
  expect(styles['.wd-dao-title-advisor button']).toEqual({
    color: 'inherit',
    background: 'transparent',
  });
  let palettes = 0;
  theme.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(/^--wd-/, ({ prop, value }) => {
      colors['var(' + prop + ')'] = value;
    });
    if (!colors['var(--wd-paper)']) return;
    palettes++;
    for (const [text, surface] of [
      [panel.color, panel.background],
      [panel.color, styles['.wd-dta-counts'].background],
      [styles['.wd-dta-order p'].color, panel.background],
    ]) {
      const a = relativeLuminance(colors[text]);
      const b = relativeLuminance(colors[surface]);
      expect(
        (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });
  expect(palettes).toBe(2);
});

test('R33-FH 法宝对比顾问两种主题的标题、正文与说明对比度至少为 4.5:1', () => {
  const theme = parse(readFileSync(join(games, 'wendao/wendao.css'), 'utf8'));
  const css = parse(
    readFileSync(
      join(games, 'wendao/journey/artifact_compare_advisor.css'),
      'utf8',
    ),
  );
  const panel = '.jn-artifact-compare-advisor';
  const styles = {};
  css.walkRules((rule) => {
    const style = (styles[rule.selector] ??= {});
    rule.walkDecls(/^(color|background)$/, ({ prop, value }) => {
      style[prop] = value;
    });
  });
  let themes = 0;
  theme.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(/^--wd-(paper|paper-2|ink|ink-2)$/, ({ prop, value }) => {
      colors['var(' + prop + ')'] = value;
    });
    if (!colors['var(--wd-paper)']) return;
    themes++;
    for (const selector of [panel, panel + ' button', '.jn-aca-note']) {
      const { color, background = styles[panel].background } = styles[selector];
      const fg = relativeLuminance(colors[color]);
      const bg = relativeLuminance(colors[background]);
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      expect(ratio, selector).toBeGreaterThanOrEqual(4.5);
    }
  });
  expect(themes).toBe(2);
});

test('R33-FX 深渊顾问两套主题的正文、辅助文字和威胁提示满足 4.5:1', () => {
  const theme = parse(readFileSync(join(games, 'wendao/wendao.css'), 'utf8'));
  const panel = parse(
    readFileSync(join(games, 'wendao/doufa/abyss_advisor.css'), 'utf8'),
  );
  const text = new Set();
  const surfaces = new Set();
  panel.walkDecls(/^(color|background)$/, ({ prop, value }) => {
    const token = value.match(/^var\((--wd-[\w-]+)/)?.[1];
    expect(token, value).toBeDefined();
    (prop === 'color' ? text : surfaces).add(token);
  });
  expect(text.size).toBeGreaterThan(0);
  expect(surfaces.size).toBeGreaterThan(0);
  let themes = 0;
  theme.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(/^--wd-/, ({ prop, value }) => {
      colors[prop] = value;
    });
    if (!colors['--wd-paper']) return;
    themes++;
    for (const fg of text) {
      for (const bg of surfaces) {
        const a = relativeLuminance(colors[fg]);
        const b = relativeLuminance(colors[bg]);
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        expect(ratio, fg + ' / ' + bg).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
  expect(themes).toBe(2);
});

test('宗门风物顾问在两套主题的纸面与景致底色上保持 4.5:1 文字对比度', () => {
  const css = parse(
    readFileSync(join(games, 'sect/sect_theme_advisor.css'), 'utf8'),
  );
  const themes = [];
  css.walkRules((rule) => {
    const palette = {};
    rule.walkDecls(/^--sta-(paper|tint|ink|jade)$/, ({ prop, value }) => {
      palette[prop] = relativeLuminance(value);
    });
    if (palette['--sta-paper'] != null) themes.push(palette);
  });
  expect(themes).toHaveLength(2);
  for (const palette of themes) {
    for (const fg of ['--sta-ink', '--sta-jade']) {
      for (const bg of ['--sta-paper', '--sta-tint']) {
        const [low, high] = [palette[fg], palette[bg]].sort((a, b) => a - b);
        expect((high + 0.05) / (low + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test('传承谱系的正文、师承和断层提示在双主题纸面和高亮底色上达到 4.5:1', () => {
  const css = parse(
    readFileSync(join(games, 'sect/lineage_advisor.css'), 'utf8'),
  );
  const themes = [];
  css.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(/^--la-(paper|tint|ink|jade|seal)$/, ({ prop, value }) => {
      colors[prop] = relativeLuminance(value);
    });
    if (colors['--la-paper'] != null) themes.push(colors);
  });
  expect(themes).toHaveLength(2);
  for (const colors of themes) {
    for (const fg of ['--la-ink', '--la-jade', '--la-seal']) {
      for (const bg of ['--la-paper', '--la-tint']) {
        const a = colors[fg];
        const b = colors[bg];
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        expect(ratio, fg + ' / ' + bg).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test('灵兽巡游两种主题的正文、禁用项与高亮文字满足 4.5:1', () => {
  const theme = parse(readFileSync(join(games, 'wendao/wendao.css'), 'utf8'));
  const palettes = [];
  theme.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(
      /^--wd-(paper|paper-2|ink|ink-2|red|red-btn|on-red)$/,
      ({ prop, value }) => {
        colors[`var(${prop})`] = value;
      },
    );
    if (colors['var(--wd-paper)']) palettes.push(colors);
  });
  expect(palettes).toHaveLength(2);
  const styles = {};
  for (const file of ['beast_patrol.css', 'beast_patrol_advisor.css']) {
    const css = parse(readFileSync(join(games, 'wendao/cave', file), 'utf8'));
    css.walkRules((rule) => {
      for (const selector of rule.selectors) {
        const style = (styles[selector] ??= {});
        rule.walkDecls(({ prop, value }) => {
          style[prop] = value;
        });
      }
    });
  }
  for (const palette of palettes) {
    for (const [selector, surface] of [
      ['.wd-bpa-muted', '.wd-bpa-row'],
      ['.wd-bpa-state.is-ready', '.wd-bpa-row'],
      ['.wd-bpa-recommendation'],
      ['.beast-patrol-countdown', '.beast-patrol-slot'],
      ['.beast-patrol-button.is-primary'],
      ['.beast-patrol-button:disabled'],
      ['.beast-patrol-field select:disabled'],
    ]) {
      const fg = relativeLuminance(palette[styles[selector].color]);
      const bg = relativeLuminance(
        palette[styles[surface ?? selector].background],
      );
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      expect(ratio, selector).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('仙盟传道顾问在两套主题的纸面与高亮底色上保持 4.5:1 文字对比度', () => {
  const css = parse(
    readFileSync(join(games, 'sect/alliance_mentor_advisor.css'), 'utf8'),
  );
  const themes = [];
  css.walkRules((rule) => {
    const palette = {};
    rule.walkDecls(/^--am-(page|tint|ink|jade|seal)$/, ({ prop, value }) => {
      palette[prop] = relativeLuminance(value);
    });
    if (palette['--am-page'] != null) themes.push(palette);
  });
  expect(themes).toHaveLength(2);
  for (const palette of themes) {
    for (const fg of ['--am-ink', '--am-jade', '--am-seal']) {
      for (const bg of ['--am-page', '--am-tint']) {
        const a = palette[fg];
        const b = palette[bg];
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        expect(ratio, fg + ' / ' + bg).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test('求签和改运按钮可换行，触控区域至少 44px，禁用态双主题对比度达 4.5:1', () => {
  const source = readFileSync(
    join(games, 'wendao/world/divination.css'),
    'utf8',
  );
  const header =
    readFileSync(join(games, 'common/GameIcons.jsx'), 'utf8').split(
      '*/',
      1,
    )[0] + '*/';
  expect(source).toStartWith(header);
  const css = parse(source);
  const button = {};
  css.walkRules('.wd-divination-content > button', (rule) => {
    rule.walkDecls(({ prop, value }) => {
      button[prop] = value;
    });
  });
  expect(button['min-height']).toBe('44px');
  expect(button['min-width']).toBe('44px');
  expect(button['overflow-wrap']).toBe('anywhere');
  const disabled = {};
  css.walkRules('.wd-divination-content > button:disabled', (rule) => {
    rule.walkDecls(({ prop, value }) => {
      disabled[prop] = value;
    });
  });
  expect(disabled.opacity).toBe('1');
  expect(disabled['-webkit-text-fill-color']).toBe('currentColor');
  const themes = parse(readFileSync(join(games, 'wendao/wendao.css'), 'utf8'));
  const ratios = [];
  themes.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(/^--wd-/, ({ prop, value }) => {
      colors['var(' + prop + ')'] = value;
    });
    if (!colors['var(--wd-paper)']) return;
    const a = relativeLuminance(colors[disabled.color]);
    const b = relativeLuminance(colors[disabled.background]);
    ratios.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
  });
  expect(ratios).toHaveLength(2);
  expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5);
});

test('祈愿池刷新、许愿、领取和点香保留 44px 触控区域', () => {
  const sheet = parse(
    readFileSync(join(games, 'sect/alliance_wish.css'), 'utf8'),
  );
  for (const selector of [
    '.sc-alliance-wish-refresh',
    '.sc-alliance-wish-kinds button',
    '.sc-alliance-wish-action',
    '.sc-alliance-wish-boost',
  ]) {
    const sizes = {};
    sheet.walkRules(selector, (rule) => {
      rule.walkDecls(/^(?:min-)?(width|height)$/, ({ prop, value }) => {
        if (/^\d+px$/.test(value))
          sizes[prop.replace('min-', '')] = parseInt(value, 10);
      });
    });
    expect(sizes.width, selector).toBeGreaterThanOrEqual(44);
    expect(sizes.height, selector).toBeGreaterThanOrEqual(44);
  }
});

test('属性入口也保留触控尺寸，属性顾问样式不覆盖问心阶报告', () => {
  const dir = join(games, 'wendao/journey');
  const sheet = parse(readFileSync(join(dir, 'journey.css'), 'utf8'));
  const controls = {};
  sheet.walkRules('.jn-hero-stats', (rule) => {
    rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
      controls[prop] = value;
    });
  });
  for (const prop of ['min-width', 'min-height']) {
    expect(controls[prop]).toMatch(/^\d+px$/);
    expect(parseInt(controls[prop], 10)).toBeGreaterThanOrEqual(44);
  }
  const advisor = readFileSync(join(dir, 'stat_advisor.css'), 'utf8');
  expect(advisor).not.toContain('.jn-sa-report');
});

test('远征选人按钮保留触控尺寸，长队员名和佩印允许换行', () => {
  const css = parse(readFileSync(join(games, 'sect/sect.css'), 'utf8'));
  const picker = {};
  const member = {};
  css.walkRules('.sc-exp-picker button', (rule) => {
    rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
      picker[prop] = value;
    });
  });
  css.walkRules('.sc-exp-member-chip', (rule) => {
    rule.walkDecls(({ prop, value }) => {
      member[prop] = value;
    });
  });
  for (const prop of ['min-width', 'min-height']) {
    expect(picker[prop]).toMatch(/^\d+px$/);
    expect(parseInt(picker[prop], 10)).toBeGreaterThanOrEqual(44);
  }
  expect(member['flex-wrap']).toBe('wrap');
  expect(member['max-width']).toBe('100%');
});

test('Round 9–27 轻量组件不直接引入 Semi UI', () => {
  const components = [
    'wendao/SparkCard.jsx',
    'wendao/NewbieTrack.jsx',
    'wendao/NewbieTrackAdvisorPanel.jsx',
    'wendao/newbie_track_advisor.js',
    'wendao/newbie_track_advisor.test.jsx',
    'wendao/journey/BuildWorkbench.jsx',
    'wendao/journey/RelicDigCard.jsx',
    'wendao/journey/relic_dig.test.jsx',
    'wendao/journey/RealmCompassCard.jsx',
    'wendao/journey/realm_compass.test.jsx',
    'wendao/journey/TransmogCodexPanel.jsx',
    'wendao/world/ArmsPanel.jsx',
    'wendao/world/arms_advisor.test.jsx',
    'wendao/world/ArmsAdvisorPanel.jsx',
    'wendao/world/arms_advisor.js',
    'wendao/world/MeditationAdvisorPanel.jsx',
    'wendao/world/meditation_advisor.js',
    'wendao/world/meditation_advisor.test.jsx',
    'wendao/world/TalismanCodexAdvisorPanel.jsx',
    'wendao/world/talisman_codex_advisor.js',
    'wendao/world/talisman_codex_advisor.test.jsx',
    'wendao/world/TalismanCodexPanel.jsx',
    'wendao/world/talisman_codex.js',
    'wendao/world/DivinationCard.jsx',
    'wendao/world/DivinationAdvisorPanel.jsx',
    'wendao/world/divination_advisor.js',
    'wendao/world/divination_advisor.test.jsx',
    'wendao/world/FolkloreGazetteCard.jsx',
    'wendao/world/TreasurePavilion.jsx',
    'wendao/world/TreasurePavilionAdvisorPanel.jsx',
    'wendao/world/treasure_pavilion_advisor.js',
    'wendao/world/treasure_pavilion_advisor.test.jsx',
    'wendao/world/SpiritTreeDewCard.jsx',
    'wendao/world/CurioBoxCard.jsx',
    'wendao/world/LeylineGatherCard.jsx',
    'wendao/world/SteleCipherCard.jsx',
    'wendao/world/World.jsx',
    'wendao/world/MeditationPanel.jsx',
    'wendao/world/HeartLampCard.jsx',
    'wendao/world/heart_lamp.test.jsx',
    'wendao/world/VeinBreathCard.jsx',
    'wendao/world/vein_breath.test.jsx',
    'wendao/world/StarObservatoryCard.jsx',
    'wendao/world/star_observatory.test.jsx',
    'wendao/cave/SpiritGraftCard.jsx',
    'wendao/world/TalismanSealCard.jsx',
    'wendao/world/talisman_seal.test.jsx',
    'wendao/cave/SpiritGraftCard.jsx',
    'wendao/cave/spirit_graft.test.jsx',
    'wendao/cave/BeastLureCard.jsx',
    'wendao/cave/beast_lure.test.jsx',
    'wendao/cave/BeastPatrolPanel.jsx',
    'wendao/cave/BeastPatrolAdvisorPanel.jsx',
    'wendao/cave/beast_patrol_advisor.js',
    'wendao/cave/beast_patrol_advisor.test.jsx',
    'wendao/cave/BeastCareCard.jsx',
    'wendao/cave/BeastHuntCard.jsx',
    'wendao/cave/BeastFormationCard.jsx',
    'wendao/cave/FortuneTreeCard.jsx',
    'wendao/cave/CaveIncenseCard.jsx',
    'wendao/cave/AlchemyCodexPanel.jsx',
    'wendao/cave/AlchemyCodexAdvisorPanel.jsx',
    'wendao/cave/alchemy_codex_advisor.js',
    'wendao/cave/alchemy_codex_advisor.test.jsx',
    'wendao/cave/alchemy_codex.js',
    'wendao/cave/ForgeTemperCard.jsx',
    'wendao/cave/forge_temper.test.jsx',
    'wendao/cave/PillRefineCard.jsx',
    'wendao/cave/pill_refine.test.jsx',
    'wendao/cave/ForgeAdvisorPanel.jsx',
    'wendao/cave/forge_advisor.js',
    'wendao/cave/forge_advisor.test.jsx',
    'wendao/cave/ForgeCodexPanel.jsx',
    'wendao/cave/ForgeCodexAdvisorPanel.jsx',
    'wendao/cave/forge_codex_advisor.js',
    'wendao/cave/forge_codex_advisor.test.jsx',
    'wendao/cave/forge_codex.js',
    'wendao/cave/GearSetCodexPanel.jsx',
    'wendao/cave/gear_set_codex.js',
    'wendao/cave/gear_set_codex.test.jsx',
    'wendao/cave/GearSetCodexAdvisorPanel.jsx',
    'wendao/cave/gear_set_advisor.js',
    'wendao/cave/gear_set_advisor.test.jsx',
    'wendao/cave/MeridianPanel.jsx',
    'wendao/cave/MeridianFlowCard.jsx',
    'wendao/cave/meridian_flow.test.jsx',
    'wendao/cave/MeridianAdvisorPanel.jsx',
    'wendao/cave/meridian_advisor.js',
    'wendao/cave/MeridianCodexPanel.jsx',
    'wendao/cave/meridian_codex.js',
    'wendao/cave/MeridianCodexAdvisorPanel.jsx',
    'wendao/cave/meridian_codex_advisor.js',
    'wendao/cave/meridian_codex_advisor.test.jsx',
    'wendao/cave/meridian_advisor.test.jsx',
    'wendao/cave/MeridianResonanceAdvisorPanel.jsx',
    'wendao/cave/meridian_resonance_advisor.js',
    'wendao/cave/meridian_resonance_advisor.test.jsx',
    'wendao/cave/meridian_codex.test.jsx',
    'wendao/cave/ArrayTuningCard.jsx',
    'wendao/DaoCardModal.jsx',
    'wendao/DaoCardAdvisorPanel.jsx',
    'wendao/dao_card_advisor.js',
    'wendao/dao_card_advisor.test.jsx',
    'wendao/DaoTitlePanel.jsx',
    'wendao/RoadAdvisorPanel.jsx',
    'wendao/road_advisor.js',
    'wendao/road_advisor.test.jsx',
    'wendao/DaoTitleAdvisorPanel.jsx',
    'wendao/dao_title_advisor.js',
    'wendao/dao_title_advisor.test.jsx',
    'wendao/journey/ActivityChestsBar.jsx',
    'wendao/journey/ActivityAdvisorPanel.jsx',
    'wendao/journey/activity_advisor.js',
    'wendao/journey/activity_advisor.test.jsx',
    'wendao/journey/ForgePityBar.jsx',
    'wendao/journey/TowerIntelPanel.jsx',
    'wendao/journey/TowerIntelAdvisorPanel.jsx',
    'wendao/journey/tower_intel_advisor.js',
    'wendao/journey/tower_intel_advisor.test.jsx',
    'wendao/journey/TrialsAdvisorPanel.jsx',
    'wendao/journey/trials_advisor.js',
    'wendao/journey/trials_advisor.test.jsx',
    'wendao/journey/MapAdvisorPanel.jsx',
    'wendao/journey/map_advisor.js',
    'wendao/journey/map_advisor.test.jsx',
    'wendao/journey/TowerClimbAdvisor.jsx',
    'wendao/journey/tower_advisor.js',
    'wendao/journey/tower_advisor.test.jsx',
    'wendao/journey/StepsAdvisorPanel.jsx',
    'wendao/journey/steps_advisor.js',
    'wendao/journey/steps_advisor.test.jsx',
    'wendao/cave/FurnaceAdvisorPanel.jsx',
    'wendao/cave/furnace_advisor.js',
    'wendao/cave/furnace_advisor.test.jsx',
    'wendao/journey/StatAdvisorPanel.jsx',
    'wendao/journey/stat_advisor.js',
    'wendao/journey/stat_advisor.test.jsx',
    'wendao/journey/BuildAdvisorPanel.jsx',
    'wendao/journey/build_advisor.js',
    'wendao/journey/build_advisor.test.jsx',
    'wendao/journey/GearAdvisorPanel.jsx',
    'wendao/journey/gear_advisor.js',
    'wendao/journey/gear_advisor.test.jsx',
    'wendao/journey/TransmogAdvisorPanel.jsx',
    'wendao/journey/transmog_advisor.js',
    'wendao/journey/transmog_advisor.test.jsx',
    'wendao/journey/TransmogCodexAdvisorPanel.jsx',
    'wendao/journey/transmog_codex_advisor.js',
    'wendao/journey/transmog_codex_advisor.test.jsx',
    'wendao/journey/CollectionAdvisorPanel.jsx',
    'wendao/journey/collection_advisor.js',
    'wendao/journey/collection_advisor.test.jsx',
    'wendao/journey/GearRatingCard.jsx',
    'wendao/journey/GearRatingAdvisorPanel.jsx',
    'wendao/journey/gear_rating_advisor.js',
    'wendao/journey/gear_rating_advisor.test.jsx',
    'wendao/journey/ArtifactComparePanel.jsx',
    'wendao/journey/ArtifactCompareAdvisorPanel.jsx',
    'wendao/journey/artifact_compare_advisor.js',
    'wendao/journey/artifact_compare_advisor.test.jsx',
    'wendao/journey/artifact_compare.js',
    'wendao/journey/TribulationPrepCard.jsx',
    'wendao/journey/DefeatReview.jsx',
    'wendao/journey/DefeatReviewAdvisorPanel.jsx',
    'wendao/journey/defeat_review_advisor.js',
    'wendao/journey/defeat_review_advisor.test.jsx',
    'wendao/AgendaReport.jsx',
    'wendao/AgendaReportAdvisorPanel.jsx',
    'wendao/agenda_report_advisor.js',
    'wendao/agenda_report_advisor.test.jsx',
    'wendao/RankingsAdvisorPanel.jsx',
    'wendao/rankings_advisor.js',
    'wendao/rankings_advisor.test.jsx',
    'wendao/journey/TribulationAdvisorPanel.jsx',
    'wendao/journey/tribulation_advisor.js',
    'wendao/journey/tribulation_advisor.test.jsx',
    'wendao/journey/TribulationPanel.jsx',
    'wendao/journey/TribulationWardCard.jsx',
    'wendao/journey/tribulation_ward.js',
    'wendao/journey/tribulation_ward.test.jsx',
    'wendao/journey/TowerSealCard.jsx',
    'wendao/journey/tower_seal.js',
    'wendao/journey/tower_seal.test.jsx',
    'wendao/journey/seal_view.js',
    'wendao/journey/useDailySeal.js',
    'wendao/dailyPuzzleApi.js',
    'wendao/doufa/BuildGuidePanel.jsx',
    'wendao/doufa/BuildGuideAdvisorPanel.jsx',
    'wendao/doufa/build_guide_advisor.js',
    'wendao/doufa/build_guide_advisor.test.jsx',
    'wendao/doufa/BeastSynergyGuide.jsx',
    'wendao/doufa/beast_synergy.js',
    'wendao/doufa/BeastSynergyAdvisorPanel.jsx',
    'wendao/doufa/beast_synergy_advisor.js',
    'wendao/doufa/beast_synergy_advisor.test.jsx',
    'wendao/doufa/DamageBreakdown.jsx',
    'wendao/doufa/DamageBreakdownAdvisorPanel.jsx',
    'wendao/doufa/damage_breakdown_advisor.js',
    'wendao/doufa/damage_breakdown_advisor.test.jsx',
    'wendao/doufa/DoufaButton.jsx',
    'sect/AllianceBanquetPanel.jsx',
    'sect/AllianceWishPanel.jsx',
    'sect/AllianceGiftPanel.jsx',
    'sect/AllianceMentorPanel.jsx',
    'sect/AllianceMentorAdvisorPanel.jsx',
    'sect/alliance_mentor_advisor.js',
    'sect/alliance_mentor_advisor.test.jsx',
    'sect/GardenAlmanacPanel.jsx',
    'sect/GardenAlmanacAdvisorPanel.jsx',
    'sect/garden_almanac_advisor.js',
    'sect/garden_almanac_advisor.test.jsx',
    'sect/GardenWardCard.jsx',
    'sect/GardenBrewCard.jsx',
    'sect/MarketAppraiseCard.jsx',
    'sect/HaggleAdvisorPanel.jsx',
    'sect/haggle_advisor.js',
    'sect/haggle_advisor.test.jsx',
    'sect/SectMarketAdvisorPanel.jsx',
    'sect/sect_market_advisor.js',
    'sect/sect_market_advisor.test.jsx',
    'sect/market_appraise.test.jsx',
    'sect/ArenaDrillCard.jsx',
    'sect/arena_drill.test.jsx',
    'sect/AllianceAstrolabePanel.jsx',
    'sect/AstrolabeAdvisorPanel.jsx',
    'sect/astrolabe_advisor.js',
    'sect/astrolabe_advisor.test.jsx',
    'sect/Alliance.jsx',
    'sect/AllianceVaultGuide.jsx',
    'sect/alliance_vault_guide.js',
    'sect/SpiritSpringCard.jsx',
    'sect/AlchemyHearthCard.jsx',
    'wendao/doufa/MasteryTrialsPanel.jsx',
    'wendao/doufa/MasteryAdvisorPanel.jsx',
    'wendao/doufa/mastery_advisor.js',
    'wendao/doufa/mastery_advisor.test.jsx',
    'wendao/doufa/DuelInsightCard.jsx',
    'wendao/doufa/SparBountyCard.jsx',
    'sect/SectThemePanel.jsx',
    'wendao/doufa/RiftHistoryPanel.jsx',
    'wendao/doufa/RiftHistoryAdvisorPanel.jsx',
    'wendao/doufa/rift_history_advisor.js',
    'wendao/doufa/rift_history_advisor.test.jsx',
    'wendao/doufa/RiftCodexPanel.jsx',
    'wendao/doufa/rift_codex.js',
    'wendao/doufa/rift_codex.test.jsx',
    'wendao/doufa/RiftCodexAdvisorPanel.jsx',
    'wendao/doufa/rift_codex_advisor.js',
    'wendao/doufa/rift_codex_advisor.test.jsx',
    'wendao/doufa/AbyssAdvisorPanel.jsx',
    'wendao/doufa/abyss_advisor.js',
    'wendao/doufa/abyss_advisor.test.jsx',
    'wendao/cave/BeastBondsPanel.jsx',
    'wendao/cave/BeastBondsAdvisorPanel.jsx',
    'wendao/cave/beast_bonds_advisor.js',
    'wendao/cave/beast_bonds_advisor.test.jsx',
    'wendao/cave/BeastAdvisorPanel.jsx',
    'wendao/cave/Beasts.jsx',
    'wendao/cave/beast_advisor.js',
    'wendao/cave/beast_advisor.test.jsx',
    'wendao/cave/CaveAdvisorPanel.jsx',
    'wendao/cave/SpiritTreeAdvisorPanel.jsx',
    'wendao/cave/spirit_tree_advisor.js',
    'wendao/cave/spirit_tree_advisor.test.jsx',
    'wendao/cave/cave_advisor.js',
    'wendao/cave/cave_advisor.test.jsx',
    'wendao/cave/MeridianResonancePanel.jsx',
    'wendao/cave/HeartMirrorCard.jsx',
    'wendao/advisor_report.js',
    'wendao/CodexPanel.jsx',
    'wendao/RoadPanel.jsx',
    'wendao/RankingsPanel.jsx',
    'sect/DailyPanel.jsx',
    'wendao/WeeklyDigestModal.jsx',
    'wendao/WeeklyDigestAdvisorPanel.jsx',
    'wendao/weekly_digest_advisor.js',
    'wendao/weekly_digest_advisor.test.jsx',
    'wendao/JourneyMemoirModal.jsx',
    'wendao/JourneyMemoirAdvisorPanel.jsx',
    'wendao/journey_memoir_advisor.js',
    'wendao/journey_memoir_advisor.test.jsx',
    'wendao/CodexHubModal.jsx',
    'wendao/DailyPlannerAdvisorPanel.jsx',
    'wendao/daily_planner_advisor.js',
    'wendao/daily_planner_advisor.test.jsx',
    'wendao/CodexHubAdvisorPanel.jsx',
    'wendao/codex_hub_advisor.js',
    'wendao/codex_hub_advisor.test.jsx',
    'wendao/DailyPlannerModal.jsx',
    'wendao/daily_planner.js',
    'wendao/world/TravelAtlasPanel.jsx',
    'wendao/world/TravelAtlasAdvisorPanel.jsx',
    'wendao/world/atlas_advisor.js',
    'wendao/world/TravelAdvisorPanel.jsx',
    'wendao/world/travel_advisor.js',
    'wendao/world/travel_snapshot.js',
    'wendao/world/travel_advisor.test.jsx',
    'wendao/world/atlas_advisor.test.jsx',
    'sect/HaggleBoothPanel.jsx',
    'sect/TomeStudyPanel.jsx',
    'sect/SectBuildAdvisorPanel.jsx',
    'sect/sect_build_advisor.js',
    'sect/sect_build_advisor.test.jsx',
    'sect/SectShopAdvisorPanel.jsx',
    'sect/sect_shop_advisor.js',
    'sect/SectStewardAdvisorPanel.jsx',
    'sect/sect_steward_advisor.js',
    'sect/sect_steward_advisor.test.jsx',
    'sect/SectEconomyAdvisorPanel.jsx',
    'sect/sect_economy_advisor.js',
    'sect/sect_economy_advisor.test.jsx',
    'sect/ChronicleAdvisorPanel.jsx',
    'sect/chronicle_advisor.js',
    'sect/chronicle_advisor.test.jsx',
    'sect/TomeAdvisorPanel.jsx',
    'sect/tome_advisor.js',
    'sect/SectManualAdvisorPanel.jsx',
    'sect/sect_manual_advisor.js',
    'sect/sect_manual_advisor.test.jsx',
    'sect/tome_advisor.test.jsx',
    'sect/sect_shop_advisor.test.jsx',
    'sect/ExpeditionAdvisorPanel.jsx',
    'sect/expedition_advisor.js',
    'sect/expedition_advisor.test.jsx',
    'sect/MentorAdvisorPanel.jsx',
    'sect/mentor_advisor.js',
    'sect/mentor_advisor.test.jsx',
    'sect/SectDailyAdvisorPanel.jsx',
    'sect/sect_daily_advisor.js',
    'sect/sect_daily_advisor.test.jsx',
    'sect/SectPathAdvisorPanel.jsx',
    'sect/daily.js',
    'sect/sect_path_advisor.js',
    'sect/sect_path_advisor.test.jsx',
    'sect/MeritSteleCard.jsx',
    'sect/SectWeeklyExamCard.jsx',
    'sect/SectWeeklyExamAdvisorPanel.jsx',
    'sect/sect_weekly_exam_advisor.js',
    'sect/sect_weekly_exam_advisor.test.jsx',
    'sect/SectEconomyPanel.jsx',
    'sect/sect_economy.js',
    'sect/DiscipleStudyCard.jsx',
    'sect/DiscipleAdvisorPanel.jsx',
    'sect/disciple_advisor.js',
    'sect/SectAlchemyAdvisorPanel.jsx',
    'sect/sect_alchemy_advisor.js',
    'sect/AlmanacAdvisorPanel.jsx',
    'sect/almanac_advisor.js',
    'sect/SectGardenAdvisorPanel.jsx',
    'sect/sect_garden_advisor.js',
    'sect/OfficersAdvisorPanel.jsx',
    'sect/officers_advisor.js',
    'sect/SectArenaAdvisorPanel.jsx',
    'sect/sect_arena_advisor.js',
    'sect/TournamentAdvisorPanel.jsx',
    'sect/tournament_advisor.js',
    'sect/MissionAdvisorPanel.jsx',
    'sect/mission_advisor.js',
    'sect/SectArrayPanel.jsx',
    'sect/SectArrayAdvisorPanel.jsx',
    'sect/array_advisor.js',
    'sect/ArrayAlignCard.jsx',
    'sect/array_align.js',
    'sect/array_align.test.jsx',
    'wendao/doufa/SwordStanceCard.jsx',
    'wendao/journey/FourPalaceCard.jsx',
    'wendao/journey/four_palace.js',
    'wendao/journey/four_palace.test.jsx',
    'wendao/journey/PeakSightCard.jsx',
    'wendao/journey/peak_sight.js',
    'wendao/journey/peak_sight.test.jsx',
    'wendao/doufa/sword_stance.js',
    'wendao/doufa/sword_stance.test.jsx',
    'wendao/cave/YinYangFlipCard.jsx',
    'wendao/cave/yin_yang_flip.js',
    'wendao/cave/yin_yang_flip.test.jsx',
    'wendao/world/QiSlideCard.jsx',
    'wendao/world/qi_slide.js',
    'wendao/world/qi_slide.test.jsx',
    'wendao/world/LanternHallCard.jsx',
    'wendao/world/lantern_hall.js',
    'wendao/world/lantern_hall.test.jsx',
    'wendao/cave/RuneSumCard.jsx',
    'wendao/cave/rune_sum.js',
    'wendao/cave/rune_sum.test.jsx',
    'wendao/cave/PillBalanceCard.jsx',
    'wendao/cave/pill_balance.js',
    'wendao/cave/pill_balance.test.jsx',
    'wendao/cave/JadeSortCard.jsx',
    'wendao/cave/jade_sort.js',
    'wendao/cave/jade_sort.test.jsx',
    'sect/BellChimeCard.jsx',
    'sect/bell_chime.js',
    'sect/bell_chime.test.jsx',
    'sect/RuneNonogramCard.jsx',
    'sect/rune_nonogram.js',
    'sect/rune_nonogram.test.jsx',
    'sect/LotusBalanceCard.jsx',
    'sect/lotus_balance.js',
    'sect/lotus_balance.test.jsx',
    'sect/AllianceAdvisorPanel.jsx',
    'sect/alliance_advisor.js',
    'sect/AllianceBossAdvisorPanel.jsx',
    'sect/alliance_boss_advisor.js',
    'sect/alliance_boss_advisor.test.jsx',
    'sect/BanquetAdvisorPanel.jsx',
    'sect/banquet_advisor.js',
    'sect/banquet_advisor.test.jsx',
    'sect/AllianceBountyPanel.jsx',
    'sect/BountyAdvisorPanel.jsx',
    'sect/bounty_advisor.js',
    'sect/bounty_advisor.test.jsx',
    'sect/AllianceGiftPanel.jsx',
    'sect/GiftAdvisorPanel.jsx',
    'sect/gift_advisor.js',
    'sect/gift_advisor.test.jsx',
    'sect/WishAdvisorPanel.jsx',
    'sect/wish_advisor.js',
    'sect/wish_advisor.test.jsx',
    'sect/OutpostAdvisorPanel.jsx',
    'sect/outpost_advisor.js',
    'sect/outpost_advisor.test.jsx',
    'sect/sect_alchemy_advisor.test.jsx',
    'sect/almanac_advisor.test.jsx',
    'sect/sect_garden_advisor.test.jsx',
    'sect/officers_advisor.test.jsx',
    'sect/sect_arena_advisor.test.jsx',
    'sect/tournament_advisor.test.jsx',
    'sect/alliance_advisor.test.jsx',
    'sect/mission_advisor.test.jsx',
    'sect/array_advisor.test.jsx',
    'sect/PatrolBountyCard.jsx',
    'sect/SectStewardBriefPanel.jsx',
    'sect/sect_brief.js',
    'sect/sect_brief.test.jsx',
  ];
  expect(components.filter(importsSemi)).toEqual([]);
});

test('宗门执事巡检看板保留版权头、布局隔离和触控尺寸', () => {
  for (const file of [
    'SectStewardBriefPanel.jsx',
    'sect_brief.js',
    'sect_brief.test.jsx',
  ]) {
    const source = readFileSync(join(games, 'sect', file), 'utf8');
    expect(source, file).toStartWith('/*\nCopyright (C) 2025 QuantumNous');
    expect(source, file).toContain('GNU Affero General Public License');
    expect(source, file).toContain('support@quantumnous.com');
  }
  const css = parse(
    readFileSync(join(games, 'sect', 'sect_brief.css'), 'utf8'),
  );
  let contain = '';
  const controls = {
    '.sc-sect-brief summary': {},
    '.sc-sect-brief-jump': {},
  };
  css.walkDecls(({ parent, prop, value }) => {
    if (parent.selector === '.sc-sect-brief' && prop === 'contain')
      contain = value;
    if (controls[parent.selector] && /^min-(width|height)$/.test(prop))
      controls[parent.selector][prop] = value;
  });
  expect(contain).toBe('layout style');
  for (const [selector, sizes] of Object.entries(controls)) {
    for (const property of ['min-width', 'min-height']) {
      expect(sizes[property], selector).toMatch(/^\d+px$/);
      expect(parseInt(sizes[property], 10), selector).toBeGreaterThanOrEqual(
        44,
      );
    }
  }
  expect(
    readFileSync(join(games, 'sect', 'sect_brief.css'), 'utf8'),
  ).not.toMatch(/animation\s*:[^;]*infinite/i);
});

test.each([
  [
    'wendao/world',
    'StarObservatoryCard',
    'star_observatory',
    '.wd-observatory',
  ],
  ['wendao/world', 'TalismanSealCard', 'talisman_seal', '.wd-seal'],
  ['wendao/world', 'HeartLampCard', 'heart_lamp', '.wd-lamp'],
  ['wendao/world', 'VeinBreathCard', 'vein_breath', '.wd-breath'],
  ['wendao/world', 'QiSlideCard', 'qi_slide', '.cv-qi-slide'],
  ['wendao/world', 'LanternHallCard', 'lantern_hall', '.wd-lantern'],
  ['wendao/cave', 'RuneSumCard', 'rune_sum', '.cv-rune-sum'],
  ['wendao/cave', 'MeridianFlowCard', 'meridian_flow', '.wd-flow'],
  ['wendao/cave', 'BeastLureCard', 'beast_lure', '.wd-lure'],
  ['wendao/cave', 'SpiritGraftCard', 'spirit_graft', '.wd-graft'],
  ['wendao/world', 'SteleCipherCard', 'stele_cipher', '.wd-stele'],
  ['wendao/cave', 'ForgeTemperCard', 'forge_temper', '.wd-temper'],
  ['wendao/journey', 'TribulationWardCard', 'tribulation_ward', '.wd-ward'],
  ['wendao/journey', 'TowerSealCard', 'tower_seal', '.wd-tseal'],
  ['wendao/journey', 'RealmCompassCard', 'realm_compass', '.wd-compass'],
  ['wendao/journey', 'RelicDigCard', 'relic_dig', '.wd-relic'],
  ['sect', 'MarketAppraiseCard', 'market_appraise', '.sc-appraise'],
  ['sect', 'ArrayAlignCard', 'array_align', '.sc-array-align'],
  ['sect', 'BellChimeCard', 'bell_chime', '.sc-bell-chime'],
  ['sect', 'RuneNonogramCard', 'rune_nonogram', '.sc-rune'],
  ['sect', 'LotusBalanceCard', 'lotus_balance', '.sc-lotus'],
  ['wendao/doufa', 'SwordStanceCard', 'sword_stance', '.df-sword'],
  ['wendao/cave', 'YinYangFlipCard', 'yin_yang_flip', '.cv-flip'],
  ['wendao/cave', 'PillBalanceCard', 'pill_balance', '.cv-balance'],
  ['wendao/cave', 'JadeSortCard', 'jade_sort', '.cv-jade'],
  ['wendao/journey', 'FourPalaceCard', 'four_palace', '.jn-palace'],
  ['wendao/journey', 'PeakSightCard', 'peak_sight', '.jn-peak'],
])(
  '%s/%s 组件和测试保留版权头，卡片隔离布局且按钮至少 44px',
  (dir, component, name, selector) => {
    const folder = join(games, dir);
    const files = [`${component}.jsx`, `${name}.test.jsx`];
    const strict = [
      'relic_dig',
      'vein_breath',
      'qi_slide',
      'lantern_hall',
      'rune_sum',
      'meridian_flow',
      'spirit_graft',
      'heart_lamp',
      'beast_lure',
      'tribulation_ward',
      'tower_seal',
      'array_align',
      'bell_chime',
      'rune_nonogram',
      'lotus_balance',
      'sword_stance',
      'yin_yang_flip',
      'jade_sort',
      'pill_balance',
      'four_palace',
      'peak_sight',
    ].includes(name);
    if (strict) files.push(name + '.css');
    if (
      [
        'array_align',
        'bell_chime',
        'sword_stance',
        'four_palace',
        'peak_sight',
        'yin_yang_flip',
        'jade_sort',
        'qi_slide',
        'lantern_hall',
        'rune_sum',
        'pill_balance',
        'rune_nonogram',
        'lotus_balance',
      ].includes(name)
    )
      files.push(name + '.js');
    if (name === 'tribulation_ward' || name === 'tower_seal') {
      files.push(name + '.js', 'seal_view.js', 'useDailySeal.js');
    }
    if (name === 'tower_seal') {
      files.push('../dailyPuzzleApi.js');
    }
    for (const file of files) {
      const code = readFileSync(join(folder, file), 'utf8');
      if (strict) expect(code).not.toContain('WendaoClockContext');
      expect(code.startsWith('/*\nCopyright (C) 2025 QuantumNous')).toBe(true);
      expect(code).toContain('GNU Affero General Public License');
      if (name === 'forge_temper') {
        expect(code).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
        expect(code).not.toMatch(
          /\b(?:useWendaoNow|requestAnimationFrame|setInterval)\b/,
        );
      }
      if (name === 'talisman_seal' || strict) {
        expect(code, file).not.toContain('WendaoClockContext');
      }
      if (name === 'star_observatory' || name === 'talisman_seal' || strict) {
        const header =
          readFileSync(join(games, 'common/GameIcons.jsx'), 'utf8').split(
            '*/',
            1,
          )[0] + '*/';
        expect(code, file).toStartWith(header);
        expect(code, file).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
        expect(code, file).not.toMatch(
          /\b(?:requestAnimationFrame|setInterval|useWendaoNow)\b/,
        );
      }
      if (component === 'MarketAppraiseCard') {
        expect(code, file).toContain('support@quantumnous.com');
        expect(code, file).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
        expect(code, file).not.toMatch(
          /\b(?:requestAnimationFrame|setInterval|useWendaoNow)\b/,
        );
      }
    }
    const css = parse(readFileSync(join(folder, `${name}.css`), 'utf8'));
    if (name === 'talisman_seal' || strict) {
      expect(unguardedAnimations(css)).toEqual([]);
      expect(css.toString()).toMatch(/prefers-reduced-motion:\s*reduce/);
    }
    const styles = {};
    css.walkDecls(({ parent, prop, value }) => {
      if (parent.selector === selector && prop === 'contain') {
        styles.contain = value;
      }
      if (
        parent.selector === `${selector} button` &&
        /^min-(width|height)$/.test(prop)
      ) {
        styles[prop] = value;
      }
    });
    expect(styles.contain).toBe('layout style');
    for (const dim of ['min-width', 'min-height']) {
      expect(styles[dim]).toMatch(/^\d+px$/);
      expect(parseInt(styles[dim], 10)).toBeGreaterThanOrEqual(44);
    }
  },
);

// 测试可能通过 Games/common/api → src/helpers 或 @/ 别名间接加载 Semi。
const src = join(games, '../..');
const sources = new Set(
  Array.from(
    new Bun.Glob('**/*.{js,jsx}').scanSync({ cwd: src, absolute: true }),
    (file) => relative(games, file),
  ),
);

// 静态导入和再导出会先于 mock.module 执行。沿本地依赖追到 Semi，遇到动态 import() 即停。
function semiImportChain(file, seen = new Set()) {
  if (seen.has(file)) return;
  seen.add(file);
  for (const { kind, path } of importsOf(file)) {
    if (kind !== 'import-statement') continue;
    if (isSemi(path)) return [file, path];
    let base;
    if (path.startsWith('.')) base = join(dirname(file), path);
    else if (path.startsWith('@/')) base = join('../..', path.slice(2));
    else continue;
    const dependency = [
      base,
      base + '.js',
      base + '.jsx',
      join(base, 'index.js'),
      join(base, 'index.jsx'),
    ].find((candidate) => sources.has(candidate));
    if (!dependency) continue;
    const chain = semiImportChain(dependency, seen);
    if (chain) return [file, ...chain];
  }
}

test('无 DOM 测试与仙途手札不通过静态导入链加载 Semi UI', () => {
  const tests = [...gameFiles('*.test.{js,jsx}')];
  expect(tests.length).toBeGreaterThan(0);
  const leaks = [];
  for (const file of [
    ...tests,
    'sect/SectWeeklyExamAdvisorPanel.jsx',
    'sect/sect_weekly_exam_advisor.js',
    'sect/SectDailyGapAdvisorPanel.jsx',
    'sect/sect_daily_gap_advisor.js',
    'wendao/duel/Contracts.jsx',
    'wendao/duel/ContractsAdvisorPanel.jsx',
    'wendao/duel/contracts_advisor.js',
    'wendao/CodexOverviewAdvisorPanel.jsx',
    'wendao/codex_overview_advisor.js',
    'sect/SectThemeAdvisorPanel.jsx',
    'sect/sect_theme_advisor.js',
    'sect/sect_theme_advisor.test.jsx',
    'sect/AllianceVaultAdvisorPanel.jsx',
    'sect/alliance_vault_advisor.js',
    'sect/LineageDetails.jsx',
    'sect/LineageAdvisorPanel.jsx',
    'sect/lineage_advisor.js',
    'wendao/WeeklyDigestModal.jsx',
    'wendao/WeeklyDigestAdvisorPanel.jsx',
    'wendao/weekly_digest_advisor.js',
    'wendao/JourneyMemoirAdvisorPanel.jsx',
    'wendao/journey_memoir_advisor.js',
    'wendao/journey/DefeatReview.jsx',
    'wendao/journey/DefeatReviewAdvisorPanel.jsx',
    'wendao/journey/defeat_review_advisor.js',
    'wendao/NewbieTrackAdvisorPanel.jsx',
    'wendao/newbie_track_advisor.js',
    'wendao/AgendaReport.jsx',
    'wendao/AgendaReportAdvisorPanel.jsx',
    'wendao/agenda_report_advisor.js',
    'wendao/journey/TowerIntelAdvisorPanel.jsx',
    'wendao/journey/tower_intel_advisor.js',
    'wendao/doufa/RiftHistoryAdvisorPanel.jsx',
    'wendao/doufa/rift_history_advisor.js',
    'wendao/doufa/RiftCodexAdvisorPanel.jsx',
    'wendao/doufa/rift_codex_advisor.js',
    'wendao/doufa/BuildGuideAdvisorPanel.jsx',
    'wendao/doufa/build_guide_advisor.js',
    'wendao/RankingsAdvisorPanel.jsx',
    'wendao/rankings_advisor.js',
    'wendao/journey/TribulationAdvisorPanel.jsx',
    'wendao/journey/tribulation_advisor.js',
    'wendao/world/TalismanSealCard.jsx',
    'wendao/world/DivinationAdvisorPanel.jsx',
    'wendao/world/divination_advisor.js',
    'wendao/world/ArmsAdvisorPanel.jsx',
    'wendao/world/arms_advisor.js',
    'wendao/world/TravelAtlasAdvisorPanel.jsx',
    'wendao/world/atlas_advisor.js',
    'wendao/world/TravelAdvisorPanel.jsx',
    'wendao/world/travel_advisor.js',
    'wendao/world/travel_snapshot.js',
    'wendao/world/TalismanCodexAdvisorPanel.jsx',
    'wendao/world/talisman_codex_advisor.js',
    'wendao/world/TalismanCodexPanel.jsx',
    'wendao/world/talisman_codex.js',
    'wendao/DaoCardAdvisorPanel.jsx',
    'wendao/dao_card_advisor.js',
    'wendao/DaoTitleAdvisorPanel.jsx',
    'wendao/dao_title_advisor.js',
    'wendao/cave/ForgeCodexAdvisorPanel.jsx',
    'wendao/cave/forge_codex_advisor.js',
    'wendao/cave/GearSetCodexPanel.jsx',
    'wendao/cave/gear_set_codex.js',
    'wendao/cave/GearSetCodexAdvisorPanel.jsx',
    'wendao/cave/gear_set_advisor.js',
    'wendao/cave/BeastBondsAdvisorPanel.jsx',
    'wendao/cave/beast_bonds_advisor.js',
    'wendao/cave/ForgeAdvisorPanel.jsx',
    'wendao/cave/forge_advisor.js',
    'wendao/cave/MeridianAdvisorPanel.jsx',
    'wendao/cave/meridian_advisor.js',
    'wendao/cave/MeridianResonanceAdvisorPanel.jsx',
    'wendao/cave/meridian_resonance_advisor.js',
    'wendao/cave/MeridianCodexPanel.jsx',
    'wendao/cave/meridian_codex.js',
    'wendao/cave/MeridianCodexAdvisorPanel.jsx',
    'wendao/cave/meridian_codex_advisor.js',
    'sect/SectAlchemyAdvisorPanel.jsx',
    'sect/sect_alchemy_advisor.js',
    'sect/GardenAlmanacAdvisorPanel.jsx',
    'sect/garden_almanac_advisor.js',
    'sect/AlmanacAdvisorPanel.jsx',
    'sect/almanac_advisor.js',
    'sect/SectGardenAdvisorPanel.jsx',
    'sect/sect_garden_advisor.js',
    'sect/OfficersAdvisorPanel.jsx',
    'sect/officers_advisor.js',
    'sect/SectArenaAdvisorPanel.jsx',
    'sect/sect_arena_advisor.js',
    'sect/TournamentAdvisorPanel.jsx',
    'sect/tournament_advisor.js',
    'sect/MissionAdvisorPanel.jsx',
    'sect/mission_advisor.js',
    'sect/SectArrayPanel.jsx',
    'sect/SectArrayAdvisorPanel.jsx',
    'sect/array_advisor.js',
    'sect/ArrayAlignCard.jsx',
    'sect/array_align.js',
    'sect/array_align.test.jsx',
    'wendao/doufa/SwordStanceCard.jsx',
    'wendao/journey/FourPalaceCard.jsx',
    'wendao/journey/four_palace.js',
    'wendao/journey/four_palace.test.jsx',
    'wendao/journey/PeakSightCard.jsx',
    'wendao/journey/peak_sight.js',
    'wendao/journey/peak_sight.test.jsx',
    'wendao/doufa/sword_stance.js',
    'wendao/doufa/sword_stance.test.jsx',
    'wendao/cave/YinYangFlipCard.jsx',
    'wendao/cave/yin_yang_flip.js',
    'wendao/cave/yin_yang_flip.test.jsx',
    'wendao/world/QiSlideCard.jsx',
    'wendao/world/qi_slide.js',
    'wendao/world/qi_slide.test.jsx',
    'wendao/world/LanternHallCard.jsx',
    'wendao/world/lantern_hall.js',
    'wendao/world/lantern_hall.test.jsx',
    'wendao/cave/RuneSumCard.jsx',
    'wendao/cave/rune_sum.js',
    'wendao/cave/rune_sum.test.jsx',
    'wendao/cave/PillBalanceCard.jsx',
    'wendao/cave/pill_balance.js',
    'wendao/cave/pill_balance.test.jsx',
    'wendao/cave/JadeSortCard.jsx',
    'wendao/cave/jade_sort.js',
    'sect/BellChimeCard.jsx',
    'sect/bell_chime.js',
    'sect/bell_chime.test.jsx',
    'sect/RuneNonogramCard.jsx',
    'sect/rune_nonogram.js',
    'sect/rune_nonogram.test.jsx',
    'sect/LotusBalanceCard.jsx',
    'sect/lotus_balance.js',
    'sect/lotus_balance.test.jsx',
    'sect/AllianceAdvisorPanel.jsx',
    'sect/alliance_advisor.js',
    'sect/AllianceBossAdvisorPanel.jsx',
    'sect/alliance_boss_advisor.js',
    'sect/AllianceMentorAdvisorPanel.jsx',
    'sect/alliance_mentor_advisor.js',
    'sect/AstrolabeAdvisorPanel.jsx',
    'sect/astrolabe_advisor.js',
    'sect/BanquetAdvisorPanel.jsx',
    'sect/banquet_advisor.js',
    'sect/BountyAdvisorPanel.jsx',
    'sect/bounty_advisor.js',
    'sect/SectDailyGapAdvisorPanel.jsx',
    'sect/sect_daily_gap_advisor.js',
    'sect/sect_daily_gap_advisor.test.jsx',
    'wendao/duel/Contracts.jsx',
    'wendao/duel/ContractsAdvisorPanel.jsx',
    'wendao/duel/contracts_advisor.js',
    'wendao/duel/contracts_advisor.test.jsx',
    'wendao/CodexOverviewAdvisorPanel.jsx',
    'wendao/codex_overview_advisor.js',
    'wendao/codex_overview_advisor.test.jsx',
    'sect/SectThemeAdvisorPanel.jsx',
    'sect/sect_theme_advisor.js',
    'sect/sect_theme_advisor.test.jsx',
    'sect/AllianceVaultAdvisorPanel.jsx',
    'sect/alliance_vault_advisor.js',
    'sect/alliance_vault_advisor.test.jsx',
    'sect/LineageDetails.jsx',
    'sect/LineageAdvisorPanel.jsx',
    'sect/lineage_advisor.js',
    'sect/lineage_advisor.test.jsx',
    'sect/AllianceGiftPanel.jsx',
    'sect/GiftAdvisorPanel.jsx',
    'sect/gift_advisor.js',
    'sect/WishAdvisorPanel.jsx',
    'sect/wish_advisor.js',
    'sect/OutpostAdvisorPanel.jsx',
    'sect/outpost_advisor.js',
    'sect/SectBuildAdvisorPanel.jsx',
    'sect/sect_build_advisor.js',
    'sect/SectShopAdvisorPanel.jsx',
    'sect/sect_shop_advisor.js',
    'sect/SectStewardAdvisorPanel.jsx',
    'sect/sect_steward_advisor.js',
    'sect/sect_steward_advisor.test.jsx',
    'sect/SectEconomyAdvisorPanel.jsx',
    'sect/sect_economy_advisor.js',
    'sect/sect_economy_advisor.test.jsx',
    'sect/ChronicleAdvisorPanel.jsx',
    'sect/chronicle_advisor.js',
    'sect/chronicle_advisor.test.jsx',
    'sect/TomeAdvisorPanel.jsx',
    'sect/tome_advisor.js',
    'sect/SectManualAdvisorPanel.jsx',
    'sect/sect_manual_advisor.js',
    'sect/ExpeditionAdvisorPanel.jsx',
    'sect/expedition_advisor.js',
    'sect/MentorAdvisorPanel.jsx',
    'sect/mentor_advisor.js',
    'sect/SectDailyAdvisorPanel.jsx',
    'sect/sect_daily_advisor.js',
    'sect/SectPathAdvisorPanel.jsx',
    'sect/sect_path_advisor.js',
    'sect/HaggleAdvisorPanel.jsx',
    'sect/haggle_advisor.js',
    'sect/SectMarketAdvisorPanel.jsx',
    'sect/sect_market_advisor.js',
    'wendao/cave/FurnaceAdvisorPanel.jsx',
    'wendao/cave/furnace_advisor.js',
    'wendao/cave/BeastPatrolAdvisorPanel.jsx',
    'wendao/cave/beast_patrol_advisor.js',
    'wendao/doufa/BeastSynergyAdvisorPanel.jsx',
    'wendao/doufa/beast_synergy_advisor.js',
    'wendao/journey/StatSheet.jsx',
    'wendao/doufa/AbyssAdvisorPanel.jsx',
    'wendao/doufa/abyss_advisor.js',
    'wendao/journey/StatAdvisorPanel.jsx',
    'wendao/journey/stat_advisor.js',
    'wendao/journey/BuildAdvisorPanel.jsx',
    'wendao/journey/build_advisor.js',
    'wendao/journey/GearAdvisorPanel.jsx',
    'wendao/journey/gear_advisor.js',
    'wendao/journey/GearRatingAdvisorPanel.jsx',
    'wendao/journey/gear_rating_advisor.js',
    'wendao/journey/ArtifactCompareAdvisorPanel.jsx',
    'wendao/journey/artifact_compare_advisor.js',
    'wendao/journey/TransmogAdvisorPanel.jsx',
    'wendao/journey/transmog_advisor.js',
    'wendao/journey/TransmogCodexAdvisorPanel.jsx',
    'wendao/journey/transmog_codex_advisor.js',
    'wendao/journey/CollectionAdvisorPanel.jsx',
    'wendao/journey/collection_advisor.js',
    'wendao/journey/ActivityAdvisorPanel.jsx',
    'wendao/journey/activity_advisor.js',
    'wendao/journey/TrialsAdvisorPanel.jsx',
    'wendao/journey/trials_advisor.js',
    'wendao/journey/MapAdvisorPanel.jsx',
    'wendao/journey/map_advisor.js',
    'wendao/CodexHubModal.jsx',
    'wendao/DailyPlannerAdvisorPanel.jsx',
    'wendao/daily_planner_advisor.js',
    'wendao/CodexHubAdvisorPanel.jsx',
    'wendao/codex_hub_advisor.js',
    'wendao/DailyPlannerModal.jsx',
    'wendao/daily_planner.js',
  ]) {
    const chain = semiImportChain(file);
    if (chain) leaks.push(chain.join(' → '));
  }
  // journey_memoir.test.jsx 在动态加载弹窗之前已替换 helpers，静态测试入口不享有此例外。
  const memoir = semiImportChain(
    'wendao/JourneyMemoirModal.jsx',
    new Set([join('../..', 'helpers/index.js')]),
  );
  if (memoir) leaks.push(memoir.join(' → '));
  expect(leaks).toEqual([]);
});

const infiniteCount = /(?<![\w'"-])infinite(?![\w'"-])/i;
const reducedMotion = /\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i;
const motionAllowed = /\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)/i;

// 按选择器核对，不能用另一个组件的 reduce 规则掩盖无限动画。
function unguardedAnimations(css, shell = false) {
  const loops = [];
  const overrides = [];
  css.walkDecls(/^(?:-\w+-)?animation(?:-iteration-count|-name)?$/i, (decl) => {
    const rule = decl.parent;
    if (rule.type !== 'rule') return;
    let reduced = false;
    for (let node = rule.parent; node; node = node.parent) {
      if (node.type !== 'atrule' || node.name !== 'media') continue;
      if (list.comma(node.params).every((query) => motionAllowed.test(query)))
        return;
      if (reducedMotion.test(node.params)) reduced = true;
    }
    const prop = decl.prop.toLowerCase();
    if (!prop.endsWith('-name') && infiniteCount.test(decl.value)) {
      if (
        shell &&
        list
          .comma(decl.value)
          .every(
            (part) =>
              !infiniteCount.test(part) || /^var\(\s*--wd-loop\s*,/.test(part),
          )
      )
        return;
      loops.push(decl);
    } else if (
      reduced &&
      list
        .comma(decl.value)
        .every((part) =>
          prop.endsWith('-iteration-count')
            ? /^(?:\d+|\d*\.\d+)$/.test(part)
            : /^none$/i.test(part),
        )
    ) {
      overrides.push(decl);
    }
  });
  const leaks = new Set();
  for (const loop of loops) {
    for (const selector of loop.parent.selectors) {
      const guarded = overrides.some((stop) => {
        const stronger = stop.important && !loop.important;
        if (stronger && stop.parent.selectors.includes('*')) return true;
        if (!stop.parent.selectors.includes(selector)) return false;
        if (loop.important && !stop.important) return false;
        return stronger || stop.source.start.offset > loop.source.start.offset;
      });
      if (!guarded) leaks.add(selector);
    }
  }
  return [...leaks];
}

test('遗府的过渡和动画只在允许动效时运行', () => {
  const file = join(games, 'wendao/journey/relic_dig.css');
  const css = parse(readFileSync(file, 'utf8'), { from: file });
  expect(unguardedAnimations(css)).toEqual([]);
  css.walkDecls(/^(animation|transition)(-|$)/, (decl) => {
    if (decl.value === 'none') return;
    const media = decl.parent.parent;
    expect(media.name).toBe('media');
    expect(media.params).toMatch(motionAllowed);
  });
});

test('减弱动效覆盖必须匹配循环选择器并在层叠中生效', () => {
  const css = parse(`
    @media (prefers-reduced-motion: reduce) {
      .early { animation: none }
    }
    .early, .missing, .safe { animation: pulse 1s infinite }
    .strong { animation-iteration-count: infinite !important }
    .once { animation: infinite-pulse 1s }
    .quoted { animation: "infinite" 1s }
    .multiple { animation: pulse 1s infinite, blink 2s infinite }
    .partial { animation: pulse 1s infinite, blink 2s infinite }
    @media (prefers-reduced-motion: no-preference) {
      .opt-in { animation: pulse 1s infinite }
    }
    @media (prefers-reduced-motion: reduce) {
      * { animation: none }
      .safe, .strong { animation-iteration-count: 1 }
      .multiple { animation-iteration-count: 1, 0 }
      .partial { animation-iteration-count: 1, infinite }
    }
  `);
  expect(unguardedAnimations(css)).toEqual([
    '.early',
    '.missing',
    '.strong',
    '.partial',
  ]);
});

test('演武破招阵遵循减弱动效设置', () => {
  const file = join(games, 'sect/arena_drill.css');
  const css = parse(readFileSync(file, 'utf8'), { from: file });
  expect(unguardedAnimations(css)).toEqual([]);
  const motion = [];
  css.walkAtRules('media', (rule) => {
    if (reducedMotion.test(rule.params)) {
      rule.walkDecls(/^(animation|transition)$/, ({ prop, value }) => {
        if (value === 'none') motion.push(prop);
      });
    }
  });
  expect(motion).toContain('transition');
  expect(motion).toContain('animation');
});

test.each([
  ['wendao/journey/tribulation_prep', '.jn-prep'],
  ['wendao/journey/tower_intel', '.jn-tower-intel'],
  [
    'wendao/cave/cave',
    '.mr-panel',
    ['.mr-channel', '.mr-node-disc', '.mr-card'],
  ],
  ['wendao/doufa/spar_bounty', '.df-spar'],
  ['wendao/doufa/sword_stance', '.df-sword', ['.df-sword button']],
  ['wendao/cave/yin_yang_flip', '.cv-flip', ['.cv-flip button']],
  [
    'wendao/cave/pill_balance',
    '.cv-balance',
    ['.cv-balance-beam', '.cv-balance-pan'],
  ],
  ['wendao/cave/jade_sort', '.cv-jade', ['.cv-jade-toggle svg:last-child']],
  ['wendao/journey/four_palace', '.jn-palace', ['.jn-palace button']],
  ['wendao/doufa/build_guide', '.wd-build-guide'],
  ['wendao/doufa/beast_synergy', '.df-synergy'],
  ['wendao/cave/alchemy_codex', '.ac-panel'],
  ['wendao/cave/forge_codex', '.wd-fc-panel'],
  ['wendao/cave/beast_formation', '.cv-formation'],
  ['wendao/world/leyline_gather', '.wd-leyline'],
  ['wendao/world/qi_slide', '.cv-qi-slide', ['.cv-qi-slide button']],
  ['wendao/world/lantern_hall', '.wd-lantern', ['.wd-lantern button']],
  ['wendao/journey/peak_sight', '.jn-peak', ['.jn-peak button']],
  ['wendao/cave/rune_sum', '.cv-rune-sum', ['.cv-rune-sum button']],
  ['sect/rune_nonogram', '.sc-rune', ['.sc-rune button']],
  ['sect/lotus_balance', '.sc-lotus', ['.sc-lotus button']],
  ['wendao/daily_planner', '.wd-planner-card'],
  ['wendao/daily_planner', '.wd-planner-modal'],
  ['sect/garden_ward', '.sc-ward'],
  ['sect/garden_brew', '.sc-brew'],
  ['sect/array_align', '.sc-array-align'],
  [
    'sect/bell_chime',
    '.sc-bell-chime',
    ['.sc-bell-chime .sc-bell-chime-strike', '.sc-bell-chime-strike svg'],
  ],
  ['sect/sect_weekly_exam', '.sc-exam'],
  ['sect/disciple_advisor', '.sc-disciple-advisor'],
  ['sect/alliance_mentor', '.sc-alliance-mentor'],
  ['sect/sect_economy', '.sc-economy-panel', ['.sc-economy-chevron']],
  [
    'sect/alliance_vault_guide',
    '.sc-alliance-vault-guide',
    [
      '.sc-alliance-vault-guide summary::after',
      '.sc-alliance-vault-guide-progress span',
    ],
  ],
])(
  '%s 的 %s 隔离布局并尊重减弱动效设置',
  (file, selector, transitions = []) => {
    const css = parse(readFileSync(join(games, file + '.css'), 'utf8'));
    let containment;
    const moving = new Set();
    css.walkRules((rule) => {
      if (rule.selectors.includes(selector)) {
        rule.walkDecls('contain', ({ value }) => {
          containment = value;
        });
      }
      if (!transitions.length) return;
      const media = rule.parent;
      if (
        media.type === 'atrule' &&
        (media.name !== 'media' || !reducedMotion.test(media.params))
      )
        return;
      rule.walkDecls('transition', ({ value }) => {
        for (const target of transitions) {
          if (!rule.selectors.includes(target)) continue;
          if (value === 'none') moving.delete(target);
          else moving.add(target);
        }
      });
    });
    expect(containment).toBe('layout style');
    expect([...moving]).toEqual([]);
  },
);

test('星渊塔复盘限制布局影响，展开按钮至少 44 像素见方', () => {
  const file = join(games, 'wendao/journey/tower_advisor.css');
  const css = parse(readFileSync(file, 'utf8'), { from: file });
  const styles = {};
  css.walkRules('.jn-advisor-toggle', (rule) => {
    rule.walkDecls((decl) => {
      styles[decl.prop] = decl.value;
    });
  });
  let containment;
  css.walkRules('.jn-detail.jn-tower-advisor', (rule) => {
    rule.walkDecls('contain', (decl) => {
      containment = decl.value;
    });
  });
  expect(containment).toBe('layout style');
  for (const prop of ['min-width', 'min-height']) {
    expect(styles[prop]).toMatch(/^\d+px$/);
    expect(parseInt(styles[prop], 10)).toBeGreaterThanOrEqual(44);
  }
});

test('问道与宗门的无限动画逐项响应减弱动效或使用手机壳开关', () => {
  const leaks = [];
  const guards = new Set();
  for (const file of gameFiles('*.css')) {
    const css = parse(readFileSync(join(games, file), 'utf8'), { from: file });
    if (file === 'wendao/wendao.css') {
      css.walkDecls('--wd-loop', ({ parent, value }) => {
        if (value !== 'none' || parent.type !== 'rule') return;
        if (parent.selectors.includes(".wd-page[data-motion='lite']"))
          guards.add('lite');
        if (
          parent.selectors.includes('.wd-page') &&
          parent.parent.name === 'media' &&
          reducedMotion.test(parent.parent.params)
        )
          guards.add('reduce');
      });
    }
    for (const selector of unguardedAnimations(css, true)) {
      leaks.push(`${file} → ${selector}`);
    }
  }
  expect(guards).toEqual(new Set(['lite', 'reduce']));
  expect(leaks).toEqual([]);
});

const lightweightGames = [
  'towerdefense',
  'spire',
  'bubble',
  'mahjong',
  'freecell',
  'survivor',
  'spider',
  'tripeaks',
  'golf',
  'spellingbee',
  'colorlines',
  'snakegrid',
  'bridges',
  'hex2048',
  'kenken',
  'pegball',
  'shisen',
  'pegsolitaire',
  'knightstour',
  'slitherlink',
  'kakuro',
  'nurikabe',
  'futoshiki',
  'lightsout',
  'hanoi',
  'mosaic',
  'hitori',
  'acesup',
  'queens',
  'aquarium',
  'takuzu',
  'tents',
  'starbattle',
  'skyscrapers',
  'akari',
  'battleship',
  'dominosa',
  'magnets',
  'masyu',
  'galaxies',
  'fillomino',
  'slant',
  'shikaku',
  'shakashaka',
  'heyawake',
  'kurodoko',
  'yajilin',
  'thermometers',
  'numberlink',
  'tapa',
  'hidato',
  'norinori',
  'lits',
  'stitches',
  'kakurasu',
  'kropki',
  'creek',
  'ripple',
  'yinyang',
  'shingoki',
  'nurimisaki',
  'countryroad',
  'corral',
  'easyasabc',
  'castlewall',
  'aquapelago',
  'yajikazu',
  'tetrominous',
  'suguru',
  'nanro',
  'kurotto',
  'shimaguni',
  'tatamibari',
  'nuribou',
  'compass',
  'tracks',
  'undead',
  'statuepark',
  'chocona',
  'mochikoro',
  'chocobanana',
  'balanceloop',
  'midloop',
  'doubleback',
  'moonsun',
  'aqre',
  'nurimaze',
  'fivecells',
  'sashigane',
  'geradeweg',
  'dosunfuwari',
  'hotaru',
  'tilepaint',
  'tasquare',
  'lookair',
  'kuroshiro',
  'reflectlink',
  'kuroshuto',
  'herugolf',
  'dbchoco',
  'fillmat',
  'pentominous',
  'regionalyajilin',
  'killer',
  'sandwich',
  'antiknight',
  'fourwinds',
  'renban',
  'lighthouses',
  'yahtzee',
  'pyramid',
];

test.each(lightweightGames)('%s 的游戏代码不直接引入 Semi UI', (game) => {
  const files = [...gameFiles('*.{js,jsx}', game)].filter(
    (file) => !file.endsWith('.test.js') && !file.endsWith('.test.jsx'),
  );
  expect(files.length).toBeGreaterThan(0);
  expect(files.filter(importsSemi)).toEqual([]);
});

test('灵蛇行径保留版权头、棋盘隔离、减弱动效和 44px 触控区域', () => {
  const header =
    readFileSync(join(games, 'common/GameIcons.jsx'), 'utf8').split(
      '*/',
      1,
    )[0] + '*/';
  for (const file of gameFiles('*.{js,jsx}', 'snakegrid')) {
    const source = readFileSync(join(games, file), 'utf8');
    expect(source, file).toStartWith(header);
    expect(importsSemi(file), file).toBe(false);
    expect(source, file).not.toMatch(
      /\b(?:requestAnimationFrame|setInterval)\s*\(/,
    );
  }
  const stylesheet = readFileSync(
    join(games, 'snakegrid/snakegrid.css'),
    'utf8',
  );
  expect(stylesheet).toStartWith(header);
  const css = parse(stylesheet, { from: undefined });
  const selectors = [
    '.snakegrid-bar button',
    '.snakegrid-bar a',
    '.snakegrid-nav button',
    '.snakegrid-levels button',
    '.snakegrid-actions button',
    '.snakegrid-tools button',
    '.snakegrid-toolbar button',
    '.snakegrid-leave',
    '.snakegrid-cell',
  ];
  const dimensions = Object.fromEntries(
    selectors.map((selector) => [selector, {}]),
  );
  css.walkRules((rule) => {
    for (const selector of selectors.filter((value) =>
      rule.selectors?.includes(value),
    )) {
      rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
        dimensions[selector][prop] = value;
      });
    }
  });
  for (const selector of selectors) {
    for (const property of ['min-width', 'min-height']) {
      const size = dimensions[selector][property];
      expect(size, selector).toMatch(/^\d+px$/);
      expect(parseInt(size, 10), selector).toBeGreaterThanOrEqual(44);
    }
  }
  const containment = [];
  css.walkRules('.snakegrid-board', (rule) => {
    rule.walkDecls('contain', ({ value }) =>
      containment.push(...list.space(value)),
    );
  });
  expect(containment).toEqual(expect.arrayContaining(['layout', 'style']));
  const reduced = [];
  css.walkAtRules('media', (media) => {
    if (!reducedMotion.test(media.params)) return;
    media.walkDecls('transition', ({ value }) => reduced.push(value));
  });
  expect(reduced).toContain('none');
});

test.each([
  ['futoshiki', '.futo-page button'],
  ['lightsout', '.lo-page button'],
  ['hanoi', '.hanoi-page button'],
  ['mosaic', '.mosaic-page button'],
  ['hitori', '.hitori-page button'],
  ['acesup', '.acesup-stage button'],
  ['queens', '.queens-page button'],
  ['aquarium', '.aq-page button'],
  ['takuzu', '.takuzu-page button'],
  ['tents', '.tents-page button'],
  ['starbattle', '.sb-page button'],
  ['skyscrapers', '.sky-page button'],
  ['akari', '.akari-page button'],
  ['battleship', '.bs-page button'],
  ['dominosa', '.dm-page button'],
  ['magnets', '.magnets-page button'],
  ['masyu', '.masyu-page button'],
  ['galaxies', '.gx-page button'],
  ['fillomino', '.fillomino-page button'],
  ['slant', '.slant-page button'],
  ['shikaku', '.shikaku-page button'],
  ['shakashaka', '.shakashaka-page button'],
  ['heyawake', '.hw-page button'],
  ['kurodoko', '.kurodoko-page button'],
  ['yajilin', '.yajilin-page button'],
  ['thermometers', '.thm-page button'],
  ['numberlink', '.nl-page button'],
  ['tapa', '.tapa-page button'],
  ['hidato', '.hidato-page button'],
  ['norinori', '.norinori-page button'],
  ['lits', '.lits-page button'],
  ['stitches', '.stitches-page button'],
  ['kakurasu', '.kakurasu-page button'],
  ['kropki', '.kropki-page button'],
  ['creek', '.creek-page button'],
  ['ripple', '.ripple-page button'],
  ['yinyang', '.yinyang-page button'],
  ['shingoki', '.shingoki-page button'],
  ['nurimisaki', '.nurimisaki-page button'],
  ['countryroad', '.countryroad-page button'],
  ['corral', '.corral-page button'],
  ['easyasabc', '.easyasabc-page button'],
  ['castlewall', '.castlewall-page button'],
  ['aquapelago', '.aquapelago-page button'],
  ['yajikazu', '.yajikazu-page button'],
  ['tetrominous', '.tetrominous-page button'],
  ['suguru', '.suguru-page button'],
  ['nanro', '.nanro-page button'],
  ['kurotto', '.kurotto-page button'],
  ['shimaguni', '.shimaguni-page button'],
  ['tatamibari', '.tatamibari-page button'],
  ['nuribou', '.nuribou-page button'],
  ['compass', '.compass-page button'],
  ['tracks', '.tracks-page button'],
  ['undead', '.undead-page button'],
  ['statuepark', '.statuepark-page button'],
  ['chocona', '.chocona-page button'],
  ['mochikoro', '.mochikoro-page button'],
  ['chocobanana', '.chocobanana-page button'],
  ['balanceloop', '.balanceloop-page button'],
  ['midloop', '.midloop-page button'],
  ['doubleback', '.doubleback-page button'],
  ['moonsun', '.moonsun-page button'],
  ['aqre', '.aqre-page button'],
  ['nurimaze', '.nurimaze-page button'],
  ['fivecells', '.fivecells-page button'],
  ['sashigane', '.sashigane-page button'],
  ['geradeweg', '.geradeweg-page button'],
  ['dosunfuwari', '.dosunfuwari-page button'],
  ['hotaru', '.hotaru-page button'],
  ['tilepaint', '.tilepaint-page button'],
  ['tasquare', '.tasquare-page button'],
  ['lookair', '.lookair-page button'],
  ['kuroshiro', '.kuroshiro-page button'],
  ['reflectlink', '.reflectlink-page button'],
  ['kuroshuto', '.kuroshuto-page button'],
  ['herugolf', '.herugolf-page button'],
  ['dbchoco', '.dbchoco-page button'],
  ['fillmat', '.fillmat-page button'],
  ['pentominous', '.pentominous-page button'],
  ['regionalyajilin', '.regionalyajilin-page button'],
  ['killer', '.killer-page button'],
  ['sandwich', '.sandwich-page button'],
  ['antiknight', '.antiknight-page button'],
  ['fourwinds', '.fourwinds-page button'],
  ['renban', '.renban-page button'],
  ['lighthouses', '.lighthouses-page button'],
])(
  '%s 保留项目版权头，测试不替换共享模块，减弱动效时关闭过渡',
  (game, controls) => {
    const header = readFileSync(
      join(games, 'common/GameIcons.jsx'),
      'utf8',
    ).split('*/', 1)[0];
    const files = [...gameFiles('*.{js,jsx}', game)];
    if (
      [
        'shakashaka',
        'thermometers',
        'numberlink',
        'norinori',
        'lits',
        'stitches',
        'kakurasu',
        'kropki',
        'creek',
        'ripple',
        'yinyang',
        'shingoki',
        'nurimisaki',
        'countryroad',
        'corral',
        'easyasabc',
        'castlewall',
        'aquapelago',
        'yajikazu',
        'tetrominous',
        'suguru',
        'kurotto',
        'shimaguni',
        'tatamibari',
        'nuribou',
        'compass',
        'tracks',
        'undead',
        'statuepark',
        'chocona',
        'mochikoro',
        'chocobanana',
        'balanceloop',
        'midloop',
        'aqre',
        'nurimaze',
        'nanro',
        'doubleback',
        'moonsun',
        'fivecells',
        'sashigane',
        'geradeweg',
        'dosunfuwari',
        'hotaru',
        'tilepaint',
        'tasquare',
        'lookair',
        'kuroshiro',
        'reflectlink',
        'kuroshuto',
        'herugolf',
        'dbchoco',
        'fillmat',
        'pentominous',
        'regionalyajilin',
        'killer',
        'sandwich',
        'antiknight',
        'fourwinds',
        'renban',
        'lighthouses',
      ].includes(game)
    )
      files.push(`${game}/${game}.css`);
    if (game === 'battleship') files.push('common/usePuzzleStorage.js');
    if (game === 'statuepark') files.push('common/usePuzzleRequest.js');
    for (const file of files) {
      if (
        game === 'battleship' ||
        ([
          'shakashaka',
          'thermometers',
          'numberlink',
          'norinori',
          'lits',
          'stitches',
          'kakurasu',
          'kropki',
          'creek',
          'ripple',
          'yinyang',
          'shingoki',
          'nurimisaki',
          'countryroad',
          'corral',
          'easyasabc',
          'castlewall',
          'aquapelago',
          'yajikazu',
          'tetrominous',
          'suguru',
          'kurotto',
          'shimaguni',
          'tatamibari',
          'nuribou',
          'compass',
          'tracks',
          'undead',
          'statuepark',
          'chocona',
          'mochikoro',
          'chocobanana',
          'balanceloop',
          'midloop',
          'aqre',
          'nurimaze',
          'nanro',
          'doubleback',
          'moonsun',
          'fivecells',
          'sashigane',
          'geradeweg',
          'dosunfuwari',
          'hotaru',
          'tilepaint',
          'tasquare',
          'lookair',
          'kuroshiro',
          'reflectlink',
          'kuroshuto',
          'herugolf',
          'dbchoco',
          'fillmat',
          'pentominous',
          'regionalyajilin',
          'killer',
          'sandwich',
          'antiknight',
          'fourwinds',
          'renban',
          'lighthouses',
        ].includes(game) &&
          !file.endsWith('.css'))
      )
        expect(importsSemi(file), file).toBe(false);
      const source = readFileSync(join(games, file), 'utf8');
      expect(source.startsWith(header + '*/'), file).toBe(true);
      expect(source, file).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
      if (
        [
          'aquarium',
          'starbattle',
          'battleship',
          'dominosa',
          'magnets',
          'masyu',
          'galaxies',
          'fillomino',
          'slant',
          'shikaku',
          'shakashaka',
          'heyawake',
          'kurodoko',
          'yajilin',
          'thermometers',
          'numberlink',
          'tapa',
          'hidato',
          'norinori',
          'lits',
          'stitches',
          'kakurasu',
          'kropki',
          'creek',
          'ripple',
          'yinyang',
          'shingoki',
          'nurimisaki',
          'countryroad',
          'corral',
          'easyasabc',
          'castlewall',
          'aquapelago',
          'yajikazu',
          'tetrominous',
          'suguru',
          'kurotto',
          'shimaguni',
          'tatamibari',
          'nuribou',
          'compass',
          'tracks',
          'undead',
          'statuepark',
          'chocona',
          'mochikoro',
          'chocobanana',
          'balanceloop',
          'midloop',
          'aqre',
          'nurimaze',
          'nanro',
          'doubleback',
          'moonsun',
          'fivecells',
          'sashigane',
          'geradeweg',
          'dosunfuwari',
          'hotaru',
          'tilepaint',
          'tasquare',
          'lookair',
          'kuroshiro',
          'reflectlink',
          'kuroshuto',
          'herugolf',
          'dbchoco',
          'fillmat',
          'pentominous',
          'regionalyajilin',
          'killer',
          'sandwich',
          'antiknight',
          'fourwinds',
          'renban',
          'lighthouses',
        ].includes(game)
      )
        expect(source, file).not.toMatch(
          /\b(?:requestAnimationFrame|setInterval)\s*\(/,
        );
    }
    const css = parse(readFileSync(join(games, game, game + '.css'), 'utf8'), {
      from: undefined,
    });
    const staticControls = [];
    css.walkAtRules('media', (rule) => {
      if (!reducedMotion.test(rule.params)) return;
      rule.walkDecls('transition', (decl) => {
        if (decl.value === 'none')
          staticControls.push(...decl.parent.selectors);
      });
    });
    expect(staticControls).toContain(controls);
    if (game === 'tetrominous' || game === 'tatamibari') {
      const palettes = {};
      css.walkRules(new RegExp(`\\.${game}-page$`), (rule) => {
        const theme = rule.selector.includes('dark') ? 'dark' : 'light';
        const palette = (palettes[theme] ??= {});
        rule.walkDecls(/^(color-scheme|--ink|--paper)$/, ({ prop, value }) => {
          palette[prop] = value;
        });
      });
      for (const theme of ['light', 'dark']) {
        expect(palettes[theme]?.['color-scheme']).toBe(theme);
      }
      for (const prop of ['--ink', '--paper']) {
        expect(palettes.dark[prop]).toBeDefined();
        expect(palettes.dark[prop]).not.toBe(palettes.light[prop]);
      }
    }
    if (
      game === 'ripple' ||
      game === 'corral' ||
      game === 'easyasabc' ||
      game === 'castlewall' ||
      game === 'aquapelago' ||
      game === 'tetrominous' ||
      game === 'suguru' ||
      game === 'kurotto' ||
      game === 'shimaguni' ||
      game === 'tatamibari' ||
      game === 'nuribou' ||
      game === 'compass' ||
      game === 'tracks' ||
      game === 'undead' ||
      game === 'statuepark' ||
      game === 'chocona' ||
      game === 'mochikoro' ||
      game === 'chocobanana' ||
      game === 'balanceloop' ||
      game === 'midloop' ||
      game === 'aqre' ||
      game === 'nurimaze' ||
      game === 'nanro' ||
      game === 'doubleback' ||
      game === 'moonsun' ||
      game === 'fivecells' ||
      game === 'sashigane' ||
      game === 'geradeweg' ||
      game === 'dosunfuwari' ||
      game === 'hotaru' ||
      game === 'tilepaint' ||
      game === 'tasquare' ||
      game === 'lookair' ||
      game === 'kuroshiro' ||
      game === 'reflectlink' ||
      game === 'kuroshuto' ||
      game === 'herugolf' ||
      game === 'dbchoco' ||
      game === 'fillmat' ||
      game === 'pentominous' ||
      game === 'regionalyajilin' ||
      game === 'killer' ||
      game === 'sandwich' ||
      game === 'antiknight' ||
      game === 'fourwinds' ||
      game === 'renban' ||
      game === 'lighthouses'
    ) {
      // PageLayout clips the game viewport. Small screens need a scrollable
      // page to reach the keypad, submit button and instructions.
      const viewport = {};
      css.walkRules(`.is-game-viewport .${game}-page`, (rule) => {
        rule.walkDecls(({ prop, value }) => {
          viewport[prop] = value;
        });
      });
      expect(viewport['min-height']).toBe('0');
      expect(viewport['overflow-y']).toBe('auto');
    }
    if (
      [
        'aquarium',
        'starbattle',
        'battleship',
        'dominosa',
        'magnets',
        'masyu',
        'galaxies',
        'fillomino',
        'slant',
        'shikaku',
        'shakashaka',
        'heyawake',
        'kurodoko',
        'yajilin',
        'thermometers',
        'numberlink',
        'tapa',
        'hidato',
        'norinori',
        'lits',
        'stitches',
        'kakurasu',
        'kropki',
        'creek',
        'ripple',
        'yinyang',
        'shingoki',
        'nurimisaki',
        'countryroad',
        'corral',
        'easyasabc',
        'castlewall',
        'aquapelago',
        'yajikazu',
        'tetrominous',
        'suguru',
        'kurotto',
        'shimaguni',
        'tatamibari',
        'nuribou',
        'compass',
        'tracks',
        'undead',
        'statuepark',
        'chocona',
        'mochikoro',
        'chocobanana',
        'balanceloop',
        'midloop',
        'aqre',
        'nurimaze',
        'nanro',
        'doubleback',
        'moonsun',
        'fivecells',
        'sashigane',
        'geradeweg',
        'dosunfuwari',
        'hotaru',
        'tilepaint',
        'tasquare',
        'lookair',
        'kuroshiro',
        'reflectlink',
        'kuroshuto',
        'herugolf',
        'dbchoco',
        'fillmat',
        'pentominous',
        'regionalyajilin',
        'killer',
        'sandwich',
        'antiknight',
        'fourwinds',
        'renban',
        'lighthouses',
      ].includes(game)
    ) {
      const prefix = {
        aquarium: 'aq',
        starbattle: 'sb',
        battleship: 'bs',
        dominosa: 'dm',
        magnets: 'magnets',
        masyu: 'masyu',
        galaxies: 'gx',
        fillomino: 'fillomino',
        slant: 'slant',
        shikaku: 'shikaku',
        shakashaka: 'shakashaka',
        heyawake: 'hw',
        kurodoko: 'kurodoko',
        yajilin: 'yajilin',
        thermometers: 'thm',
        numberlink: 'nl',
        tapa: 'tapa',
        hidato: 'hidato',
        norinori: 'norinori',
        lits: 'lits',
        stitches: 'stitches',
        kakurasu: 'kakurasu',
        kropki: 'kropki',
        creek: 'creek',
        ripple: 'ripple',
        yinyang: 'yinyang',
        shingoki: 'shingoki',
        nurimisaki: 'nurimisaki',
        countryroad: 'countryroad',
        corral: 'corral',
        easyasabc: 'easyasabc',
        castlewall: 'castlewall',
        aquapelago: 'aquapelago',
        yajikazu: 'yajikazu',
        tetrominous: 'tetrominous',
        suguru: 'suguru',
        nanro: 'nanro',
        kurotto: 'kurotto',
        shimaguni: 'shimaguni',
        tatamibari: 'tatamibari',
        nuribou: 'nuribou',
        compass: 'compass',
        tracks: 'tracks',
        undead: 'undead',
        statuepark: 'statuepark',
        chocona: 'chocona',
        mochikoro: 'mochikoro',
        chocobanana: 'chocobanana',
        balanceloop: 'balanceloop',
        midloop: 'midloop',
        doubleback: 'doubleback',
        moonsun: 'moonsun',
        aqre: 'aqre',
        nurimaze: 'nurimaze',
        fivecells: 'fivecells',
        sashigane: 'sashigane',
        geradeweg: 'geradeweg',
        dosunfuwari: 'dosunfuwari',
        hotaru: 'hotaru',
        tilepaint: 'tilepaint',
        tasquare: 'tasquare',
        lookair: 'lookair',
        kuroshiro: 'kuroshiro',
        reflectlink: 'reflectlink',
        kuroshuto: 'kuroshuto',
        herugolf: 'herugolf',
        dbchoco: 'dbchoco',
        fillmat: 'fillmat',
        pentominous: 'pentominous',
        regionalyajilin: 'regionalyajilin',
        killer: 'killer',
        sandwich: 'sandwich',
        antiknight: 'antiknight',
        fourwinds: 'fourwinds',
        renban: 'renban',
        lighthouses: 'lighthouses',
      }[game];
      const targets = {};
      css.walkRules(`.${prefix}-page :where(a, button)`, (rule) => {
        rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
          targets[prop] = value;
        });
      });
      for (const prop of ['min-width', 'min-height']) {
        expect(targets[prop]).toMatch(/^\d+px$/);
        expect(parseInt(targets[prop], 10)).toBeGreaterThanOrEqual(44);
      }
      const containment = [];
      css.walkRules(`.${prefix}-board`, (rule) => {
        rule.walkDecls('contain', ({ value }) =>
          containment.push(...list.space(value)),
        );
      });
      expect(containment).toContain('layout');
      expect(containment).toContain('style');
    }
  },
);

test('彩区皇后按事件更新棋盘，保留布局隔离和 44px 触控区域', () => {
  for (const file of gameFiles('*.{js,jsx}', 'queens')) {
    const source = readFileSync(join(games, file), 'utf8');
    expect(source, file).not.toMatch(
      /\b(?:requestAnimationFrame|setInterval)\s*\(/,
    );
  }
  const css = parse(readFileSync(join(games, 'queens/queens.css'), 'utf8'));
  const controls = {};
  const contained = [];
  css.walkDecls('contain', (decl) => {
    if (decl.value === 'layout style') contained.push(...decl.parent.selectors);
  });
  expect(contained).toContain('.queens-board');
  css.walkRules('.queens-page :is(button, a)', (rule) => {
    rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
      controls[prop] = value;
    });
  });
  for (const prop of ['min-width', 'min-height']) {
    expect(controls[prop]).toMatch(/^\d+px$/);
    expect(parseInt(controls[prop], 10)).toBeGreaterThanOrEqual(44);
  }
});

test('汉诺塔入口和共用文件遵守项目版权、轻量依赖与触控约束', () => {
  const header =
    readFileSync(join(games, 'common/api.js'), 'utf8').split('*/', 1)[0] + '*/';
  for (const file of [
    ...gameFiles('*.{js,jsx}', 'hanoi'),
    'registry.js',
    'common/GameIcons.jsx',
    'common/LogicPuzzle.jsx',
    'common/useStepPuzzle.js',
    'common/usePuzzleStorage.js',
    'common/gameStorage.js',
    '../../constants/game.constants.js',
    '../../i18n/locales.test.js',
    'wendao/ci_hygiene.test.js',
  ]) {
    const source = readFileSync(join(games, file), 'utf8');
    expect(source, file).toStartWith(header);
    expect(importsSemi(file), file).toBe(false);
    if (file.startsWith('hanoi/') || file === 'common/usePuzzleStorage.js')
      expect(source, file).not.toMatch(
        /\b(?:requestAnimationFrame|setInterval)\s*\(/,
      );
  }
  const css = parse(readFileSync(join(games, 'hanoi/hanoi.css'), 'utf8'));
  const controls = {};
  css.walkRules('.hanoi-page :is(button, a)', (rule) => {
    rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
      controls[prop] = value;
    });
  });
  for (const prop of ['min-width', 'min-height']) {
    expect(controls[prop]).toMatch(/^\d+px$/);
    expect(parseInt(controls[prop], 10)).toBeGreaterThanOrEqual(44);
  }
});

test('摩天楼数独隔离布局、保留触控尺寸且不启动轮询或动画循环', () => {
  for (const file of gameFiles('*.{js,jsx}', 'skyscrapers')) {
    expect(readFileSync(join(games, file), 'utf8'), file).not.toMatch(
      /\b(?:requestAnimationFrame|setInterval)\s*\(/,
    );
  }
  const style = readFileSync(
    join(games, 'skyscrapers/skyscrapers.css'),
    'utf8',
  );
  const header = readFileSync(
    join(games, 'common/GameIcons.jsx'),
    'utf8',
  ).split('*/', 1)[0];
  expect(style).toStartWith(header + '*/');
  const css = parse(style, { from: undefined });
  const controls = {};
  let containment;
  css.walkRules('.sky-page', (rule) => {
    rule.walkDecls('contain', ({ value }) => {
      containment = value;
    });
  });
  css.walkRules('.sky-page :is(a, button)', (rule) => {
    rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
      controls[prop] = value;
    });
  });
  expect(containment).toBe('layout style');
  for (const prop of ['min-width', 'min-height']) {
    expect(controls[prop]).toMatch(/^\d+px$/);
    expect(parseInt(controls[prop], 10)).toBeGreaterThanOrEqual(44);
  }
});

test('四A消牌的牌桌与恢复提交按钮至少为 44px', () => {
  const css = parse(readFileSync(join(games, 'acesup/acesup.css'), 'utf8'), {
    from: undefined,
  });
  for (const selector of ['.acesup-stage button', '.acesup-recovery button']) {
    const size = {};
    css.walkRules(selector, (rule) => {
      rule.walkDecls(/^min-(width|height)$/, ({ prop, value }) => {
        size[prop] = value;
      });
    });
    for (const property of ['min-width', 'min-height']) {
      expect(size[property], selector).toMatch(/^\d+px$/);
      expect(parseInt(size[property], 10)).toBeGreaterThanOrEqual(44);
    }
  }
});

test('游戏中心一百一十七款小游戏的无 DOM 测试隔离 Semi UI，无限动画遵循系统减弱动效设置', () => {
  const leaks = [];
  const gamesToCheck = [
    'suika',
    'blockblast',
    'ballz',
    'triplematch',
    'solitaire',
    'wordle',
    ...lightweightGames,
  ];
  expect(new Set(gamesToCheck).size).toBe(117);
  for (const game of gamesToCheck) {
    const tests = [...gameFiles('*.test.{js,jsx}', game)];
    const styles = [...gameFiles('*.css', game)];
    expect(tests.length).toBeGreaterThan(0);
    expect(styles.length).toBeGreaterThan(0);
    for (const file of tests) {
      const chain = semiImportChain(file);
      if (chain) leaks.push(chain.join(' → '));
    }
    for (const file of styles) {
      const css = parse(readFileSync(join(games, file), 'utf8'), {
        from: file,
      });
      for (const selector of unguardedAnimations(css)) {
        leaks.push(`${file} → ${selector}`);
      }
    }
  }
  expect(leaks).toEqual([]);
});

test('灵礼匣标题渐变与顾问两种主题的正文、提示和按钮对比度至少为 4.5', () => {
  const luminance = (hex) => {
    const [r, g, b] = hex.match(/[a-f0-9]{2}/gi).map((pair) => {
      const channel = parseInt(pair, 16) / 255;
      return channel <= 0.04045
        ? channel / 12.92
        : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const check = (foreground, background) => {
    const a = luminance(foreground);
    const b = luminance(background);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    expect(ratio, foreground + ' / ' + background).toBeGreaterThanOrEqual(4.5);
  };
  const chest = parse(
    readFileSync(join(games, 'sect/alliance_gift.css'), 'utf8'),
  );
  const header = {};
  chest.walkRules('.sc-alliance-gift > header', (rule) => {
    rule.walkDecls(({ prop, value }) => {
      header[prop] = value;
    });
  });
  for (const stop of header.background.match(/#[a-f0-9]{6}/gi))
    check(header.color, stop);
  const advisor = parse(
    readFileSync(join(games, 'sect/gift_advisor.css'), 'utf8'),
  );
  const themes = [];
  advisor.walkRules((rule) => {
    const colors = {};
    rule.walkDecls(/^--gift-/, ({ prop, value }) => {
      colors[prop.slice(7)] = value;
    });
    if (colors.paper) themes.push(colors);
  });
  expect(themes).toHaveLength(2);
  for (const { paper, wash, ink, red, jade } of themes) {
    for (const text of [ink, red, jade]) check(text, paper);
    for (const text of [ink, red]) check(text, wash);
  }
});

test('R35-GP 镜像顾问保留许可头，只读榜单与共享时钟，无请求、写入或 Semi 依赖', () => {
  const header =
    readFileSync(join(games, 'common/GameIcons.jsx'), 'utf8').split(
      '*/',
      1,
    )[0] + '*/';
  for (const name of [
    'SparAdvisorPanel.jsx',
    'spar_advisor.js',
    'spar_advisor.test.jsx',
    'spar_advisor.css',
  ]) {
    const file = 'wendao/duel/' + name;
    const source = readFileSync(join(games, file), 'utf8');
    expect(source, file).toStartWith(header);
    if (name.endsWith('.css')) {
      expect(unguardedAnimations(parse(source))).toEqual([]);
      continue;
    }
    expect(semiImportChain(file), file).toBeUndefined();
    expect(source, file).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
    if (name.endsWith('.test.jsx')) continue;
    expect(source, file).not.toMatch(
      /\b(?:gameGet|gamePost\w*|fetch|XMLHttpRequest|axios|localStorage|sessionStorage|patchState|syncDuelState|useWendao|Date\.now|setInterval|setTimeout|requestAnimationFrame)\b|common\/api|@douyinfe\/semi-/,
    );
    if (name === 'spar_advisor.js') {
      expect(importsOf(file)).toEqual([]);
    }
  }
});

test('R36-GW 问道游艺录保留许可头，只读快照，无 Semi、网络、轮询或游戏写操作', () => {
  const header =
    readFileSync(join(games, 'common/GameIcons.jsx'), 'utf8').split(
      '*/',
      1,
    )[0] + '*/';
  for (const name of [
    'DailyGamesHubPanel.jsx',
    'daily_games_hub.js',
    'daily_games_hub.test.jsx',
    'daily_games_hub.css',
  ]) {
    const file = 'wendao/' + name;
    const source = readFileSync(join(games, file), 'utf8');
    expect(source, file).toStartWith(header);
    if (name.endsWith('.css')) {
      expect(unguardedAnimations(parse(source))).toEqual([]);
      continue;
    }
    expect(semiImportChain(file), file).toBeUndefined();
    expect(source, file).not.toMatch(/\bmock\s*\.\s*module\s*\(/);
    if (name.endsWith('.test.jsx')) continue;
    expect(source, file).not.toMatch(
      /\b(?:gameGet|gamePost\w*|fetch|XMLHttpRequest|axios|dailyPuzzleApi|localStorage|sessionStorage|patchState|refreshAgenda|sync\w+State|syncTravelHero|setBalance|useWendao|Date\.now|setInterval|setTimeout|requestAnimationFrame)\b|\.balance\b|common\/api|@douyinfe\/semi-|\/api\/game\//,
    );
    if (name === 'daily_games_hub.js') expect(importsOf(file)).toEqual([]);
  }
});

test.each([
  ['tribulation_ward', '.wd-ward'],
  ['tower_seal', '.wd-tseal'],
])('%s 禁用按钮不降低文字对比度，保留可辨的禁用提示', (name, selector) => {
  const sheet = parse(
    readFileSync(join(games, 'wendao/journey', name + '.css'), 'utf8'),
  );
  const style = {};
  sheet.walkRules(selector + ' button:disabled', (rule) =>
    rule.walkDecls(({ prop, value }) => {
      style[prop] = value;
    }),
  );
  expect(style.opacity).toBe('1');
  expect(style['-webkit-text-fill-color']).toBe('currentColor');
  expect(style['border-style']).toBe('dashed');
});

test('R36-GX 四宫道阵的七语扁平键、插值与字形，剑意战报不假定今日', () => {
  const source = readFileSync(
    join(games, 'wendao/journey/FourPalaceCard.jsx'),
    'utf8',
  );
  const keys = new Set(
    Array.from(
      source.matchAll(/\bt\(\s*'(games\.wendao\.fourPalace\.\w+)'/g),
      ([, key]) => key,
    ),
  );
  const read = (lang) =>
    JSON.parse(
      readFileSync(join(games, '../../i18n/locales', lang + '.json'), 'utf8'),
    ).translation;
  const cn = read('zh-CN');
  const markers = (text) => (text.match(/{{\w+}}/g) ?? []).sort();
  for (const lang of ['zh-CN', 'zh-TW', 'ja', 'en', 'fr', 'ru', 'vi']) {
    const tr = lang === 'zh-CN' ? cn : read(lang);
    const all = Object.keys(tr);
    const labels = all.filter((key) =>
      key.startsWith('games.wendao.fourPalace.'),
    );
    expect(new Set(labels), lang).toEqual(keys);
    expect(all.indexOf(labels[0])).toBeGreaterThan(all.indexOf('黄忠'));
    expect(tr['games.wendao.swordStance.won'], lang).not.toMatch(
      /今日|本日|today|aujourd’hui|сегодня|hôm nay/iu,
    );
    for (const key of keys) {
      const text = tr[key];
      expect(markers(text), key).toEqual(markers(cn[key]));
      const value = text.replace(/{{\w+}}/g, '').trim();
      expect(value.length, key).toBeGreaterThan(0);
      expect(value, key).not.toMatch(/[{}]/);
      if (lang === 'ja')
        expect(value, key).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
      if (lang === 'zh-TW')
        expect(value, key).not.toMatch(
          /[宫阵体键盘选数点复错请为验余领计输过]/u,
        );
    }
  }
});

test('R36-GX 四象、九宫、八卦的双主题文字与按钮对比度至少 4.5:1', () => {
  const check = (fg, bg) => {
    const a = relativeLuminance(fg);
    const b = relativeLuminance(bg);
    expect(
      (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
      fg + ' / ' + bg,
    ).toBeGreaterThanOrEqual(4.5);
  };
  for (const [file, paper, colors] of [
    [
      'wendao/journey/tower_seal',
      '--paper',
      ['--ink', '--muted', '--bronze', '--jade'],
    ],
    [
      'sect/array_align',
      '--array-paper',
      ['--array-ink', '--array-muted', '--array-gold'],
    ],
  ]) {
    const css = parse(readFileSync(join(games, file + '.css'), 'utf8'));
    let themes = 0;
    css.walkRules((rule) => {
      const palette = {};
      rule.walkDecls(/^--/, ({ prop, value }) => {
        palette[prop] = value;
      });
      if (!palette[paper]) return;
      themes++;
      for (const color of colors) check(palette[color], palette[paper]);
    });
    expect(themes).toBe(2);
  }
  // 四象在两种主题中共用深色底，分别核对普通键、按压态和提交渐变的两端。
  const sheet = parse(
    readFileSync(join(games, 'wendao/journey/tribulation_ward.css'), 'utf8'),
  );
  const styles = {};
  sheet.walkRules((rule) => {
    const style = (styles[rule.selector] ??= {});
    rule.walkDecls(({ prop, value }) => {
      style[prop] = value;
    });
  });
  const ward = styles['.wd-ward'];
  check(ward.color, styles['.wd-ward button'].background);
  check(
    ward['--ward-gold'],
    styles['.wd-ward-seals button:enabled:active'].background,
  );
  for (const selector of [
    '.wd-ward-seals button',
    '.wd-ward .wd-ward-submit',
  ]) {
    const style = styles[selector];
    const stops = style.background.match(/#[\da-f]{6}/gi);
    expect(stops).toHaveLength(2);
    for (const stop of stops)
      check(
        style.color === 'var(--ward-gold)' ? ward['--ward-gold'] : style.color,
        stop,
      );
  }
});
