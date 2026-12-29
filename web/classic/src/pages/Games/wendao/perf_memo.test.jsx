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
import { beforeAll, expect, mock, spyOn, test } from 'bun:test';
import en from '../../../i18n/locales/en.json';
import { WendaoClockContext, WendaoContext, useWendaoNow } from './context';
import RankingsAdvisorPanel from './RankingsAdvisorPanel';
import * as rankingsAdvisor from './rankings_advisor';
import DailyGamesHubPanel from './DailyGamesHubPanel';
import * as gamesHub from './daily_games_hub';
import DailyPlannerModal, { DailyPlannerCard } from './DailyPlannerModal';
import DailyPlannerAdvisorPanel from './DailyPlannerAdvisorPanel';
import * as dailyPlannerAdvisor from './daily_planner_advisor';
import AlchemyCodexPanel from './cave/AlchemyCodexPanel';
import AlchemyCodexAdvisorPanel from './cave/AlchemyCodexAdvisorPanel';
import * as alchemyCodexAdvisor from './cave/alchemy_codex_advisor';
import FurnaceAdvisorPanel from './cave/FurnaceAdvisorPanel';
import * as furnaceAdvisor from './cave/furnace_advisor';
import BeastFormationCard from './cave/BeastFormationCard';
import ForgeCodexPanel from './cave/ForgeCodexPanel';
import ForgeCodexAdvisorPanel from './cave/ForgeCodexAdvisorPanel';
import * as forgeCodexAdvisor from './cave/forge_codex_advisor';
import ForgeAdvisorPanel from './cave/ForgeAdvisorPanel';
import * as forgeAdvisor from './cave/forge_advisor';
import { forgeView } from './cave/forge_codex';
import GearSetCodexPanel from './cave/GearSetCodexPanel';
import { gearSetView } from './cave/gear_set_codex';
import GearSetCodexAdvisorPanel from './cave/GearSetCodexAdvisorPanel';
import * as gearSetAdvisor from './cave/gear_set_advisor';
import BeastSynergyGuide from './doufa/BeastSynergyGuide';
import SparBountyCard from './doufa/SparBountyCard';
import TowerIntelPanel from './journey/TowerIntelPanel';
import TowerIntelAdvisorPanel from './journey/TowerIntelAdvisorPanel';
import * as towerIntelAdvisor from './journey/tower_intel_advisor';
import TowerClimbAdvisor from './journey/TowerClimbAdvisor';
import MapAdvisorPanel from './journey/MapAdvisorPanel';
import { mapAdvisorView } from './journey/map_advisor';
import TrialsAdvisorPanel from './journey/TrialsAdvisorPanel';
import { trialsAdvisorView } from './journey/trials_advisor';
import ActivityChestsBar from './journey/ActivityChestsBar';
import ActivityAdvisorPanel from './journey/ActivityAdvisorPanel';
import * as activityAdvisor from './journey/activity_advisor';
import CollectionAdvisorPanel from './journey/CollectionAdvisorPanel';
import * as collectionAdvisor from './journey/collection_advisor';
import StatAdvisorPanel from './journey/StatAdvisorPanel';
import StatSheet from './journey/StatSheet';
import * as statAdvisor from './journey/stat_advisor';
import BuildWorkbench from './journey/BuildWorkbench';
import BuildAdvisorPanel from './journey/BuildAdvisorPanel';
import * as journeyBuildAdvisor from './journey/build_advisor';
import GearAdvisorPanel from './journey/GearAdvisorPanel';
import * as gearAdvisor from './journey/gear_advisor';
import TransmogCodexPanel from './journey/TransmogCodexPanel';
import TransmogCodexAdvisorPanel from './journey/TransmogCodexAdvisorPanel';
import * as transmogCodexAdvisor from './journey/transmog_codex_advisor';
import TransmogAdvisorPanel from './journey/TransmogAdvisorPanel';
import * as transmogAdvisor from './journey/transmog_advisor';
import StepsAdvisorPanel from './journey/StepsAdvisorPanel';
import { stepsAdvisorView } from './journey/steps_advisor';
import TribulationPrepCard from './journey/TribulationPrepCard';
import LeylineGatherCard from './world/LeylineGatherCard';
import SteleCipherCard from './world/SteleCipherCard';
import ArmsAdvisorPanel from './world/ArmsAdvisorPanel';
import { armsAdvisorView } from './world/arms_advisor';
import TalismanCodexPanel from './world/TalismanCodexPanel';
import { talismanView } from './world/talisman_codex';
import AllianceMentorPanel from '../sect/AllianceMentorPanel';
import AllianceMentorAdvisorPanel from '../sect/AllianceMentorAdvisorPanel';
import * as allianceMentorAdvisor from '../sect/alliance_mentor_advisor';
import AllianceVaultGuide from '../sect/AllianceVaultGuide';
import DiscipleAdvisorPanel from '../sect/DiscipleAdvisorPanel';
import SectGardenAdvisorPanel from '../sect/SectGardenAdvisorPanel';
import { sectGardenAdvisorView } from '../sect/sect_garden_advisor';
import GardenBrewCard from '../sect/GardenBrewCard';
import GardenWardCard from '../sect/GardenWardCard';
import SectEconomyPanel from '../sect/SectEconomyPanel';
import SectEconomyAdvisorPanel from '../sect/SectEconomyAdvisorPanel';
import * as economyAdvisor from '../sect/sect_economy_advisor';
import SectStewardBriefPanel from '../sect/SectStewardBriefPanel';
import SectStewardAdvisorPanel from '../sect/SectStewardAdvisorPanel';
import * as stewardAdvisor from '../sect/sect_steward_advisor';
import SectWeeklyExamCard from '../sect/SectWeeklyExamCard';
import SectWeeklyExamAdvisorPanel from '../sect/SectWeeklyExamAdvisorPanel';
import CaveArt from './art/CaveArt';
import DailyDivinationCard from './world/DivinationCard';
import TribulationAdvisorPanel from './journey/TribulationAdvisorPanel';
import * as tribulationAdvisor from './journey/tribulation_advisor';
import TalismanCodexAdvisorPanel from './world/TalismanCodexAdvisorPanel';
import * as talismanAdvisor from './world/talisman_codex_advisor';
import SwordStanceCard from './doufa/SwordStanceCard';
import { swordStancePuzzle } from './doufa/sword_stance';
import YinYangFlipCard from './cave/YinYangFlipCard';
import { yinYangFlipPuzzle } from './cave/yin_yang_flip';
import JadeSortCard from './cave/JadeSortCard';
import { jadeSortPuzzle } from './cave/jade_sort';
import RuneSumCard from './cave/RuneSumCard';
import PeakSightCard from './journey/PeakSightCard';
import { peakSightPuzzle } from './journey/peak_sight';
import { runeSumPuzzle } from './cave/rune_sum';
import runeSumVectors from '../../../../../../pkg/wendao/testdata/rune_sum.json';
import FourPalaceCard from './journey/FourPalaceCard';
import { fourPalacePuzzle } from './journey/four_palace';
import DivinationAdvisorPanel from './world/DivinationAdvisorPanel';
import * as divinationAdvisor from './world/divination_advisor';
import TreasurePavilion from './world/TreasurePavilion';
import TreasurePavilionAdvisorPanel from './world/TreasurePavilionAdvisorPanel';
import * as treasureAdvisor from './world/treasure_pavilion_advisor';
import WorldMapSvg from './world/WorldMapSvg';
import DaoTitlePanel from './DaoTitlePanel';
import DaoCardAdvisorPanel from './DaoCardAdvisorPanel';
import DaoCardModal from './DaoCardModal';
import * as daoCardAdvisor from './dao_card_advisor';
import DaoTitleAdvisorPanel from './DaoTitleAdvisorPanel';
import * as daoTitleAdvisor from './dao_title_advisor';
import BuildGuidePanel from './doufa/BuildGuidePanel';
import BuildGuideAdvisorPanel from './doufa/BuildGuideAdvisorPanel';
import * as buildGuideAdvisor from './doufa/build_guide_advisor';
import RiftHistoryPanel from './doufa/RiftHistoryPanel';
import RiftHistoryAdvisorPanel from './doufa/RiftHistoryAdvisorPanel';
import * as riftHistoryAdvisor from './doufa/rift_history_advisor';
import RiftCodexPanel from './doufa/RiftCodexPanel';
import * as riftCodex from './doufa/rift_codex';
import RiftCodexAdvisorPanel from './doufa/RiftCodexAdvisorPanel';
import * as riftCodexAdvisor from './doufa/rift_codex_advisor';
import BeastLureCard from './cave/BeastLureCard';
import TribulationWardCard from './journey/TribulationWardCard';
import TowerSealCard from './journey/TowerSealCard';
import * as towerSeal from './journey/tower_seal';
import TribulationPanel from './journey/TribulationPanel';
import BeastBondsPanel from './cave/BeastBondsPanel';
import BeastBondsAdvisorPanel from './cave/BeastBondsAdvisorPanel';
import BeastAdvisorPanel from './cave/BeastAdvisorPanel';
import BeastPatrolAdvisorPanel from './cave/BeastPatrolAdvisorPanel';
import * as beastPatrolAdvisor from './cave/beast_patrol_advisor';
import { caveAdvisorView } from './cave/cave_advisor';
import CaveAdvisorPanel from './cave/CaveAdvisorPanel';
import { beastAdvisorView } from './cave/beast_advisor';
import MeridianFlowCard from './cave/MeridianFlowCard';
import MeridianAdvisorPanel from './cave/MeridianAdvisorPanel';
import * as meridianAdvisor from './cave/meridian_advisor';
import meridianRules from './cave/meridian_rules.fixture.json';
import MeridianCodexPanel from './cave/MeridianCodexPanel';
import MeridianCodexAdvisorPanel from './cave/MeridianCodexAdvisorPanel';
import * as meridianCodexAdvisor from './cave/meridian_codex_advisor';
import { meridianView } from './cave/meridian_codex';
import MeridianResonancePanel from './cave/MeridianResonancePanel';
import MeridianResonanceAdvisorPanel from './cave/MeridianResonanceAdvisorPanel';
import * as resonanceAdvisor from './cave/meridian_resonance_advisor';
import GearRatingCard from './journey/GearRatingCard';
import GearRatingAdvisorPanel from './journey/GearRatingAdvisorPanel';
import ForgeTemperCard from './cave/ForgeTemperCard';
import PillRefineCard from './cave/PillRefineCard';
import StarObservatoryCard from './world/StarObservatoryCard';
import TalismanSealCard from './world/TalismanSealCard';
import SpiritTree from './cave/SpiritTree';
import SpiritTreeAdvisorPanel from './cave/SpiritTreeAdvisorPanel';
import * as spiritTreeAdvisor from './cave/spirit_tree_advisor';
import SpiritGraftCard from './cave/SpiritGraftCard';
import HeartLampCard from './world/HeartLampCard';
import VeinBreathCard from './world/VeinBreathCard';
import RealmCompassCard from './journey/RealmCompassCard';
import ArenaDrillCard from '../sect/ArenaDrillCard';
import SectArenaAdvisorPanel from '../sect/SectArenaAdvisorPanel';
import { sectArenaAdvisorView } from '../sect/sect_arena_advisor';
import RelicDigCard from './journey/RelicDigCard';
import GardenAlmanacPanel from '../sect/GardenAlmanacPanel';
import GardenAlmanacAdvisorPanel from '../sect/GardenAlmanacAdvisorPanel';
import * as gardenAlmanacAdvisor from '../sect/garden_almanac_advisor';
import AlmanacAdvisorPanel from '../sect/AlmanacAdvisorPanel';
import * as almanacAdvisor from '../sect/almanac_advisor';
import SectAlchemyAdvisorPanel from '../sect/SectAlchemyAdvisorPanel';
import { sectAlchemyAdvisorView } from '../sect/sect_alchemy_advisor';
import OfficersAdvisorPanel from '../sect/OfficersAdvisorPanel';
import { officersAdvisorView } from '../sect/officers_advisor';
import TournamentAdvisorPanel from '../sect/TournamentAdvisorPanel';
import { tournamentAdvisorView } from '../sect/tournament_advisor';
import MissionAdvisorPanel from '../sect/MissionAdvisorPanel';
import { missionAdvisorView } from '../sect/mission_advisor';
import SectArrayAdvisorPanel from '../sect/SectArrayAdvisorPanel';
import SectArrayPanel from '../sect/SectArrayPanel';
import * as arrayAdvisor from '../sect/array_advisor';
import MentorTeachingPanel from '../sect/MentorTeachingPanel';
import MentorAdvisorPanel from '../sect/MentorAdvisorPanel';
import * as mentorAdvisor from '../sect/mentor_advisor';
import ArrayAlignCard from '../sect/ArrayAlignCard';
import BellChimeCard from '../sect/BellChimeCard';
import * as bellChime from '../sect/bell_chime';
import RuneNonogramCard from '../sect/RuneNonogramCard';
import { runeNonogramPuzzle } from '../sect/rune_nonogram';
import LotusBalanceCard from '../sect/LotusBalanceCard';
import { lotusBalancePuzzle } from '../sect/lotus_balance';
import { UserContext } from '../../../context/User';
import * as arrayAlign from '../sect/array_align';
import ExpeditionAdvisorPanel from '../sect/ExpeditionAdvisorPanel';
import * as expeditionAdvisor from '../sect/expedition_advisor';
import SectManualAdvisorPanel from '../sect/SectManualAdvisorPanel';
import TomeAdvisorPanel from '../sect/TomeAdvisorPanel';
import TomeStudyPanel from '../sect/TomeStudyPanel';
import * as tomeAdvisor from '../sect/tome_advisor';
import ChronicleAdvisorPanel from '../sect/ChronicleAdvisorPanel';
import * as chronicleAdvisor from '../sect/chronicle_advisor';
import SectBuildAdvisorPanel from '../sect/SectBuildAdvisorPanel';
import * as buildAdvisor from '../sect/sect_build_advisor';
import SectShopAdvisorPanel from '../sect/SectShopAdvisorPanel';
import * as shopAdvisor from '../sect/sect_shop_advisor';
import * as manualAdvisor from '../sect/sect_manual_advisor';
import SectPathAdvisorPanel from '../sect/SectPathAdvisorPanel';
import * as pathAdvisor from '../sect/sect_path_advisor';
import SectDailyAdvisorPanel from '../sect/SectDailyAdvisorPanel';
import * as dailyAdvisor from '../sect/sect_daily_advisor';
import AllianceAdvisorPanel from '../sect/AllianceAdvisorPanel';
import { allianceAdvisorView } from '../sect/alliance_advisor';
import AllianceBossPanel from '../sect/AllianceBossPanel';
import AllianceBossAdvisorPanel from '../sect/AllianceBossAdvisorPanel';
import * as bossAdvisor from '../sect/alliance_boss_advisor';
import AllianceAstrolabePanel from '../sect/AllianceAstrolabePanel';
import AstrolabeAdvisorPanel from '../sect/AstrolabeAdvisorPanel';
import * as astrolabeAdvisor from '../sect/astrolabe_advisor';
import BanquetAdvisorPanel from '../sect/BanquetAdvisorPanel';
import * as banquetAdvisor from '../sect/banquet_advisor';
import BountyAdvisorPanel from '../sect/BountyAdvisorPanel';
import * as bountyAdvisor from '../sect/bounty_advisor';
import AllianceGiftPanel from '../sect/AllianceGiftPanel';
import GiftAdvisorPanel from '../sect/GiftAdvisorPanel';
import * as giftAdvisor from '../sect/gift_advisor';
import AllianceWishPanel from '../sect/AllianceWishPanel';
import * as wishAdvisor from '../sect/wish_advisor';
import OutpostAdvisorPanel from '../sect/OutpostAdvisorPanel';
import { outpostAdvisorView } from '../sect/outpost_advisor';
import MarketAppraiseCard from '../sect/MarketAppraiseCard';
import SectMarketAdvisorPanel from '../sect/SectMarketAdvisorPanel';
import HaggleBoothPanel from '../sect/HaggleBoothPanel';
import HaggleAdvisorPanel from '../sect/HaggleAdvisorPanel';
import * as haggleAdvisor from '../sect/haggle_advisor';
import MeditationAdvisorPanel from './world/MeditationAdvisorPanel';
import * as meditationAdvisor from './world/meditation_advisor';
import { marketAdvisorView } from '../sect/sect_market_advisor';
import TravelAtlasPanel from './world/TravelAtlasPanel';
import TravelAdvisorPanel from './world/TravelAdvisorPanel';
import * as travelAdvisor from './world/travel_advisor';
import MasteryAdvisorPanel from './doufa/MasteryAdvisorPanel';
import MasteryTrialsPanel from './doufa/MasteryTrialsPanel';
import * as masteryAdvisor from './doufa/mastery_advisor';
import TravelAtlasAdvisorPanel from './world/TravelAtlasAdvisorPanel';
import * as atlasAdvisor from './world/atlas_advisor';
import ArtifactComparePanel from './journey/ArtifactComparePanel';
import ArtifactCompareAdvisorPanel from './journey/ArtifactCompareAdvisorPanel';
import * as artifactAdvisor from './journey/artifact_compare_advisor';
import RoadAdvisorPanel from './RoadAdvisorPanel';
import * as roadAdvisor from './road_advisor';
import DamageBreakdown from './doufa/DamageBreakdown';
import DamageBreakdownAdvisorPanel from './doufa/DamageBreakdownAdvisorPanel';
import * as damageAdvisor from './doufa/damage_breakdown_advisor';
import NewbieTrack from './NewbieTrack';
import NewbieTrackAdvisorPanel from './NewbieTrackAdvisorPanel';
import * as newbieTrackAdvisor from './newbie_track_advisor';
import { ReturnReport } from './AgendaReport';
import AgendaReportAdvisorPanel from './AgendaReportAdvisorPanel';
import * as agendaReportAdvisor from './agenda_report_advisor';
import WeeklyDigestModal from './WeeklyDigestModal';
import WeeklyDigestAdvisorPanel from './WeeklyDigestAdvisorPanel';
import * as weeklyDigestAdvisor from './weekly_digest_advisor';
import JourneyMemoirAdvisorPanel from './JourneyMemoirAdvisorPanel';
import * as memoirAdvisor from './journey_memoir_advisor';
import AbyssAdvisorPanel from './doufa/AbyssAdvisorPanel';
import * as abyssAdvisor from './doufa/abyss_advisor';
import BeastSynergyAdvisorPanel from './doufa/BeastSynergyAdvisorPanel';
import DefeatReview from './journey/DefeatReview';
import DefeatReviewAdvisorPanel from './journey/DefeatReviewAdvisorPanel';
import * as defeatReviewAdvisor from './journey/defeat_review_advisor';
import SectThemePanel from '../sect/SectThemePanel';
import SectThemeAdvisorPanel from '../sect/SectThemeAdvisorPanel';
import * as sectThemeAdvisor from '../sect/sect_theme_advisor';
import AllianceVaultAdvisorPanel from '../sect/AllianceVaultAdvisorPanel';
import * as vaultAdvisor from '../sect/alliance_vault_advisor';
import { LineageOverview } from '../sect/LineageDetails';
import LineageAdvisorPanel from '../sect/LineageAdvisorPanel';
import * as lineageAdvisor from '../sect/lineage_advisor';
import SectDailyGapAdvisorPanel from '../sect/SectDailyGapAdvisorPanel';
import * as gapAdvisor from '../sect/sect_daily_gap_advisor';
import { ContractList } from './duel/Contracts';
import SparAdvisorPanel from './duel/SparAdvisorPanel';
import * as sparAdvisor from './duel/spar_advisor';
import ContractsAdvisorPanel from './duel/ContractsAdvisorPanel';
import CodexHubModal from './CodexHubModal';
import PillBalanceCard from './cave/PillBalanceCard';
import { pillBalancePuzzle } from './cave/pill_balance';
import QiSlideCard from './world/QiSlideCard';
import { qiSlidePuzzle } from './world/qi_slide';
import LanternHallCard from './world/LanternHallCard';
import { lanternHallPuzzle } from './world/lantern_hall';
import CodexHubAdvisorPanel from './CodexHubAdvisorPanel';
import * as codexHub from './codex_hub_advisor';
import * as contractsAdvisor from './duel/contracts_advisor';
import CodexOverviewAdvisorPanel from './CodexOverviewAdvisorPanel';
import * as codexOverview from './codex_overview_advisor';

const i18n = i18next.createInstance();

beforeAll(async () => {
  await i18n.init({ lng: 'en', resources: { en } });
});

function testClock(start = 1700000000) {
  let now = start;
  const listeners = new Set();
  return {
    listeners,
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    tick(seconds = 1) {
      act(() => {
        now += seconds;
        for (const listener of listeners) listener();
      });
    },
  };
}

const rating = {
  score: 86,
  grade: 'A',
  equipped_slots: 4,
  best_set_pieces: 4,
  affix_coverage: 92,
  recommendation: 'upgrade_lowest_slot',
  builds: [],
};

const hero = {
  cave: { forge: 1 },
  meridians: {},
  beasts: [],
  beast_dex: {},
  dao_titles: [{ id: 'dao_initiate', progress: 1, target: 1, unlocked: true }],
};

const atlas = {
  found: 1,
  total: 6,
  claimable: 0,
  regions: [
    {
      id: 'qinglan',
      region: 0,
      found: 1,
      curios: [
        {
          id: 'lamp',
          found: true,
          name_key: 'wendao.atlas.unknown',
          source_key: 'wendao.atlas.unknown',
          story_key: 'wendao.atlas.unknown',
        },
      ],
      exp: 1,
      stone: 1,
      claimed: true,
      claimable: false,
    },
  ],
};

const almanac = {
  term: { key: 'spring_rain' },
  entries: [],
};
const divination = { day: '2026-12-25', lot: 0, can_draw: true };
const shop = {
  day: divination.day,
  version: 3,
  refreshes: 0,
  refresh_limit: 3,
  refresh_stone: 80,
  offers: [
    {
      item: 'herb',
      count: 1,
      base_stone: 100,
      price_stone: 50,
      discount_pct: 50,
    },
  ],
};
const noOp = () => {};
const pillRefineMemoView = {
  day: '2023-11-14',
  probes: [],
  done: false,
  solves: 0,
};
const temper = {
  day: '2023-11-14',
  steps: [],
  temperature: 50,
  impurity: 30,
  purity: 40,
  hint: 'cold',
  solves: 0,
  done: false,
  milestones: [1, 3, 10, 25].map((at) => ({ at, lit: false })),
};
const compass = {
  day: '2023-11-14',
  attempts: [{ row: 0, col: 0, dir: 'SE', dist: 3, vein_hit: false }],
  solves: 0,
  done: false,
  solved: false,
  milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
};
const observatory = {
  day: compass.day,
  row_counts: [1, 1, 1],
  col_counts: [0, 1, 2],
  attempts: [],
  hits: 0,
  done: false,
  solves: 0,
  milestones: [1, 3, 7, 15].map((at) => ({ at, lit: false })),
};
const appraisal = {
  day: compass.day,
  count: 1,
  done: false,
  probes: [{ slot: 1, method: 'tap', clue: 'clear' }],
  milestones: [1, 3, 7, 21].map((at) => ({ at, lit: at === 1 })),
};
const emptyInfo = {};
const emptyHistory = [];
const advisorHero = {
  cave: { den: 4 },
  beasts: [{ id: 1, kind: 'baihu', level: 1, stage: 0, aptitude: 3 }],
};

const { day, milestones } = compass;
const tower = {
  unlocked: true,
  week: '2023-W46',
  floor: 4,
  intel: { floor: 5, tags: ['boss', 'charge'], tip: 'burst' },
};
const stele = { ...compass, attempts: [] };
const leyline = {
  day,
  claimed: false,
  nodes: [0, 1, 2, 3, 4].map((element) => ({ element, abundance: 1 })),
  count: 0,
  perfect: 0,
  milestones,
};
const formation = {
  day,
  enemies: [0, 2, 4],
  claimed: false,
  count: 0,
  perfect: 0,
  milestones,
};
const spar = {
  day,
  style: 'sword',
  omens: ['ember', 'jade', 'star'],
  claimed: false,
  wins: 0,
};
const prep = { realm: 1, strike: 1, grade: 'A', readiness: 90, tips: [] };
const mentor = { day, postable: true, posts: [] };
const garden = {
  founded: true,
  garden_brew: {
    day,
    ingredients: [0, 2, 4],
    attempts: [],
    done: false,
    count: 0,
    milestones: [3, 10, 25],
  },
  garden_ward: {
    day,
    beds: [2, 0, 1],
    count: 0,
    milestones: [3, 10, 25],
    base_gain: { herb: 20, stone: 10 },
    matched_gain: { herb: 28, stone: 14 },
  },
};
const exam = {
  week: '2023-W46',
  reset_at: Date.parse('2023-11-20T00:00:00Z') / 1000,
  score: 0,
  sources: ['garden', 'study', 'patrol', 'alchemy', 'affairs'].map((key) => ({
    key,
    each: 5,
    points: 0,
    max_points: 20,
  })),
  tiers: [30, 60, 100].map((threshold, tier) => ({
    tier,
    threshold,
    claimed: false,
    claimable: false,
    reward: { stone: 120 },
  })),
  perfect_weeks: 0,
  milestones: [3, 8, 16],
};

