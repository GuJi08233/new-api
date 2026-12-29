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

// pkg/wendao/duel.go: RollDuels, StartDuel, DuelView and FinishDuel.
// Bound every scan by the actual number of slots, including sparse arrays.
import { REGION_IDS } from '../wendao/duel/text';
import { contractTriesLimit } from '../wendao/duel/contracts_advisor';
import { dailyClaimStatus } from './daily';

const TASK_IDS = ['t1', 't2', 't3'];
const BOUNTY_IDS = ['b1', 'b2', 'b3'];
const TRIAL_TRIES = 5;
const SPAR_REWARD_WINS = 3;
const MAX_TIER = 3;
const MAX_REALM = 6; // pkg/wendao/content.go
const ELDER = 3; // pkg/wendao/path.go
const SECTS = ['tianjian', 'jingang', 'taixu', 'wanhua'];
export const isPathSect = (id) => SECTS.includes(id);
const record = (value) =>
  value != null && typeof value === 'object' && !Array.isArray(value);
export const isPathCount = (n, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= 0 && n <= max;
const positive = (n) => isPathCount(n) && n > 0;
// UTC deadlines use the same four-digit year as the server's day keys.
const UTC_YEAR_10000 = Date.UTC(10000, 0, 1) / 1000;
export const isPathTimestamp = (n) => positive(n) && n < UTC_YEAR_10000;
const at = (list, index) => (Array.isArray(list) ? list[index] : undefined);
export const isPathDay = (day) =>
  typeof day === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().startsWith(day);

// JoinSect and StartDuel both allow the exact deadline. A missing Left
// is Go's omitted zero, whereas an invalid clock cannot establish eligibility.
export function pathRejoinAt(left, wait, snapshotAt) {
  if (left === undefined || left === 0) return 0;
  if (!positive(left) || !positive(wait) || !isPathTimestamp(snapshotAt))
    return null;
  const until = left + wait;
  if (!isPathTimestamp(until)) return null;
  return snapshotAt < until ? until : 0;
}

// Only stored records and scalar fields cross the memo boundary. In particular
// the world info wrapper also contains unrelated balances and shell state.
export function sectPathAdvisorView(input) {
  const { standing, sect, world, hero, rules, book, snapshotAt } = input ?? {};
  const path = standing?.path;
  const loose = standing?.identity === 'loose';
  const trialTries = world?.trial_tries ?? TRIAL_TRIES;
  return {
    identity: sect?.founded ? 'master' : standing?.identity,
    realm: standing?.realm,
    sectId: path?.sect,
    rank: path?.rank === undefined ? 0 : path.rank,
    earned: path?.earned === undefined ? 0 : path.earned,
    stipendReady: standing?.stipend_ready,
    rejoinAt: loose
      ? pathRejoinAt(path?.left, rules?.rejoin_wait, snapshotAt)
      : 0,
    stone:
      loose && record(sect?.res)
        ? sect.res.stone === undefined
          ? 0
          : sect.res.stone
        : null,
    daily: sect?.daily,
    dailyMerit: rules?.daily_merit,
    rankMerit: rules?.rank_merit,
    rankRealm: rules?.rank_realm,
    rankStipend: rules?.rank_stipend,
    foundRealm: rules?.found_realm,
    foundCost: rules?.found_cost,
    sects: loose ? rules?.sects : null,
    book,
    contractTries: contractTriesLimit(world),
    trialTries: positive(trialTries) ? trialTries : null,
    sparLimit:
      book?.spar_limit ?? world?.spar_daily_rewards ?? SPAR_REWARD_WINS,
    traveling:
      input && Object.hasOwn(input, 'traveling')
        ? input.traveling === true
        : !!(input?.travel || hero?.travel),
    meditating: !!(input?.meditation || hero?.meditation),
    battle: !!hero?.battle,
    sparBounty: hero?.spar_bounty,
    sparUtcDay:
      hero?.spar_bounty && isPathTimestamp(snapshotAt)
        ? Math.floor(snapshotAt / 86400)
        : null,
  };
}

// FinishDuel pays the saved quote once per win, regardless of tries left.
// A compact or damaged quote cannot be reconstructed from difficulty alone.
export function pathReward(cost, merit = 0) {
  if (!record(cost) || !positive(cost.stone) || !isPathCount(merit))
    return null;
  const result = { merit: merit || 0, stone: cost.stone };
  for (const key of ['herb', 'ore', 'rep']) {
    const n = cost[key] === undefined ? 0 : cost[key];
    if (!isPathCount(n)) return null;
    result[key] = n || 0;
  }
  return result;
}

// The original controls need the same slot IDs in server order, even with
// holes in a compact view. Keep sorting and payout analysis out of this pass.
export function pathContracts(book, kind) {
  const task = kind === 'task';
  const ids = task ? TASK_IDS : BOUNTY_IDS;
  const list = task ? book?.tasks : book?.bounties;
  const seen = new Set();
  const rows = [];
  let partial =
    !Array.isArray(list) ||
    list.length > ids.length ||
    (task ? book?.tasksPartial : book?.bountiesPartial) === true;
  const length = Array.isArray(list) ? Math.min(ids.length, list.length) : 0;
  for (let i = 0; i < length; i++) {
    const c = list[i];
    if (
      !ids.includes(c?.id) ||
      seen.has(c.id) ||
      c.kind !== kind ||
      !isPathCount(c.region, REGION_IDS.length - 1) ||
      !positive(c.tier) ||
      c.tier > MAX_TIER
    ) {
      partial = true;
      continue;
    }
    seen.add(c.id);
    rows.push(c);
  }
  return { rows, partial };
}

function contractBoard(view, kind, blocked, day) {
  const { book, contractTries } = view;
  const task = kind === 'task';
  const { rows: contracts, partial } = pathContracts(book, kind);
  const rows = contracts.map((c) => {
    const tries =
      positive(contractTries) && isPathCount(c.tries, contractTries)
        ? c.tries
        : null;
    const open = at(book.open, c.region);
    const payout =
      task && !positive(c.merit)
        ? null
        : pathReward(c.reward, task ? c.merit : 0);
    let status = 'ready';
    if (book.active?.kind === kind && book.active.id === c.id) {
      status = 'active';
    } else if (c.done === true) status = 'done';
    else if (tries === 0) status = 'spent';
    else if (
      tries === null ||
      (c.done !== undefined && c.done !== false) ||
      typeof open !== 'boolean' ||
      !payout ||
      !day
    ) {
      status = 'unknown';
    } else if (!open) status = 'locked';
    else if (blocked) status = 'blocked';
    return {
      id: c.id,
      region: c.region,
      tier: c.tier,
      tries,
      payout,
      status,
    };
  });
  // Within a board prefer available work, then contribution, then stones.
  // Bounty resources all scale together in newContract. Keep ties in board order.
  const order = [
    'active',
    'ready',
    'blocked',
    'locked',
    'unknown',
    'spent',
    'done',
  ];
  rows.sort(
    (a, b) =>
      order.indexOf(a.status) - order.indexOf(b.status) ||
      (b.payout?.merit ?? 0) - (a.payout?.merit ?? 0) ||
      (b.payout?.stone ?? 0) - (a.payout?.stone ?? 0),
  );
  const ready = rows.filter((row) => row.status === 'ready');
  const total = { merit: 0, stone: 0, herb: 0, ore: 0, rep: 0 };
  for (const row of ready) {
    for (const key of Object.keys(total)) total[key] += row.payout[key];
  }
  return {
    kind,
    rows,
    partial,
    ready: ready.length,
    limit: positive(contractTries) ? contractTries : null,
    total:
      ready.length && Object.values(total).every((n) => isPathCount(n))
        ? total
        : null,
    complete:
      !partial && rows.length > 0 && rows.every((row) => row.status === 'done'),
  };
}

// path.go NpcSects, at most four sects. Do not scan an untrusted catalogue.
export function pathSects(list) {
  const sects = [];
  for (let i = 0; i < SECTS.length; i++) {
    const npc = at(list, i);
    if (isPathSect(npc?.id) && !sects.some((row) => row.id === npc.id)) {
      const perk = ['strength', 'vitality', 'insight', 'alchemy'].includes(
        npc.perk,
      )
        ? npc.perk
        : undefined;
      const style = ['warrior', 'mage', 'ranger', ''].includes(npc.style)
        ? npc.style
        : null;
      sects.push({ id: npc.id, style, goods: npc.goods, perk });
    }
  }
  return sects;
}

// NpcSects in path.go has at most eleven entries per treasury.
export function sectGoods(npc) {
  if (!Array.isArray(npc?.goods)) return [];
  return npc.goods
    .slice(0, 11)
    .filter(
      (item) =>
        typeof item?.id === 'string' &&
        isPathCount(item.merit) &&
        isPathCount(item.rank ?? 0, 3) &&
        /^(pill|rare|arm|skill)_[a-z][a-z_]*$/.test(item.id),
    );
}

export function pathTrialsUsed(book, id, limit) {
  if (!record(book?.trials) || !positive(limit)) return null;
  const used = book.trials[id] === undefined ? 0 : book.trials[id];
  return isPathCount(used, limit) ? used : null;
}

// Path.Left is an absolute server timestamp. The seven-day restriction only
// affects joining. FoundSect is instead barred by an unfinished trial.
function loosePath(view, blocked, day) {
  const { book, rejoinAt, stone, realm, trialTries } = view;
  const until = rejoinAt === 0 || isPathTimestamp(rejoinAt) ? rejoinAt : null;
  const cooldown = until == null ? null : until > 0;
  const limit = positive(trialTries) ? trialTries : null;
  const trials = [];
  for (const npc of pathSects(view.sects)) {
    const used = pathTrialsUsed(book, npc.id, limit);
    const remaining = used === null ? null : limit - used;
    let status = 'ready';
    if (book?.active?.kind === 'trial' && book.active.id === npc.id) {
      status = 'active';
    } else if (remaining === 0) status = 'spent';
    else if (remaining === null || cooldown === null || !day)
      status = 'unknown';
    else if (cooldown || blocked) status = 'blocked';
    trials.push({ id: npc.id, style: npc.style, remaining, status });
  }
  const cost = view.foundCost;
  const need = view.foundRealm;
  const gap =
    isPathCount(stone) && positive(cost) ? Math.max(0, cost - stone) : null;
  const found =
    isPathCount(need, MAX_REALM) &&
    isPathCount(realm, MAX_REALM) &&
    gap !== null
      ? {
          need,
          cost,
          gap,
          ready:
            realm >= need &&
            !gap &&
            record(book) &&
            (book.active == null ||
              ['task', 'bounty', 'spar'].includes(book.active.kind)),
        }
      : null;
  return { trials, limit, cooldown, until, found };
}

// daily.go claimAllDaily and controller/game_sect.go credit contribution
// only when the completed daily is claimed, not when the fight ends.
function dailyClaims(daily, merit) {
  if (!isPathDay(daily?.day) || daily.chest !== false) return null;
  const status = dailyClaimStatus(daily);
  if (!status) return null;
  for (const task of daily.tasks) {
    if (
      !['journey', 'abyss', 'water', 'bounty', 'travel', 'sect'].includes(
        task.key,
      ) ||
      typeof task.claimed !== 'boolean'
    )
      return null;
  }
  if (status.chestReady) return { chest: true };
  const count = status.claimableCount;
  if (!count) return null;
  return {
    count,
    merit:
      isPathCount(merit) && isPathCount(count * merit) ? count * merit : null,
  };
}

export function nextPathRank(rank, rankMerit, rankRealm) {
  if (!isPathCount(rank, ELDER - 1)) return null;
  const next = rank + 1;
  const threshold = at(rankMerit, next);
  const need = at(rankRealm, next);
  if (!positive(threshold) || !isPathCount(need, MAX_REALM)) return null;
  return { next, threshold, need };
}

// GrantMerit promotes through every eligible rank, but only on a positive
// grant. ClaimStipend then pays the rank reached at the time of collection.
export function pathStipendAfterMerit(view, stipend, gain) {
  const { rank, earned, realm, rankMerit, rankRealm, rankStipend } = view;
  if (
    view.stipendReady !== true ||
    !stipend ||
    !positive(gain) ||
    !isPathCount(earned) ||
    !isPathCount(earned + gain) ||
    !isPathCount(realm, MAX_REALM)
  )
    return null;
  let target = rank;
  let step = nextPathRank(target, rankMerit, rankRealm);
  while (step && earned + gain >= step.threshold && realm >= step.need) {
    target = step.next;
    step = nextPathRank(target, rankMerit, rankRealm);
  }
  if (target === rank) return null;
  const pay = pathReward(at(rankStipend, target));
  return pay?.stone > stipend.stone ? pay : null;
}

function disciplePath(view, claims, tasks) {
  const { rank, earned, realm, stipendReady } = view;
  if (!isPathCount(rank, ELDER) || !isPathSect(view.sectId)) return null;
  const stipend = pathReward(at(view.rankStipend, rank));
  const gate = nextPathRank(rank, view.rankMerit, view.rankRealm);
  let promotion = null;
  if (gate && isPathCount(earned) && isPathCount(realm, MAX_REALM)) {
    const { next, threshold, need } = gate;
    const gap = Math.max(0, threshold - earned);
    const possible = (claims?.merit ?? 0) + (tasks.total?.merit ?? 0);
    promotion = {
      next,
      need,
      gap,
      realmReady: realm >= need,
      defer: pathStipendAfterMerit(view, stipend, possible),
    };
  }
  return {
    rank,
    sectId: view.sectId,
    stipend,
    stipendReady: typeof stipendReady === 'boolean' ? stipendReady : null,
    promotion,
  };
}

// spar_bounty.go: the three-round challenge runs on a separate UTC day.
// An incomplete opening cannot be played in the World bounty sheet.
function sparChallenge(view, battle, utcDay) {
  if (!isPathDay(view?.day) || typeof view.claimed !== 'boolean') return null;
  if (utcDay != null && Date.parse(view.day) / 86400000 !== utcDay) return null;
  if (!view.claimed) {
    const styles = ['sword', 'thunder', 'pill', 'talisman', 'wind'];
    if (
      !styles.includes(view.style) ||
      !Array.isArray(view.omens) ||
      view.omens.length !== 3
    )
      return null;
    for (const omen of view.omens) {
      if (!['ember', 'jade', 'star'].includes(omen)) return null;
    }
  }
  return { day: view.day, claimed: view.claimed, blocked: !!battle };
}

// The daily ledger also covers founders, who can take world bounties.
export function pathDuelSummary(view) {
  const { book, daily, sparLimit, sparBounty } = view;
  const disciple = view.identity === 'disciple';
  const day = isPathDay(book?.day) ? book.day : null;
  const mismatch = day && isPathDay(daily?.day) && day !== daily.day;
  const active = book?.active != null;
  const activeKind =
    active && ['trial', 'task', 'bounty', 'spar'].includes(book.active.kind)
      ? book.active.kind
      : null;
  const blockers = [];
  if (active) blockers.push('active');
  if (view.battle) blockers.push('battle');
  if (view.traveling) blockers.push('travel');
  if (view.meditating) blockers.push('meditation');
  if (mismatch) blockers.push('stale');
  const blocked = blockers.length > 0;
  const tasks = disciple ? contractBoard(view, 'task', blocked, day) : null;
  const bounties = contractBoard(view, 'bounty', blocked, day);
  const wins = book?.spar_wins;
  const spar =
    !mismatch && day && positive(sparLimit) && isPathCount(wins, sparLimit)
      ? {
          remaining: sparLimit - wins,
          limit: sparLimit,
          blocked,
          // SparReward: ActiveDuel does not disclose the target's realm.
          base: 120,
          perRealm: 40,
          rep: 15,
          essence: 15,
        }
      : null;
  return {
    day,
    blockers,
    activeKind,
    tasks,
    bounties,
    spar,
    challenge: sparChallenge(sparBounty, view.battle, view.sparUtcDay),
  };
}

export function deriveSectPathAdvisor(view) {
  if (!['loose', 'disciple'].includes(view?.identity)) return null;
  const duels = pathDuelSummary(view);
  const { day, blockers, tasks } = duels;
  const blocked = blockers.length > 0;
  const realm = isPathCount(view.realm, MAX_REALM) ? view.realm : null;
  const disciple = view.identity === 'disciple';
  const claims = blockers.includes('stale')
    ? null
    : dailyClaims(view.daily, disciple ? view.dailyMerit : 0);
  return {
    ...duels,
    claims,
    realm,
    // Hero.duelSetup adds percentage points, not an entry power floor.
    mods: realm === null ? null : { hp: 12 * realm, damage: 4 * realm },
    disciple: disciple ? disciplePath(view, claims, tasks) : null,
    loose: disciple ? null : loosePath(view, blocked, day),
  };
}
