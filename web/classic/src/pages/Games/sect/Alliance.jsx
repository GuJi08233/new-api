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

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Crown, Flame, Gem, Gift, Lock, Sparkles, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { RuleList } from '../common/SideBox';
import {
  gameGet,
  gamePostOnce,
  newRequestId,
  requestReceiptFor,
  settleRequestReceipt,
} from '../common/api';
import { playSound } from '../common/sound';
import { celebrate } from '../common/effects';
import { useWendaoConfirm } from '../wendao/confirm';
import { useWendaoShell } from '../wendao/shell';
import { useWendao } from '../wendao/store';
import { Bar, CostChips, formatAmount, useSectText } from './parts';
import { useHomeDisciples, useTeamPicker } from './Tournament';
import AllianceBossPanel from './AllianceBossPanel';
import AllianceAdvisorPanel from './AllianceAdvisorPanel';
import { allianceAdvisorView, teamSize } from './alliance_advisor';
import AllianceBanquetPanel from './AllianceBanquetPanel';
import AllianceWishPanel from './AllianceWishPanel';
import AllianceGiftPanel from './AllianceGiftPanel';
import {
  allianceAssistCapacity,
  allianceCreditRoom,
  donationInputLimit,
} from './gift_advisor';
import AllianceMentorPanel from './AllianceMentorPanel';
import AllianceBountyPanel from './AllianceBountyPanel';
import AllianceAstrolabePanel from './AllianceAstrolabePanel';
import AllianceVaultGuide from './AllianceVaultGuide';