function StaticPanelsWithClock() {
  const now = useWendaoNow();
  return (
    <>
      <time>{now}</time>
      <main>
        <AlchemyCodexPanel hero={hero} rules={emptyInfo} onSelect={noOp} />
        <BeastFormationCard view={formation} act={noOp} />
        <LeylineGatherCard view={leyline} act={noOp} onRefresh={noOp} />
        <SteleCipherCard view={stele} act={noOp} onRefresh={noOp} />
        <SparBountyCard view={spar} act={noOp} onRefresh={noOp} />
        <TowerIntelPanel tower={tower} act={noOp} />
        <TribulationPrepCard prep={prep} onPrepare={noOp} />
        <GardenBrewCard sect={garden} now={now} act={noOp} />
        <GardenWardCard sect={garden} now={now} act={noOp} />
        <SectWeeklyExamCard exam={exam} act={noOp} />
        <AllianceMentorPanel
          mentor={mentor}
          allianceId={1}
          utcDay={new Date(now * 1000).toISOString().slice(0, 10)}
          onAction={noOp}
          onRefresh={noOp}
        />
        <DailyPlannerCard />
        <DailyPlannerModal open onClose={noOp} />
        <GearRatingCard rating={rating} />
        <ForgeTemperCard view={temper} act={noOp} />
        <StarObservatoryCard view={observatory} act={noOp} onRefresh={noOp} />
        <RealmCompassCard view={compass} act={noOp} onRefresh={noOp} />
        <CaveArt levels={hero.cave} />
        <MeridianResonancePanel hero={hero} />
        <BeastBondsPanel hero={hero} info={emptyInfo} />
        <BeastAdvisorPanel
          {...beastAdvisorView({
            info: emptyInfo,
            hero: advisorHero,
            res: { herb: 100 },
          })}
        />
        <WorldMapSvg selected={0} onSelect={noOp} onOpenActivity={noOp} />
        <DailyDivinationCard
          divination={divination}
          stone={100}
          onAction={noOp}
        />
        <TreasurePavilion shop={shop} stone={100} onAction={noOp} />
        <TravelAtlasPanel
          atlas={atlas}
          region={0}
          busy={false}
          onAction={noOp}
        />
        <GardenAlmanacPanel almanac={almanac} busy={false} act={noOp} />
        <MarketAppraiseCard view={appraisal} busy={false} onAction={noOp} />
        <DaoTitlePanel
          titles={hero.dao_titles}
          activeTitle=''
          busy={false}
          onEquip={noOp}
        />
        <RiftHistoryPanel history={emptyHistory} />
        <BuildGuidePanel hero={hero} onGoCave={noOp} onGoPractice={noOp} />
      </main>
    </>
  );
}

