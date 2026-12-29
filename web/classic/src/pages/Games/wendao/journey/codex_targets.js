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

// pkg/wendao/achieve.go achieveSpecs. Missing rows are unknown, never pending.
// Keep this separate from the eight museum dimensions (which count Dao titles).
export const CODEX_TARGETS = {
  journey: {
    j_first_win: 1,
    j_qinglan_lamp: 1,
    j_golden_core: 2,
    j_reseal: 1,
    j_steps_10: 10,
    j_steps_50: 50,
    j_guixu_stele: 1,
    void_ascend: 5,
    gx_throne: 1,
    tower_floor_5: 5,
    tower_floor_15: 15,
    road_tier_5: 5,
    leviathan_slayer: 1,
    body_merge: 6,
    star_emperor: 1,
  },
  cave: {
    c_forge_spirit: 1,
    c_forge_immortal: 1,
    c_element_set: 4,
    c_elixir_high: 5,
    c_beast_evolve: 1,
    gear_enhance5: 5,
    meridian_open: 3,
    meridian_master: 12,
    beast_dex_3: 3,
    beast_dex_all: 6,
    beast_awaken: 1,
    beast_awaken_max: 3,
    build_preset: 1,
    gear_enchant: 1,
    cave_themes: 3,
    gear_ascend: 1,
    cave_realm_cap: 50,
  },
  world: {
    w_five_regions: 5,
    w_contract_done: 1,
    w_arms_collector: 2,
    w_weekly_triumph: 1,
    tide_traveler: 1,
    world_explorer: 4,
  },
  sect: {
    s_found_sect: 1,
    s_appoint_officer: 1,
    s_chronicle: 1,
    s_alliance_raid: 1,
    s_outpost_lineage: 1,
    arena_season: 5,
    grand_array: 1,
    expedition_clear: 1,
  },
  abyss: {
    a_rift_floor1: 1,
    a_rift_floor2: 2,
    a_rift_floor3: 3,
    rift_tribulation: 1,
  },
};