// 没有入盟时：建一个仙盟，或者加入现有的仙盟。
const AllianceList = ({ view, sect, busy, act }) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const rules = view.rules;
  const hall = sect.buildings.find((b) => b.key === 'hall')?.level || 0;
  return (
    <div className='sc-alliance'>
      <RuleList
        items={[
          t(
            '仙盟每级给全体成员的灵石、灵草与玄铁产出加成 {{pct}}%，人数上限随等级提高',
            { pct: Math.round(rules.bonus_per_level * 100) },
          ),
          t(
            '成员捐献资源充作盟资、记为贡献；盟主用盟资升级仙盟，最高 {{n}} 级',
            {
              n: rules.max_level,
            },
          ),
          t(
            '每周一只妖王并轮换玄甲、血怒、灵潮三套机制；成员每天可派弟子讨伐一次，全盟削血达 30%/60%/击杀与个人每周讨伐 1/3/5 次均有额外赏赐',
          ),
          t(
            '退出或更换仙盟时未领奖励作废；当日讨伐次数与本周已领的阶段、击杀与个人目标跨盟保留，不能换盟重复领取',
          ),
          t('仙盟只发宗门资源与丹药，不发游戏币'),
        ]}
      />
      <h4 className='sc-heading'>{t('建立仙盟')}</h4>
      <div className='sc-alliance-create'>
        <input
          type='text'
          className='sc-alliance-name-input'
          value={name}
          maxLength={rules.name_max}
          placeholder={t('盟名，最多 {{n}} 个字', { n: rules.name_max })}
          onChange={(event) => setName(event.target.value)}
        />
        <div className='sc-building-foot'>
          <CostChips cost={rules.create_cost} have={sect.res} />
          <span className='sc-spacer' />
          <button
            type='button'
            className='sc-alliance-btn is-solid'
            disabled={busy || !name.trim() || hall < rules.min_hall}
            onClick={() => act('create', { name })}
          >
            {t('建立仙盟')}
          </button>
        </div>
      </div>
      {hall < rules.min_hall && (
        <p className='sc-hint'>
          {t('主殿升到 {{n}} 级才能建立仙盟', { n: rules.min_hall })}
        </p>
      )}
      <h4 className='sc-heading'>{t('现有仙盟')}</h4>
      {view.list.length === 0 && (
        <p className='sc-muted'>{t('还没有仙盟，来建立第一个吧')}</p>
      )}
      <div className='sc-mission-list'>
        {view.list.map((alliance, index) => {
          const full = alliance.members >= view.caps[index];
          return (
            <div key={alliance.id} className='sc-mission'>
              <div className='sc-mission-head'>
                <strong>{alliance.name}</strong>
                <span className='sc-muted'>
                  {t(
                    '{{level}} 级 · {{members}} / {{cap}} 人 · 盟主 {{leader}}',
                    {
                      level: alliance.level,
                      members: alliance.members,
                      cap: view.caps[index],
                      leader: view.names[alliance.leader_id] || '-',
                    },
                  )}
                </span>
                <span className='sc-spacer' />
                <button
                  type='button'
                  className='sc-alliance-btn is-solid'
                  disabled={busy || full}
                  onClick={() => act('join', { id: alliance.id })}
                >
                  {full ? t('已满员') : t('加入')}
                </button>
              </div>
              {alliance.notice && (
                <p className='sc-muted sc-alliance-notice'>{alliance.notice}</p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// 仙盟藏宝库货架：只花个人仙盟贡献兑换每周限兑好物（零游戏币），独立导出以便单元测试与仙盟页复用。
export const AllianceVaultShelf = ({
  vault = [],
  contribution = 0,
  hasHero = true,
  busy = false,
  onBuy,
  pills = {},
  rares = {},
  t,
}) => {
  const itemName = (entry) => {
    if (entry.kind === 'essence') return t('器魂');
    if (entry.kind === 'pill') return pills[entry.item]?.name || entry.item;
    if (entry.kind === 'rare') return rares[entry.item] || entry.item;
    return entry.id;
  };

  return (
    <div className='sc-vault' data-testid='alliance-vault-shelf'>
      <div className='sc-vault-strip'>
        <span className='sc-vault-title'>
          <Gem size={13} aria-hidden />
          {t('个人贡献兑换 · 每周限兑（跨盟共享上限）')}
        </span>
        <span className='sc-vault-contrib na-tabular-nums'>
          {t('我的贡献 {{n}}', { n: formatAmount(contribution) })}
        </span>
      </div>
      <div className='sc-vault-grid'>
        {vault.map((entry) => {
          const unlocked = Boolean(entry.unlocked);
          const bought = entry.bought || 0;
          const limit = entry.weekly_limit || 1;
          const soldOut = bought >= limit;
          const needHero = entry.kind === 'essence' && !hasHero;
          const short = contribution < entry.cost;
          const disabled = busy || !unlocked || soldOut || needHero || short;
          const cardClass = [
            'sc-vault-card',
            !unlocked ? 'is-locked' : '',
            soldOut ? 'is-soldout' : '',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <div
              key={entry.id}
              className={cardClass}
              data-testid={`alliance-vault-item-${entry.id}`}
            >
              <div className='sc-vault-head'>
                <strong className='sc-vault-name'>
                  {itemName(entry)} × {entry.amount}
                </strong>
                <span className='sc-vault-quota na-tabular-nums'>
                  {t('本周 {{bought}} / {{limit}}', { bought, limit })}
                </span>
              </div>
              <div className='sc-vault-foot'>
                <span
                  className={`sc-chip na-tabular-nums${short && unlocked && !soldOut ? ' is-short' : ''}`}
                >
                  {t('{{n}} 贡献', { n: formatAmount(entry.cost) })}
                </span>
                {!unlocked && (
                  <span className='sc-muted sc-vault-req'>
                    <Lock size={11} aria-hidden />
                    {t('{{n}} 级仙盟解锁', { n: entry.min_level })}
                  </span>
                )}
                <span className='sc-spacer' />
                <button
                  type='button'
                  className={
                    unlocked && !soldOut
                      ? 'sc-alliance-btn is-solid'
                      : 'sc-alliance-btn'
                  }
                  disabled={disabled}
                  onClick={() => onBuy?.(entry.id)}
                >
                  {!unlocked
                    ? t('{{n}} 级解锁', { n: entry.min_level })
                    : soldOut
                      ? t('本周已兑完')
                      : needHero
                        ? t('需先创角')
                        : t('兑换')}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// 同门成员列表与每日「灵气相助」按钮：独立导出以便单元测试与仙盟页复用。
export const AllianceMemberList = ({
  members,
  names,
  selfId,
  leader,
  busy,
  assistUsed = 0,
  assistLimit = 3,
  assistBlocked = false,
  assistedIds = [],
  onAssist,
  onKick,
  t,
}) => {
  const roster = Array.isArray(members) ? members : [];
  const assistedSet = new Set(Array.isArray(assistedIds) ? assistedIds : []);
  const assistExhausted = assistUsed >= assistLimit;
  return (
    <div className='sc-alliance-members' data-testid='alliance-member-list'>
      <div className='sc-assist-strip'>
        <span className='sc-assist-count na-tabular-nums'>
          <Sparkles size={13} aria-hidden />
          {t('今日同门灵气互助 {{used}} / {{limit}}', {
            used: assistUsed,
            limit: assistLimit,
          })}
        </span>
        <span className='sc-muted'>
          {t('助威得 80 灵石 + 10 声望，并添 20 盟资与贡献')}
        </span>
      </div>
      <ol className='sc-ladder'>
        {roster.map((row) => {
          if (!Number.isSafeInteger(row?.user_id) || row.user_id <= 0)
            return null;
          const isMe = row.user_id === selfId;
          const assisted = assistedSet.has(row.user_id);
          return (
            <li key={row.user_id} className={isMe ? 'is-me' : ''}>
              <span className='sc-ladder-who'>
                {row.role === 'leader' && <Crown size={14} />}
                <strong>{names?.[row.user_id] || `#${row.user_id}`}</strong>
              </span>
              <span className='sc-spacer' />
              <span className='sc-muted sc-ladder-meta na-tabular-nums'>
                {t('贡献 {{n}}', { n: formatAmount(row.contribution) })} ·{' '}
                {t('本周伤害 {{n}}', { n: formatAmount(row.week_damage) })}
              </span>
              {!isMe && (
                <span className='sc-ladder-actions'>
                  <button
                    type='button'
                    className='sc-alliance-btn sc-assist-btn is-solid'
                    disabled={
                      busy || assisted || assistExhausted || assistBlocked
                    }
                    onClick={() => onAssist?.(row.user_id)}
                  >
                    <Sparkles size={12} aria-hidden />
                    {assisted ? t('已相助') : t('灵气相助')}
                  </button>
                  {leader && (
                    <button
                      type='button'
                      className='sc-alliance-btn is-danger'
                      disabled={busy}
                      onClick={() => onKick?.(row.user_id)}
                    >
                      {t('请出')}
                    </button>
                  )}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
};
const AllianceHome = ({
  view,
  sect,
  now,
  heroEssence,
  busy,
  lastAttack,
  act,
  refreshVault,
  onRefresh,
}) => {
  const { t } = useTranslation();
  const text = useSectText();
  const confirm = useWendaoConfirm();
  const { alliance, boss } = view;
  const member = view.member ?? {};
  const bonus = alliance.level * view.rules?.bonus_per_level * 100;
  const toast = useCallback((body) => act('banquet/toast', body), [act]);
  const sendGift = useCallback((body) => act('gift/send', body), [act]);
  const claimGift = useCallback((body) => act('gift/claim', body), [act]);
  const infuse = useCallback((body) => act('astrolabe/infuse', body), [act]);
  const claimStar = useCallback((body) => act('astrolabe/claim', body), [act]);
  const utcDay = now
    ? new Date(now * 1000).toISOString().slice(0, 10)
    : undefined;
  const leader = alliance.leader_id === view.self;
  const [notice, setNotice] = useState(alliance.notice || '');
  const [gift, setGift] = useState({ stone: 0, herb: 0, ore: 0 });
  const home = useHomeDisciples(sect, now);
  const [team, picker] = useTeamPicker(home, teamSize);
  // useTeamPicker returns fresh IDs on every render. Keep the selected
  // snapshot stable through heartbeats, without changing the attack order.
  const [firstId, secondId, thirdId] = team;
  const selectedDisciples = useMemo(() => {
    const ids = [firstId, secondId, thirdId];
    return home.filter((d) => ids.includes(d.id));
  }, [home, firstId, secondId, thirdId]);
  const advisorProps = useMemo(
    () =>
      allianceAdvisorView({
        view,
        sect,
        disciples: home,
        heroEssence,
        utcDay,
        refreshRequired: Boolean(refreshVault),
      }),
    [heroEssence, home, refreshVault, sect, utcDay, view],
  );
  // Only the reset boundary changes this snapshot during a heartbeat.
  const gameDayExpired =
    sect?.daily?.reset_at > 0 && now >= sect.daily.reset_at;
  const banquetAdvisorSnapshot = useMemo(
    () => ({
      banquet: view.banquet,
      day: view.day,
      gameDay: sect?.daily?.day,
      expired: gameDayExpired,
      alliance: { level: alliance.level },
      resources: sect?.res,
    }),
    [
      alliance.level,
      gameDayExpired,
      sect?.daily?.day,
      sect?.res,
      view.banquet,
      view.day,
    ],
  );
  const attacked = Boolean(view.day && member.attack_day >= view.day);
  const giftFunds = gift.stone + gift.herb + 3 * gift.ore;
  // The form submits immediately. Only the advisor reserves room for
  // earlier steps of its plan. Recheck the draft when stock changes.
  const limits = {
    stone: donationInputLimit(sect.res?.stone),
    herb: donationInputLimit(sect.res?.herb),
    ore: donationInputLimit(sect.res?.ore),
  };
  const creditRoom = Math.min(
    allianceCreditRoom(member.contribution) ?? 0,
    allianceCreditRoom(alliance.funds) ?? 0,
  );
  const assistBlocked = useMemo(
    () =>
      allianceAssistCapacity(
        sect.res,
        view.rules?.assist_reward,
        creditRoom,
      ) === 0,
    [sect.res, view.rules?.assist_reward, creditRoom],
  );
  const canDonate =
    Number.isSafeInteger(giftFunds) &&
    giftFunds > 0 &&
    giftFunds <= creditRoom &&
    gift.stone <= limits.stone &&
    gift.herb <= limits.herb &&
    gift.ore <= limits.ore;
  const pending =
    member.pending_stone > 0 ||
    member.pending_rep > 0 ||
    member.pending_pills > 0;
  const confirmLeave = (target) => {
    const body = { expected_alliance_id: alliance.id };
    if (target) body.user_id = target;
    return confirm({
      title: target ? t('请出仙盟') : t('退出仙盟'),
      content: target
        ? t('确定把 {{name}} 请出仙盟？没领的奖励会作废。', {
            name: view.names[target] || target,
          })
        : t(
            '退出后贡献清零，没领的奖励作废，本周已取得的阶段与个人目标不会在换盟后重发；盟主退出时由贡献最高的成员接任。',
          ),
      okType: 'danger',
      onOk: () => act('leave', body),
    });
  };
  return (
    <div className='sc-alliance'>
      <div className='sc-arena-me sc-alliance-stats'>
        <span>
          {t('仙盟')}
          <strong>{alliance.name}</strong>
        </span>
        <span>
          {t('等级')}
          <strong>
            {alliance.level} / {view.rules?.max_level ?? '—'}
          </strong>
        </span>
        <span>
          {t('成员')}
          <strong>
            {alliance.members} / {view.cap}
          </strong>
        </span>
        <span>
          {t('盟资')}
          <strong>{formatAmount(alliance.funds)}</strong>
        </span>
        <span>
          {t('产出加成')}
          <strong>
            {Number.isFinite(bonus) ? `+${Math.round(bonus)}%` : '—'}
          </strong>
        </span>
      </div>
      <AllianceAdvisorPanel {...advisorProps} />
      {leader ? (
        <div className='sc-alliance-manage'>
          <input
            type='text'
            className='sc-alliance-notice-input'
            value={notice}
            maxLength={view.rules?.notice_max}
            placeholder={t('仙盟公告')}
            onChange={(event) => setNotice(event.target.value)}
          />
          <div className='sc-building-foot'>
            <button
              type='button'
              className='sc-alliance-btn'
              disabled={busy || notice === (alliance.notice || '')}
              onClick={() => act('notice', { notice })}
            >
              {t('保存公告')}
            </button>
            <button
              type='button'
              className='sc-alliance-btn is-solid'
              disabled={
                busy ||
                view.upgrade_cost <= 0 ||
                alliance.funds < view.upgrade_cost
              }
              onClick={() =>
                act('upgrade', {
                  expected_alliance_id: alliance.id,
                  expected_level: alliance.level,
                })
              }
            >
              {view.upgrade_cost > 0
                ? t('升级（{{n}} 盟资）', {
                    n: formatAmount(view.upgrade_cost),
                  })
                : t('已满级')}
            </button>
          </div>
        </div>
      ) : (
        alliance.notice && (
          <p className='sc-alliance-notice'>{alliance.notice}</p>
        )
      )}

      <AllianceBanquetPanel
        banquet={view.banquet}
        advisorSnapshot={banquetAdvisorSnapshot}
        busy={busy}
        onToast={toast}
        onRefresh={onRefresh}
      />

      <AllianceWishPanel
        wish={view.wish}
        names={view.names}
        busy={busy}
        onPublish={(body) => act('wish/publish', body)}
        onBoost={(body) => act('wish/boost', body)}
        onClaim={(body) => act('wish/claim', body)}
        onRefresh={onRefresh}
        sectRes={sect?.res}
        self={view.self}
        members={view.members}
        contribution={member.contribution}
        utcDay={utcDay}
      />

      <AllianceGiftPanel
        gift={view.gift}
        names={view.names}
        self={view.self ?? member.user_id}
        utcDay={utcDay}
        res={sect?.res}
        donation={gift}
        memberContribution={member.contribution}
        allianceFunds={alliance.funds}
        members={view.members}
        assistUsed={view.assist_used}
        assistLimit={view.assist_limit ?? view.rules?.assist_limit}
        assistedIds={view.assisted_ids}
        assistReward={view.rules?.assist_reward}
        assistExpired={
          gameDayExpired ||
          Boolean(sect?.daily?.day && view.day && sect.daily.day !== view.day)
        }
        busy={busy}
        onSend={sendGift}
        onClaim={claimGift}
        onRefresh={onRefresh}
      />

      <AllianceMentorPanel
        mentor={view.mentor}
        hasHero={view.has_hero}
        allianceId={alliance.id}
        memberContribution={member.contribution}
        names={view.names}
        self={view.self}
        utcDay={utcDay}
        busy={busy}
        onAction={act}
        onRefresh={onRefresh}
      />

      <AllianceAstrolabePanel
        astrolabe={view.astrolabe}
        utcDay={utcDay}
        res={sect.res}
        memberContribution={member.contribution}
        busy={busy}
        onInfuse={infuse}
        onClaim={claimStar}
        onRefresh={onRefresh}
      />

      <AllianceBountyPanel
        bounties={view.bounties}
        week={view.bounty_week}
        serverWeek={view.week}
        active={view.bounty_active}
        alliance={view.alliance}
        resources={sect?.res}
        members={view.members}
        self={view.self}
        day={view.day}
        attackDay={member.attack_day}
        boss={boss}
        teamReady={team.length > 0}
        assistReward={view.rules?.assist_reward}
        assistUsed={view.assist_used}
        assistLimit={view.assist_limit ?? view.rules?.assist_limit}
        assistedIds={view.assisted_ids}
        busy={busy}
        onClaim={(body) => act('bounty/claim', body)}
        onRefresh={onRefresh}
      />

      {boss && (
        <>
          <h4 className='sc-heading'>
            <Flame size={15} />
            {t('本周妖王 · {{level}} 级', { level: boss.level })}
            <span className='sc-muted'>
              {t('已击败 {{n}} 次', { n: boss.kills })}
            </span>
          </h4>
          <div className='sc-fighter-hp sc-boss-hp'>
            <Bar value={boss.hp} max={boss.max_hp} kind='hp' />
            <span>
              {boss.hp > 0
                ? `${formatAmount(boss.hp)} / ${formatAmount(boss.max_hp)}`
                : t('本周已击败')}
            </span>
          </div>
          <AllianceBossPanel
            boss={boss}
            array={view.array}
            day={view.day}
            week={view.week}
            member={member}
            memberCount={alliance.members}
            candidates={home}
            selectedDisciples={selectedDisciples}
            lastAttack={lastAttack}
            resources={text.resources}
            breakPillName={text.pills.break?.name}
            t={t}
          />
          {picker}
          <div className='sc-building-foot'>
            <span className='sc-muted'>
              {t('本周我的伤害 {{n}}', {
                n: formatAmount(
                  member.week === view.week ? member.week_damage : 0,
                ),
              })}
            </span>
            <span className='sc-spacer' />
            <button
              type='button'
              className='sc-alliance-btn is-danger is-solid'
              disabled={
                busy ||
                !view.day ||
                attacked ||
                !(boss.hp > 0) ||
                team.length === 0
              }
              onClick={() => act('attack', { team })}
            >
              {attacked ? t('今天已讨伐') : t('讨伐妖王')}
            </button>
          </div>
        </>
      )}
      {pending && (
        <div className='sc-building-foot sc-alliance-pending'>
          <Gift size={16} />
          <span>{t('待领奖励')}</span>
          <CostChips
            cost={{ stone: member.pending_stone, rep: member.pending_rep }}
            sign='+'
          />
          {member.pending_pills > 0 && (
            <span className='sc-muted'>
              {text.pills.break?.name} × {member.pending_pills}
            </span>
          )}
          <span className='sc-spacer' />
          <button
            type='button'
            className='sc-alliance-btn is-solid'
            disabled={busy}
            onClick={() => act('claim')}
          >
            {t('领取')}
          </button>
        </div>
      )}

      <h4 className='sc-heading'>{t('捐献')}</h4>
      <div className='sc-donate-card'>
        <div className='sc-donate-grid'>
          {['stone', 'herb', 'ore'].map((key) => (
            <label key={key} className='sc-alliance-donation'>
              {text.resources[key]}
              <input
                type='number'
                inputMode='numeric'
                min={0}
                max={limits[key]}
                step={1}
                value={gift[key]}
                onChange={(event) => {
                  const value = event.target.valueAsNumber;
                  const amount = Math.min(
                    limits[key],
                    Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0,
                  );
                  setGift((previous) => ({ ...previous, [key]: amount }));
                }}
              />
            </label>
          ))}
        </div>
        <div className='sc-building-foot'>
          <span className='sc-muted'>
            {t('折合 {{n}} 盟资（玄铁一份折 3 点）', {
              n: Number.isSafeInteger(giftFunds) ? giftFunds : '—',
            })}
          </span>
          <span className='sc-spacer' />
          <button
            type='button'
            className='sc-alliance-btn is-solid'
            disabled={busy || !canDonate}
            onClick={async () => {
              if (await act('donate', gift))
                setGift({ stone: 0, herb: 0, ore: 0 });
            }}
          >
            {t('捐献')}
          </button>
        </div>
      </div>

      {Array.isArray(view.vault) && view.vault.length > 0 && (
        <>
          <h4 className='sc-heading'>
            <Gem size={15} />
            {t('仙盟藏宝库')}
          </h4>
          {refreshVault && (
            <div role='status'>
              {t('已兑换')}
              <button
                type='button'
                className='sc-alliance-btn'
                onClick={refreshVault}
              >
                {t('刷新')}
              </button>
            </div>
          )}
          <AllianceVaultShelf
            vault={view.vault}
            contribution={member.contribution || 0}
            hasHero={view.has_hero !== false}
            busy={busy || Boolean(refreshVault)}
            onBuy={(itemId) => act('vault/buy', { item: itemId })}
            pills={text.pills}
            rares={text.rares}
            t={t}
          />
        </>
      )}

      <AllianceVaultGuide
        allianceLevel={alliance.level}
        contribution={member.contribution}
        vault={view.vault}
        vaultBought={view.vault_bought}
        week={view.week}
        gameDay={sect?.daily?.day}
        gameDayExpired={gameDayExpired}
        refreshRequired={Boolean(refreshVault)}
        sectRes={sect?.res}
        sectPills={sect?.pills}
        sectRare={sect?.rare}
        heroEssence={heroEssence}
        hasHero={view.has_hero}
        assistUsed={view.assist_used ?? 0}
        assistLimit={view.assist_limit ?? view.rules?.assist_limit ?? 3}
        assistedIds={view.assisted_ids}
        members={view.members}
        self={view.self}
        gift={view.gift}
        mentor={view.mentor}
        wish={view.wish}
        astrolabe={view.astrolabe}
        bounties={view.bounties}
        banquet={view.banquet}
        boss={view.boss}
        attackDay={member.attack_day}
        day={view.day}
      />

      <h4 className='sc-heading'>
        <Users size={15} />
        {t('成员')}
      </h4>
      <AllianceMemberList
        assistBlocked={assistBlocked}
        members={view.members}
        names={view.names}
        selfId={view.self}
        leader={leader}
        busy={busy}
        assistUsed={view.assist_used ?? 0}
        assistLimit={view.assist_limit ?? view.rules?.assist_limit ?? 3}
        assistedIds={view.assisted_ids || []}
        onAssist={(targetUserId) =>
          act('assist', { target_user_id: targetUserId })
        }
        onKick={(targetUserId) => confirmLeave(targetUserId)}
        t={t}
      />
      <div className='sc-building-foot'>
        <span className='sc-spacer' />
        <button
          type='button'
          className='sc-alliance-btn is-danger'
          disabled={busy}
          onClick={() => confirmLeave(0)}
        >
          {t('退出仙盟')}
        </button>
      </div>
    </div>
  );
};

// 仙盟页。post 是宗门页的请求(共用忙碌状态与错误提示)，onSect 收下操作之后的最新宗门。
const Alliance = ({ sect, now, busy, post, onSect, onEvents }) => {
  const { t } = useTranslation();
  const { refreshAgenda } = useWendaoShell();
  const shell = useWendao();
  const { triggerCelebrate, syncSectState, syncTravelHero, notify } =
    shell || {};
  const [view, setView] = useState(null);
  const [lastAttack, setLastAttack] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshRequired, setRefreshRequired] = useState(false);
  const pendingVault = useRef(new Map());
  const pendingGiftClaim = useRef(null);
  const pendingMentorPost = useRef(null);
  const pendingMentorLearn = useRef(null);
  const loading = useRef(false);
  const heroEssence = shell?.heroState?.hero?.essence;

  const load = useCallback(async () => {
    // 灵礼和传功同时跨 UTC 零点时只请求一次仙盟页。
    if (loading.current) return;
    loading.current = true;
    setRefreshing(true);
    try {
      const response = await gameGet('/api/game/wendao/sect/alliance', t);
      if (response.data) {
        setView(response.data);
        setRefreshRequired(false);
      }
    } finally {
      loading.current = false;
      setRefreshing(false);
    }
  }, [t]);
  useEffect(() => {
    load();
  }, [load]);

  // 响应丢失时，手动重试同一商品也要沿用原编号。
  const buyVault = useCallback(async (url, body, translate) => {
    const pending = pendingVault.current;
    const id = pending.get(body.item) || newRequestId();
    pending.set(body.item, id);
    const result = await gamePostOnce(
      url,
      { ...body, request_id: id, supports_refresh: true },
      translate,
    );
    if (!result.network && !result.auth && !result.limited) {
      pending.delete(body.item);
    }
    return result;
  }, []);

  // 同一天可领多份。自动重试仍然断网时，手动重试同一领取次数也沿用原收据。
  const allianceId = view?.alliance?.id;
  const claimed = view?.gift?.claimed;
  const claimGiftOnce = useCallback(
    async (url, body, translate) => {
      const key = [allianceId, body.expected_day, claimed].join('/');
      const id = requestReceiptFor(pendingGiftClaim, key);
      const result = await gamePostOnce(
        url,
        { ...body, request_id: id },
        translate,
      );
      // 首次响应丢失后，重试被限流或要求登录仍不能确定第一次是否到账。
      if (!result.auth && !result.limited) {
        settleRequestReceipt(pendingGiftClaim, result);
      }
      return result;
    },
    [allianceId, claimed],
  );

  const mentorOnce = useCallback(async (url, body, translate) => {
    // 发帖和参悟各有一次额度。交替重试时不能挤掉另一笔待确认的收据。
    const pending =
      body.action === 'mentor_post' ? pendingMentorPost : pendingMentorLearn;
    const key = [
      body.expected_alliance_id,
      body.expected_day,
      body.action,
      body.target_user_id,
      body.element,
    ].join('/');
    const request_id = requestReceiptFor(pending, key);
    const result = await gamePostOnce(url, { ...body, request_id }, translate);
    if (!result.auth && !result.limited) {
      settleRequestReceipt(pending, result);
    }
    if (result.network)
      return { ...result, error: translate('wendao.allianceMentor.retry') };
    if (result.code === 'game.shop_item_limit')
      return { ...result, error: translate('wendao.allianceMentor.noRoom') };
    return result;
  }, []);

  // 消耗和领奖操作带请求编号，网络断了重发不会重复扣发。
  const act = useCallback(
    async (action, body = {}) => {
      const banquet = action === 'banquet/toast';
      const wishAction = action.startsWith('wish/');
      const giftAction = action === 'gift/send' || action === 'gift/claim';
      const mentorAction =
        action === 'mentor_post' || action === 'mentor_learn';
      const astrolabe =
        action === 'astrolabe/infuse' || action === 'astrolabe/claim';
      const idempotent =
        banquet ||
        wishAction ||
        giftAction ||
        astrolabe ||
        action === 'donate' ||
        action === 'assist' ||
        action === 'attack' ||
        action === 'claim' ||
        action === 'bounty/claim';
      let send = idempotent ? gamePostOnce : undefined;
      if (action === 'vault/buy') send = buyVault;
      if (action === 'gift/claim') send = claimGiftOnce;
      const data = mentorAction
        ? await post(
            '/api/game/wendao/alliance/action',
            { ...body, action },
            mentorOnce,
          )
        : await post(
            `/api/game/wendao/sect/alliance/${action}`,
            giftAction
              ? { ...body, expected_alliance_id: view.alliance.id }
              : body,
            send,
          );
      if (!data) {
        // 换盟、升级或日期变化后，只刷新旧页面，等掌门重新确认。
        if (
          banquet ||
          wishAction ||
          giftAction ||
          mentorAction ||
          astrolabe ||
          action === 'leave' ||
          action === 'upgrade' ||
          action === 'bounty/claim'
        ) {
          await load();
        }
        return false;
      }
      if (banquet) {
        // 举杯只返回本次宴席快照，保留同页的盟务和周首领。跨日重放或换盟后重新取页。
        if (
          data.alliance_id !== view.alliance.id ||
          !data.banquet?.day ||
          data.banquet.day !== view.day
        ) {
          await load();
        } else {
          setView((current) => ({ ...current, banquet: data.banquet }));
        }
      } else if (wishAction) {
        // 祈愿按 UTC 日返回局部快照。仅合并本盟当日的榜单与本人贡献。
        if (
          data.alliance_id !== view.alliance.id ||
          data.wish.day !== view.wish.day
        ) {
          await load();
        } else {
          setView((current) => {
            const next = { ...current, wish: data.wish };
            if (data.contribution == null) return next;
            next.member = {
              ...current.member,
              contribution: data.contribution,
            };
            next.members = current.members
              .map((row) =>
                row.user_id === current.self
                  ? { ...row, contribution: data.contribution }
                  : row,
              )
              .sort(
                (a, b) =>
                  b.contribution - a.contribution || a.joined_at - b.joined_at,
              );
            return next;
          });
        }
      } else if (astrolabe || giftAction || mentorAction) {
        const section = mentorAction
          ? 'mentor'
          : giftAction
            ? 'gift'
            : 'astrolabe';
        const snapshot = data[section];
        if (
          data.alliance_id !== view.alliance.id ||
          !snapshot?.day ||
          snapshot.day !== view[section]?.day ||
          (astrolabe && snapshot.week !== view.astrolabe?.week)
        ) {
          await load();
        } else {
          // 重放也使用服务器返回的贡献余额，避免重复累加或藏宝库仍显示旧余额。
          setView((current) => {
            if (
              current.alliance?.id !== data.alliance_id ||
              current[section]?.day !== snapshot.day
            )
              return current;
            const contribution =
              data.member_contribution ?? current.member?.contribution;
            const members = (
              Array.isArray(current.members) ? current.members : []
            )
              .filter(Boolean)
              .map((row) =>
                row.user_id === current.self ? { ...row, contribution } : row,
              )
              .sort(
                (a, b) =>
                  b.contribution - a.contribution || a.joined_at - b.joined_at,
              );
            return {
              ...current,
              [section]: snapshot,
              member: { ...current.member, contribution },
              members,
            };
          });
        }
      } else if (data.refresh_required) {
        // 兑换已确认。保留货架，只重新读取页面，刷新成功前不再提交购买。
        setRefreshRequired(true);
        load();
        syncSectState?.();
      } else {
        setView(data);
        setRefreshRequired(false);
      }
      if (action === 'mentor_learn') syncTravelHero?.();
      if (data.sect) onSect(data.sect);
      if (data.events?.length) onEvents(data.events);
      if (
        action === 'assist' ||
        ((banquet ||
          wishAction ||
          giftAction ||
          mentorAction ||
          astrolabe ||
          action === 'bounty/claim') &&
          !data.replayed)
      ) {
        playSound('win');
      } else if (action === 'vault/buy') {
        playSound('win');
        if (body.item === 'vault_essence') {
          syncTravelHero?.();
          if (!data.replayed) {
            notify?.(t('已从仙盟藏宝库兑换器魂 ×30'), 'success');
          }
        }
      } else if (action === 'attack' && data.attack) {
        setLastAttack(data.attack);
        playSound(data.attack.killed ? 'win' : 'hit');
        if (data.attack.killed) {
          if (triggerCelebrate) triggerCelebrate(1);
          else celebrate(1);
        }
      } else if (
        action === 'leave' ||
        action === 'join' ||
        action === 'create'
      ) {
        setLastAttack(null);
      }
      if (action !== 'notice' && action !== 'upgrade') refreshAgenda();
      return true;
    },
    [
      buyVault,
      claimGiftOnce,
      mentorOnce,
      load,
      notify,
      onEvents,
      onSect,
      post,
      refreshAgenda,
      syncSectState,
      syncTravelHero,
      t,
      triggerCelebrate,
      view,
    ],
  );

  if (!view) return null;
  if (!view.alliance) {
    return <AllianceList view={view} sect={sect} busy={busy} act={act} />;
  }
  return (
    <AllianceHome
      key={view.alliance.id}
      view={view}
      sect={sect}
      now={now}
      heroEssence={heroEssence}
      busy={busy || refreshing}
      onRefresh={load}
      lastAttack={lastAttack}
      act={act}
      refreshVault={refreshRequired ? load : null}
    />
  );
};

export default Alliance;