test('共享时钟逐秒刷新父级，静态面板、日课与小游戏在有效期内均不重绘', () => {
  // 只替换时钟的数据源，走真实订阅，不修改全局定时器或共享模块。
  const clock = testClock();
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <StaticPanelsWithClock />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    // 每个面板必须渲染真实根节点。重新执行 JSX 会生成新的 props，即使文案相同。
    const panels = tree.root.findByType('main');
    const outputs = () =>
      panels.children.map(
        (panel) => panel.find((node) => typeof node.type === 'string').props,
      );
    const beastToggle = panels.findByProps({
      'data-testid': 'beast-advisor-toggle',
    });
    act(() => beastToggle.props.onClick());
    const advisorBody = panels.findByProps({
      'data-testid': 'beast-advisor-beast-1',
    });
    const initialBody = advisorBody.props;
    const temperControls = panels.findByProps({
      className: 'wd-temper-controls',
    });
    const initialControls = temperControls.props;
    expect(temperControls.findAllByType('button')).toHaveLength(4);
    const toggle = panels.findByProps({ className: 'wd-observatory-toggle' });
    expect(toggle.props['aria-expanded']).toBe(false);
    act(() =>
      panels.findByProps({ className: 'sc-appraise-toggle' }).props.onClick(),
    );
    const table = panels.findByProps({ className: 'sc-appraise-table' }).props;
    expect(panels.findAllByProps({ 'data-cell': 0 })).toHaveLength(1);
    const closed = toggle.props;
    clock.tick();
    expect(toggle.props).toBe(closed);
    act(() => toggle.props.onClick());
    const chart = panels.findByProps({ className: 'wd-observatory-chart' });
    const spots = () => chart.findAllByType('button').map((b) => b.props);
    const initialSpots = spots();
    expect(initialSpots).toHaveLength(9);
    const initial = outputs();
    expect(initial).toHaveLength(30);
    const time = tree.root.findByType('time');
    expect(time.children).toEqual([String(clock.getSnapshot())]);
    for (let second = 1; second <= 10; second += 1) {
      clock.tick();
      expect(time.children).toEqual([String(clock.getSnapshot())]);
      const current = outputs();
      expect(panels.findByProps({ className: 'sc-appraise-table' }).props).toBe(
        table,
      );
      initial.forEach((props, i) => expect(current[i]).toBe(props));
      expect(temperControls.props).toBe(initialControls);
      const currentSpots = spots();
      initialSpots.forEach((props, i) => expect(currentSpots[i]).toBe(props));
      expect(advisorBody.props).toBe(initialBody);
    }
    // 时钟隔离不能阻止换日失效。药园隐藏旧盘，世界面板提示刷新。
    clock.tick(86400);
    for (const className of ['sc-brew', 'sc-ward', 'df-spar']) {
      expect(panels.findAllByProps({ className })).toHaveLength(0);
    }
    for (const className of ['wd-stele-refresh', 'wd-leyline-refresh']) {
      expect(panels.findByProps({ className }).props.disabled).toBe(false);
    }
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('九宫遗府选中石室后不订阅时钟，父级每秒刷新不重绘棋盘', () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const view = { day: compass.day, probes: [], traps_hit: 0, done: false };
  function Host() {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <RelicDigCard view={view} act={noOp} onRefresh={noOp} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Host />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(listeners.size).toBe(1);
    const board = tree.root.findByProps({ className: 'wd-relic-grid' });
    const tiles = () => board.findAllByType('button').map((node) => node.props);
    act(() => tiles()[0].onClick());
    const initial = tiles();
    const section = tree.root.findByType('section').props;
    expect(initial).toHaveLength(9);
    expect(initial[0]['aria-pressed']).toBe(true);
    act(() => {
      now += 1;
      for (const listener of listeners) listener();
    });
    expect(tree.root.findByType('time').children).toEqual([String(now)]);
    expect(tree.root.findByType('section').props).toBe(section);
    tiles().forEach((props, i) => expect(props).toBe(initial[i]));
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('九转丹诀不订阅共享时钟，心跳一秒不触发重绘', () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let tree;
  let renders = 0;
  const Card = (props) => {
    renders += 1;
    return <PillRefineCard {...props} />;
  };
  try {
    act(() => {
      tree = create(
        <WendaoClockContext.Provider value={clock}>
          <Card view={pillRefineMemoView} act={noOp} />
        </WendaoClockContext.Provider>,
      );
    });
    const initial = renders;
    act(() => {
      now += 1;
      for (const listener of listeners) listener();
    });
    expect(renders).toBe(initial);
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('刷新报价、忙碌状态或操作回调后，珍宝阁只提交最新报价给最新回调', () => {
  const actions = [];
  const page = (quote, busy, onAction) => (
    <I18nextProvider i18n={i18n}>
      <TreasurePavilion
        shop={quote}
        stone={100}
        busy={busy}
        onAction={onAction}
      />
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(shop, false, noOp));
    });
    const buy = tree.root.findByType('article').findByType('button');
    const refresh = tree.root
      .findByProps({ className: 'wd-treasure-tools' })
      .findByType('button');
    expect(refresh.props.disabled).toBe(false);
    expect(buy.props.disabled).toBe(false);
    act(() => tree.update(page(shop, true, noOp)));
    expect(buy.props.disabled).toBe(true);
    act(() => tree.update(page(shop, false, noOp)));
    expect(buy.props.disabled).toBe(false);
    const next = {
      ...shop,
      day: '2026-12-26',
      version: 4,
      refresh_stone: 120,
    };
    act(() => tree.update(page(next, false, noOp)));
    expect(refresh.props.disabled).toBe(true);
    act(() => tree.update(page(next, false, (action) => actions.push(action))));
    act(() => {
      buy.props.onClick();
    });
    expect(actions).toEqual([
      {
        action: 'treasure_buy',
        index: 0,
        expected_day: next.day,
        expected_version: next.version,
      },
    ]);
  } finally {
    act(() => tree?.unmount());
  }
});

test('经脉顾问折叠时不读取报价，展开后逐秒刷新只更新父级时钟', () => {
  let reads = 0;
  const spec = {
    id: 'ren',
    min_realm: 0,
    get costs() {
      reads++;
      return [
        { stone: 120, essence: 15 },
        { stone: 260, essence: 35 },
        { stone: 480, essence: 65 },
      ];
    },
    level_mods: [{ vigor: 12 }, { vigor: 24 }, { vigor: 36 }],
  };
  const info = { meridian: { max_level: 3, specs: [spec] } };
  const clock = testClock();
  function Parent({ stone }) {
    const time = useWendaoNow();
    const view = meridianView({
      info,
      hero: { ...hero, realm: 0, essence: 15, now: time },
      res: { stone, herb: time },
    });
    return (
      <>
        <time>{time}</time>
        <MeridianCodexPanel {...view} />
      </>
    );
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(120));
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'meridian-codex-panel' });
    const toggle = () =>
      act(() => panel().findByType('button').props.onClick());
    for (const expanded of [false, true]) {
      if (expanded) toggle();
      expect(panel().findByType('button').props['aria-expanded']).toBe(
        expanded,
      );
      if (expanded) expect(reads).toBeGreaterThan(0);
      else expect(reads).toBe(0);
      const props = panel().props;
      const before = reads;
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(panel().props).toBe(props);
      expect(reads).toBe(before);
      expect(clock.listeners.size).toBe(1);
    }
    expect(JSON.stringify(tree.toJSON())).toContain('Ready now');
    act(() => tree.update(page(119)));
    expect(JSON.stringify(tree.toJSON())).toContain('Missing 1');
    toggle();
    const before = reads;
    act(() => tree.update(page(0)));
    expect(reads).toBe(before);
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('周天顾问展开后每秒心跳不重绘，周天进度或阻塞变更仍即时更新', () => {
  const clock = testClock();
  let reads = 0;
  const trials = [
    {
      kind: 'combat',
      sign: 'iron',
      hp: 140,
      dmg: 76,
      get reward() {
        reads++;
        return { stone: 60 };
      },
    },
  ];
  const signs = [{ key: 'iron', hp: 140, dmg: 80 }];
  const companions = [];
  const initial = [false, false, false];
  function Parent({ cleared, travel }) {
    const now = useWendaoNow();
    const view = trialsAdvisorView({
      info: { weekly: { signs, chest: 'marrow' }, companion_max: 2 },
      hero: { now, weekly: { trials, cleared }, companions, travel },
    });
    return (
      <>
        <time>{now}</time>
        <TrialsAdvisorPanel {...view} />
      </>
    );
  }
  const page = (cleared, travel) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent cleared={cleared} travel={travel} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    const byId = (part) =>
      tree.root.findByProps({ 'data-testid': 'trials-advisor-' + part });
    clock.tick();
    expect(reads).toBe(0);
    act(() => byId('toggle').props.onClick());
    const panel = byId('panel').props;
    const row = byId('stage-1').props;
    const expandedReads = reads;
    expect(expandedReads).toBeGreaterThan(0);
    clock.tick();
    clock.tick();
    expect(reads).toBe(expandedReads);
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    expect(clock.listeners.size).toBe(1);
    expect(byId('panel').props).toBe(panel);
    expect(byId('stage-1').props).toBe(row);
    act(() => tree.update(page(initial, { region: 0 })));
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.trialsAdvisor.travel'),
    );
    act(() => tree.update(page([true, false, false])));
    expect(byId('report').findAllByType('li')).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('下院顾问只在展开和快照变更时计算，逐秒心跳不渲染也不订阅', () => {
  let reads = 0;
  const regions = [
    {
      region: 1,
      built: true,
    },
  ];
  const clock = testClock(4600);
  const disciples = [
    {
      id: 1,
      realm: 1,
      injured: 0,
      mission: 0,
      get outpost() {
        reads++;
        return 0;
      },
    },
  ];
  function Parent({ busy }) {
    const time = useWendaoNow();
    const view = outpostAdvisorView({
      sect: { founded: true, now: 1000, disciples },
      outposts: { regions, busy },
    });
    return (
      <>
        <time>{time}</time>
        <OutpostAdvisorPanel {...view} />
      </>
    );
  }
  const page = (busy) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent busy={busy} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page([]));
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'outpost-advisor-panel' });
    const toggle = () =>
      act(() => panel().findByType('button').props.onClick());
    for (const expanded of [false, true]) {
      if (expanded) toggle();
      expect(panel().findByType('button').props['aria-expanded']).toBe(
        expanded,
      );
      if (expanded) expect(reads).toBeGreaterThan(0);
      else expect(reads).toBe(0);
      const props = panel().props;
      const before = reads;
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(panel().props).toBe(props);
      expect(reads).toBe(before);
      expect(clock.listeners.size).toBe(1);
    }
    expect(panel().findAllByType('li')).toHaveLength(1);
    act(() => tree.update(page([1])));
    expect(panel().findAllByType('li')).toHaveLength(0);
    toggle();
    const before = reads;
    act(() => tree.update(page([])));
    expect(reads).toBe(before);
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

// 通过快照中的真实字段观察派生工作，同时验证展开后确实使用了这些数据。
test.each([
  [
    'R34-GM 法器评分与词条优先级顾问',
    GearRatingAdvisorPanel,
    (watch) => ({ rating: watch(rating, 'affix_coverage') }),
  ],
  [
    '法器套装',
    GearSetCodexPanel,
    (watch) => gearSetView({ hero, rules: watch({ sets: [] }, 'sets') }),
  ],
  [
    '法宝图鉴',
    TalismanCodexPanel,
    (watch) => {
      const step = watch(
        { level: 1, chance: 100, cost: { stone: 30 } },
        'cost',
      );
      return talismanView({ hero, rules: { refine: { steps: [step] } } });
    },
  ],
  [
    '炼器图鉴',
    ForgeCodexPanel,
    (watch) => forgeView({ hero, rules: watch({ max_bag: 40 }, 'max_bag') }),
  ],
  [
    '灵兽协战',
    BeastSynergyGuide,
    (watch) => ({
      hero: watch(hero, 'beasts'),
    }),
  ],
  [
    'R34-GH 万灵羁绊补齐顾问',
    BeastBondsAdvisorPanel,
    (watch) => ({
      hero: watch({ beast_dex: { lu: 2 }, beasts: [] }, 'beast_dex'),
    }),
  ],
  [
    'R33-FQ 灵兽羁绊搭配与增益顾问',
    BeastSynergyAdvisorPanel,
    (watch) => ({
      hero: watch({ beasts: [{ id: 1, kind: 'lu' }] }, 'beasts'),
    }),
  ],
  [
    '星渊登塔',
    TowerClimbAdvisor,
    (watch) => ({
      tower: watch({ ...tower, next_floor: { floor: 5 } }, 'next_floor'),
      info: emptyInfo,
      team: emptyHistory,
    }),
  ],
  [
    'R34-GO 宗门周考冲分与缺项顾问',
    SectWeeklyExamAdvisorPanel,
    (watch) => ({ exam: watch(exam, 'sources'), weekKey: exam.week }),
  ],
  [
    '宗门晨报',
    SectStewardBriefPanel,
    (watch) => ({
      sect: watch(
        { founded: true, now: 1700000000, disciples: [] },
        'disciples',
      ),
      onOpenTab: noOp,
    }),
  ],
  [
    '弟子顾问',
    DiscipleAdvisorPanel,
    (watch) => ({
      disciples: [watch({ id: 1, realm: 1 }, 'id')],
    }),
  ],
  [
    '大比选人',
    TournamentAdvisorPanel,
    (watch) => {
      const fighter = { id: 1, element: 0, power: 10, hp: 80, max_hp: 80 };
      return tournamentAdvisorView({
        tour: {
          phase: 'pick',
          fighters: [watch(fighter, 'power')],
          opponent: { ...fighter, id: 0, element: 1 },
        },
      });
    },
  ],
  [
    '藏宝库',
    AllianceVaultGuide,
    (watch) => ({
      allianceLevel: 1,
      vault: [watch({ id: 'vault_essence' }, 'id')],
    }),
  ],
  [
    '宗门经济',
    SectEconomyPanel,
    (watch) => ({
      sect: watch(
        {
          founded: true,
          rates: { stone: 120, herb: 60, ore: 0 },
          disciples: [],
          buildings: [],
        },
        'disciples',
      ),
    }),
  ],
])('%s折叠时跳过明细，展开后不随父级秒刷', (_, Panel, makeProps) => {
  const clock = testClock();
  let reads = 0;
  const watch = (snapshot, field) => ({
    ...snapshot,
    get [field]() {
      reads++;
      return snapshot[field];
    },
  });
  function Parent({ input }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <main>
          <Panel {...input} />
        </main>
      </>
    );
  }
  const page = () => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent input={makeProps(watch)} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    const panel =
      Panel === AllianceVaultGuide
        ? tree.root.findByProps({ 'data-testid': 'alliance-vault-guide' })
        : tree.root
            .findByType('main')
            .find((node) => node.type === 'details' || node.type === 'section');
    const toggle = (open) =>
      act(() => {
        if (panel.type === 'details')
          panel.props.onToggle({ currentTarget: { open } });
        else panel.findByProps({ 'aria-expanded': !open }).props.onClick();
      });
    for (const expanded of [false, true]) {
      if (expanded) {
        toggle(true);
        expect(reads).toBeGreaterThan(0);
      } else {
        expect(reads).toBe(0);
      }
      const before = reads;
      const props = panel.props;
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(panel.props).toBe(props);
      expect(reads).toBe(before);
    }
    toggle(false);
    const before = reads;
    act(() => tree.update(page()));
    expect(reads).toBe(before);
    expect(clock.listeners.size).toBe(1);
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('论剑大厅每秒更新，演武破招阵收起和展开均零重绘', async () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  let reads = 0;
  const load = async () => {
    reads++;
    return { day: '2023-11-14', probes: [], done: false };
  };
  function Lobby() {
    const current = useWendaoNow();
    return (
      <>
        <time>{current}</time>
        <ArenaDrillCard
          key={Math.floor(current / 86400)}
          busy={false}
          load={load}
          submit={noOp}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Lobby />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    for (const open of [false, true]) {
      const toggle = tree.root.findByProps({ className: 'sc-drill-toggle' });
      if (open) await act(async () => toggle.props.onClick());
      expect(toggle.props['aria-expanded']).toBe(open);
      const panel = tree.root.findByType('section');
      const initial = panel.props;
      const buttons = panel.findAllByType('button').map((node) => node.props);
      expect(buttons.length).toBe(open ? 14 : 1);
      expect(listeners.size).toBe(1);
      act(() => {
        now += 1;
        for (const notify of listeners) notify();
      });
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
      expect(panel.props).toBe(initial);
      panel.findAllByType('button').forEach((node, i) => {
        expect(node.props).toBe(buttons[i]);
      });
      expect(reads).toBe(Number(open));
    }
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('灵符连印折叠和试演时均不随一秒心跳重绘', async () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const load = async () => ({
    data: {
      day: compass.day,
      initial_mask: 238,
      par: 3,
      done: false,
      solves: 0,
      milestones: observatory.milestones,
    },
  });
  function Heartbeat() {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <TalismanSealCard load={load} settle={noOp} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Heartbeat />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({ className: 'wd-seal-toggle' });
    for (const open of [false, true]) {
      if (open) {
        await act(async () => toggle.props.onClick());
        act(() => tree.root.findByProps({ 'data-cell': 4 }).props.onClick());
      }
      const header = toggle.props;
      const cells = tree.root.findAll(
        (node) => node.props['data-cell'] != null,
      );
      expect(cells).toHaveLength(open ? 9 : 0);
      const before = cells.map((node) => node.props);
      expect(listeners.size).toBe(1);
      act(() => {
        now++;
        for (const listener of listeners) listener();
      });
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
      expect(toggle.props).toBe(header);
      cells.forEach((node, i) => expect(node.props).toBe(before[i]));
    }
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('论剑顾问展开后心跳零重绘，伤愈、跨日与对手变化才更新', () => {
  const clock = testClock(100);
  const arena = { day: '2026-12-25', day_runs: 4 };
  const disciples = [
    { id: 1, element: 0, power: 80 },
    { id: 2, element: 2, power: 140, injured: 103 },
  ];
  const opponents = [
    {
      row: { user_id: 7, rating: 1000 },
      defenders: [{ element: 3, power: 100 }],
    },
  ];
  function Parent({ rivals }) {
    const now = useWendaoNow();
    const view = sectArenaAdvisorView({
      sect: {
        disciples,
        buildings: [{ key: 'hall', level: 3 }],
        arena,
        daily: { day: arena.day, reset_at: 104 },
        res: { stone: now },
      },
      overview: { me: { row: { rating: 1000 } }, opponents: rivals },
      now,
    });
    return (
      <>
        <time>{now}</time>
        <SectArenaAdvisorPanel {...view} />
      </>
    );
  }
  const page = (rivals) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent rivals={rivals} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  const render = spyOn(SectArenaAdvisorPanel, 'type');
  let tree;
  try {
    act(() => {
      tree = create(page(opponents));
    });
    const panel = tree.root.findByProps({
      'data-testid': 'sect-arena-advisor-panel',
    });
    act(() => panel.findByType('button').props.onClick());
    const body = panel.findByProps({
      'data-testid': 'sect-arena-advisor-report',
    });
    expect(JSON.stringify(tree.toJSON())).toContain('Risky');
    const before = body.props;
    expect(render).toHaveBeenCalled();
    render.mockClear();
    for (const second of [101, 102]) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([String(second)]);
      expect(clock.listeners.size).toBe(1);
      expect(body.props).toBe(before);
    }
    expect(render).toHaveBeenCalledTimes(0);
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Favored');
    expect(JSON.stringify(tree.toJSON())).toContain('Spirit stones');
    clock.tick();
    expect(render).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Spirit stones');
    clock.tick();
    expect(render).toHaveBeenCalledTimes(2);
    act(() => tree.update(page([])));
    expect(JSON.stringify(tree.toJSON())).not.toContain('Favored');
  } finally {
    render.mockRestore();
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('执事顾问仅按宗门快照更新，展开时父级每秒心跳零重绘', () => {
  const clock = testClock(100);
  const disciples = [{ id: 1, realm: 2, talent: 3, injured: 101 }];
  const officers = [{ post: 'teaching', disciple_id: 1, suspended: true }];
  function Parent({ snapshot }) {
    const time = useWendaoNow();
    const view = officersAdvisorView({
      ...snapshot,
      res: { stone: time },
      buildings: [{ key: 'hall', level: 2 }],
      expedition: { busy: [1] },
    });
    return (
      <>
        <time>{time}</time>
        <OfficersAdvisorPanel {...view} />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  const translate = spyOn(i18n, 't');
  try {
    act(() => {
      tree = create(page({ now: 100, disciples, officers }));
    });
    const panel = tree.root.findByProps({
      'data-testid': 'officers-advisor-panel',
    });
    act(() => panel.findByType('button').props.onClick());
    const body = panel.findByProps({
      'data-testid': 'officers-advisor-report',
    });
    const before = panel.props;
    const details = body.props;
    expect(JSON.stringify(tree.toJSON())).toContain('Bonus paused');
    translate.mockClear();
    for (const second of [101, 102, 103]) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([String(second)]);
      expect(clock.listeners.size).toBe(1);
      expect(panel.props).toBe(before);
      expect(body.props).toBe(details);
    }
    expect(translate).toHaveBeenCalledTimes(0);
    act(() =>
      tree.update(
        page({
          now: 103,
          disciples,
          officers: [{ post: 'teaching', disciple_id: 1, active: true }],
        }),
      ),
    );
    expect(body.props).not.toBe(details);
    expect(JSON.stringify(tree.toJSON())).toContain('19%');
    expect(translate).toHaveBeenCalled();
  } finally {
    translate.mockRestore();
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('大比顾问展开时父级逐秒心跳零重绘，伤愈及对手意图变化才更新', () => {
  const clock = testClock(100);
  const disciples = [
    { id: 1, power: 100, injured: 0, element: 0 },
    { id: 2, power: 80, injured: 102, element: 4 },
    { id: 3, power: 90, injured: 101, element: 2, mission: -1 },
  ];
  const fighters = [{ ...disciples[0], hp: 400, max_hp: 800, qi: 2 }];
  const opponent = { element: 1, power: 80, hp: 640, max_hp: 640 };
  function Parent({ intent }) {
    const now = useWendaoNow();
    const view = tournamentAdvisorView({
      sect: { now: 100, disciples, pills: { heal: 2 } },
      rules: { team_size: 3 },
      now,
      tour: intent && {
        phase: 'duel',
        fighters,
        opponent,
        current: 0,
        intent,
        pills: 2,
      },
    });
    return (
      <>
        <time>{now}</time>
        <TournamentAdvisorPanel {...view} />
      </>
    );
  }
  const page = (intent) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent intent={intent} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    const panel = tree.root.findByProps({
      'data-testid': 'tournament-advisor-panel',
    });
    act(() => panel.findByType('button').props.onClick());
    const body = panel.findByProps({
      'data-testid': 'tournament-advisor-report',
    });
    const expectSkippedTick = () => {
      const rootProps = panel.props;
      const reportProps = body.props;
      clock.tick();
      expect(clock.listeners.size).toBe(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(panel.props).toBe(rootProps);
      expect(body.props).toBe(reportProps);
    };
    expect(body.findAllByType('li')).toHaveLength(1);
    expectSkippedTick();
    clock.tick();
    expect(body.findAllByType('li')).toHaveLength(2);
    act(() => tree.update(page('strike')));
    expect(JSON.stringify(tree.toJSON())).toContain('117–143');
    expectSkippedTick();
    act(() => tree.update(page('charge')));
    expect(JSON.stringify(tree.toJSON())).toContain('146–179');
    expectSkippedTick();
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('仙盟战备顾问展开后不订阅时钟，父级逐秒刷新不重绘，战况改变才更新', () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const disciples = [{ id: 1, element: 0, power: 20, mission: 0, injured: 0 }];
  function Parent({ boss }) {
    const time = useWendaoNow();
    const props = allianceAdvisorView({
      view: {
        alliance: { id: 3, level: 2 },
        self: 42,
        member: { attack_day: '', contribution: 60 },
        day: '2026-12-25',
        boss,
      },
      sect: { now: 1700000000, disciples },
      utcDay: new Date(time * 1000).toISOString().slice(0, 10),
    });
    return (
      <>
        <time>{time}</time>
        <AllianceAdvisorPanel {...props} />
      </>
    );
  }
  const page = (boss) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent boss={boss} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  const boss = { kind: 'blood_fury', hp: 500, max_hp: 1000 };
  let tree;
  try {
    act(() => {
      tree = create(page(boss));
    });
    const panel = tree.root.findByProps({
      'data-testid': 'alliance-advisor-panel',
    });
    act(() => panel.findByType('button').props.onClick());
    const body = () =>
      panel.findByProps({ 'data-testid': 'alliance-advisor-report' });
    const rootProps = panel.props;
    const bodyProps = body().props;
    expect(JSON.stringify(tree.toJSON())).toContain('144–176');
    for (let second = 0; second < 3; second++) {
      act(() => {
        now++;
        for (const listener of listeners) listener();
      });
      expect(listeners.size).toBe(1);
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
      expect(panel.props).toBe(rootProps);
      expect(body().props).toBe(bodyProps);
    }
    act(() => tree.update(page({ ...boss, hp: 499 })));
    expect(body().props).not.toBe(bodyProps);
    expect(JSON.stringify(tree.toJSON())).toContain('180–220');
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('九幽图鉴折叠时不派生，展开后逐秒心跳不渲染，切换流派才更新', () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const history = Object.freeze([
    Object.freeze({ class: 'ranger', floor: 3, cleared: 9, won: true }),
  ]);
  const tiers = Object.freeze([Object.freeze({ score: 1, coins: 2 })]);
  const derive = spyOn(riftCodex, 'deriveRiftCodex');
  function Parent({ classId }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <RiftCodexPanel
          classId={classId}
          history={history}
          tribulation={1}
          tiers={tiers}
        />
      </>
    );
  }
  const page = (classId) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent classId={classId} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page('ranger'));
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'rift-codex-panel' });
    const toggle = () =>
      act(() =>
        panel()
          .findByProps({ 'data-testid': 'rift-codex-toggle' })
          .props.onClick(),
      );
    const cards = () => panel().findAllByProps({ 'data-category': 'output' });
    for (const open of [false, true]) {
      if (open) toggle();
      expect(derive).toHaveBeenCalledTimes(open ? 1 : 0);
      const before = panel().props;
      const card = cards()[0]?.props;
      for (let seconds = 1; seconds <= 3; seconds++) {
        act(() => {
          now++;
          for (const listener of listeners) listener();
        });
        expect(tree.root.findByType('time').children).toEqual([String(now)]);
        expect(panel().props).toBe(before);
        expect(cards()[0]?.props).toBe(card);
        expect(derive).toHaveBeenCalledTimes(open ? 1 : 0);
        expect(listeners.size).toBe(1);
      }
    }
    act(() => tree.update(page('mage')));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('Sky Burner');
    toggle();
    act(() => tree.update(page('warrior')));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    derive.mockRestore();
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('洞府顾问展开后父级每秒刷新，顾问零重绘且仅库存变化时更新建议', () => {
  const clock = testClock();
  const render = spyOn(CaveAdvisorPanel, 'type');
  const cave = { quiet: 1, spring: 1, furnace: 1, den: 1 };
  const rules = {
    rooms: ['forge'],
    costs: { forge: [{ stone: 180, ore: 120 }] },
  };
  function Parent({ ore }) {
    const now = useWendaoNow();
    const view = caveAdvisorView({
      info: { cave: rules },
      hero: { cave, now, realm: 1 },
      res: { stone: 180, ore, rep: now },
    });
    return (
      <>
        <time>{now}</time>
        <CaveAdvisorPanel {...view} />
      </>
    );
  }
  const page = (ore) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent ore={ore} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(119));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'cave-advisor-' + id });
    act(() => byId('toggle').props.onClick());
    expect(byId('toggle').props['aria-expanded']).toBe(true);
    expect(render).toHaveBeenCalled();
    const row = byId('room-forge').props;
    render.mockClear();
    for (let i = 0; i < 3; i++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).not.toHaveBeenCalled();
      expect(byId('room-forge').props).toBe(row);
    }
    act(() => tree.update(page(120)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(byId('room-forge').props).not.toBe(row);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('周天引气预演中，父级每秒心跳不重绘圆环或重新读盘', async () => {
  const clock = testClock();
  let reads = 0;
  const get = async () => {
    reads++;
    return {
      data: {
        day: '2023-11-14',
        initial: [0, 2, 1, 2, 1],
        par: 2,
        done: false,
        solves: 0,
        milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
      },
    };
  };
  function Host() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <VeinBreathCard
          utcDay={new Date(now * 1000).toISOString().slice(0, 10)}
          get={get}
          post={noOp}
          onRefresh={noOp}
          busy={false}
        />
      </>
    );
  }
  let tree;
  try {
    await act(async () => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Host />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(clock.listeners.size).toBe(1);
    const ring = tree.root.findByProps({ className: 'wd-breath-ring' });
    act(() => ring.findAllByType('button')[0].props.onClick());
    const previous = ring.props;
    const buttons = ring.findAllByType('button').map((b) => b.props);
    clock.tick(1);
    expect(tree.root.findByType('time').children).toEqual(['1700000001']);
    expect(ring.props).toBe(previous);
    ring
      .findAllByType('button')
      .forEach((b, i) => expect(b.props).toBe(buttons[i]));
    expect(reads).toBe(1);
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('图鉴顾问展开后每秒心跳零重绘，收藏快照变更时刷新加成', () => {
  const clock = testClock();
  const render = spyOn(CollectionAdvisorPanel, 'type');
  const derive = spyOn(collectionAdvisor, 'deriveCollectionAdvisor');
  const cards = [{ id: 'w_strike', up: false }];
  const dimensions = [{ key: 'meridian', collected: 4, total: 24 }];
  const codex_hub = { dimensions };
  const buildings = [{ key: 'hall', level: 3 }];
  const nodes = [{ id: 'c1_backhill', chapter: 0 }];
  function Parent({ cards }) {
    const now = useWendaoNow();
    const view = collectionAdvisor.collectionAdvisorView({
      info: { nodes, balance: now },
      sect: { buildings, now, res: { stone: now } },
      hero: { cards, codex_hub, now, exp: now, travel: { elapsed: now } },
    });
    return (
      <>
        <time>{now}</time>
        <CollectionAdvisorPanel {...view} />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent cards={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(cards));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'collection-advisor-' + id });
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => byId('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalled();
    const report = byId('report').props;
    render.mockClear();
    for (let tick = 0; tick < 3; tick++) {
      clock.tick(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(report);
    }
    act(() => tree.update(page([{ ...cards[0], up: true }])));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.collectionAdvisor.cards', { n: 1 }),
    );
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('问心阶顾问展开后，父级每秒更新主角与游历快照不重绘路线，登阶后更新', () => {
  const clock = testClock();
  const steps = [
    { step: 1, kind: 'combat', exp: 24000, reward: { stone: 2100 } },
    { step: 2, kind: 'boss', exp: 150000, reward: { rep: 100 } },
  ];
  const companions = [];
  function Parent({ cleared }) {
    const now = useWendaoNow();
    const view = stepsAdvisorView({
      info: { steps, companion_max: 2 },
      hero: {
        steps_open: true,
        steps: cleared,
        companions,
        now,
        travel: { elapsed: now },
      },
    });
    return (
      <>
        <time>{now}</time>
        <StepsAdvisorPanel {...view} />
      </>
    );
  }
  const page = (cleared) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent cleared={cleared} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(0));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'steps-advisor-' + id });
    act(() => byId('toggle').props.onClick());
    const panel = byId('panel').props;
    const report = byId('report').props;
    expect(tree.root.findByType('progress').props.value).toBe(0);
    expect(clock.listeners.size).toBe(1);
    for (let tick = 0; tick < 3; tick++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(byId('panel').props).toBe(panel);
      expect(byId('report').props).toBe(report);
    }
    act(() => tree.update(page(1)));
    expect(tree.root.findByType('progress').props.value).toBe(1);
    expect(byId('report').props).not.toBe(report);
  } finally {
    act(() => tree?.unmount());
  }
});

test('大阵罗盘每秒更新冷却，折叠零派生，展开后心跳零重绘，库存变化才重算', () => {
  const clock = testClock();
  const switchAt = clock.getSnapshot() + 4;
  const render = spyOn(SectArrayAdvisorPanel, 'type');
  const derive = spyOn(arrayAdvisor, 'deriveArrayAdvisor');
  const disciples = [{ id: 1, element: 2 }];
  const missions = [];
  function Parent({ stone }) {
    const now = useWendaoNow();
    const sect = {
      now,
      grand_array: {
        level: 1,
        element: 2,
        switch_at: switchAt,
        next_cost: { stone: 1800, ore: 450, rep: 120 },
      },
      buildings: [{ key: 'hall', level: 3 }],
      res: { stone, ore: 450, rep: 120, herb: now },
      disciples,
      missions,
    };
    return <SectArrayPanel sect={sect} now={now} busy={false} act={() => {}} />;
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(1799));
    });
    const byId = (id) => tree.root.findByProps({ 'data-testid': id });
    const cooldown = () => byId('sect-array-cooldown').children.at(-1);
    const toggle = () => byId('array-advisor-toggle').props.onClick();
    const previous = cooldown();
    clock.tick();
    expect(cooldown()).not.toBe(previous);
    expect(derive).toHaveBeenCalledTimes(0);
    act(toggle);
    expect(render).toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    const report = byId('array-advisor-report').props;
    expect(JSON.stringify(tree.toJSON())).toContain('Need 1 more');
    render.mockClear();
    for (let sec = 1; sec <= 3; sec++) {
      const before = cooldown();
      clock.tick();
      if (sec < 3) expect(cooldown()).not.toBe(before);
      expect(byId('sect-array-stance-0').props.disabled).toBe(sec < 3);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('array-advisor-report').props).toBe(report);
    }
    act(() => tree.update(page(1800)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Need 1 more');
    expect(byId('array-advisor-report').props).not.toBe(report);
    act(toggle);
    act(() => tree.update(page(1700)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('宗门纪年顾问折叠零派生，展开后跳过秒级心跳，跨 UTC 日和新记录才刷新', () => {
  const start = Date.parse('2026-12-31T23:59:56Z') / 1000;
  const clock = testClock(start);
  const render = spyOn(ChronicleAdvisorPanel, 'type');
  const derive = spyOn(chronicleAdvisor, 'deriveChronicleAdvisor');
  const sect = { now: start, log: [{ k: 'joined', at: start }] };
  function Parent({ snapshot }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <ChronicleAdvisorPanel
          sect={snapshot}
          utcDay={chronicleAdvisor.chronicleDay(time)}
        />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(sect));
    });
    const toggle = tree.root.findByType('button');
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'chronicle-advisor-report',
    });
    const props = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([String(start + 3)]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(props);
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('2027-01-01');
    const next = {
      now: start + 4,
      log: [...sect.log, { k: 'arena', at: start + 4, n: 1 }],
    };
    act(() => tree.update(page(next)));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(tree.toJSON())).toContain('Duel won');
    act(() => toggle.props.onClick());
    act(() => tree.update(page(sect)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('典籍顾问折叠零派生，父面板重绘与秒级心跳不刷新，跨日及库存变化才更新', () => {
  const clock = testClock();
  const render = spyOn(TomeAdvisorPanel, 'type');
  const derive = spyOn(tomeAdvisor, 'deriveTomeAdvisor');
  const manuals = [
    { id: 1, school: 'spirit', level: 1, next_cost: { stone: 1200 } },
  ];
  const study = {
    day: '2023-11-14',
    reset_at: clock.getSnapshot() + 4,
    total_level: 1,
    studied_today: false,
    stone: 14,
    exp: 5,
    milestones: [
      {
        tier: 1,
        required: 3,
        claimed: false,
        claimable: false,
        reward: { stone: 90, herb: 40 },
      },
    ],
  };
  const res = { stone: 1200, ore: 400, rep: 140 };
  function Parent({ stock }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <TomeStudyPanel
          study={study}
          hall={4}
          manuals={manuals}
          res={stock}
          expired={time >= study.reset_at}
          busy={false}
          act={() => {}}
        />
      </>
    );
  }
  const page = (stock) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stock={stock} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(res));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'tome-advisor-toggle',
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'tome-advisor-report',
    });
    const props = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(props);
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[1].value.daily.state).toBe('expired');
    act(() => tree.update(page({ ...res, stone: 0 })));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(derive.mock.results[2].value.recommendations[0].ready).toBe(false);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(res)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('藏经研习顾问展开后不订阅时钟，心跳零重绘', () => {
  const clock = testClock();
  const render = spyOn(SectManualAdvisorPanel, 'type');
  const derive = spyOn(manualAdvisor, 'deriveManualAdvisor');
  const manuals = [
    { id: 7, name: 'Sword', school: 'sword', level: 2 },
    { id: 8, name: 'Alchemy', school: 'alchemy', level: 1 },
  ];
  const base = {
    founded: true,
    buildings: [{ key: 'hall', level: 4 }],
    manuals,
    manual_bonuses: { combat_pct: 8, double_pill_pct: 3, alchemy_score: 2 },
    res: { stone: 8000, ore: 2400, rep: 600 },
    rare: { zhuguo: 2 },
  };
  function Parent({ sect }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <SectManualAdvisorPanel
          {...manualAdvisor.manualAdvisorView({ ...sect, now })}
        />
      </>
    );
  }
  const page = (sect) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent sect={sect} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(base));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-manual-advisor-toggle',
    });
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'sect-manual-advisor-report',
    }).props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(render).toHaveBeenCalledTimes(0);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(
      tree.root.findByProps({ 'data-testid': 'sect-manual-advisor-report' })
        .props,
    ).toBe(report);
    expect(clock.listeners.size).toBe(1);
    act(() => tree.update(page({ ...base, res: {} })));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(derive.mock.results[1].value.recommendation.affordable).toBe(false);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(base)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('悬赏顾问展开后心跳零重绘，只有宗门快照更新才重新判断伤愈', () => {
  const clock = testClock();
  const render = spyOn(MissionAdvisorPanel, 'type');
  const at = clock.getSnapshot();
  const disciples = [
    { id: 1, power: 5, element: 0, mission: 0, injured: 0 },
    { id: 2, power: 16, element: 1, mission: 0, injured: at + 1 },
  ];
  const catalog = [
    {
      key: 'herbs',
      unlocked: true,
      power: 16,
      size: 2,
      element: 1,
      seconds: 3600,
      reward: { herb: 160, rep: 5 },
    },
  ];
  const missions = [];
  function Parent({ snapshotAt }) {
    const now = useWendaoNow();
    const sect = {
      now: snapshotAt,
      mission_slots: 1,
      disciples,
      missions,
      catalog,
      manual_bonuses: { mission_pct: 3 },
      res: { stone: now },
    };
    return (
      <>
        <time>{now}</time>
        <MissionAdvisorPanel {...missionAdvisorView(sect)} />
      </>
    );
  }
  const page = (snapshotAt) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshotAt={snapshotAt} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(at));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'mission-advisor-' + id });
    act(() => byId('toggle').props.onClick());
    expect(render).toHaveBeenCalled();
    const row = byId('team-herbs').props;
    expect(JSON.stringify(tree.toJSON())).not.toContain('#2');
    render.mockClear();
    for (let sec = 1; sec <= 3; sec++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([String(at + sec)]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(byId('team-herbs').props).toBe(row);
    }
    act(() => tree.update(page(at + 1)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('#2');
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('周天贯脉折叠和行气时均不随一秒心跳重绘', async () => {
  let now = 1700000000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const load = async () => ({
    data: {
      day: compass.day,
      start: 4,
      weights: [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6, 1, 2],
      resonance: [6, 11],
      bonus: 3,
      best_score: 33,
      good_score: 28,
      done: false,
      solves: 0,
      milestones: observatory.milestones,
    },
  });
  function Heartbeat() {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <MeridianFlowCard
          load={load}
          settle={noOp}
          busy={false}
          inBattle={false}
          serverDay={compass.day}
          onUpdate={noOp}
          onRecover={noOp}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Heartbeat />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({ className: 'wd-flow-toggle' });
    for (const open of [false, true]) {
      if (open) {
        await act(async () => toggle.props.onClick());
        act(() => tree.root.findByProps({ 'data-node': 1 }).props.onClick());
      }
      const header = toggle.props;
      const cells = tree.root.findAll(
        (node) => node.props['data-node'] != null,
      );
      expect(cells).toHaveLength(open ? 8 : 0);
      const before = cells.map((node) => node.props);
      expect(listeners.size).toBe(1);
      act(() => {
        now++;
        for (const listener of listeners) listener();
      });
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
      expect(toggle.props).toBe(header);
      cells.forEach((node, i) => expect(node.props).toBe(before[i]));
    }
  } finally {
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('灵树倒计时每秒更新，接枝棋盘不重绘、不重读、不丢手顺', async () => {
  const clock = testClock();
  const render = spyOn(SpiritGraftCard, 'type');
  const spiritTree = {
    charges: 1,
    max_charges: 12,
    recharge_seconds: 1800,
    next_charge_at: 1700000060,
    level: 2,
    max_level: 10,
    exp: 1,
    exp_need: 35,
    pity: 1,
    pity_limit: 10,
    today: 1,
    pool: {
      common_pct: 69,
      spirit_pct: 24,
      gold_pct: 7,
      yield_pct: 100,
      rare: [],
    },
  };
  let reads = 0;
  const graft = {
    async get() {
      reads++;
      return {
        data: {
          day: new Date(clock.getSnapshot() * 1000).toISOString().slice(0, 10),
          initial: [11, 11, 13, 7, 12, 10, 1, 10, 8],
          par: 4,
          done: false,
          solves: 0,
          milestones: [3, 10, 25].map((at) => ({ at, lit: false })),
        },
      };
    },
    post: noOp,
    onRefresh: noOp,
  };
  const scene = (tree) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <SpiritTree
          tree={tree}
          act={noOp}
          graft={graft}
          fallbackNow={1700000000}
        />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    await act(async () => {
      tree = create(scene(spiritTree));
    });
    expect(clock.listeners.size).toBe(1);
    const grid = tree.root.findByProps({ className: 'wd-graft-grid' });
    act(() => grid.findAllByType('button')[7].props.onClick());
    const cells = grid.findAllByType('button').map((b) => b.props);
    expect(cells[7]['data-fed']).toBe(true);
    expect(JSON.stringify(tree.toJSON())).toContain('1:00');
    render.mockClear();
    clock.tick(1);
    expect(JSON.stringify(tree.toJSON())).toContain('0:59');
    expect(render).not.toHaveBeenCalled();
    grid
      .findAllByType('button')
      .forEach((b, i) => expect(b.props).toBe(cells[i]));
    expect(reads).toBe(1);
    // 满露时没有倒计时，仍要按服务端校时的 UTC 午夜换盘。
    act(() =>
      tree.update(scene({ ...spiritTree, charges: 12, next_charge_at: 0 })),
    );
    clock.tick(1);
    expect(render).not.toHaveBeenCalled();
    await act(async () => {
      clock.tick(86400 - (clock.getSnapshot() % 86400));
    });
    expect(reads).toBe(2);
    expect(render).toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('Moves 0/24');
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('历练顾问展开后心跳零重绘，进度、库存和采集解锁仍更新', () => {
  const clock = testClock();
  let reads = 0;
  const nodes = [
    {
      id: 'c1_herbs',
      chapter: 0,
      kind: 'gather',
      requires: [],
      get first() {
        reads++;
        return { herb: 60 };
      },
      repeat: { herb: 60 },
    },
  ];
  const open = ['c1_herbs'];
  const ready = { c1_herbs: clock.getSnapshot() + 3 };
  const initial = {};
  const cleared = { c1_herbs: { clears: 1 } };
  function Parent({ records, pills, deadline }) {
    const now = useWendaoNow();
    const view = mapAdvisorView({
      info: { nodes, balance: now, break_keys: ['foundation_dew'] },
      hero: {
        now,
        realm: 0,
        layer: 1,
        exp: 0,
        need: 100,
        open,
        ready: records === cleared ? ready : null,
        nodes: records,
        repeats_left: 1,
        break_chance: [80, 95],
      },
      pills: { break: pills },
      res: { herb: 3 },
      readyThrough: deadline,
    });
    return (
      <>
        <time>{now}</time>
        <MapAdvisorPanel {...view} />
      </>
    );
  }
  const page = (records, pills, deadline = 0) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent records={records} pills={pills} deadline={deadline} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial, 0));
    });
    const byId = (part) =>
      tree.root.findByProps({ 'data-testid': 'map-advisor-' + part });
    act(() => byId('toggle').props.onClick());
    const panel = byId('panel').props;
    const report = byId('report').props;
    const before = reads;
    expect(before).toBeGreaterThan(0);
    expect(clock.listeners.size).toBe(1);
    clock.tick(1);
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    expect(byId('panel').props).toBe(panel);
    expect(byId('report').props).toBe(report);
    expect(reads).toBe(before);
    act(() => tree.update(page(initial, 2)));
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.mapAdvisor.pill', { n: 2 }),
    );
    act(() => tree.update(page(cleared, 2)));
    expect(byId('report').findAllByType('table')).toHaveLength(0);
    act(() => tree.update(page(cleared, 2, ready.c1_herbs)));
    expect(
      byId('report').findByType('table').findByType('b').children.join(''),
    ).toBe('+60');
  } finally {
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('神兵顾问展开后每秒心跳零重绘，资源与已保存槽位变化时刷新', () => {
  const clock = testClock();
  const render = spyOn(ArmsAdvisorPanel, 'type');
  const weapons = ['sword', 'talisman'];
  const skills = ['quake'];
  const info = {
    journey: {
      arm_comprehend: [
        {
          id: 'arm_whip',
          kind: 'weapon',
          target: 'whip',
          min_realm: 2,
          essence: 80,
          stone: 600,
        },
      ],
    },
  };
  function Parent({ stone, main }) {
    const now = useWendaoNow();
    const arms = {
      weapons,
      skills,
      loadout: { weapons: [main], skill: 'quake' },
    };
    const view = armsAdvisorView({
      hero: {
        now,
        arms,
        realm: 2,
        essence: 80,
        nodes: { gx_warden: { clears: 0 } },
      },
      book: { arms: { ...arms } },
      res: { stone, ore: now },
      info,
    });
    return (
      <>
        <time>{now}</time>
        <ArmsAdvisorPanel {...view} />
      </>
    );
  }
  const page = (stone, main) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} main={main} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(599, 'sword'));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'arms-advisor-' + id });
    act(() => byId('toggle').props.onClick());
    const report = byId('report').props;
    expect(render).toHaveBeenCalled();
    render.mockClear();
    for (let sec = 1; sec <= 3; sec++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + sec),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(byId('report').props).toBe(report);
    }
    const text = () => JSON.stringify(tree.toJSON());
    expect(text()).toContain('1 short');
    act(() => tree.update(page(600, 'sword')));
    expect(render).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Requirements met');
    expect(text()).toContain('already rank first');
    act(() => tree.update(page(600, 'talisman')));
    expect(render).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain('already rank first');
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('丹房顾问展开时每秒心跳零重绘，库存变动后重算', () => {
  const clock = testClock(100);
  const recipes = [
    { id: 'heal', key: 'heal', alchemy: 1, cost: { stone: 20, herb: 40 } },
  ];
  function Parent({ res }) {
    const time = useWendaoNow();
    const view = sectAlchemyAdvisorView({
      founded: true,
      now: time,
      buildings: [{ key: 'alchemy', level: 2 }],
      officer_bonus: { alchemy_disc: 15 },
      recipes,
      res,
    });
    return (
      <>
        <time>{time}</time>
        <SectAlchemyAdvisorPanel {...view} />
      </>
    );
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent res={{ stone, herb: 340 }} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  const render = spyOn(SectAlchemyAdvisorPanel, 'type');
  let tree;
  try {
    act(() => {
      tree = create(page(170));
    });
    const toggle = tree.root.findByType('button');
    act(() => toggle.props.onClick());
    const row = tree.root.findByProps({ 'data-recipe': 'heal' });
    const before = row.props;
    expect(render).toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain('Up to 10 per batch');
    render.mockClear();
    for (const second of [101, 102, 103]) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([String(second)]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(row.props).toBe(before);
    }
    act(() => tree.update(page(169)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Up to 9 per batch');
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('灵田顾问展开后每秒心跳零重绘，仅在宗门同步后更新待收巡检', () => {
  const clock = testClock(100);
  const render = spyOn(SectGardenAdvisorPanel, 'type');
  const plots = [{ crop: 'qingcao', ripe: 101 }, {}];
  const crops = [
    {
      key: 'qingcao',
      field: 1,
      seconds: 3600,
      seed: { stone: 10 },
      yield: { herb: 60 },
    },
  ];
  const buildings = [{ key: 'field', level: 1 }];
  const res = { stone: 10 };
  function Parent({ snapshotAt }) {
    const time = useWendaoNow();
    const view = sectGardenAdvisorView({
      founded: true,
      now: snapshotAt,
      buildings,
      res,
      garden: { plots, crops, log: [] },
      officer_bonus: { teaching_pct: time },
    });
    return (
      <>
        <time>{time}</time>
        <SectGardenAdvisorPanel {...view} />
      </>
    );
  }
  const page = (snapshotAt) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshotAt={snapshotAt} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(100));
    });
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'sect-garden-advisor-toggle' })
        .props.onClick(),
    );
    const report = tree.root.findByProps({
      'data-testid': 'sect-garden-advisor-report',
    });
    const before = report.props;
    expect(JSON.stringify(tree.toJSON())).toContain('Ready 0');
    render.mockClear();
    for (const second of [101, 102, 103]) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([String(second)]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(report.props).toBe(before);
    }
    act(() => tree.update(page(103)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Ready 1');
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('心灯破障折叠和展开推演时，父级每秒心跳零重绘、零重读', async () => {
  const clock = testClock();
  const render = spyOn(HeartLampCard, 'type');
  let reads = 0;
  const get = async () => {
    reads++;
    return {
      data: {
        day: '2023-11-14',
        initial_mask: 238,
        par: 3,
        done: false,
        probes_used: 0,
        solves: 0,
        milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
      },
    };
  };
  function Host() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <HeartLampCard
          utcDay={new Date(now * 1000).toISOString().slice(0, 10)}
          get={get}
          post={noOp}
          onRefresh={noOp}
          busy={false}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Host />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    render.mockClear();
    clock.tick(1);
    expect(tree.root.findByType('time').children).toEqual(['1700000001']);
    expect(render).not.toHaveBeenCalled();
    expect(reads).toBe(0);
    expect(
      tree.root.findAllByProps({ className: 'wd-lamp-grid' }),
    ).toHaveLength(0);
    await act(async () => {
      tree.root.findByProps({ className: 'wd-lamp-toggle' }).props.onClick();
    });
    expect(clock.listeners.size).toBe(1);
    const grid = tree.root.findByProps({ className: 'wd-lamp-grid' });
    act(() => grid.findAllByType('button')[4].props.onClick());
    const buttons = grid.findAllByType('button').map((button) => button.props);
    expect(buttons).toHaveLength(9);
    render.mockClear();
    clock.tick(1);
    expect(tree.root.findByType('time').children).toEqual(['1700000002']);
    expect(render).not.toHaveBeenCalled();
    grid.findAllByType('button').forEach((button, i) => {
      expect(button.props).toBe(buttons[i]);
    });
    expect(reads).toBe(1);
    expect(JSON.stringify(tree.toJSON())).toContain('Moves 1 / 15');
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('炼器顾问折叠零派生，父级心跳零重绘，静态库存、炉阶、保底和行囊分别触发刷新', () => {
  const clock = testClock();
  const render = spyOn(ForgeAdvisorPanel, 'type');
  const derive = spyOn(forgeAdvisor, 'deriveForgeAdvisor');
  const rules = { max_bag: 40 };
  const empty = [];
  function Parent({ stone, ore, level, points, bag, lotus }) {
    const now = useWendaoNow();
    const view = forgeAdvisor.forgeAdvisorView({
      info: { equip: rules, balance: now },
      hero: {
        now,
        realm: 1,
        cave: { forge: level, quiet: now },
        forge_pity: { points, max: 5, reward: { stone: now } },
        gear_bag: bag,
        essence: now,
      },
      res: { stone, ore, herb: now },
      rare: { lotus, lingzhi: now },
      catalyst: 'lotus',
    });
    return (
      <>
        <time>{now}</time>
        <ForgeAdvisorPanel {...view} />
      </>
    );
  }
  const page = (props) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent {...props} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  const initial = {
    stone: 219,
    ore: 109,
    level: 2,
    points: 4,
    bag: empty,
    lotus: 1,
  };
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'forge-advisor-' + id });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => find('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const body = find('report').props;
    expect(JSON.stringify(tree.toJSON())).toContain('221 short');
    render.mockClear();
    for (let second = 2; second <= 4; second++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + second),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).not.toHaveBeenCalled();
      expect(derive).toHaveBeenCalledTimes(1);
      expect(find('report').props).toBe(body);
    }
    let props = initial;
    const updates = [
      [{ stone: 440 }, '111 short'],
      [{ ore: 220 }, 'You can still reach'],
      [{ lotus: 2 }, 'Plan for up to 2'],
      [{ level: 3 }, '66%'],
      [{ points: 5 }, 'Your next forge guarantees'],
      [{ bag: Array(40).fill(null) }, 'Make room in your bag'],
    ];
    for (const [i, [patch, text]] of updates.entries()) {
      props = { ...props, ...patch };
      act(() => tree.update(page(props)));
      expect(JSON.stringify(tree.toJSON())).toContain(text);
      expect(JSON.stringify(tree.toJSON())).not.toContain('221 short');
      expect(render).toHaveBeenCalledTimes(i + 1);
      expect(derive).toHaveBeenCalledTimes(i + 2);
    }
    act(() => find('toggle').props.onClick());
    act(() => tree.update(page(initial)));
    expect(derive).toHaveBeenCalledTimes(1 + updates.length);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('幻形顾问折叠零派生，展开后忽略衣橱心跳和预览，灵石与解锁变化刷新建议', () => {
  const clock = testClock();
  const render = spyOn(TransmogAdvisorPanel, 'type');
  const derive = spyOn(transmogAdvisor, 'deriveTransmogAdvisor');
  const view = {
    equipped: 'azure_frost',
    skins: [
      { id: 'azure_frost', unlocked: true },
      {
        id: 'crimson_flame',
        unlocked: false,
        progress: 3,
        target: 5,
        stone: 60,
      },
    ],
  };
  function Parent({ value, stone }) {
    const second = useWendaoNow();
    return (
      <>
        <time>{second}</time>
        <TransmogCodexPanel
          view={value}
          stone={stone}
          busy={second % 2 === 0}
          act={() => {}}
        />
      </>
    );
  }
  const page = (stone, value = view) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent value={value} stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(59));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'transmog-advisor-' + id });
    act(() =>
      tree.root.findByProps({ className: 'wd-tm-toggle' }).props.onClick(),
    );
    expect(byId('toggle').props['aria-expanded']).toBe(false);
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => byId('toggle').props.onClick());
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(1);
    const report = byId('report').props;
    render.mockClear();
    act(() => {
      tree.root
        .findByProps({ role: 'group' })
        .findAllByType('button')[1]
        .props.onClick();
    });
    for (let sec = 2; sec <= 4; sec++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + sec),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(byId('report').props).toBe(report);
    }
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(60)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(byId('report').props).not.toBe(report);
    const unlocked = {
      ...view,
      skins: [view.skins[0], { ...view.skins[1], unlocked: true, stone: 0 }],
    };
    act(() => tree.update(page(0, unlocked)));
    expect(derive).toHaveBeenCalledTimes(3);
    act(() => byId('toggle').props.onClick());
    act(() => tree.update(page(59)));
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R34-GL 幻化图鉴顾问折叠零派生，心跳、余额和忙碌变化不重绘', () => {
  const clock = testClock();
  const render = spyOn(TransmogCodexAdvisorPanel, 'type');
  const derive = spyOn(transmogCodexAdvisor, 'deriveTransmogCodexAdvisor');
  const view = { skins: [{ id: 'azure_frost' }] };
  function Parent({ value }) {
    const now = useWendaoNow();
    return (
      <TransmogCodexPanel
        view={value}
        stone={now}
        busy={now % 2 === 0}
        act={() => {}}
      />
    );
  }
  const page = (value) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent value={value} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(view));
    });
    act(() =>
      tree.root.findByProps({ className: 'wd-tm-toggle' }).props.onClick(),
    );
    const toggle = tree.root.findByProps({
      'data-testid': 'transmog-codex-advisor-toggle',
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    const unlocked = { id: 'jade_bamboo', unlocked: true };
    act(() => tree.update(page({ skins: [...view.skins, unlocked] })));
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(view)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('装备顾问展开后每秒心跳零重绘，库存和装备变化才刷新建议', () => {
  const clock = testClock();
  const render = spyOn(GearAdvisorPanel, 'type');
  const derive = spyOn(gearAdvisor, 'deriveGearAdvisor');
  const bag = [
    {
      id: 1,
      slot: 'robe',
      element: 2,
      quality: 0,
      realm: 1,
      base: { stat: 'vigor', val: 18 },
    },
  ];
  const equip = { robe: 1 };
  const rules = { max_bag: 40 };
  function Parent({ stone, gear }) {
    const now = useWendaoNow();
    const view = gearAdvisor.gearAdvisorView({
      info: { equip: rules, balance: now },
      hero: {
        now,
        exp: now,
        cave: { forge: 1 },
        equip,
        gear_bag: gear,
        essence: 12,
        equip_summary: { score: now },
      },
      res: { stone, ore: 40, herb: now },
      rare: { zhuguo: now },
    });
    return (
      <>
        <time>{now}</time>
        <GearAdvisorPanel {...view} />
      </>
    );
  }
  const page = (stone, gear = bag) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} gear={gear} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(79));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'gear-advisor-' + id });
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => byId('toggle').props.onClick());
    const report = byId('report').props;
    expect(JSON.stringify(tree.toJSON())).toContain('1 short');
    expect(render).toHaveBeenCalled();
    render.mockClear();
    for (let sec = 1; sec <= 3; sec++) {
      clock.tick(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + sec),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(report);
    }
    act(() => tree.update(page(80)));
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.gearAdvisor.ready'),
    );
    act(() => tree.update(page(80, [{ ...bag[0], enhance: 5 }])));
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('wendao.gearSetCodex.maxed'),
    );
    expect(render).toHaveBeenCalledTimes(2);
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('兽苑倒计时每秒推进，御兽引契折叠和展开都零重绘，食盒保留选择', async () => {
  const clock = testClock();
  const render = spyOn(BeastLureCard, 'type');
  let reads = 0;
  const dailyApi = {
    async get() {
      reads++;
      return {
        data: {
          day: '2026-12-25',
          done: false,
          probes: [],
          solves: 0,
          milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
        },
      };
    },
    post: noOp,
    onRefresh: noOp,
  };
  function Yard() {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <BeastLureCard
          get={dailyApi.get}
          post={dailyApi.post}
          onRefresh={dailyApi.onRefresh}
          busy={false}
          solves={0}
        />
      </>
    );
  }
  let tree;
  try {
    await act(async () => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Yard />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({ className: 'wd-lure-toggle' });
    for (const open of [false, true]) {
      if (open) {
        await act(async () => toggle.props.onClick());
        act(() =>
          tree.root
            .findByProps({ className: 'wd-lure-tiles' })
            .findAllByType('button')[2]
            .props.onClick(),
        );
      }
      const slots = tree.root.findAll(
        (node) => node.props['data-slot'] != null,
      );
      expect(slots).toHaveLength(open ? 4 : 0);
      const before = slots.map((slot) => slot.props);
      if (open) expect(before[0]['data-element']).toBe(2);
      const header = toggle.props;
      expect(clock.listeners.size).toBe(1);
      render.mockClear();
      clock.tick(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(toggle.props).toBe(header);
      slots.forEach((slot, i) => expect(slot.props).toBe(before[i]));
      expect(reads).toBe(open ? 1 : 0);
    }
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('坊市顾问展开后共享时钟心跳零重绘，快照改变才重算', () => {
  const clock = testClock();
  const sect = {
    founded: true,
    buildings: [{ key: 'hall', level: 2 }],
    res: { stone: 1000, herb: 100 },
  };
  const market = {
    rules: { min_hall: 2, max_listings: 6, tax_pct: 5, max_price: 10000000 },
    listings: [{ id: 1, goods: 'herb', count: 10, price: 50 }],
    mine: [],
    offers: [],
  };
  const render = spyOn(SectMarketAdvisorPanel, 'type');
  function Parent({ changed }) {
    const now = useWendaoNow();
    const view = marketAdvisorView({
      sect: changed ? { ...sect, res: { ...sect.res, herb: 101 } } : sect,
      market,
    });
    return (
      <>
        <time>{now}</time>
        <SectMarketAdvisorPanel {...view} />
      </>
    );
  }
  const page = (changed = false) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent changed={changed} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-market-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const before = render.mock.calls.length;
    clock.tick();
    clock.tick();
    expect(render).toHaveBeenCalledTimes(before);
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    act(() => tree.update(page(true)));
    expect(render).toHaveBeenCalledTimes(before + 1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('打坐顾问折叠时不派生，展开后父级每秒心跳零重绘，静态快照变化才更新', () => {
  const clock = testClock();
  const render = spyOn(MeditationAdvisorPanel, 'type');
  const derive = spyOn(meditationAdvisor, 'deriveMeditationAdvisor');
  const meditation = {
    available: [true, true, true, true, false, false],
    rates: [80, 90, 100, 110, 120, 130],
    active: { region: 2, base_rate: 100, rate: 175, bonus_pct: 75 },
  };
  const hero = {
    realm: 1,
    layer: 3,
    exp: 200,
    sheet: {
      rate: [
        { key: 'base', n: 50 },
        { key: 'realm', n: 2 },
      ],
    },
  };
  function Parent({ heroSnapshot }) {
    const value = useWendaoNow();
    return (
      <>
        <time>{value}</time>
        <MeditationAdvisorPanel
          hero={heroSnapshot}
          meditation={meditation}
          region={2}
          travel={false}
        />
      </>
    );
  }
  const page = (exp) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent heroSnapshot={{ ...hero, exp }} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(200));
    });
    const panel = tree.root.findByProps({
      'data-testid': 'meditation-advisor-panel',
    });
    render.mockClear();
    clock.tick();
    expect(render).toHaveBeenCalledTimes(0);
    act(() => tree.update(page(201)));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => panel.findByType('button').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = panel.findByProps({
      'data-testid': 'meditation-advisor-report',
    }).props;
    const start = clock.getSnapshot();
    render.mockClear();
    for (let second = 1; second <= 3; second++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(start + second),
      ]);
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(
        panel.findByProps({ 'data-testid': 'meditation-advisor-report' }).props,
      ).toBe(report);
    }
    act(() => tree.update(page(202)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => panel.findByType('button').props.onClick());
    act(() => tree.update(page(203)));
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    derive.mockRestore();
    render.mockRestore();
    act(() => tree?.unmount());
  }
  expect(clock.listeners.size).toBe(0);
});

test('游历顾问展开后每秒心跳零重绘，归来和图鉴更新会刷新路线', () => {
  const clock = testClock();
  const render = spyOn(TravelAdvisorPanel, 'type');
  const derive = spyOn(travelAdvisor, 'deriveTravelAdvisor');
  const available = [true, true];
  const rates = [
    { exp: 55, res: { stone: 24, herb: 12, ore: 6 } },
    { exp: 57.5, res: { stone: 48, herb: 24, ore: 12 } },
  ];
  const before = [
    { region: 0, found: 2 },
    { region: 1, found: 1 },
  ];
  const after = [{ region: 0, found: 3 }, before[1]];
  function Parent({ traveling, pages }) {
    const now = useWendaoNow();
    const view = travelAdvisor.travelAdvisorView({
      region: 0,
      travel: {
        now,
        available,
        rates,
        active: traveling ? { region: 0, elapsed: now - 1700000000 } : null,
      },
      atlas: { regions: pages },
    });
    return (
      <>
        <time>{now}</time>
        <TravelAdvisorPanel {...view} />
      </>
    );
  }
  const page = (traveling, pages) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent traveling={traveling} pages={pages} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(true, before));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'travel-advisor-' + id });
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => byId('toggle').props.onClick());
    const report = byId('report').props;
    expect(render).toHaveBeenCalled();
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.travelAdvisor.finishing'),
    );
    render.mockClear();
    for (let sec = 1; sec <= 3; sec++) {
      clock.tick(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + sec),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(report);
    }
    act(() => tree.update(page(false, before)));
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.travelAdvisor.priority', { n: 1 }),
    );
    act(() => tree.update(page(false, after)));
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.travelAdvisor.priority', { n: 2 }),
    );
    expect(render).toHaveBeenCalledTimes(2);
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('珍宝阁顾问展开后父级每秒更新，面板零重绘，静态余额变化才重算', () => {
  const clock = testClock();
  const render = spyOn(SectShopAdvisorPanel, 'type');
  const derive = spyOn(shopAdvisor, 'deriveSectShopAdvisor');
  const prices = [{ id: 'pill_qi', price: 0.2 }];
  const pills = {};
  function Parent({ balance }) {
    const now = useWendaoNow();
    const view = shopAdvisor.sectShopAdvisorView({
      info: { balance, shop: { enabled: true, items: prices } },
      sect: { founded: false, pills, now, res: { stone: 50, herb: now } },
      hero: { treasure_shop: shop },
    });
    return (
      <>
        <time>{now}</time>
        <SectShopAdvisorPanel {...view} />
      </>
    );
  }
  const page = (balance) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent balance={balance} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(0));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-shop-advisor-toggle',
    });
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'sect-shop-advisor-report',
    });
    const props = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).toHaveBeenCalledTimes(0);
    expect(report.props).toBe(props);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(0.2)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(derive.mock.results[1].value[1].rows[0].max).toBe(1);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('渡劫面板的每秒心跳不重绘四象护阵，折叠不读盘，展开保留雷门相位', async () => {
  const clock = testClock();
  const render = spyOn(TribulationWardCard, 'type');
  let reads = 0;
  const wardApi = {
    async get() {
      reads++;
      return {
        data: {
          day: '2026-12-25',
          initial: [3, 2, 2, 3],
          par: 3,
          done: false,
          solves: 0,
          milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
        },
      };
    },
    post: noOp,
  };
  function Trial() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <TribulationPanel
          realm={1}
          now={now}
          view={{ trials: [{ temper: 0, strike: 0 }] }}
          wardApi={wardApi}
          onWardRefresh={noOp}
        />
      </>
    );
  }
  let tree;
  try {
    await act(async () => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Trial />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({ className: 'wd-ward-toggle' });
    for (const open of [false, true]) {
      if (open) {
        await act(async () => toggle.props.onClick());
        act(() => tree.root.findByProps({ 'data-seal': 0 }).props.onClick());
      }
      const gates = tree.root.findAll(
        (node) => node.props['data-phase'] != null,
      );
      expect(gates.map((gate) => gate.props['data-phase'])).toEqual(
        open ? [0, 3, 2, 3] : [],
      );
      const before = gates.map((gate) => gate.props);
      const header = toggle.props;
      expect(clock.listeners.size).toBe(1);
      render.mockClear();
      clock.tick(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(toggle.props).toBe(header);
      gates.forEach((gate, i) => expect(gate.props).toBe(before[i]));
      expect(reads).toBe(open ? 1 : 0);
    }
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('远征顾问只按宗门快照判断伤愈，展开后每秒心跳零重绘', () => {
  const clock = testClock();
  const at = clock.getSnapshot();
  const render = spyOn(ExpeditionAdvisorPanel, 'type');
  const derive = spyOn(expeditionAdvisor, 'deriveExpeditionAdvisor');
  const sect = {
    founded: true,
    buildings: [{ key: 'hall', level: 3 }],
    disciples: [
      { id: 1, realm: 1, combat_power: 60 },
      { id: 2, realm: 1, combat_power: 55, injured: at + 1 },
    ],
    expedition: {
      runs_today: 0,
      sites: [{ key: 'ember_ruin', unlocked: true }],
    },
  };
  function Parent({ snapshotAt }) {
    const now = useWendaoNow();
    const snapshot = { ...sect, now: snapshotAt, res: { stone: now } };
    return (
      <>
        <time>{now}</time>
        <ExpeditionAdvisorPanel
          {...expeditionAdvisor.expeditionAdvisorView(snapshot, [])}
        />
      </>
    );
  }
  const page = (snapshotAt) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshotAt={snapshotAt} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(at));
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'expedition-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[0].value.recommendation).toBeNull();
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([String(at + 3)]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(at + 1)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(derive.mock.results[1].value.recommendation.team.power).toBe(115);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('灵树顾问折叠零派生，展开后每秒心跳零重绘，灵露到账和升级才刷新', () => {
  const clock = testClock();
  const render = spyOn(SpiritTreeAdvisorPanel, 'type');
  const derive = spyOn(spiritTreeAdvisor, 'deriveSpiritTreeAdvisor');
  const snapshot = {
    charges: 0,
    max_charges: 12,
    recharge_seconds: 1800,
    next_charge_at: 1700000060,
    total_shakes: 4,
    level: 1,
    max_level: 10,
    exp: 4,
    exp_need: 5,
    pity: 1,
    pity_limit: 10,
    today: 1,
    pool: {
      common_pct: 72,
      spirit_pct: 24,
      gold_pct: 4,
      yield_pct: 100,
      rare: ['zhuguo'],
    },
    dew: { claimed_today: false, streak: 2 },
  };
  const page = (tree) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <SpiritTree tree={tree} fallbackNow={1700000000} act={noOp} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'spirit-tree-advisor-toggle',
    });
    expect(clock.listeners.size).toBe(1);
    render.mockClear();
    clock.tick(1);
    expect(JSON.stringify(tree.toJSON())).toContain('0:59');
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick(1);
    clock.tick(1);
    expect(render).toHaveBeenCalledTimes(0);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('No dew available');
    clock.tick(57);
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('Ready to shake');
    clock.tick(1);
    expect(render).toHaveBeenCalledTimes(1);
    act(() => {
      tree.update(
        page({ ...snapshot, total_shakes: 5, level: 2, exp: 0, exp_need: 10 }),
      );
    });
    expect(render).toHaveBeenCalledTimes(2);
    expect(derive).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(tree.toJSON())).toContain('Spirit tree 2/10');
    act(() => toggle.props.onClick());
    act(() => tree.update(page(snapshot)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('功课顾问折叠零派生，心跳不重绘，功课、契约、库存和身份分别更新一次', () => {
  const clock = testClock();
  const render = spyOn(SectDailyAdvisorPanel, 'type');
  const derive = spyOn(dailyAdvisor, 'deriveSectDailyAdvisor');
  const day = '2023-11-14';
  const daily = {
    day,
    tasks: [{ key: 'water', have: 1, need: 2, claimed: false }],
    reward: { stone: 60, herb: 30, rep: 2 },
    chest: false,
  };
  const book = { day, tasks: [], bounties: [], spar_wins: 1 };
  const rules = {
    daily_merit: 20,
    donate_rate: { stone: 20, herb: 10, ore: 5 },
  };
  function Parent({ sheet, contracts, stone, identity }) {
    const second = useWendaoNow();
    return (
      <>
        <time>{second}</time>
        <SectDailyAdvisorPanel
          {...dailyAdvisor.sectDailyAdvisorView({
            sect: { daily: sheet, res: { stone, rep: second } },
            standing: { identity, realm: 1, path: { sect: 'tianjian' } },
            hero: { exp: second },
            rules,
            book: contracts,
            snapshotAt: second,
          })}
        />
      </>
    );
  }
  const page = (sheet, contracts, stone, identity = 'disciple') => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent {...{ sheet, contracts, stone, identity }} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(daily, book, 39));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-daily-advisor-toggle',
    });
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[0].value.donation.merit).toBe(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(clock.listeners.size).toBe(1);
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(render).toHaveBeenCalledTimes(0);
    expect(derive).toHaveBeenCalledTimes(1);

    const ready = { ...daily, tasks: [{ ...daily.tasks[0], have: 2 }] };
    const wins = { ...book, spar_wins: 3 };
    act(() => tree.update(page(ready, book, 39)));
    expect(derive.mock.results[1].value.claimable.merit).toBe(20);
    act(() => tree.update(page(ready, wins, 39)));
    expect(derive.mock.results[2].value.mirror.remaining).toBe(0);
    act(() => tree.update(page(ready, wins, 40)));
    expect(derive.mock.results[3].value.donation.merit).toBe(2);
    act(() => tree.update(page(ready, wins, 40, 'loose')));
    expect(derive.mock.results[4].value.donation).toBeNull();
    expect(render).toHaveBeenCalledTimes(4);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(daily, book, 40)));
    expect(derive).toHaveBeenCalledTimes(5);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('道途顾问折叠不计算，展开后父级秒钟更新不重绘，切磋胜场变化才更新', () => {
  const clock = testClock();
  const render = spyOn(SectPathAdvisorPanel, 'type');
  const derive = spyOn(pathAdvisor, 'deriveSectPathAdvisor');
  const sects = [{ id: 'tianjian' }];
  const book = {
    day: '2026-12-25',
    trials: {},
    bounties: [],
    spar_limit: 3,
    spar_wins: 1,
  };
  function Parent({ snapshot }) {
    const second = useWendaoNow();
    return (
      <>
        <time>{second}</time>
        <SectPathAdvisorPanel
          {...pathAdvisor.sectPathAdvisorView({
            sect: { res: { stone: 1000 }, power: second },
            standing: {
              identity: 'loose',
              realm: 2,
              path: { left: 1700000000 },
            },
            world: { trial_tries: 5, contract_tries: 2, balance: second },
            hero: { exp: second },
            snapshotAt: second,
            rules: {
              sects,
              found_realm: 2,
              found_cost: 1000,
              rejoin_wait: 604800,
            },
            book: snapshot,
          })}
        />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(book));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-path-advisor-toggle',
    });
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[0].value.loose.until).toBe(1700604800);
    const report = () =>
      tree.root.findByProps({ 'data-testid': 'sect-path-advisor-report' })
        .props;
    const before = report();
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).toHaveBeenCalledTimes(0);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report()).toBe(before);
    act(() => tree.update(page({ ...book, spar_wins: 3 })));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(derive.mock.results[1].value.spar.remaining).toBe(0);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(book)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('丹炉顾问折叠零派生，展开后隔离心跳，只跟随开炉快照变化', () => {
  const clock = testClock();
  const render = spyOn(FurnaceAdvisorPanel, 'type');
  const derive = spyOn(furnaceAdvisor, 'deriveFurnaceAdvisor');
  const rules = {
    fires: [{ key: 'steady', time_pct: 100, score: 0, explode: 0 }],
    recipes: [
      {
        id: 'cuiti',
        furnace: 1,
        hours: 1,
        graded: true,
        cost: { stone: 80, herb: 160 },
        yield: 2,
        effect: [2, 3, 4],
      },
    ],
    grade_mid: 70,
    grade_high: 110,
    furnace_score: 4,
  };
  function Parent({ herb, furnace, occupied }) {
    const now = useWendaoNow();
    const view = furnaceAdvisor.furnaceAdvisorView({
      info: { elixir: rules, balance: now },
      hero: {
        now,
        cave: { furnace, den: now },
        realm: 0,
        furnaces: occupied ? [{ end: now + 10 }] : [],
        rate: now,
      },
      res: { stone: 160, herb },
    });
    return (
      <>
        <time>{now}</time>
        <FurnaceAdvisorPanel {...view} />
      </>
    );
  }
  const page = (herb, furnace = 1, occupied = false) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent herb={herb} furnace={furnace} occupied={occupied} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(150));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'furnace-advisor-' + id });
    clock.tick();
    act(() => tree.update(page(159)));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => byId('toggle').props.onClick());
    const report = byId('report').props;
    expect(JSON.stringify(tree.toJSON())).toContain('1 short');
    render.mockClear();
    for (let sec = 2; sec <= 4; sec++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + sec),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(report);
    }
    act(() => tree.update(page(160)));
    expect(tree.root.findByType('article').props['data-best']).toBe(true);
    act(() => tree.update(page(160, 2)));
    expect(JSON.stringify(tree.toJSON())).toContain('Low 62%');
    act(() => tree.update(page(160, 2, true)));
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.furnaceAdvisor.full'),
    );
    expect(render).toHaveBeenCalledTimes(3);
    expect(derive).toHaveBeenCalledTimes(4);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('周天冲穴顾问折叠零派生，展开后仅跟随经脉、库存、境界、斗法状态和规则变动', () => {
  const clock = testClock();
  const render = spyOn(MeridianAdvisorPanel, 'type');
  const derive = spyOn(meridianAdvisor, 'deriveMeridianAdvisor');
  function Parent({ levels, stone, essence, realm, battle, rules }) {
    const now = useWendaoNow();
    const view = meridianView({
      info: { journey: rules },
      hero: { now, exp: now, meridians: levels, essence, realm, battle },
      res: { stone, herb: now, essence: now },
    });
    return (
      <>
        <time>{now}</time>
        <MeridianAdvisorPanel {...view} />
      </>
    );
  }
  const props = {
    levels: { ren: 1 },
    stone: 119,
    essence: 14,
    realm: 0,
    rules: meridianRules,
  };
  const page = () => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent {...props} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  const byId = (id) =>
    tree.root.findByProps({ 'data-testid': 'meridian-advisor-' + id });
  try {
    act(() => {
      tree = create(page());
    });
    clock.tick();
    props.stone = 120;
    act(() => tree.update(page()));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => byId('toggle').props.onClick());
    const report = byId('report').props;
    expect(render).toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    for (let i = 1; i <= 3; i++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000001 + i),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).toHaveBeenCalledTimes(0);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(report);
    }
    for (const [key, value] of [
      ['essence', 15],
      ['stone', 500],
      ['realm', 1],
      ['battle', { token: 'active' }],
      ['battle', null],
      ['levels', { ren: 1, du: 1 }],
      [
        'rules',
        { meridian: { specs: meridianRules.meridian.specs.slice(0, 2) } },
      ],
    ]) {
      props[key] = value;
      render.mockClear();
      derive.mockClear();
      act(() => tree.update(page()));
      expect(render, key).toHaveBeenCalledTimes(1);
      expect(derive, key).toHaveBeenCalledTimes(1);
      clock.tick();
      expect(render, key).toHaveBeenCalledTimes(1);
      expect(derive, key).toHaveBeenCalledTimes(1);
    }
    expect(JSON.stringify(tree.toJSON())).toContain('Total levels 2 / 6');
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('营造顾问折叠零派生，展开后心跳零重绘，库存或建筑变化只刷新一次', () => {
  const clock = testClock();
  const render = spyOn(SectBuildAdvisorPanel, 'type');
  const derive = spyOn(buildAdvisor, 'deriveSectBuildAdvisor');
  function Parent({ stone, level }) {
    const now = useWendaoNow();
    const view = buildAdvisor.sectBuildAdvisorView({
      founded: true,
      now,
      res: { stone },
      rare: { lotus: now },
      buildings: [
        { key: 'hall', level: 2 },
        { key: 'mine', level },
        {
          key: 'field',
          level: 1,
          status: 'upgrading',
          remaining: 1700000002 - now,
        },
      ],
      grand_array: { level: 0, switch_at: now },
    });
    return (
      <>
        <time>{now}</time>
        <SectBuildAdvisorPanel {...view} />
      </>
    );
  }
  const page = (stone, level) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} level={level} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(0, 0));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-toggle',
    });
    clock.tick();
    act(() => tree.update(page(119, 0)));
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const mine = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-mine',
    });
    expect(mine.props['data-status']).toBe('short');
    const field = tree.root.findByProps({
      'data-testid': 'sect-build-advisor-field',
    });
    expect(field.props['data-status']).toBe('upgrading');
    const props = mine.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).toHaveBeenCalledTimes(0);
    expect(mine.props).toBe(props);
    expect(field.props['data-status']).toBe('upgrading');
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(120, 0)));
    expect(mine.props['data-status']).toBe('ready');
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => tree.update(page(120, 1)));
    expect(mine.props['data-status']).toBe('short');
    clock.tick();
    expect(render).toHaveBeenCalledTimes(2);
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('活跃宝箱顾问折叠不派生，父级心跳零重绘，分数、来源和领箱变更各刷新一次', () => {
  const clock = testClock();
  const render = spyOn(ActivityAdvisorPanel, 'type');
  const derive = spyOn(activityAdvisor, 'deriveActivityAdvisor');
  const view = {
    day: '2026-12-24',
    points: 30,
    max_points: 100,
    sources: [{ key: 'daily', each: 15, points: 30, max_points: 45 }],
    tiers: [
      {
        tier: 0,
        threshold: 30,
        claimed: false,
        claimable: true,
        reward: { stone: 80, herb: 40 },
      },
    ],
  };
  function Parent({ snapshot }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <ActivityChestsBar
          view={{ ...snapshot }}
          busy={time % 2 === 0}
          act={noOp}
        />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(view));
    });
    act(() =>
      tree.root.findByProps({ 'aria-expanded': false }).props.onClick(),
    );
    const toggle = tree.root.findByProps({
      'data-testid': 'activity-advisor-toggle',
    });
    expect(render.mock.calls[0][0]).toEqual(view);
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(clock.listeners.size).toBe(1);
    render.mockClear();
    for (let i = 0; i < 3; i++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000002 + i),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(derive).toHaveBeenCalledTimes(1);
    }
    const score = { ...view, points: 45 };
    const task = { ...score, sources: [{ ...view.sources[0], points: 45 }] };
    const claim = {
      ...task,
      tiers: [{ ...view.tiers[0], claimed: true, claimable: false }],
    };
    for (const update of [score, task, claim]) {
      render.mockClear();
      derive.mockClear();
      act(() => tree.update(page(update)));
      expect(render).toHaveBeenCalledTimes(1);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(derive.mock.calls[0][0]).toEqual(update);
    }
    act(() => toggle.props.onClick());
    derive.mockClear();
    act(() => tree.update(page(view)));
    expect(derive).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('珍宝阁顾问折叠不派生，展开后时钟心跳零重绘，图鉴快照改变才刷新', () => {
  const clock = testClock();
  const render = spyOn(TreasurePavilionAdvisorPanel, 'type');
  const derive = spyOn(treasureAdvisor, 'deriveTreasurePavilionAdvisor');
  const relics = ['iron_plate'];
  const pills = { qi: 95 };
  function Parent({ changed = false }) {
    const now = useWendaoNow();
    const stone = changed ? 101 : 100;
    const view = treasureAdvisor.treasureAdvisorView({
      hero: { relics, treasure_shop: shop, now },
      res: { stone },
      pills,
    });
    return (
      <>
        <time>{now}</time>
        <TreasurePavilion
          shop={shop}
          stone={stone}
          onAction={noOp}
          advisorSnapshot={view}
        />
      </>
    );
  }
  const page = (changed = false) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent changed={changed} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page());
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'treasure-advisor-toggle',
    });
    const panel = tree.root.findByType(TreasurePavilionAdvisorPanel);
    expect(panel.props).not.toHaveProperty('now');
    expect(panel.props).not.toHaveProperty('hero');
    render.mockClear();
    clock.tick(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(0);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    for (let i = 0; i < 3; i += 1) {
      clock.tick(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000002 + i),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(derive).toHaveBeenCalledTimes(1);
    }
    act(() => tree.update(page(true)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('属性顾问折叠时零派生，展开后忽略心跳，属性、来源与境界分别刷新一次', () => {
  const clock = testClock();
  const render = spyOn(StatAdvisorPanel, 'type');
  const derive = spyOn(statAdvisor, 'deriveStatAdvisor');
  const hero = {
    realm: 0,
    sheet: { hp: [{ key: 'layer', n: 5 }] },
    fight_mods: { vigor: 5 },
    tribulation: { trials: [{ seal: {} }] },
  };
  function Parent({ snapshot }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <StatSheet hero={{ ...snapshot, now, exp: now, rate: now }} />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(hero));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'stat-advisor-' + id });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(1);
    act(() => byId('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = byId('report').props;
    render.mockClear();
    for (let i = 2; i <= 4; i++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + i),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).not.toHaveBeenCalled();
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(report);
    }
    const changed = { ...hero, fight_mods: { vigor: 20, damage: 2 } };
    act(() => tree.update(page(changed)));
    expect(byId('report').findByType('b').children).toEqual(['28']);
    expect(derive).toHaveBeenCalledTimes(2);
    const parts = { ...changed, sheet: { hp: [{ key: 'spring', n: 5 }] } };
    act(() => tree.update(page(parts)));
    expect(
      byId('report').findByProps({ 'data-source': 'spring' }),
    ).toBeTruthy();
    expect(derive).toHaveBeenCalledTimes(3);
    act(() => tree.update(page({ ...parts, realm: 1 })));
    expect(byId('report').findByProps({ 'data-source': 'seals' })).toBeTruthy();
    expect(derive).toHaveBeenCalledTimes(4);
    expect(render).toHaveBeenCalledTimes(3);
    act(() => byId('toggle').props.onClick());
    act(() => tree.update(page(hero)));
    expect(derive).toHaveBeenCalledTimes(4);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('镇魔顾问折叠零派生，父级心跳零重绘，仅战况、出击资格和阵容变更刷新', () => {
  const clock = testClock();
  const render = spyOn(AllianceBossAdvisorPanel, 'type');
  const derive = spyOn(bossAdvisor, 'deriveAllianceBossAdvisor');
  const day = '2026-12-28';
  const initial = {
    day,
    member: { attack_day: '' },
    boss: {
      kind: 'spirit_tide',
      hp: 1000,
      max_hp: 1000,
      my_attacks: 0,
      other_attackers: 0,
    },
    selectedDisciples: [{ id: 1, combat_power: 10, element: 0 }],
  };
  function Parent(props) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <AllianceBossPanel {...props} t={i18n.t.bind(i18n)} />
      </>
    );
  }
  const page = (props) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent {...props} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'alliance-boss-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    act(() =>
      tree.update(
        page({
          ...initial,
          member: { ...initial.member, contribution: 50 },
        }),
      ),
    );
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    let props = initial;
    for (const [change, expected] of [
      [{ boss: { ...initial.boss, hp: 900 } }, { hpPct: 90 }],
      [
        { boss: { ...initial.boss, hp: 900, other_attackers: 2 } },
        { hit: { bonus: 20, expected: 2007 / 21 } },
      ],
      [
        { selectedDisciples: [{ id: 1, combat_power: 20, element: 0 }] },
        { hit: { baseLow: 144 } },
      ],
      [{ member: { attack_day: day } }, { remaining: 6, today: 0 }],
      [
        {
          boss: { ...initial.boss, hp: 900, my_attacks: 1, other_attackers: 2 },
        },
        { personal: { target: 3, gap: 2 } },
      ],
    ]) {
      render.mockClear();
      derive.mockClear();
      props = { ...props, ...change };
      act(() => tree.update(page(props)));
      clock.tick();
      expect(render).toHaveBeenCalledTimes(1);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(derive.mock.results[0].value).toMatchObject(expected);
    }
    act(() => toggle.props.onClick());
    act(() => tree.update(page(initial)));
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('九宫封印折叠零派生与请求，展开选牌后每秒心跳不重绘或重新读盘', async () => {
  const clock = testClock();
  const render = spyOn(TowerSealCard, 'type');
  const derive = spyOn(towerSeal, 'replayTowerSeal');
  let reads = 0;
  const get = async () => {
    reads++;
    return {
      data: {
        day: '2026-12-25',
        initial: [1, 8, 3, 6, 7, 5, 4, 9, 2],
        par: 3,
        done: false,
        solves: 0,
        milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
      },
    };
  };
  function Tower() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <TowerSealCard get={get} post={noOp} onRefresh={noOp} busy={false} />
      </>
    );
  }
  let tree;
  try {
    await act(async () => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Tower />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({ className: 'wd-tseal-toggle' });
    for (const open of [false, true]) {
      if (open) {
        await act(async () => toggle.props.onClick());
        act(() => tree.root.findByProps({ 'data-cell': 0 }).props.onClick());
      }
      const cells = tree.root.findAll(
        (node) => node.props['data-cell'] != null,
      );
      expect(cells).toHaveLength(open ? 9 : 0);
      if (open) expect(cells[0].props['aria-pressed']).toBe(true);
      if (open) expect(derive).toHaveBeenCalled();
      else expect(derive).not.toHaveBeenCalled();
      derive.mockClear();
      const before = cells.map((node) => node.props);
      const header = toggle.props;
      expect(clock.listeners.size).toBe(1);
      render.mockClear();
      clock.tick(1);
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(derive).not.toHaveBeenCalled();
      expect(toggle.props).toBe(header);
      cells.forEach((cell, i) => expect(cell.props).toBe(before[i]));
      expect(reads).toBe(open ? 1 : 0);
    }
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('议价顾问折叠零派生，重建同值报盘和每秒心跳零重绘，报价、耐心、余额与摊次独立刷新', () => {
  const clock = testClock();
  const render = spyOn(HaggleAdvisorPanel, 'type');
  const derive = spyOn(haggleAdvisor, 'deriveHaggleAdvisor');
  const offer = {
    slot: 0,
    goods: 'ore',
    count: 60,
    list_price: 120,
    current_price: 102,
    patience: 2,
    status: 'open',
    hint: 'room',
  };
  function Parent({ item, stone, day }) {
    const now = useWendaoNow();
    const sect = {
      founded: true,
      now,
      res: { stone, herb: now },
      haggle_booth: { day, items: [{ ...item }] },
    };
    return (
      <>
        <time>{now}</time>
        <HaggleBoothPanel sect={sect} busy={false} act={() => {}} />
      </>
    );
  }
  const page = (item, stone = 120, day = '2026-12-25') => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent item={item} stone={stone} day={day} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(offer));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'haggle-advisor-toggle',
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'haggle-advisor-report',
    });
    const before = report.props;
    render.mockClear();
    act(() => tree.update(page({ ...offer, floor_price: 78 })));
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    const cheaper = { ...offer, current_price: 96 };
    const last = { ...cheaper, patience: 1 };
    const bought = { ...last, status: 'bought', floor_price: 75 };
    act(() => tree.update(page(cheaper)));
    expect(derive.mock.results[1].value.stalls[0].saved).toBe(24);
    act(() => tree.update(page(last)));
    expect(derive.mock.results[2].value.stalls[0].advice.action).toBe('buy');
    act(() => tree.update(page(last, 95)));
    expect(derive.mock.results[3].value.stalls[0].short).toBe(1);
    act(() => tree.update(page(bought, 95)));
    expect(derive.mock.results[4].value.remaining).toBe(0);
    act(() => tree.update(page(bought, 95, '2026-12-26')));
    act(() =>
      tree.update(page({ ...bought, floor_price: 76 }, 95, '2026-12-26')),
    );
    expect(derive.mock.results[6].value.stalls[0].floor).toEqual([76, 76]);
    act(() => tree.update(page(cheaper)));
    act(() => tree.update(page({ ...cheaper, hint: 'near' })));
    expect(derive.mock.results[8].value.stalls[0].floor).toEqual([78, 80]);
    expect(render).toHaveBeenCalledTimes(8);
    expect(derive).toHaveBeenCalledTimes(9);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(offer)));
    expect(derive).toHaveBeenCalledTimes(9);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('授业顾问折叠不派生，表单心跳不重绘，师承、次数与库存变化各刷新一次', () => {
  const clock = testClock();
  const at = clock.getSnapshot();
  const render = spyOn(MentorAdvisorPanel, 'type');
  const derive = spyOn(mentorAdvisor, 'deriveMentorAdvisor');
  const disciples = [
    { id: 1, name: [0, 1, 2], realm: 2, layer: 2, exp: 75 },
    { id: 2, name: [1, 1, 2], realm: 1, layer: 1, exp: 20, injured: at + 1 },
  ];
  const teaching = {
    day: '2023-11-14',
    taught_today: false,
    preview: {
      dao_exp: 300,
      exp: 80,
      insight_max: 10,
      morale_hours: 24,
      relief_minutes: 30,
      stone: 30,
      herb: 12,
    },
  };
  function Parent({ snapshot }) {
    const second = useWendaoNow();
    const sect = {
      founded: true,
      now: at,
      disciples,
      mentor_teaching: teaching,
      ...snapshot,
      res: { stone: snapshot.stone, ore: second },
    };
    return (
      <>
        <time>{second}</time>
        <MentorTeachingPanel
          sect={sect}
          lineage={{ teachers: snapshot.teachers, busy: [] }}
          now={second}
        />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page({ stone: 20 }));
    });
    clock.tick();
    act(() => tree.update(page({ stone: 50 })));
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'mentor-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[0].value.rows[1].injury).toBe(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([String(at + 3)]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    const teachers = [{ id: 1, students: [] }];
    act(() => tree.update(page({ stone: 50, teachers })));
    expect(derive.mock.results[1].value.lineage.free).toBe(2);
    act(() => tree.update(page({ stone: 70, teachers })));
    expect(derive.mock.results[2].value.stoneAfter).toBe(100);
    const healed = { stone: 70, teachers, now: at + 1 };
    act(() => tree.update(page(healed)));
    expect(derive.mock.results[3].value.rows[1].injury).toBe(0);
    const next = {
      ...healed,
      disciples: [
        disciples[0],
        { ...disciples[1], teacher_id: 1, generation: 2 },
      ],
    };
    act(() => tree.update(page(next)));
    expect(derive.mock.results[4].value.lineage.free).toBe(1);
    const taught = {
      ...next,
      mentor_teaching: { ...teaching, taught_today: true },
    };
    act(() => tree.update(page(taught)));
    expect(derive.mock.results[5].value.remaining).toBe(0);
    expect(render).toHaveBeenCalledTimes(5);
    expect(derive).toHaveBeenCalledTimes(6);
    act(() => toggle.props.onClick());
    act(() => tree.update(page({})));
    expect(derive).toHaveBeenCalledTimes(6);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('配装顾问折叠零派生，展开后只响应配装、背包和方案快照', () => {
  const clock = testClock();
  const render = spyOn(BuildAdvisorPanel, 'type');
  const derive = spyOn(journeyBuildAdvisor, 'deriveBuildAdvisor');
  const first = {
    id: 1,
    slot: 'robe',
    element: 3,
    base: { stat: 'vigor', val: 20 },
  };
  const second = {
    id: 2,
    slot: 'boots',
    element: 3,
    base: { stat: 'speed', val: 5 },
  };
  const arms = {
    weapons: ['sword'],
    skills: ['quake'],
    loadout: { weapons: ['sword'], skill: 'quake' },
  };
  function Parent({ snapshot }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <BuildWorkbench
          hero={{
            ...snapshot,
            arms: { ...arms, loadout: { ...arms.loadout } },
            equip_summary: { score: now },
            exp: now,
          }}
          info={{ equip: { max_bag: 40 }, day: now }}
        />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  const start = { gear_bag: [first], equip: {}, build_presets: [] };
  let tree;
  try {
    act(() => {
      tree = create(page(start));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'build-advisor-' + id });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    act(() => byId('toggle').props.onClick());
    const report = byId('report').props;
    render.mockClear();
    for (let sec = 2; sec <= 4; sec++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + sec),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).not.toHaveBeenCalled();
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(report);
    }
    const worn = { ...start, equip: { robe: 1 } };
    act(() => tree.update(page(worn)));
    expect(derive.mock.results.at(-1).value.current.modsScore).toBe(20);
    const bag = { ...worn, gear_bag: [first, second] };
    act(() => tree.update(page(bag)));
    expect(derive.mock.results.at(-1).value.suggestions[0].id).toBe(2);
    const saved = {
      ...bag,
      build_presets: [{ ...arms.loadout, name: 'Ember' }],
    };
    act(() => tree.update(page(saved)));
    expect(JSON.stringify(tree.toJSON())).toContain('Ember');
    expect(render).toHaveBeenCalledTimes(3);
    expect(derive).toHaveBeenCalledTimes(4);
    act(() => byId('toggle').props.onClick());
    act(() => tree.update(page(start)));
    expect(derive).toHaveBeenCalledTimes(4);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('星盘顾问折叠零派生，展开后心跳零重绘，只响应星盘、UTC 日期和相关资源', () => {
  const clock = testClock();
  const render = spyOn(AstrolabeAdvisorPanel, 'type');
  const derive = spyOn(astrolabeAdvisor, 'deriveAstrolabeAdvisor');
  const astrolabe = {
    day: '2027-01-04',
    week: '2027-W01',
    points: 1,
    tiers: [{ target: 3, reached: false, claimed: false }],
  };
  const res = { stone: 100, herb: 20, rep: 5 };
  const initial = {
    astrolabe,
    res,
    memberContribution: 7,
    utcDay: astrolabe.day,
  };
  function Parent(props) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <AllianceAstrolabePanel
          {...props}
          res={{ ...props.res, ore: now }}
          onRefresh={() => {}}
        />
      </>
    );
  }
  const page = (props) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent {...props} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'astrolabe-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    act(() => tree.update(page({ ...initial, busy: true })));
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);

    let props = initial;
    const near = { ...astrolabe, points: 2 };
    for (const [change, expected] of [
      [{ astrolabe: near }, { goal: { gap: 1 }, after: 1 }],
      [{ res: { ...res, stone: 50 } }, { balance: { stone: 130 } }],
      [{ res: { ...res, stone: 50, herb: 3 } }, { balance: { herb: 13 } }],
      [{ res: { stone: 50, herb: 3, rep: 0 } }, { balance: { rep: 3 } }],
      [{ memberContribution: 10 }, { balance: { contribution: 26 } }],
      [
        { astrolabe: { ...near, infused: true, participated: true } },
        { today: 0, remaining: 6, after: 0 },
      ],
      [{ utcDay: '2027-01-05' }, { advice: ['refresh'] }],
    ]) {
      render.mockClear();
      derive.mockClear();
      props = { ...props, ...change };
      act(() => tree.update(page(props)));
      clock.tick();
      expect(render).toHaveBeenCalledTimes(1);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(derive.mock.results[0].value).toMatchObject(expected);
    }
    act(() => toggle.props.onClick());
    act(() => tree.update(page(initial)));
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('灵宴顾问折叠零派生，父级每秒心跳零重绘，仅静态宴席或库存变化刷新', () => {
  const clock = testClock();
  const render = spyOn(BanquetAdvisorPanel, 'type');
  const derive = spyOn(banquetAdvisor, 'deriveBanquetAdvisor');
  const initial = {
    day: '2026-12-25',
    alliance: { level: 2 },
    resources: { stone: 120, herb: 80, ore: 4, rep: 10 },
    banquet: {
      day: '2026-12-25',
      count: 2,
      toasted: false,
      tiers: [
        { target: 3, reward: { stone: 60, herb: 15, rep: 6 } },
        { target: 5, reward: { stone: 100, herb: 25, rep: 10 } },
        { target: 8, reward: { stone: 160, herb: 40, rep: 16 } },
      ],
    },
  };
  function Parent({ snapshot }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <BanquetAdvisorPanel snapshot={{ ...snapshot, now }} />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    expect(clock.listeners.size).toBe(1);
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'banquet-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'banquet-advisor-report',
    });
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    act(() =>
      tree.update(
        page({
          ...initial,
          banquet: { ...initial.banquet, guests: [{ name: '云岫' }] },
        }),
      ),
    );
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(before);
    act(() =>
      tree.update(
        page({
          ...initial,
          resources: { ...initial.resources, stone: 121 },
        }),
      ),
    );
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(initial)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('仙盟悬赏顾问折叠零派生，展开后每秒心跳零重绘，榜单和库存更新各刷新一次', () => {
  const clock = testClock();
  const render = spyOn(BountyAdvisorPanel, 'type');
  const derive = spyOn(bountyAdvisor, 'deriveBountyAdvisor');
  const snapshot = {
    alliance: { id: 4 },
    week: '2026-W53',
    active: true,
    bounties: [
      {
        index: 0,
        kind: 'donate',
        target: 6,
        progress: 2,
        reward: { stone: 120, herb: 30, rep: 12 },
        contribution: 20,
      },
    ],
    inventory: { stone: 3 },
    members: [{ user_id: 2 }, { user_id: 3 }],
    self: 2,
    day: '2026-12-30',
    attackDay: '2026-12-29',
    assistUsed: 0,
    assistLimit: 3,
  };
  function Parent({ value }) {
    const tick = useWendaoNow();
    return (
      <>
        <time>{tick}</time>
        <BountyAdvisorPanel snapshot={value} />
      </>
    );
  }
  const page = (value) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent value={value} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'bounty-advisor-toggle',
    });
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(clock.listeners.size).toBe(1);
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    const updated = { ...snapshot, inventory: { stone: 4 } };
    act(() => tree.update(page(updated)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    const progress = [{ ...snapshot.bounties[0], progress: 3 }];
    act(() => tree.update(page({ ...updated, bounties: progress })));
    clock.tick();
    expect(render).toHaveBeenCalledTimes(2);
    expect(derive).toHaveBeenCalledTimes(3);
    act(() => toggle.props.onClick());
    act(() => tree.update(page({ ...snapshot, inventory: { stone: 5 } })));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('仙盟祈愿顾问折叠零派生，展开后心跳不重绘，祈愿或库存变化才刷新', () => {
  let now = Date.UTC(2026, 11, 25) / 1000;
  const listeners = new Set();
  const clock = {
    getSnapshot: () => now,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const snapshot = {
    wish: {
      day: '2026-12-25',
      wishes: [{ user_id: 2, kind: 'stone', boosts: 1 }],
      boost_used: 0,
      published: true,
      mine: { user_id: 1, kind: 'herb', boosts: 1 },
    },
    alliance: { id: 3 },
    self: 1,
    res: { stone: 100, herb: 20, rep: 4 },
  };
  const derive = spyOn(wishAdvisor, 'deriveWishAdvisor');
  function Parent({ value }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <AllianceWishPanel
          wish={value.wish}
          self={value.self}
          alliance={value.alliance}
          sectRes={value.res}
          utcDay={new Date(time * 1000).toISOString().slice(0, 10)}
          onRefresh={() => {}}
        />
      </>
    );
  }
  const page = (value) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent value={value} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const panel = () =>
      tree.root.findByProps({ 'data-testid': 'wish-advisor-panel' });
    const toggle = () =>
      panel().findByProps({ 'data-testid': 'wish-advisor-toggle' });
    const tick = () => {
      act(() => {
        now += 1;
        for (const listener of listeners) listener();
      });
      expect(tree.root.findByType('time').children).toEqual([String(now)]);
    };
    const collapsed = panel().props;
    tick();
    expect(panel().props).toBe(collapsed);
    expect(listeners.size).toBe(1);
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle().props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const before = panel().findByProps({
      'data-testid': 'wish-advisor-report',
    }).props;
    for (let second = 0; second < 3; second += 1) {
      tick();
      expect(listeners.size).toBe(1);
      expect(
        panel().findByProps({ 'data-testid': 'wish-advisor-report' }).props,
      ).toBe(before);
      expect(derive).toHaveBeenCalledTimes(1);
    }
    const changed = { ...snapshot, res: { ...snapshot.res, herb: 0 } };
    act(() => tree.update(page(changed)));
    expect(derive).toHaveBeenCalledTimes(2);
    const boosted = { ...changed, wish: { ...snapshot.wish, boost_used: 1 } };
    act(() => tree.update(page(boosted)));
    expect(derive).toHaveBeenCalledTimes(3);
    act(() => toggle().props.onClick());
    derive.mockClear();
    act(() => tree.update(page(snapshot)));
    tick();
    expect(derive).not.toHaveBeenCalled();
  } finally {
    derive.mockRestore();
    act(() => tree?.unmount());
  }
  expect(listeners.size).toBe(0);
});

test('八卦轮转折叠零派生与请求，展开后每秒心跳零重绘且只读一次盘面', async () => {
  const clock = testClock();
  const render = spyOn(ArrayAlignCard, 'type');
  const derive = spyOn(arrayAlign, 'replayArrayAlign');
  let reads = 0;
  const get = async () => {
    reads++;
    return {
      data: {
        day: '2026-12-25',
        initial: [0, 5, 0],
        par: 4,
        done: false,
        solves: 0,
        milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
      },
    };
  };
  const post = async () => ({ data: {} });
  const onRefresh = async () => true;
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <SectArrayPanel
          now={now}
          sect={{ founded: true }}
          busy={false}
          get={get}
          post={post}
          onRefresh={onRefresh}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <UserContext.Provider value={[]}>
              <Parent />
            </UserContext.Provider>
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({
      className: 'sc-array-align-toggle',
    });
    expect(reads).toBe(0);
    expect(derive).not.toHaveBeenCalled();
    render.mockClear();
    clock.tick(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    expect(reads).toBe(0);
    expect(
      tree.root.findAllByProps({ className: 'sc-array-align-disc' }),
    ).toHaveLength(0);
    render.mockClear();
    await act(async () => toggle.props.onClick());
    expect(reads).toBe(1);
    expect(derive).toHaveBeenCalled();
    derive.mockClear();
    const board = tree.root.findByProps({ className: 'sc-array-align-disc' });
    const before = board.props;
    for (let i = 0; i < 3; i += 1) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000002 + i),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(derive).not.toHaveBeenCalled();
      expect(board.props).toBe(before);
      expect(reads).toBe(1);
    }
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('仙盟传道顾问折叠零派生，展开后心跳和回调变化零重绘，选帖和回包才更新', () => {
  const clock = testClock();
  const render = spyOn(AllianceMentorAdvisorPanel, 'type');
  const derive = spyOn(allianceMentorAdvisor, 'deriveAllianceMentorAdvisor');
  const initial = {
    day: '2023-11-14',
    postable: true,
    learnable: true,
    posts: [{ user_id: 2, element: 4, learners: 0 }],
  };
  const names = { 2: '云岫' };
  function Parent({ view }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <AllianceMentorPanel
          mentor={view}
          allianceId={7}
          self={1}
          names={names}
          utcDay={new Date(now * 1000).toISOString().slice(0, 10)}
          onRefresh={() => {}}
          onAction={() => {}}
        />
      </>
    );
  }
  const page = (view) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent view={view} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'alliance-mentor-advisor-toggle',
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    act(() => tree.root.findByProps({ 'data-element': 1 }).props.onClick());
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = () =>
      tree.root.findByProps({
        'data-testid': 'alliance-mentor-advisor-report',
      });
    const before = report().props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report().props).toBe(before);
    act(() =>
      tree.root
        .findByProps({ className: 'sc-mentor-wall' })
        .findByType('button')
        .props.onClick(),
    );
    expect(derive).toHaveBeenCalledTimes(2);
    expect(derive.mock.results[1].value.focus.selected).toBe(true);
    act(() => tree.root.findByProps({ 'data-element': 0 }).props.onClick());
    expect(derive).toHaveBeenCalledTimes(3);
    expect(derive.mock.results[2].value.focus.matched).toBe(true);
    act(() =>
      tree.update(page({ ...initial, learned: true, learnable: false })),
    );
    expect(derive).toHaveBeenCalledTimes(4);
    expect(derive.mock.results[3].value.learnRemaining).toBe(0);
    act(() => toggle.props.onClick());
    derive.mockClear();
    act(() => tree.update(page(initial)));
    clock.tick(86400);
    expect(derive).not.toHaveBeenCalled();
    expect(
      tree.root.findAllByProps({
        'data-testid': 'alliance-mentor-advisor-panel',
      }),
    ).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('黄历顾问折叠零派生，展开后父级秒级心跳零重绘，仅药圃快照更新时重算', () => {
  const day = '2026-12-25';
  const at = Date.parse(day) / 1000;
  const clock = testClock(at);
  const render = spyOn(AlmanacAdvisorPanel, 'type');
  const derive = spyOn(almanacAdvisor, 'deriveAlmanacAdvisor');
  const initial = {
    founded: true,
    now: at,
    daily: { day },
    garden_almanac: { day, term: { key: 'spring_rain', harvest_pct: 15 } },
    garden: { plots: [{}], crops: [] },
  };
  function Parent({ sect }) {
    const tick = useWendaoNow();
    return (
      <>
        <time data-testid='clock'>{tick}</time>
        <GardenAlmanacPanel
          sect={{ ...sect, garden: { ...sect.garden, log: [] } }}
          utcDayIndex={Math.floor(tick / 86400)}
        />
      </>
    );
  }
  const page = (sect) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent sect={sect} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'almanac-advisor-toggle',
    });
    render.mockClear();
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'almanac-advisor-report',
    });
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByProps({ 'data-testid': 'clock' }).children).toEqual([
      String(at + 3),
    ]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(before);
    act(() =>
      tree.update(page({ ...initial, garden: { plots: [], crops: [] } })),
    );
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(initial)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R34-GN 灵植图鉴顾问折叠零读取，展开后心跳零重绘，跨日先收起再等展开', () => {
  const day = '2026-12-25';
  const at = Date.parse(day) / 1000;
  const clock = testClock(at);
  const render = spyOn(GardenAlmanacAdvisorPanel, 'type');
  const derive = spyOn(gardenAlmanacAdvisor, 'deriveGardenAlmanacAdvisor');
  const ripe = mock(() => at);
  const plots = [
    Object.defineProperty({ crop: 'qingcao' }, 'ripe', { get: ripe }),
  ];
  const data = { ...almanac, day, entries: [{ key: 'qingcao', count: 9 }] };
  function Parent({ garden }) {
    const tick = useWendaoNow();
    return (
      <>
        <time>{tick}</time>
        <GardenAlmanacPanel
          sect={{ day, snapshotAt: at, plots, garden_almanac: garden }}
          utcDayIndex={Math.floor(tick / 86400)}
          busy={tick % 2 === 0}
          act={() => {}}
        />
      </>
    );
  }
  const page = (garden) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent garden={garden} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(data));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'garden-almanac-advisor-toggle',
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    expect(ripe).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([String(at + 3)]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(ripe).toHaveBeenCalledTimes(1);
    const updated = { ...data, entries: [{ key: 'qingcao', count: 10 }] };
    act(() => tree.update(page(updated)));
    expect(derive).toHaveBeenCalledTimes(2);
    clock.tick(86400);
    expect(toggle.props['aria-expanded']).toBe(false);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(ripe).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('灵礼顾问折叠零派生，展开后心跳零重绘，库存、额度和 UTC 换日按需重算', () => {
  const midnight = Date.UTC(2027, 0, 6) / 1000;
  const clock = testClock(midnight - 10);
  const render = spyOn(GiftAdvisorPanel, 'type');
  const derive = spyOn(giftAdvisor, 'deriveGiftAdvisor');
  const gift = { day: '2027-01-05', remaining: 1, claimable: true };
  const initial = { gift, res: { stone: 3, herb: 5, ore: 2 } };
  function Parent(props) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <AllianceGiftPanel
          {...props}
          res={{ ...props.res, rep: time }}
          utcDay={new Date(time * 1000).toISOString().slice(0, 10)}
          onClaim={() => {}}
          names={{}}
        />
      </>
    );
  }
  const page = (props) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent {...props} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(initial));
    });
    clock.tick();
    act(() => tree.update(page({ ...initial, memberContribution: 5 })));
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'gift-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([
      String(midnight - 7),
    ]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);

    let props = { ...initial, memberContribution: 5 };
    for (const [change, expected] of [
      [{ res: { stone: 4, herb: 5, ore: 2 } }, { donation: { maximum: 15 } }],
      [{ donation: { ore: 3 } }, { donation: { error: 'short' } }],
      [{ memberContribution: Number.MAX_SAFE_INTEGER }, { canSend: false }],
      [{ gift: { ...gift, claimed: 3 } }, { canClaim: false, claimLeft: 0 }],
    ]) {
      props = { ...props, ...change };
      render.mockClear();
      derive.mockClear();
      act(() => tree.update(page(props)));
      clock.tick();
      expect(render).toHaveBeenCalledTimes(1);
      expect(derive).toHaveBeenCalledTimes(1);
      expect(derive.mock.results[0].value).toMatchObject(expected);
    }
    derive.mockClear();
    clock.tick(3);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[0].value.status).toBe('stale');
    act(() => toggle.props.onClick());
    derive.mockClear();
    act(() => tree.update(page(initial)));
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('宗门晨钟折叠零派生与请求，展开后每秒心跳零重绘且只读一次盘面', async () => {
  const clock = testClock();
  const render = spyOn(BellChimeCard, 'type');
  const derive = spyOn(bellChime, 'replayBellChime');
  let reads = 0;
  const get = async () => {
    reads++;
    return {
      data: {
        day: '2026-12-25',
        initial: [1, 0, 1, 0, 2],
        par: 4,
        done: false,
        solves: 0,
        milestones: [1, 5, 15].map((at) => ({ at, lit: false })),
      },
    };
  };
  const post = async () => ({ data: {} });
  const onRefresh = async () => true;
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <BellChimeCard
          now={now}
          sect={{ founded: true }}
          busy={false}
          get={get}
          post={post}
          onRefresh={onRefresh}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <UserContext.Provider value={[]}>
              <Parent />
            </UserContext.Provider>
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({ className: 'sc-bell-chime-toggle' });
    expect(reads).toBe(0);
    expect(derive).not.toHaveBeenCalled();
    render.mockClear();
    clock.tick(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    expect(reads).toBe(0);
    expect(
      tree.root.findAllByProps({ className: 'sc-bell-chime-ring' }),
    ).toHaveLength(0);
    render.mockClear();
    await act(async () => toggle.props.onClick());
    expect(reads).toBe(1);
    expect(derive).toHaveBeenCalled();
    derive.mockClear();
    const board = tree.root.findByProps({ className: 'sc-bell-chime-ring' });
    const before = board.props;
    for (let i = 0; i < 3; i += 1) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000002 + i),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(derive).not.toHaveBeenCalled();
      expect(board.props).toBe(before);
      expect(reads).toBe(1);
    }
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R34-GI 八脉图鉴顾问折叠零计算，心跳不重绘，库存变化才更新缺口', () => {
  const clock = testClock();
  const paint = spyOn(MeridianCodexAdvisorPanel, 'type');
  const derive = spyOn(meridianCodexAdvisor, 'deriveMeridianCodexAdvisor');
  const meridians = { ren: 1 };
  function Parent({ stone }) {
    const second = useWendaoNow();
    const view = meridianView({
      info: meridianRules,
      hero: { meridians, realm: 3, essence: 15, now: second },
      res: { stone, herb: second },
    });
    return (
      <>
        <time>{second}</time>
        <MeridianCodexPanel {...view} />
      </>
    );
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  const toggle = (id) =>
    act(() => tree.root.findByProps({ 'data-testid': id }).props.onClick());
  try {
    act(() => {
      tree = create(page(0));
    });
    toggle('meridian-codex-toggle');
    act(() => tree.update(page(119)));
    paint.mockClear();
    clock.tick();
    expect(paint).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    toggle('meridian-codex-advisor-toggle');
    expect(tree.root.findAllByProps({ 'data-priority': true })).toHaveLength(0);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.meridianAdvisor.shortfall', {
        stone: 1,
        essence: 0,
      }),
    );
    paint.mockClear();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000002']);
    expect(clock.listeners.size).toBe(1);
    expect(paint).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(120)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(tree.root.findAllByProps({ 'data-priority': true })).toHaveLength(1);
    toggle('meridian-codex-advisor-toggle');
    act(() => tree.update(page(0)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    paint.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R32-EV 共鸣顾问折叠零派生，展开后普通心跳不重绘或重新规划', () => {
  const clock = testClock();
  const paint = spyOn(MeridianResonanceAdvisorPanel, 'type');
  const derive = spyOn(resonanceAdvisor, 'deriveMeridianResonanceAdvisor');
  const snapshot = { meridians: { ren: 1, du: 2 } };
  function Parent() {
    const second = useWendaoNow();
    return (
      <>
        <time>{second}</time>
        <MeridianResonancePanel hero={snapshot} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'meridian-resonance-advisor-toggle',
    });
    expect(paint).toHaveBeenCalledTimes(1);
    clock.tick();
    expect(paint).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'meridian-resonance-advisor-report',
    });
    const before = report.props;
    paint.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(paint).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    paint.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('演武试炼顾问折叠零派生，展开后每秒心跳零重绘', () => {
  const clock = testClock();
  const render = spyOn(MasteryAdvisorPanel, 'type');
  const derive = spyOn(masteryAdvisor, 'masteryReport');
  const view = {
    mask: 1,
    graduated: false,
    graduation_claimed: false,
    rewards: [
      { key: 'footwork', stone: 150, essence: 8 },
      { key: 'combo', stone: 200, essence: 12 },
      { key: 'burst', stone: 250, essence: 15 },
      { key: 'cleave', stone: 300, essence: 20 },
      { key: 'graduation', stone: 500, essence: 30, herb: 120 },
    ],
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <MasteryTrialsPanel
          view={view}
          qualifiedMask={2}
          busy={now % 2 === 0}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'mastery-advisor-toggle',
    });
    const collapsed = toggle.props;
    render.mockClear();
    clock.tick();
    expect(toggle.props).toBe(collapsed);
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'mastery-advisor-report',
    });
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(before);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('图鉴顾问折叠零派生，展开后共享时钟逐秒更新不重绘，归来和奇遇进度刷新', () => {
  const clock = testClock();
  const render = spyOn(TravelAtlasAdvisorPanel, 'type');
  const derive = spyOn(atlasAdvisor, 'deriveAtlasAdvisor');
  const available = [true, true, false, false, false, false];
  const before = { regions: [{ region: 0, found: 2 }] };
  const after = { regions: [{ region: 0, found: 3, claimable: true }] };
  const nodes = {};
  function Parent({ value, activeRegion, records }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <TravelAtlasPanel
          atlas={value}
          available={available}
          activeRegion={activeRegion}
          nodes={records}
          region={0}
          onAction={() => {}}
        />
      </>
    );
  }
  const page = (value, activeRegion, records = nodes) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent value={value} activeRegion={activeRegion} records={records} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(before, 0));
    });
    const byId = (id) =>
      tree.root.findByProps({ 'data-testid': 'atlas-advisor-' + id });
    act(() => tree.root.findByType('button').props.onClick());
    const closed = byId('panel').props;
    render.mockClear();
    clock.tick();
    expect(byId('panel').props).toBe(closed);
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => byId('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.travelAdvisor.finishing'),
    );
    const open = byId('report').props;
    render.mockClear();
    for (let second = 2; second <= 4; second++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000000 + second),
      ]);
      expect(clock.listeners.size).toBe(1);
      expect(render).not.toHaveBeenCalled();
      expect(derive).toHaveBeenCalledTimes(1);
      expect(byId('report').props).toBe(open);
    }
    act(() => tree.update(page(after, null)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.atlasAdvisor.ready'),
    );
    act(() => tree.update(page(after, null, { ql_well: { clears: 1 } })));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.atlasAdvisor.story', {
        title: i18n.t('井底回灯'),
        done: 1,
        total: 4,
      }),
    );
    act(() => byId('toggle').props.onClick());
    act(() => tree.update(page(before, null)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('卦象顾问折叠零派生，展开不随父级秒跳重绘，灵石与 UTC 换日更新建议', () => {
  const clock = testClock(Date.parse('2024-02-29T23:59:55Z') / 1000);
  const render = spyOn(DivinationAdvisorPanel, 'type');
  const derive = spyOn(divinationAdvisor, 'deriveDivinationAdvisor');
  const lot = {
    day: '2024-02-29',
    lot: 1,
    blessing: 'travel',
    bonus: 10,
    can_reroll: true,
    reroll_cost: 60,
  };
  function Parent({ stone }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <DailyDivinationCard
          divination={lot}
          stone={stone}
          onAction={() => {}}
        />
      </>
    );
  }
  const page = (stone) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  const byId = (name) =>
    tree.root.findByProps({ 'data-testid': 'divination-advisor-' + name });
  try {
    act(() => {
      tree = create(page(59));
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => byId('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = byId('report').props;
    render.mockClear();
    for (let second = 0; second < 3; second++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(clock.getSnapshot()),
      ]);
      expect(byId('report').props).toBe(report);
    }
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(60)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('enough stones');
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(3);
    const expired = JSON.stringify(tree.toJSON());
    expect(expired).toContain('lot has expired');
    expect(expired).not.toContain('+10%');
    expect(tree.root.findAllByType('button')).toHaveLength(1);
    act(() => byId('toggle').props.onClick());
    act(() => tree.update(page(0)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('问卦以服务器记账日结算，跨 UTC 零点不重绘，到实际换日秒才失效', () => {
  const midnight = Date.parse('2024-03-01T00:00:00Z') / 1000;
  const clock = testClock(midnight - 1);
  const day = '2024-02-29';
  const divination = {
    day,
    lot: 2,
    blessing: 'alchemy',
    can_reroll: true,
    reroll_cost: 60,
  };
  const daily = { day, reset_at: midnight + 5 * 3600 };
  const paint = spyOn(DivinationAdvisorPanel, 'type');
  const derive = spyOn(divinationAdvisor, 'deriveDivinationAdvisor');
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <DailyDivinationCard
              divination={divination}
              daily={daily}
              tideDay={day}
              stone={60}
              onAction={noOp}
            />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(derive).not.toHaveBeenCalled();
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'divination-advisor-toggle' })
        .props.onClick(),
    );
    expect(JSON.stringify(tree.toJSON())).toContain('05:00 UTC');
    paint.mockClear();
    clock.tick();
    clock.tick(5 * 3600 - 1);
    expect(paint).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(tree.toJSON())).toContain('+4 points');
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('lot has expired');
    expect(JSON.stringify(tree.toJSON())).not.toContain('+4 points');
    expect(tree.root.findAllByType('button')).toHaveLength(1);
  } finally {
    act(() => tree?.unmount());
    paint.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test.each([
  [
    '剑意辨势',
    SwordStanceCard,
    swordStancePuzzle,
    'df-sword',
    { enemy_stances: [0, 2, 1, 4, 3] },
  ],
  [
    '四宫道阵',
    FourPalaceCard,
    fourPalacePuzzle,
    'jn-palace',
    {
      clues: [
        [1, 2, 0, 0],
        [0, 4, 0, 0],
        [2, 0, 0, 0],
        [0, 0, 2, 3],
      ],
    },
  ],
])('%s折叠零读盘，心跳零重绘', async (_, Card, puzzle, prefix, challenge) => {
  const clock = testClock();
  const render = spyOn(Card, 'type');
  const validate = spyOn(puzzle, 'validate');
  let reads = 0;
  const get = async () => {
    reads++;
    return {
      data: {
        day: '2026-12-25',
        ...challenge,
        done: false,
        solves: 0,
      },
    };
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <Card get={get} busy={false} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <UserContext.Provider value={[]}>
              <Parent />
            </UserContext.Provider>
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
    expect(reads).toBe(0);
    expect(
      tree.root.findAllByProps({ className: prefix + '-board' }),
    ).toHaveLength(0);
    const toggle = tree.root.findByProps({ className: prefix + '-toggle' });
    await act(async () => toggle.props.onClick());
    expect(reads).toBe(1);
    expect(validate).toHaveBeenCalledTimes(1);
    const board = tree.root.findByProps({ className: prefix + '-choices' });
    const before = board.props;
    validate.mockClear();
    for (let i = 0; i < 3; i++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000002 + i),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(validate).not.toHaveBeenCalled();
      expect(board.props).toBe(before);
      expect(reads).toBe(1);
    }
  } finally {
    act(() => tree?.unmount());
    validate.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R32-EU 灵符顾问折叠零派生，展开后仅响应收集与祭炼快照', () => {
  const clock = testClock();
  const render = spyOn(TalismanCodexAdvisorPanel, 'type');
  const derive = spyOn(talismanAdvisor, 'deriveTalismanCodexAdvisor');
  const rules = {
    refine: {
      steps: [{ level: 1, chance: 100, cost: { stone: 10, ore: 2 } }],
    },
    nodes: [{ id: 'c1_boss', relic: 'jade' }],
  };
  const start = { relics: [], nodes: {} };
  const collected = { ...start, relics: ['jade'] };
  function Parent({ snapshot, stone }) {
    const now = useWendaoNow();
    const view = talismanView({
      rules,
      hero: { ...snapshot, now },
      res: { stone },
    });
    return (
      <>
        <time>{now}</time>
        <TalismanCodexPanel {...view} />
      </>
    );
  }
  const page = (snapshot, stone = 0) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} stone={stone} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(start));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'talisman-codex-' + id });
    act(() => find('toggle').props.onClick());
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => find('advisor-toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const open = find('advisor-report').props;
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(start, 100)));
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(find('advisor-report').props).toBe(open);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(collected)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.talismanCodexAdvisor.complete'),
    );
    act(() => tree.update(page({ ...collected, refine: { jade: 1 } })));
    expect(derive).toHaveBeenCalledTimes(3);
    act(() => find('advisor-toggle').props.onClick());
    act(() => tree.update(page(start)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R32-EW 灵兽巡游顾问折叠零派生，普通心跳零重绘并只跨到期阈值刷新', () => {
  const clock = testClock(1700000000);
  const render = spyOn(BeastPatrolAdvisorPanel, 'type');
  const derive = spyOn(beastPatrolAdvisor, 'deriveBeastPatrolAdvisor');
  const heroSnapshot = {
    now: 1700000000,
    beast_patrol_slots: 2,
    beast_out: 0,
    beasts: [{ id: 1, name: 'Azure', hatch: 0, patrol_bonus_pct: 45 }],
    beast_patrols: [
      {
        id: 7,
        beast_id: 1,
        site: 'star_mine',
        start_at: 1700000000,
        end_at: 1700000005,
        bonus_pct: 45,
      },
    ],
  };
  const info = {
    beast_patrol: [
      {
        site: 'star_mine',
        duration: 14400,
        stone: 150,
        ore: 150,
        essence: 16,
      },
    ],
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <BeastPatrolAdvisorPanel hero={heroSnapshot} info={info} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(derive).not.toHaveBeenCalled();
    expect(clock.listeners.size).toBe(1);
    render.mockClear();
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
    act(() =>
      tree.root
        .findByProps({ 'data-testid': 'beast-patrol-advisor-toggle' })
        .props.onClick(),
    );
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'beast-patrol-advisor-report',
    });
    render.mockClear();
    clock.tick(3);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(
      tree.root.findByProps({ 'data-testid': 'beast-patrol-advisor-report' })
        .props,
    );
    clock.tick(1);
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R32-EX 渡劫顾问仅在展开和疗伤结束时派生，普通心跳零重绘', () => {
  const clock = testClock(100);
  const render = spyOn(TribulationAdvisorPanel, 'type');
  const derive = spyOn(tribulationAdvisor, 'deriveTribulationAdvisor');
  const view = {
    ward_bonus: 8,
    ward_stone: 40,
    trials: Array.from({ length: 6 }, (_, i) => ({
      strike: 0,
      body_chance: 90,
      ready_at: i === 0 ? 104 : 0,
    })),
  };
  const pills = { heal: 1 };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <TribulationPanel
          realm={1}
          now={now}
          view={view}
          pills={pills}
          stone={0}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'tribulation-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'tribulation-advisor-report',
    });
    expect(report.findAllByType('ol')).toHaveLength(0);
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['103']);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    clock.tick();
    expect(report.findAllByType('ol')).toHaveLength(1);
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-EZ 套装顾问折叠不推演，展开后隔离心跳和无关的材料变化', () => {
  const clock = testClock();
  const paint = spyOn(GearSetCodexAdvisorPanel, 'type');
  const derive = spyOn(gearSetAdvisor, 'deriveGearSetAdvisor');
  const gear_bag = [{ id: 1, slot: 'robe', element: 2 }];
  const rules = { sets: [{ element: 2, two: { focus: 11 } }] };
  const equip = { robe: 1 };
  function Parent({ ore, worn }) {
    const now = useWendaoNow();
    const view = gearSetView({
      hero: { gear_bag, equip: worn, now },
      rules,
      res: { ore },
    });
    return (
      <>
        <time>{now}</time>
        <GearSetCodexPanel {...view} />
      </>
    );
  }
  const page = (ore, worn = equip) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent ore={ore} worn={worn} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  const find = (key) =>
    tree.root.findByProps({ 'data-testid': 'gear-set-codex-' + key });
  try {
    act(() => {
      tree = create(page(1));
    });
    act(() => find('toggle').props.onClick());
    clock.tick();
    expect(paint).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    act(() => find('advisor-toggle').props.onClick());
    const before = find('advisor-report').props;
    paint.mockClear();
    clock.tick();
    act(() => tree.update(page(2)));
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(paint).not.toHaveBeenCalled();
    expect(find('advisor-report').props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(2, {})));
    expect(paint).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(find('advisor-report').props).not.toBe(before);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    paint.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R34-GG 道牒顾问折叠不计算，同一投影跳过父级重绘', () => {
  const clock = testClock();
  const render = spyOn(DaoCardAdvisorPanel, 'type');
  const derive = spyOn(daoCardAdvisor, 'deriveDaoCardAdvisor');
  const readTitle = mock(() => '');
  const card = Object.freeze({
    realm: 1,
    layer: 2,
    seals: 0,
    gear_score: 0,
    active_set: -1,
    beast_kind: '',
    codex_done: 1,
    codex_total: 50,
    get title() {
      return readTitle();
    },
  });
  function Parent({ snapshot }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <DaoCardModal open target={7} card={snapshot} />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(card));
    });
    expect(render).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(readTitle).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'dao-card-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(render).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000002']);
    act(() => tree.update(page(card)));
    expect(render).not.toHaveBeenCalled();
    expect(readTitle).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page({ ...card, seals: 2 })));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(card)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FC 道号顾问折叠零派生，展开后忽略逐秒心跳和佩戴请求的忙碌状态', () => {
  const clock = testClock();
  const render = spyOn(DaoTitleAdvisorPanel, 'type');
  const derive = spyOn(daoTitleAdvisor, 'deriveDaoTitleAdvisor');
  const titles = [
    ...hero.dao_titles,
    { id: 'dao_smith', progress: 0, target: 1, unlocked: false },
  ];
  const unlocked = [titles[0], { ...titles[1], progress: 1, unlocked: true }];
  function Parent({ rows, active, busy }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <DaoTitlePanel
          titles={rows}
          activeTitle={active}
          busy={busy}
          onEquip={noOp}
        />
      </>
    );
  }
  const page = (rows, active = '', busy = false) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent rows={rows} active={active} busy={busy} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  const find = (id) =>
    tree.root.findByProps({ 'data-testid': 'dao-title-advisor-' + id });
  try {
    act(() => {
      tree = create(page(titles));
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => find('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = find('report').props;
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(titles, '', true)));
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(find('report').props).toBe(report);
    act(() => tree.update(page(titles, 'dao_initiate')));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(find('report').findAllByType('dd')[2].children).toEqual([
      i18n.t('wendao.titles.dao_initiate.name'),
    ]);
    act(() => tree.update(page(unlocked, 'dao_initiate')));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(find('report').findAllByType('li')).toHaveLength(0);
    act(() => find('toggle').props.onClick());
    act(() => tree.update(page(titles)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FD 收支顾问折叠零派生，秒级心跳零重绘，跨 UTC 日和快照更新才重算', () => {
  const start = Date.parse('2026-12-31T23:59:56Z') / 1000;
  const clock = testClock(start);
  const render = spyOn(SectEconomyAdvisorPanel, 'type');
  const derive = spyOn(economyAdvisor, 'deriveSectEconomyAdvisor');
  const sect = {
    founded: true,
    now: start,
    res: { stone: 42 },
    rates: { stone: 15, herb: 1, ore: 1 },
    buildings: [],
  };
  function Parent({ snapshot, outposts }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <SectEconomyPanel
          sect={snapshot}
          outposts={outposts}
          utcDay={chronicleAdvisor.chronicleDay(time)}
        />
      </>
    );
  }
  const page = (snapshot, outposts) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} outposts={outposts} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(sect));
    });
    expect(render).not.toHaveBeenCalled();
    act(() =>
      tree.root.findByProps({ className: 'sc-economy-toggle' }).props.onClick(),
    );
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-economy-advisor-toggle',
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'sect-economy-advisor-report',
    });
    const props = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([String(start + 3)]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(props);
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('The day has changed');
    const fresh = { ...sect, now: start + 4 };
    act(() => tree.update(page(fresh)));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(tree.toJSON())).not.toContain('The day has changed');
    act(() => tree.update(page(fresh, { total: { stone: 6 } })));
    expect(derive).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(tree.toJSON())).toContain('40%');
    act(() => toggle.props.onClick());
    act(() => tree.update(page(sect)));
    expect(derive).toHaveBeenCalledTimes(4);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FI 折叠不读阶梯也不派生，展开后心跳和领取状态不重绘层情顾问', () => {
  const clock = testClock();
  const render = spyOn(TowerIntelAdvisorPanel, 'type');
  const derive = spyOn(towerIntelAdvisor, 'deriveTowerIntelAdvisor');
  let previews = 0;
  let ladders = 0;
  const snapshot = {
    ...tower,
    get next_floor() {
      previews++;
      return { floor: 5, hp: 230, dmg: 243, boss: true };
    },
    get ladder() {
      ladders++;
      return [{ floor: 4, hp: 212, dmg: 226 }];
    },
  };
  function Parent({ data, busy }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <TowerIntelPanel tower={data} act={noOp} busy={busy} />
      </>
    );
  }
  const page = (data, busy = false) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent data={data} busy={busy} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(snapshot));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'tower-intel-advisor-' + id });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    expect([previews, ladders]).toEqual([0, 0]);
    act(() => find('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const open = find('report').props;
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(snapshot, true)));
    clock.tick();
    expect(clock.listeners.size).toBe(1);
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(render).not.toHaveBeenCalled();
    expect(find('report').props).toBe(open);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => find('toggle').props.onClick());
    act(() => find('toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect([previews, ladders]).toEqual([1, 1]);
    act(() =>
      tree.update(
        page({ ...tower, next_floor: { floor: 5, hp: 300, dmg: 240 } }),
      ),
    );
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.towerIntelAdvisor.scale', { hp: 300, dmg: 240 }),
    );
    act(() => find('toggle').props.onClick());
    act(() => tree.update(page(snapshot)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect([previews, ladders]).toEqual([1, 1]);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FJ 战史复盘折叠零派生，展开后心跳零重绘，新战报才刷新', () => {
  const clock = testClock();
  const render = spyOn(RiftHistoryAdvisorPanel, 'type');
  const derive = spyOn(riftHistoryAdvisor, 'deriveRiftHistoryAdvisor');
  const history = [
    {
      at: 100,
      class: 'mage',
      floor: 1,
      cleared: 2,
      crystals: 4,
      synergies: [],
      abandoned: false,
      won: false,
    },
  ];
  function Parent({ rows }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <RiftHistoryAdvisorPanel history={rows} />
      </>
    );
  }
  const page = (rows) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent rows={rows} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(history));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'rift-history-advisor-toggle',
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'rift-history-advisor-report',
    });
    const initial = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(initial);
    const next = { ...history[0], at: 101, floor: 2, won: true };
    act(() => tree.update(page([next, ...history])));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(report.findAllByType('dd')[0].children.join('')).toBe('50%');
    act(() => toggle.props.onClick());
    act(() => tree.update(page(history)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R34-GJ 流派顾问折叠零读取零派生，心跳不重绘，展开后仅在快照变化时更新', () => {
  const clock = testClock();
  const render = spyOn(BuildGuideAdvisorPanel, 'type');
  const derive = spyOn(buildGuideAdvisor, 'deriveBuildGuideAdvisor');
  const read = mock(() => ({ chong: 2 }));
  const input = Object.defineProperty({ ...hero }, 'meridians', { get: read });
  function Parent({ snapshot }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <BuildGuideAdvisorPanel hero={snapshot} />
      </>
    );
  }
  const page = (snapshot) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(input));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'build-guide-advisor-toggle',
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'build-guide-advisor-report',
    });
    const initial = report.props;
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(initial);
    act(() => toggle.props.onClick());
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(hero)));
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(input)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(3);
    expect(read).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R34-GK 图鉴顾问折叠零派生，心跳不重绘，切换试算劫数才更新对比', () => {
  const clock = testClock();
  const { simulation, recommendation, blessings } = riftCodex.deriveRiftCodex({
    classId: 'ranger',
  });
  const render = spyOn(RiftCodexAdvisorPanel, 'type');
  const derive = spyOn(riftCodexAdvisor, 'deriveRiftCodexAdvisor');
  function Parent({ level }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <RiftCodexAdvisorPanel
          simulation={simulation}
          level={level}
          core={recommendation.core}
          blessings={blessings}
        />
      </>
    );
  }
  const page = (level) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent level={level} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(1));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'rift-codex-advisor-toggle',
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'rift-codex-advisor-report',
    });
    const initial = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(initial);
    act(() => tree.update(page(3)));
    expect(derive).toHaveBeenCalledTimes(2);
    const selected = report.findByProps({ 'aria-current': 'true' });
    expect(selected.findByType('dt').children.join('')).toContain(
      i18n.t('三劫'),
    );
    act(() => toggle.props.onClick());
    act(() => tree.update(page(0)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FL 榜单折叠零派生，普通心跳零重绘，仅周窗口边界更新提示', () => {
  const start = 1700000000;
  const clock = testClock(start);
  const render = spyOn(RankingsAdvisorPanel, 'type');
  const derive = spyOn(rankingsAdvisor, 'deriveRankingsAdvisor');
  const hero = { now: start, tower: { ends: start + 86404 } };
  const data = {
    board: 'arena',
    me: { user_id: 2, rank: 2 },
    arena: [
      { rank: 1, user_id: 1, rating: 1200 },
      { rank: 2, user_id: 2, rating: 1190 },
    ],
  };

  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <RankingsAdvisorPanel board='arena' data={data} hero={hero} />
      </>
    );
  }

  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    expect(clock.listeners.size).toBe(1);
    const toggle = tree.root.findByProps({
      'data-testid': 'rankings-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'rankings-advisor-report',
    });
    const window = report.findByProps({
      'data-testid': 'rankings-advisor-window',
    });
    const before = window.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([String(start + 3)]);
    expect(window.props).toBe(before);
    expect(window.children).toEqual([
      en.translation['games.wendao.rankingsAdvisor.open'],
    ]);
    clock.tick();
    expect(window.children).toEqual([
      en.translation['games.wendao.rankingsAdvisor.closing'],
    ]);
    clock.tick(86400);
    expect(window.children).toEqual([
      en.translation['games.wendao.rankingsAdvisor.closed'],
    ]);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(clock.listeners.size).toBe(1);
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FA 丹方顾问折叠零派生，展开后普通一秒心跳零重绘', () => {
  const clock = testClock();
  const render = spyOn(AlchemyCodexAdvisorPanel, 'type');
  const derive = spyOn(alchemyCodexAdvisor, 'deriveAlchemyCodexAdvisor');
  const snapshot = {
    rules: {
      recipes: [
        {
          id: 'cuiti',
          furnace: 1,
          hours: 1,
          cost: { stone: 80, herb: 160 },
          yield: 2,
          graded: true,
        },
      ],
    },
    hero: {
      cave: { furnace: 1 },
      furnace_slots: 1,
      furnaces: [],
      elixirs: {},
      mastery: {},
    },
    res: { stone: 80, herb: 160 },
    rare: {},
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <AlchemyCodexAdvisorPanel {...snapshot} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    const toggle = tree.root.findByProps({
      'data-testid': 'alchemy-codex-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'alchemy-codex-advisor-report',
    });
    const before = report.props;
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FB 器谱顾问折叠零派生，心跳与无关库存变化不重绘，换药与入袋刷新', () => {
  const clock = testClock();
  const render = spyOn(ForgeCodexAdvisorPanel, 'type');
  const derive = spyOn(forgeCodexAdvisor, 'deriveForgeCodexAdvisor');
  const start = {
    cave: { forge: 3 },
    gear_bag: [{ id: 1, slot: 'robe', quality: 3 }],
    forge_odds: { '': [35, 38, 20, 6, 1], lotus: [10, 18, 6, 45, 21] },
  };
  function Parent({ snapshot, stone, catalyst }) {
    const now = useWendaoNow();
    const view = forgeView({
      hero: { ...snapshot, now },
      res: { stone, ore: 300 },
      rare: { lotus: 1 },
    });
    return (
      <>
        <time>{now}</time>
        <ForgeCodexPanel {...view} catalyst={catalyst} />
      </>
    );
  }
  const page = (snapshot, stone = 600, catalyst = '') => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} stone={stone} catalyst={catalyst} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(start));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'forge-codex-' + id });
    act(() => find('toggle').props.onClick());
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => find('advisor-toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const open = find('advisor-report').props;
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(start, 720)));
    act(() => find('sets').props.onClick());
    act(() => find('quality-4').props.onClick());
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(find('advisor-report').props).toBe(open);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(start, 720, 'lotus')));
    expect(derive).toHaveBeenCalledTimes(2);
    const gear_bag = [...start.gear_bag, { id: 2, slot: 'boots', quality: 0 }];
    act(() => tree.update(page({ ...start, gear_bag }, 720, 'lotus')));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(find('advisor-report').findByType('progress').props.value).toBe(2);
    act(() => find('advisor-toggle').props.onClick());
    act(() => tree.update(page(start)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('执事简报优先级顾问折叠零派生，展开后只在截止边界重新计算', () => {
  const clock = testClock(1700003600);
  const render = spyOn(SectStewardAdvisorPanel, 'type');
  const derive = spyOn(stewardAdvisor, 'deriveSectStewardAdvisor');
  let reads = 0;
  const snapshot = {
    sect: {
      founded: true,
      now: 1700003600,
      daily: { day: '2023-11-14', reset_at: 1700007200, tasks: [] },
      dao_riddle: { day: '2023-11-14', key: 'q01', answered: false },
      get missions() {
        reads++;
        return [{ id: 1, end: 1700003663 }];
      },
    },
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <SectStewardAdvisorPanel snapshot={snapshot} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-steward-advisor-toggle',
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    expect(reads).toBe(0);
    expect(render).toHaveBeenCalledTimes(1);
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'sect-steward-advisor-report',
    });
    const before = report.props;
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700003602']);
    expect(render).toHaveBeenCalledTimes(2);
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(2);
    expect(report.findAllByType('ul')).toHaveLength(1);
    clock.tick(60);
    expect(report.findAllByType('ul')).toHaveLength(0);
    expect(report.findByType('ol').findAllByType('li')).toHaveLength(2);
    expect(derive).toHaveBeenCalledTimes(3);
    expect(reads).toBe(1);
    act(() => toggle.props.onClick());
    expect(clock.listeners.size).toBe(1);
    expect(derive).toHaveBeenCalledTimes(3);
    expect(
      tree.root.findAllByProps({
        'data-testid': 'sect-steward-advisor-report',
      }),
    ).toHaveLength(0);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FH 法宝对比顾问折叠零派生，展开后心跳与操作状态不触发重绘', () => {
  const clock = testClock();
  const render = spyOn(ArtifactCompareAdvisorPanel, 'type');
  const derive = spyOn(artifactAdvisor, 'deriveArtifactCompareAdvisor');
  const robe = {
    id: 1,
    slot: 'robe',
    quality: 1,
    element: 0,
    base: { stat: 'vigor', val: 10 },
    affixes: [],
  };
  const gear_bag = [robe, { ...robe, id: 2, enhance: 5 }];
  const hero = { gear_bag, equip: { robe: 1 } };
  const rules = {};
  function Parent({ snapshot, busy }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <ArtifactComparePanel
          hero={{ ...snapshot, now }}
          info={{ equip: rules }}
          busy={busy}
          equip={() => {}}
        />
      </>
    );
  }
  const page = (snapshot, busy = false) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent snapshot={snapshot} busy={busy} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(hero));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'artifact-compare-' + id });
    act(() => find('select').props.onChange({ target: { value: '2' } }));
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => find('advisor-toggle').props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const open = find('advisor-report').props;
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(hero, true)));
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(find('advisor-report').props).toBe(open);
    act(() => tree.update(page({ ...hero, equip: { robe: 2 } })));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(find('select').props.value).toBe(0);
    act(() => find('advisor-toggle').props.onClick());
    act(() => tree.update(page(hero)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FM 道途顾问折叠零派生，展开后普通一秒心跳零重绘', () => {
  const clock = testClock();
  const render = spyOn(RoadAdvisorPanel, 'type');
  const derive = spyOn(roadAdvisor, 'deriveRoadAdvisor');
  const view = {
    road: {
      points: 300,
      max_points: 1000,
      tiers: [
        { tier: 0, points: 100, claimed: true, unlocked: true },
        { tier: 1, points: 200, claimed: false, unlocked: true },
        { tier: 2, points: 300, claimed: false, unlocked: true },
        {
          tier: 3,
          points: 400,
          claimed: false,
          unlocked: false,
          gear_drop: true,
        },
      ],
    },
    rules: null,
  };
  function Host() {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <RoadAdvisorPanel {...view} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Host />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'road-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(clock.listeners.size).toBe(1);
    render.mockClear();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
});

test('R33-FR 伤害顾问折叠零派生，复盘随心跳更新时不重绘，仅响应结算变化', () => {
  const clock = testClock();
  const render = spyOn(DamageBreakdownAdvisorPanel, 'type');
  const derive = spyOn(damageAdvisor, 'deriveDamageBreakdownAdvisor');
  function Parent({ kills }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <DamageBreakdown
          weaponDmg={18}
          skillDmg={34}
          beastDmg={52}
          dealt={104}
          hits={3}
          maxHit={52}
          kills={kills}
        />
      </>
    );
  }
  const view = (kills) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent kills={kills} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(view(0));
    });
    const toggle = tree.root.findByProps({
      'data-testid': 'damage-breakdown-advisor-toggle',
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({ id: toggle.props['aria-controls'] });
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(report.props).toBe(before);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(view(1)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('51 damage');
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FT 新手顾问折叠时零派生，父级每秒更新不重绘展开的报告', () => {
  const clock = testClock(100);
  const render = spyOn(NewbieTrackAdvisorPanel, 'type');
  const derive = spyOn(newbieTrackAdvisor, 'deriveNewbieTrackAdvisor');
  const agenda = {
    newbie_track: {
      step: 2,
      total: 5,
      done_count: 1,
      current_key: 'first_battle',
      target_part: 'journey',
      target_view: 'map',
      completed: false,
      steps: [
        'create_hero',
        'first_battle',
        'cave_awakening',
        'craft_or_brew',
        'enter_sect',
      ].map((key, index) => ({ key, done: index === 0 })),
    },
    todos: [],
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <NewbieTrack agenda={agenda}>
          <span>{now}</span>
        </NewbieTrack>
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'newbie-track-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'newbie-track-advisor-report',
    });
    expect(report.findAllByType('li')).toHaveLength(5);
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['103']);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(before);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FY 回流战报折叠时不派生，展开后每秒心跳不重绘或重读快照', () => {
  const clock = testClock(100);
  const render = spyOn(AgendaReportAdvisorPanel, 'type');
  const derive = spyOn(agendaReportAdvisor, 'deriveAgendaReportAdvisor');
  let reads = 0;
  const report = {
    since: 100,
    at: 3700,
    cap_seconds: 43200,
    get sect() {
      reads++;
      return { seconds: 3600, res: { stone: 12 }, capped: false };
    },
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <ReturnReport
          report={report}
          t={i18n.t.bind(i18n)}
          onClose={() => {}}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'agenda-report-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const details = tree.root.findByProps({
      'data-testid': 'agenda-report-advisor-report',
    });
    const before = details.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['103']);
    expect(render).not.toHaveBeenCalled();
    expect(details.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(reads).toBe(1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FU 周报弹窗折叠时不派生建议，展开后每秒心跳不重读快照或重绘顾问', () => {
  const clock = testClock(100);
  const render = spyOn(WeeklyDigestAdvisorPanel, 'type');
  const derive = spyOn(weeklyDigestAdvisor, 'deriveWeeklyDigestAdvisor');
  let reads = 0;
  const digest = {
    get tower_week() {
      reads++;
      return 3;
    },
    tower_best: 5,
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <WeeklyDigestModal open digest={digest} onClose={() => {}} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'weekly-digest-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'weekly-digest-advisor-report',
    });
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['103']);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    expect(reads).toBe(1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FV 修行纪要顾问折叠零派生，展开后每秒心跳零重绘，同份手札复用盘点', () => {
  const clock = testClock(100);
  const render = spyOn(JourneyMemoirAdvisorPanel, 'type');
  const derive = spyOn(memoirAdvisor, 'deriveJourneyMemoirAdvisor');
  const memoir = {
    title: '',
    persona: 'wanderer',
    radar: { realm: 1, relic: 0, beast: 0, sect: 0, experience: 0 },
    chapters: [
      { id: 'realm', done: true, stats: { realm: 0, layer: 1 } },
      { id: 'tree', done: false, stats: { level: 1 } },
      { id: 'relic', done: false, stats: { refine: 0, ascended: 0 } },
      { id: 'alchemy', done: false, stats: { mastery: 0 } },
      { id: 'beast', done: false, stats: { species: 0, awaken: 0 } },
      { id: 'atlas', done: false, stats: { found: 0, total: 18 } },
      { id: 'sect', done: false, stats: { hall: 0, records: 0 } },
      { id: 'riddle', done: false, stats: { streak: 0 } },
      { id: 'alliance', done: false, stats: { level: 0 } },
      { id: 'tower', done: false, stats: { best: 0 } },
    ],
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <JourneyMemoirAdvisorPanel memoir={memoir} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByType('button');
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'journey-memoir-advisor-report',
    });
    expect(report.findAllByType('li')).toHaveLength(9);
    const props = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['103']);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(props);
    act(() => toggle.props.onClick());
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FX 深渊顾问折叠零派生，1 秒心跳不重绘，换会话后按需刷新', () => {
  const clock = testClock();
  const render = spyOn(AbyssAdvisorPanel, 'type');
  const derive = spyOn(abyssAdvisor, 'deriveAbyssAdvisor');
  const session = Object.freeze({
    floor_pool: 'mist',
    max_hp: 140,
    run: Object.freeze({
      cls: 'warrior',
      floor: 1,
      step: 0,
      cleared: 0,
      hp: 140,
      mp: 70,
      retreats: 2,
      choices: Object.freeze(['fight']),
    }),
  });
  function Parent({ current }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <AbyssAdvisorPanel session={current} />
      </>
    );
  }
  const page = (current) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent current={current} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(session));
    });
    const toggle = () =>
      tree.root
        .findByProps({
          'data-testid': 'abyss-advisor-toggle',
        })
        .props.onClick();
    expect(clock.listeners.size).toBe(1);
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(toggle);
    expect(derive).toHaveBeenCalledTimes(1);
    tree.root.findByProps({ 'data-testid': 'abyss-advisor-threat' });
    render.mockClear();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([
      String(clock.getSnapshot()),
    ]);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(toggle);
    act(() => tree.update(page({ ...session, tribulation: 2 })));
    expect(derive).toHaveBeenCalledTimes(1);
    act(toggle);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('130%');
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FS 战败复盘折叠零派生，展开后父组件心跳和新回调不重绘顾问', () => {
  const clock = testClock(100);
  const render = spyOn(DefeatReviewAdvisorPanel, 'type');
  const derive = spyOn(defeatReviewAdvisor, 'deriveDefeatReviewAdvisor');
  const events = [
    { k: 'hero_review', s: 'burst' },
    { k: 'hero_tip', s: 'jingang', n: 8 },
  ];
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <DefeatReview events={events} onReturnStage={() => {}} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'defeat-review-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'defeat-review-advisor-report',
    });
    expect(report.findAllByType('li')).toHaveLength(1);
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['103']);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    act(() => toggle.props.onClick());
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('宗门风物顾问折叠零派生，展开后跳过秒级心跳与忙碌状态，库存和主殿更新才刷新', () => {
  const clock = testClock();
  const render = spyOn(SectThemeAdvisorPanel, 'type');
  const derive = spyOn(sectThemeAdvisor, 'deriveSectThemeAdvisor');
  const sect = {
    res: { stone: 1200, rep: 120 },
    courtyard_themes: {
      active: 'bamboo',
      unlocked: ['bamboo'],
      catalog: [
        { key: 'bamboo', min_hall: 1, cost: {} },
        { key: 'crimson', min_hall: 2, cost: { stone: 1200, rep: 120 } },
      ],
    },
  };
  function Parent(props) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <SectThemePanel {...props} />
      </>
    );
  }
  const page = (snapshot, hall, busy = false) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent sect={snapshot} hall={hall} busy={busy} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(sect, 1));
    });
    act(() => tree.root.findByType('button').props.onClick());
    const toggle = tree.root.findByProps({
      'data-testid': 'sect-theme-advisor-toggle',
    });
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    const report = tree.root.findByProps({
      'data-testid': 'sect-theme-advisor-report',
    });
    const props = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    act(() => tree.update(page(sect, 1, true)));
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(report.props).toBe(props);
    act(() => tree.update(page(sect, 2)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain('Ready to unlock');
    act(() => tree.update(page({ ...sect, res: {} }, 2)));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(tree.toJSON())).not.toContain('Ready to unlock');
    act(() => toggle.props.onClick());
    act(() => tree.update(page(sect, 2)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
});

test('R33-FO 仙盟宝库折叠零派生，指南资源随秒变化时展开的顾问零重绘', () => {
  const clock = testClock();
  const render = spyOn(AllianceVaultAdvisorPanel, 'type');
  const derive = spyOn(vaultAdvisor, 'deriveAllianceVaultAdvisor');
  const vault = [{ id: 'vault_qi', bought: 0, remaining: 3 }];
  const sectPills = { qi: 95 };
  function Parent({ contribution }) {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <AllianceVaultGuide
          allianceLevel={1}
          contribution={contribution}
          vault={vault}
          sectRes={{ herb: now }}
          sectPills={sectPills}
        />
      </>
    );
  }
  const page = (contribution) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent contribution={contribution} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(50));
    });
    clock.tick();
    expect(derive).toHaveBeenCalledTimes(0);
    const toggle = tree.root.findByProps({
      'data-testid': 'alliance-vault-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[0].value.lots).toBe(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).toHaveBeenCalledTimes(0);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(100)));
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    expect(derive.mock.results[1].value.lots).toBe(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(150)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('谱系顾问折叠零派生，展开后心跳不重绘，结缘与师长占用各刷新一次', () => {
  const clock = testClock();
  const at = clock.getSnapshot();
  const render = spyOn(LineageAdvisorPanel, 'type');
  const derive = spyOn(lineageAdvisor, 'deriveLineageAdvisor');
  const teacher = { id: 1, realm: 2, generation: 1, mission: 0, injured: 0 };
  const disciples = [
    teacher,
    { id: 2, realm: 1, generation: 2, teacher_id: 1, teaching_pct: 15 },
  ];
  const lineage = {
    teachers: [{ id: 1, students: [] }],
    busy: [],
    min_realm: 2,
    slots: 2,
    bonus_pct: 15,
  };
  function Parent({ roster, view }) {
    const second = useWendaoNow();
    return (
      <>
        <time>{second}</time>
        <LineageOverview
          sect={{ now: at, cap: 4, disciples: roster, power: second }}
          lineage={view}
        />
      </>
    );
  }
  const page = (roster, view = lineage) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent roster={roster} view={view} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    act(() => tree.update(page([teacher])));
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'lineage-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(derive.mock.results[0].value.plan.free).toBe(2);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([String(at + 3)]);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(disciples)));
    expect(derive.mock.results[1].value).toMatchObject({
      active: 1,
      plan: { free: 1 },
    });
    act(() => tree.update(page(disciples, { ...lineage, busy: [1] })));
    expect(derive.mock.results[2].value.plan.reason).toBe('away');
    expect(render).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(null)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    derive.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FW 折叠零派生，展开后不随心跳重绘，重新展开才用当前秒数', () => {
  const clock = testClock();
  const render = spyOn(SectDailyGapAdvisorPanel, 'type');
  const derive = spyOn(gapAdvisor, 'deriveSectDailyGapAdvisor');
  const daily = {
    day: '2023-11-14',
    reset_at: 1700003600,
    tasks: [{ key: 'travel', have: 0, need: 1, claimed: false }],
    chest: false,
    streak: 3,
  };
  function Parent({ started }) {
    const time = useWendaoNow();
    const clockRef = React.useRef(time);
    React.useEffect(() => {
      clockRef.current = time;
    }, [time]);
    return (
      <>
        <time>{time}</time>
        <SectDailyGapAdvisorPanel
          clockRef={clockRef}
          daily={daily}
          travelStarted={started}
        />
      </>
    );
  }
  const page = (started) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent started={started} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(null));
    });
    const toggle = tree.root.findByType('button');
    clock.tick();
    expect(derive).not.toHaveBeenCalled();
    act(() => toggle.props.onClick());
    expect(derive.mock.results[0].value.left).toBe(3599);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(1699999900)));
    expect(derive.mock.results[1].value.work[0].window.left).toBe(100);
    act(() => toggle.props.onClick());
    act(() => tree.update(page(null)));
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => toggle.props.onClick());
    expect(derive.mock.results[2].value.left).toBe(3597);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FZ 契约顾问折叠零派生，展开后仅在最后一小时和换日边界更新', () => {
  const reset = Date.parse('2026-12-30T00:00:00Z') / 1000;
  const clock = testClock(reset - 3604);
  const render = spyOn(ContractsAdvisorPanel, 'type');
  const derive = spyOn(contractsAdvisor, 'deriveContractsAdvisor');
  const contracts = [
    {
      id: 'b1',
      kind: 'bounty',
      region: 0,
      tier: 1,
      tries: 2,
      reward: { stone: 20 },
    },
  ];
  const open = [true];
  const daily = { day: '2026-12-29', reset_at: reset };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <ContractList
          contracts={contracts}
          open={open}
          day={daily.day}
          daily={daily}
          maxTries={2}
          onStart={() => {}}
        />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <Parent />
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    const toggle = tree.root.findByProps({
      'data-testid': 'contracts-advisor-toggle',
    });
    act(() => toggle.props.onClick());
    const report = tree.root.findByProps({
      'data-testid': 'contracts-advisor-report',
    });
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual([
      String(reset - 3601),
    ]);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    clock.tick();
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).toHaveBeenCalledTimes(2);
    const accept = tree.root.findByProps({ className: 'dl-accept' });
    expect(accept.props.disabled).toBe(false);
    clock.tick(3599);
    expect(accept.props.disabled).toBe(true);
    clock.tick();
    expect(render).toHaveBeenCalledTimes(2);
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FK 总图鉴顾问折叠零派生，展开后心跳不重绘，快照更新时重新统筹', () => {
  const clock = testClock();
  const render = spyOn(CodexOverviewAdvisorPanel, 'type');
  const derive = spyOn(codexOverview, 'deriveCodexOverviewAdvisor');
  const item = {
    id: 'j_steps_10',
    category: 'journey',
    progress: 9,
    target: 10,
    done: false,
    claimed: false,
  };
  const start = [item];
  const complete = [{ ...item, progress: 10, done: true }];
  function Parent({ items }) {
    const now = useWendaoNow();
    const { source, total } = codexOverview.readCodexOverview({
      achieves: { items, total: 1 },
    });
    const snapshot = React.useMemo(
      () => codexOverview.readCodexItems(source),
      [source],
    );
    return (
      <>
        <time>{now}</time>
        <CodexOverviewAdvisorPanel snapshot={snapshot} total={total} />
      </>
    );
  }
  const page = (items) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent items={items} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(start));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'codex-overview-advisor-' + id });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    act(() => find('toggle').props.onClick());
    const open = find('report').props;
    expect(derive).toHaveBeenCalledTimes(1);
    render.mockClear();
    clock.tick();
    clock.tick();
    expect(tree.root.findByType('time').children).toEqual(['1700000003']);
    expect(clock.listeners.size).toBe(1);
    expect(render).not.toHaveBeenCalled();
    expect(find('report').props).toBe(open);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page(complete)));
    expect(derive).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.codexOverviewAdvisor.complete'),
    );
    act(() => find('toggle').props.onClick());
    act(() => tree.update(page(start)));
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R33-FF 阴阳斜翻折叠零读盘与校验，展开后每秒心跳零重绘', async () => {
  await verifyYinYangFlipMemo(
    '阴阳斜翻',
    YinYangFlipCard,
    yinYangFlipPuzzle,
    { initial: [0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 1, 1, 0] },
    'cv-flip',
    'cv-flip-grid',
  );
});

async function verifyYinYangFlipMemo(
  _,
  Card,
  puzzle,
  challenge,
  prefix,
  controls,
) {
  const clock = testClock();
  const render = spyOn(Card, 'type');
  const validate = spyOn(puzzle, 'validate');
  const post = mock();
  let reads = 0;
  const get = async () => {
    reads++;
    return {
      data: {
        day: '2026-12-25',
        ...challenge,
        done: false,
        solves: 0,
      },
    };
  };
  function Parent() {
    const now = useWendaoNow();
    return (
      <>
        <time>{now}</time>
        <Card get={get} post={post} busy={false} />
      </>
    );
  }
  let tree;
  try {
    act(() => {
      tree = create(
        <I18nextProvider i18n={i18n}>
          <WendaoClockContext.Provider value={clock}>
            <UserContext.Provider value={[]}>
              <Parent />
            </UserContext.Provider>
          </WendaoClockContext.Provider>
        </I18nextProvider>,
      );
    });
    render.mockClear();
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
    expect(reads).toBe(0);
    expect(
      tree.root.findAllByProps({ className: prefix + '-board' }),
    ).toHaveLength(0);
    const toggle = tree.root.findByProps({ className: prefix + '-toggle' });
    await act(async () => toggle.props.onClick());
    expect(reads).toBe(1);
    expect(validate).toHaveBeenCalledTimes(1);
    const board = tree.root.findByProps({ className: controls });
    const before = board.props;
    validate.mockClear();
    for (let i = 0; i < 3; i++) {
      clock.tick();
      expect(tree.root.findByType('time').children).toEqual([
        String(1700000002 + i),
      ]);
      expect(render).not.toHaveBeenCalled();
      expect(validate).not.toHaveBeenCalled();
      expect(board.props).toBe(before);
      expect(reads).toBe(1);
      expect(post).not.toHaveBeenCalled();
    }
  } finally {
    act(() => tree?.unmount());
    validate.mockRestore();
    render.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
}

test('R33-FG 玉简归序折叠零读盘与校验，展开后每秒心跳零重绘', async () => {
  await verifyYinYangFlipMemo(
    '玉简归序',
    JadeSortCard,
    jadeSortPuzzle,
    { initial: [3, 2, 1, 5, 4], par: 4 },
    'cv-jade',
    'cv-jade-swaps',
  );
});

test('R34-GF 今日规划折叠不派生，展开后隔离逐秒心跳和筛选，换日收起', () => {
  const day = '2026-12-29';
  const now = Date.parse(day) / 1000 + 3600;
  const clock = testClock(now);
  const render = spyOn(DailyPlannerAdvisorPanel, 'type');
  const derive = spyOn(dailyPlannerAdvisor, 'deriveDailyPlannerAdvisor');
  const reward = mock(() => ({ stone: 12 }));
  const current = {
    now,
    activity_chests: {
      day,
      tiers: [
        {
          claimed: false,
          claimable: true,
          get reward() {
            return reward();
          },
        },
      ],
    },
  };
  function Parent({ hero }) {
    const time = useWendaoNow();
    return (
      <>
        <time>{time}</time>
        <WendaoContext.Provider value={{ heroState: { hero } }}>
          <DailyPlannerModal open onClose={noOp} />
        </WendaoContext.Provider>
      </>
    );
  }
  const screen = (hero) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <Parent hero={hero} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  const find = (id) => tree.root.findByProps({ 'data-testid': id });
  const toggle = () => find('daily-planner-advisor-toggle');
  try {
    act(() => {
      tree = create(screen(current));
    });
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(derive).not.toHaveBeenCalled();
    expect(reward).not.toHaveBeenCalled();
    act(() => toggle().props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(reward).toHaveBeenCalledTimes(1);
    const report = find('daily-planner-advisor-report');
    const before = report.props;
    render.mockClear();
    clock.tick();
    clock.tick();
    act(() => find('daily-planner-filter-weekly').props.onClick());
    expect(tree.root.findByType('time').children).toEqual([String(now + 3)]);
    expect(render).not.toHaveBeenCalled();
    expect(report.props).toBe(before);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() =>
      tree.update(screen({ ...current, gazette: { day, read_today: false } })),
    );
    expect(derive).toHaveBeenCalledTimes(2);
    expect(reward).toHaveBeenCalledTimes(1);
    act(() => tree.update(screen({ ...current, now: now + 86400 })));
    expect(toggle().props['aria-expanded']).toBe(false);
    expect(derive).toHaveBeenCalledTimes(2);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R34-GE 图鉴总汇折叠零派生，同日心跳不重绘，跨日收起，重开或更换快照才重算', () => {
  const clock = testClock(86397);
  const render = spyOn(CodexHubAdvisorPanel, 'type');
  const derive = spyOn(codexHub, 'deriveCodexHubAdvisor');
  const dimensions = Object.entries({
    travel_atlas: 18,
    gazette: 14,
    affix_codex: 10,
    beast_bonds: 6,
    meridian: 24,
    dao_titles: 8,
    garden_almanac: 6,
    manuals: 3,
  }).map(([key, total]) => ({ key, total, collected: total }));
  const hub = { dimensions };
  const page = (codex_hub, achieves, open = true) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <WendaoContext.Provider
          value={{ heroState: { hero: { codex_hub, achieves } } }}
        >
          <CodexHubModal open={open} />
        </WendaoContext.Provider>
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(hub));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'codex-hub-advisor-' + id });
    const toggle = () => act(() => find('toggle').props.onClick());
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(hub)));
    expect(render).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    toggle();
    expect(derive).toHaveBeenCalledTimes(1);
    const open = find('report').props;
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(hub)));
    expect(render).not.toHaveBeenCalled();
    expect(find('report').props).toBe(open);
    expect(derive).toHaveBeenCalledTimes(1);
    clock.tick();
    expect(render).toHaveBeenCalledTimes(1);
    expect(find('toggle').props['aria-expanded']).toBe(false);
    expect(derive).toHaveBeenCalledTimes(1);
    toggle();
    expect(derive).toHaveBeenCalledTimes(2);
    toggle();
    toggle();
    expect(derive).toHaveBeenCalledTimes(2);
    const achieves = {
      total: 1,
      done: 1,
      claimed: 0,
      unclaimed: 1,
      items: [
        {
          category: 'journey',
          id: 'j_first_win',
          done: true,
          claimed: false,
          progress: 1,
          target: 1,
        },
      ],
    };
    act(() => tree.update(page(hub, achieves)));
    expect(derive).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(tree.toJSON())).toContain(i18n.t('首战告捷'));
    act(() => tree.update(page({ dimensions: [] }, achieves)));
    expect(derive).toHaveBeenCalledTimes(4);
    expect(JSON.stringify(tree.toJSON())).toContain(
      i18n.t('games.wendao.codexHubAdvisor.incomplete'),
    );
    toggle();
    clock.tick(86400);
    act(() => tree.update(page(hub)));
    expect(derive).toHaveBeenCalledTimes(4);
    act(() => tree.update(page(hub, null, false)));
    expect(clock.listeners.size).toBe(0);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
  }
});

test.each([
  ['road', RoadAdvisorPanel, 'road', 'points'],
  ['damage', DamageBreakdownAdvisorPanel, 'snapshot', 'weaponDmg'],
  ['beasts', BeastSynergyAdvisorPanel, 'hero', 'beasts'],
  ['history', RiftHistoryAdvisorPanel, 'history', '0'],
  ['lineage', LineageAdvisorPanel, 'sect', 'disciples'],
  ['economy', SectEconomyAdvisorPanel, 'sect', 'founded'],
  ['theme', SectThemeAdvisorPanel, 'sect', 'courtyard_themes'],
  ['vault', AllianceVaultAdvisorPanel, 'view', 'alliance'],
])(
  '%s 同一快照反复展开不重试失败的 getter，折叠换档保持惰性',
  (name, Panel, prop, field) => {
    const read = mock(() => {
      throw Error('unreadable');
    });
    const snapshot = () =>
      Object.defineProperty(
        prop === 'history' ? [] : Object.create(null),
        field,
        { get: read },
      );
    const page = (data) => (
      <I18nextProvider i18n={i18n}>
        <Panel {...{ [prop]: data }} />
      </I18nextProvider>
    );
    let tree;
    const toggle = () =>
      act(() => tree.root.findByType('button').props.onClick());
    try {
      act(() => {
        tree = create(page(snapshot()));
      });
      expect(read).not.toHaveBeenCalled();
      toggle();
      expect(read).toHaveBeenCalledTimes(1);
      toggle();
      toggle();
      expect(read).toHaveBeenCalledTimes(1);
      toggle();
      act(() => tree.update(page(snapshot())));
      expect(read).toHaveBeenCalledTimes(1);
      toggle();
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      act(() => tree?.unmount());
    }
  },
);

test('R34-GB 玉盘归位折叠零读盘与校验，展开后每秒心跳零重绘', async () => {
  await verifyYinYangFlipMemo(
    '玉盘归位',
    QiSlideCard,
    qiSlidePuzzle,
    { initial: [0, 1, 3, 4, 2, 6, 7, 5, 8], par: 4 },
    'cv-qi-slide',
    'cv-qi-slide-grid',
  );
});

test('R34-GC 丹秤鉴真折叠时不请求，展开后心跳不重绘或重新校验', async () => {
  await verifyYinYangFlipMemo(
    '丹秤鉴真',
    PillBalanceCard,
    pillBalancePuzzle,
    { probes: [] },
    'cv-balance',
    'cv-balance-pills',
  );
});

test('R34-GD 灵符数织折叠时不读盘，展开后心跳不重绘或重新校验', async () => {
  await verifyYinYangFlipMemo(
    '灵符数织',
    RuneNonogramCard,
    runeNonogramPuzzle,
    { rowClues: [[1], [1], [1], [3]], colClues: [[1], [1], [1, 1], [2]] },
    'sc-rune',
    'sc-rune-grid',
  );
});

test('R35-GP 镜像顾问折叠不读快照与时钟，同日心跳零重绘，换日收起并停订', () => {
  const clock = testClock(86396);
  const time = spyOn(clock, 'getSnapshot');
  const render = spyOn(SparAdvisorPanel, 'type');
  const derive = spyOn(sparAdvisor, 'deriveSparAdvisor');
  const inspect = mock(Reflect.getOwnPropertyDescriptor);
  const world = new Proxy(
    { duelBook: { day: '1970-01-01', spar_wins: 1, spar_limit: 3 } },
    { getOwnPropertyDescriptor: inspect },
  );
  const hero = { realm: 1, layer: 2, class: 'mage' };
  const data = {
    self: 42,
    realm: [{ ...hero, user_id: 7, rank: 1 }],
  };
  const page = (state) => (
    <I18nextProvider i18n={i18n}>
      <WendaoClockContext.Provider value={clock}>
        <SparAdvisorPanel hero={hero} world={state} board='realm' data={data} />
      </WendaoClockContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(world));
    });
    const find = (id) =>
      tree.root.findByProps({ 'data-testid': 'spar-advisor-' + id });
    const toggle = () => act(() => find('toggle').props.onClick());
    clock.tick();
    expect(clock.listeners.size).toBe(0);
    expect(time).not.toHaveBeenCalled();
    expect(inspect).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    toggle();
    expect(derive).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalled();
    const report = find('report').props;
    inspect.mockClear();
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(world)));
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(find('report').props).toBe(report);
    expect(inspect).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    toggle();
    toggle();
    expect(derive).toHaveBeenCalledTimes(1);
    clock.tick();
    expect(find('toggle').props['aria-expanded']).toBe(false);
    expect(clock.listeners.size).toBe(0);
    expect(derive).toHaveBeenCalledTimes(1);
    act(() => tree.update(page({})));
    expect(derive).toHaveBeenCalledTimes(1);
    toggle();
    expect(derive).toHaveBeenCalledTimes(2);
    act(() => tree.update(page(world)));
    expect(derive).toHaveBeenCalledTimes(3);
  } finally {
    act(() => tree?.unmount());
    render.mockRestore();
    derive.mockRestore();
    time.mockRestore();
  }
  expect(clock.listeners.size).toBe(0);
});

test('R35-GS 灵灯照殿折叠零读盘零校验，展开后每秒心跳零重绘', async () => {
  await verifyYinYangFlipMemo(
    '灵灯照殿',
    LanternHallCard,
    lanternHallPuzzle,
    { initial: [-2, -2, 1, -2, -2, -2, -2, -2, -2, -2, 1, -2, -2, -2, -1, -1] },
    'wd-lantern',
    'wd-lantern-grid',
  );
});

test('R36-GU 灵畦阴阳折叠零读盘零校验，展开后每秒心跳零重绘', async () => {
  await verifyYinYangFlipMemo(
    '灵畦阴阳',
    LotusBalanceCard,
    lotusBalancePuzzle,
    {
      initial: [
        [-1, -1, 1, -1],
        [-1, 1, 0, 0],
        [-1, -1, -1, -1],
        [0, -1, -1, 1],
      ],
    },
    'sc-lotus',
    'sc-lotus-grid',
  );
});

test('R36-GW 游艺录只在展开时读盘，同日秒跳不重绘，筛选不重算，跨日关闭停订', () => {
  const clock = testClock(86396);
  const time = spyOn(clock, 'getSnapshot');
  const derive = spyOn(gamesHub, 'deriveDailyGamesHub');
  const render = spyOn(DailyGamesHubPanel, 'type');
  const inspect = mock(Reflect.getOwnPropertyDescriptor);
  const hero = new Proxy(
    {
      now: 86396,
      relic_dig: { day: '1970-01-01', done: true },
    },
    { getOwnPropertyDescriptor: inspect },
  );
  const shell = { heroState: { hero } };
  const page = (state) => (
    <I18nextProvider i18n={i18n}>
      <WendaoContext.Provider value={state}>
        <WendaoClockContext.Provider value={clock}>
          <DailyGamesHubPanel />
        </WendaoClockContext.Provider>
      </WendaoContext.Provider>
    </I18nextProvider>
  );
  let tree;
  try {
    act(() => {
      tree = create(page(shell));
    });
    const trigger = () =>
      tree.root.findByProps({ 'data-testid': 'wendao-hud-daily-games' });
    clock.tick();
    expect(time).not.toHaveBeenCalled();
    expect(inspect).not.toHaveBeenCalled();
    expect(derive).not.toHaveBeenCalled();
    expect(clock.listeners.size).toBe(0);
    act(() => trigger().props.onClick());
    expect(derive).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalled();
    expect(clock.listeners.size).toBe(1);
    const list = tree.root.findByType('ul').props;
    inspect.mockClear();
    render.mockClear();
    clock.tick();
    act(() => tree.update(page(shell)));
    clock.tick();
    expect(render).not.toHaveBeenCalled();
    expect(tree.root.findByType('ul').props).toBe(list);
    act(() =>
      tree.root
        .findByProps({ role: 'group' })
        .findAllByType('button')[1]
        .props.onClick(),
    );
    expect(tree.root.findAllByType('li')).toHaveLength(7);
    clock.tick();
    expect(trigger().props['aria-expanded']).toBe(false);
    expect(clock.listeners.size).toBe(0);
    expect(inspect).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
    time.mockClear();
    act(() => tree.update(page({ ...shell })));
    clock.tick();
    expect(time).not.toHaveBeenCalled();
    expect(derive).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree?.unmount());
    time.mockRestore();
    derive.mockRestore();
    render.mockRestore();
  }
});
test('R36-GV 玉算归元折叠零读盘零校验，展开后每秒心跳零重绘', async () => {
  await verifyYinYangFlipMemo(
    '玉算归元',
    RuneSumCard,
    runeSumPuzzle,
    { cages: runeSumVectors[0].cages },
    'cv-rune-sum',
    'cv-rune-sum-grid',
  );
});

test('R36-GT 群峰观澜折叠零读盘零校验，展开后每秒心跳零重绘', async () => {
  await verifyYinYangFlipMemo(
    '群峰观澜',
    PeakSightCard,
    peakSightPuzzle,
    {
      top: [0, 2, 3, 0],
      bottom: [4, 0, 2, 0],
      left: [0, 2, 2, 0],
      right: [0, 3, 0, 1],
    },
    'jn-peak',
    'jn-peak-grid',
  );
});
