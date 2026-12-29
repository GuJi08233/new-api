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
import {
  Castle,
  Crown,
  Flame,
  Gem,
  RefreshCw,
  Shield,
  Sparkles,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gameGet } from '../common/api';
import { getClassText } from '../dungeon/text';
import {
  getArenaRank,
  getArenaRankText,
  getElementNames,
  getRealmNames,
} from '../sect/text';
import { formatAmount } from '../sect/parts';
import { getBeastStageNames } from './cave/text';
import { getBeastNames, getSkillNames, getWeaponNames } from './doufa/text';
import { getHeroTitle, getTitleNames } from './journey/text';
import DaoCardModal from './DaoCardModal';
import { readDaoCardField } from './dao_card_advisor';
import DuelRun from './duel/DuelRun';
import SparAdvisorPanel from './duel/SparAdvisorPanel';
import { useWendaoNow } from './context';
import { rankingsWeekIndex, readRankingsWeek } from './rankings_advisor';
import RankingsAdvisorPanel from './RankingsAdvisorPanel';
import PhoneSheet from './Sheet';
import { useWendao } from './store';

const RANKINGS_SHEET_ID = 'rankings';

const RANK_TABS = [
  { key: 'realm', Icon: Sparkles },
  { key: 'gear', Icon: Gem },
  { key: 'tower', Icon: Star },
  { key: 'rift', Icon: Castle },
  { key: 'tribulation', Icon: Flame },
  { key: 'arena', Icon: Swords },
  { key: 'alliance', Icon: Shield },
];

// 我的战帖概况卡：预览其他道友在风云榜点击「切磋」时将迎战的本人镜影配置。
export const MySparProfileCard = React.memo(function MySparProfileCard({
  hero,
  t,
}) {
  if (!hero) return null;
  const classes = getClassText(t);
  const realms = getRealmNames(t);
  const elements = getElementNames(t);
  const beastNames = getBeastNames(t);
  const beastStages = getBeastStageNames(t);
  const weaponNames = getWeaponNames(t);
  const skillNames = getSkillNames(t);

  const className = classes[hero.class]?.name || hero.class || '';
  const realmName = realms[hero.realm ?? 0] || '';
  const title = getHeroTitle(t, hero);
  const equipSummary = hero.equip_summary || {};
  const gearScore = equipSummary.score || 0;
  const sets = Array.isArray(equipSummary.sets) ? equipSummary.sets : [];
  let topSet = null;
  for (const set of sets) {
    if (
      !topSet ||
      set.pieces > topSet.pieces ||
      (set.pieces === topSet.pieces && set.element < topSet.element)
    ) {
      topSet = set;
    }
  }
  const activeBeast =
    (hero.beasts || []).find(
      (b) => b && b.id === hero.beast_out && !(b.hatch > 0),
    ) || null;
  const beastResonance = Boolean(
    hero.beast_resonance || activeBeast?.resonance,
  );
  const loadout = hero.arms?.loadout || null;
  const weapons = (loadout?.weapons || []).map((w) => weaponNames[w] || w);
  const skill = loadout?.skill
    ? skillNames[loadout.skill] || loadout.skill
    : '';
  const loadoutLabel = [weapons.join(' / '), skill].filter(Boolean).join(' · ');

  return (
    <section
      data-testid='rankings-my-spar-card'
      style={{
        marginBottom: 12,
        padding: '10px 12px',
        border:
          '1px solid color-mix(in srgb, var(--wd-gold, #b07a22) 45%, transparent)',
        borderLeft: '3px solid var(--wd-gold, #b07a22)',
        borderRadius: 10,
        background:
          'linear-gradient(135deg, var(--wd-gold-soft, rgba(176,122,34,0.1)) 0%, var(--wd-paper-2) 65%)',
        color: 'var(--wd-ink)',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '4px 8px',
          marginBottom: 6,
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            fontFamily: 'var(--wd-serif, inherit)',
            fontSize: 13,
            fontWeight: 700,
            color: 'var(--wd-ink)',
          }}
        >
          <Swords size={13} style={{ color: 'var(--wd-red)' }} aria-hidden />
          <span>{t('我的战帖概况')}</span>
        </span>
        <span
          style={{
            fontSize: 11,
            color: 'var(--wd-ink-2)',
          }}
        >
          {t('道友点击「切磋」将迎战此镜影')}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: '4px 8px',
          marginBottom: 8,
          fontSize: 12,
        }}
      >
        <strong
          style={{
            fontFamily: 'var(--wd-serif, inherit)',
            fontSize: 13,
          }}
        >
          {[
            className,
            t('{{realm}} {{layer}} 层', {
              realm: realmName,
              layer: hero.layer || 1,
            }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </strong>
        {title && (
          <span
            data-testid='rankings-spar-title'
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              padding: '1px 7px',
              borderRadius: 999,
              border:
                '1px solid color-mix(in srgb, var(--wd-red, #b23a2a) 38%, transparent)',
              background: 'var(--wd-red-soft, rgba(178,58,42,0.12))',
              color: 'var(--wd-ink)',
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            <Crown size={11} aria-hidden />
            <span>{title}</span>
          </span>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
          gap: 6,
          fontSize: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            padding: '6px 8px',
            borderRadius: 8,
            border: '1px solid var(--wd-line)',
            background: 'var(--wd-paper)',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              color: 'var(--wd-ink-2)',
            }}
          >
            <Gem size={11} aria-hidden />
            <span>{t('本命法器评分')}</span>
          </span>
          <strong className='na-tabular-nums' style={{ fontSize: 12 }}>
            {formatAmount(gearScore)}
            {topSet && (
              <span
                style={{
                  marginLeft: 6,
                  fontWeight: 500,
                  fontSize: 11,
                  color: 'var(--wd-ink)',
                }}
              >
                {t('{{el}}{{n}}件套', {
                  el: elements[topSet.element] || '',
                  n: topSet.pieces,
                })}
              </span>
            )}
          </strong>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            padding: '6px 8px',
            borderRadius: 8,
            border: '1px solid var(--wd-line)',
            background: 'var(--wd-paper)',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              color: 'var(--wd-ink-2)',
            }}
          >
            <Flame size={11} aria-hidden />
            <span>{t('出战灵兽')}</span>
          </span>
          <strong style={{ fontSize: 12 }}>
            {activeBeast ? (
              <>
                {activeBeast.name ||
                  beastNames[activeBeast.kind] ||
                  activeBeast.kind}{' '}
                <span className='na-tabular-nums'>
                  Lv.{activeBeast.level || 1}
                </span>
                {beastStages[activeBeast.stage] && (
                  <span
                    style={{
                      marginLeft: 4,
                      fontWeight: 400,
                      fontSize: 11,
                      color: 'var(--wd-ink-2)',
                    }}
                  >
                    {beastStages[activeBeast.stage]}
                  </span>
                )}
                {beastResonance && (
                  <span
                    data-testid='rankings-spar-resonance'
                    style={{
                      marginLeft: 6,
                      padding: '0 5px',
                      borderRadius: 999,
                      background:
                        'var(--wd-jade-soft, rgba(61, 122, 90, 0.14))',
                      color: 'var(--wd-ink)',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  >
                    {t('五行共鸣')}
                  </span>
                )}
              </>
            ) : (
              <span
                style={{
                  fontWeight: 400,
                  color: 'var(--wd-ink-2)',
                }}
              >
                {t('未出战')}
              </span>
            )}
          </strong>
        </div>

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            padding: '6px 8px',
            borderRadius: 8,
            border: '1px solid var(--wd-line)',
            background: 'var(--wd-paper)',
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 11,
              color: 'var(--wd-ink-2)',
            }}
          >
            <Swords size={11} aria-hidden />
            <span>{t('出战配置')}</span>
          </span>
          <strong style={{ fontSize: 12 }}>
            {loadoutLabel || t('默认配置')}
          </strong>
        </div>
      </div>
    </section>
  );
});

const RankingsPanel = ({ visible, onClose }) => {
  const { t } = useTranslation();
  const shell = useWendao();
  const hero = shell?.heroState?.hero || null;
  const hasHero = Boolean(hero);
  const [tab, setTab] = useState('realm');
  const week = useMemo(
    () => (visible ? readRankingsWeek(hero) : null),
    [visible, hero],
  );
  const period = useWendaoNow((now) =>
    visible ? rankingsWeekIndex(week, now) : null,
  );
  const [boards, setBoards] = useState({ period });
  const sequence = useRef(0);
  const requests = useRef({});
  const {
    data,
    loading = false,
    error,
  } = (boards.period === period && boards[tab]) || {};
  useEffect(() => {
    if (!visible || boards.period === period) return;
    // A late legacy response can populate every tab. Retire its entire
    // request map before starting the first request of the new week.
    requests.current = {};
    setBoards({ period });
  }, [visible, boards.period, period]);
  const [sparTarget, setSparTarget] = useState(null);
  const [daoTarget, setDaoTarget] = useState(null);
  const [daoResult, setDaoResult] = useState(null);
  // A previous projection must never be interpreted under a new viewer scope.
  const daoResponse = daoResult?.target === daoTarget ? daoResult : null;

  useEffect(() => {
    if (!visible || daoTarget === null) return;
    let active = true;
    const url =
      daoTarget === 'self'
        ? '/api/game/wendao/dao-card'
        : `/api/game/wendao/dao-card?user_id=${encodeURIComponent(daoTarget)}`;
    gameGet(url, t).then((response) => {
      if (!active) return;
      const error = readDaoCardField(response, 'error', true);
      setDaoResult({
        target: daoTarget,
        data: error ? null : readDaoCardField(response, 'data'),
        error: typeof error === 'string' ? error : null,
      });
    });
    return () => {
      active = false;
    };
  }, [visible, daoTarget, t]);

  const load = useCallback(async () => {
    const latest = requests.current;
    if (latest[tab]?.pending) return;
    const id = ++sequence.current;
    latest[tab] = { id, pending: true };
    setBoards((prev) => ({
      ...prev,
      [tab]: { data: prev[tab]?.data, loading: true },
    }));

    const { data, error } = await gameGet(
      `/api/game/wendao/rankings?board=${tab}`,
      t,
    );
    if (latest !== requests.current || latest[tab].id !== id) return;
    latest[tab] = { id };
    if (!Array.isArray(data?.[tab]) || (data.board && data.board !== tab)) {
      setBoards((prev) => ({
        ...prev,
        [tab]: { error: error || t('加载榜单失败') },
      }));
      return;
    }

    // 旧服一次返回全榜。按每张榜的请求顺序合并，较新的全榜也能取代仍在途的旧请求。
    const updates = { [tab]: { data } };
    if (!data.board) {
      for (const { key } of RANK_TABS) {
        if (!Array.isArray(data[key]) || latest[key]?.id > id) continue;
        latest[key] = { id };
        updates[key] = { data };
      }
    }
    setBoards((prev) => ({ ...prev, ...updates }));
  }, [tab, t]);

  useEffect(() => {
    if (!visible) {
      setDaoTarget(null);
      setDaoResult(null);
      return;
    }
    if (!data && !loading && !error) load();
  }, [visible, data, loading, error, load]);

  // 抽屉关闭时保留榜单缓存和在途请求，但不投影隐藏的行。切磋有独立的生命周期。
  if (!visible && !sparTarget) return null;

  const tabLabels = {
    realm: t('修为榜'),
    gear: t('法器榜'),
    tower: t('星渊榜'),
    rift: t('九幽秘境榜'),
    tribulation: t('渡劫榜'),
    arena: t('宗门论剑榜'),
    alliance: t('仙盟榜'),
  };

  const classes = getClassText(t);
  const realms = getRealmNames(t);
  const elements = getElementNames(t);
  const titleNames = getTitleNames(t);
  const arenaRankNames = getArenaRankText(t);
  const rows = data?.[tab] || [];
  const selfId = data?.me?.user_id ?? data?.self ?? 0;
  const myRank = data?.me?.rank ?? data?.my_ranks?.[tab] ?? 0;
  const allianceId = data?.me?.alliance_id ?? data?.my_ranks?.alliance_id ?? 0;

  const renderSparButton = (row, isMe, userId) => {
    if (isMe || !hasHero || !userId || !row.class) return null;
    const label = row.name || `#${userId}`;
    return (
      <button
        type='button'
        className='wd-rank-action wd-rank-spar-btn'
        onClick={() => setSparTarget({ user_id: userId, name: label })}
      >
        <Swords size={12} aria-hidden />
        {t('切磋')}
      </button>
    );
  };

  const identityText = (identity) => {
    if (identity === 'master') return t('掌门');
    if (identity === 'disciple') return t('弟子');
    return t('散修');
  };

  const renderMyRank = () => {
    if (!data) return null;
    if (tab === 'alliance') {
      const myAllianceRow =
        allianceId > 0 ? rows.find((row) => row.id === allianceId) : null;
      return (
        <div className='wd-rank-me'>
          <span>
            {myAllianceRow
              ? t('本盟当前排名：第 {{n}} 名（{{name}}）', {
                  n: myAllianceRow.rank,
                  name: myAllianceRow.name,
                })
              : allianceId > 0
                ? t('本盟暂未进入前二十')
                : t('尚未加入仙盟')}
          </span>
          <span className='na-tabular-nums'>
            {t('仅展示前 {{n}} 席', { n: 20 })}
          </span>
        </div>
      );
    }
    return (
      <div className='wd-rank-me'>
        <span>
          {myRank > 0
            ? t('我的排名：第 {{n}} 名', { n: myRank })
            : t('我的排名：暂未上榜')}
        </span>
        <span className='na-tabular-nums'>
          {t('仅展示前 {{n}} 席', { n: 20 })}
        </span>
      </div>
    );
  };

  const renderRow = (row) => {
    // Capture the validated ID for the click. Only the header can open 'self'.
    const id = readDaoCardField(row, 'user_id');
    const userId = Number.isSafeInteger(id) && id > 0 ? id : 0;
    const isMe =
      tab === 'alliance'
        ? row.id > 0 && row.id === allianceId
        : userId > 0 && userId === selfId;
    const topClass =
      row.rank === 1
        ? 'is-top1'
        : row.rank === 2
          ? 'is-top2'
          : row.rank === 3
            ? 'is-top3'
            : '';
    const rowClass = ['wd-rank-row', topClass, isMe ? 'is-me' : '']
      .filter(Boolean)
      .join(' ');

    const name = row.name || `#${userId}`;
    const playerName =
      !isMe && userId > 0 && row.class ? (
        <button
          type='button'
          className='wd-dao-card-player'
          data-testid={`rankings-dao-card-${userId}`}
          aria-label={`${name} · ${t('wendao.daoCard.heading')}`}
          aria-haspopup='dialog'
          onClick={() => setDaoTarget(userId)}
        >
          {name}
        </button>
      ) : (
        name
      );

    if (tab === 'realm') {
      const cls = classes[row.class]?.name || '';
      const realmName = realms[row.realm ?? 0] || '';
      return (
        <li key={`realm-${userId}-${row.rank}`} className={rowClass}>
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong>{playerName}</strong>
            <small>
              {[
                cls,
                identityText(row.identity),
                row.sect_power > 0
                  ? t('宗门战力 {{n}}', { n: formatAmount(row.sect_power) })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          <div className='wd-rank-score'>
            <strong>
              {t('{{realm}} {{layer}} 层', {
                realm: realmName,
                layer: row.layer || 1,
              })}
            </strong>
            {row.steps > 0 && (
              <small>{t('问心阶第 {{n}} 级', { n: row.steps })}</small>
            )}
          </div>
          {renderSparButton(row, isMe, userId)}
        </li>
      );
    }

    if (tab === 'gear') {
      const cls = classes[row.class]?.name || '';
      const realmName = realms[row.realm ?? 0] || '';
      const titleLabel = row.title ? titleNames[row.title] || row.title : '';
      const hasSet = row.set_pieces >= 2;
      return (
        <li
          key={`gear-${userId}-${row.rank}`}
          className={rowClass}
          data-testid={`rank-gear-row-${userId}`}
        >
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              {playerName}
              {titleLabel && (
                <span
                  data-testid={`rank-gear-title-${userId}`}
                  style={{
                    padding: '0 6px',
                    borderRadius: 999,
                    border:
                      '1px solid color-mix(in srgb, var(--wd-red, #b23a2a) 35%, transparent)',
                    background: 'var(--wd-red-soft, rgba(178,58,42,0.12))',
                    color: 'var(--wd-ink)',
                    fontSize: 10,
                    fontWeight: 600,
                  }}
                >
                  {titleLabel}
                </span>
              )}
              {hasSet && (
                <span
                  data-testid={`rank-gear-set-${userId}`}
                  style={{
                    padding: '0 6px',
                    borderRadius: 999,
                    border:
                      '1px solid color-mix(in srgb, var(--wd-gold, #b07a22) 45%, transparent)',
                    background: 'var(--wd-gold-soft, rgba(176,122,34,0.12))',
                    color: 'var(--wd-ink)',
                    fontSize: 10,
                    fontWeight: 600,
                  }}
                >
                  {t('{{el}}{{n}}件套', {
                    el: elements[row.set_element] || '',
                    n: row.set_pieces,
                  })}
                </span>
              )}
            </strong>
            <small>
              {[
                cls,
                t('{{realm}} {{layer}} 层', {
                  realm: realmName,
                  layer: row.layer || 1,
                }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          <div className='wd-rank-score'>
            <strong>{formatAmount(row.score || 0)}</strong>
            <small>{t('法器评分')}</small>
          </div>
          {renderSparButton(row, isMe, userId)}
        </li>
      );
    }

    if (tab === 'tower') {
      const cls = classes[row.class]?.name || '';
      const realmName = realms[row.realm ?? 0] || '';
      const titleLabel = row.title ? titleNames[row.title] || row.title : '';
      const bestFloor = row.best_floor || 0;
      const weekFloor = row.week_floor || 0;
      return (
        <li
          key={`tower-${userId}-${row.rank}`}
          className={rowClass}
          data-testid={`rank-tower-row-${userId}`}
        >
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong
              style={{
                display: 'inline-flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {playerName}
              {titleLabel && (
                <span
                  data-testid={`rank-tower-title-${userId}`}
                  style={{
                    padding: '0 6px',
                    borderRadius: 999,
                    border:
                      '1px solid color-mix(in srgb, var(--wd-red, #b23a2a) 35%, transparent)',
                    background: 'var(--wd-red-soft, rgba(178,58,42,0.12))',
                    color: 'var(--wd-ink)',
                    fontSize: 10,
                    fontWeight: 600,
                  }}
                >
                  {titleLabel}
                </span>
              )}
              <span
                data-testid={`rank-tower-best-${userId}`}
                style={{
                  padding: '0 6px',
                  borderRadius: 999,
                  border:
                    '1px solid color-mix(in srgb, var(--wd-gold, #b07a22) 45%, transparent)',
                  background: 'var(--wd-gold-soft, rgba(176,122,34,0.12))',
                  color: 'var(--wd-ink)',
                  fontSize: 10,
                  fontWeight: 600,
                }}
              >
                {t('最高第 {{n}} 层', { n: bestFloor })}
              </span>
              <span
                data-testid={`rank-tower-week-${userId}`}
                style={{
                  padding: '0 6px',
                  borderRadius: 999,
                  border:
                    weekFloor > 0
                      ? '1px solid color-mix(in srgb, var(--wd-jade, #3d7a5a) 42%, transparent)'
                      : '1px solid var(--wd-line)',
                  background:
                    weekFloor > 0
                      ? 'var(--wd-jade-soft, rgba(61,122,90,0.14))'
                      : 'var(--wd-paper)',
                  color: weekFloor > 0 ? 'var(--wd-ink)' : 'var(--wd-ink-2)',
                  fontSize: 10,
                  fontWeight: 600,
                }}
              >
                {weekFloor > 0
                  ? t('本周第 {{n}} 层', { n: weekFloor })
                  : t('本周待攀登')}
              </span>
            </strong>
            <small>
              {[
                cls,
                t('{{realm}} {{layer}} 层', {
                  realm: realmName,
                  layer: row.layer || 1,
                }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          <div className='wd-rank-score'>
            <strong>{t('第 {{n}} 层', { n: bestFloor })}</strong>
            <small>
              {weekFloor > 0
                ? t('本周第 {{n}} 层', { n: weekFloor })
                : t('星渊无尽塔')}
            </small>
          </div>
          {renderSparButton(row, isMe, userId)}
        </li>
      );
    }

    if (tab === 'rift') {
      const cls = classes[row.class]?.name || '';
      return (
        <li key={`rift-${userId}-${row.rank}`} className={rowClass}>
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong>{name}</strong>
            {cls && <small>{cls}</small>}
          </div>
          <div className='wd-rank-score'>
            <strong>{t('第 {{n}} 重', { n: row.floors || 0 })}</strong>
            <small>
              {t('评分 {{n}}', { n: formatAmount(row.score || 0) })}
            </small>
          </div>
          {renderSparButton(row, isMe, userId)}
        </li>
      );
    }

    if (tab === 'tribulation') {
      const cls = classes[row.class || row.rift_class]?.name || '';
      const bestTrib = row.best_tribulation || 0;
      return (
        <li
          key={`tribulation-${userId}-${row.rank}`}
          className={rowClass}
          data-testid={`rank-trib-row-${userId}`}
        >
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              {playerName}
              <span
                data-testid={`rank-trib-badge-${userId}`}
                style={{
                  padding: '0 6px',
                  borderRadius: 999,
                  border:
                    bestTrib > 0
                      ? '1px solid color-mix(in srgb, var(--wd-red, #b23a2a) 42%, transparent)'
                      : '1px solid var(--wd-line)',
                  background:
                    bestTrib > 0
                      ? 'var(--wd-red-soft, rgba(178,58,42,0.14))'
                      : 'var(--wd-paper)',
                  color: bestTrib > 0 ? 'var(--wd-ink)' : 'var(--wd-ink-2)',
                  fontSize: 10,
                  fontWeight: 600,
                }}
              >
                {bestTrib > 0
                  ? t('{{n}} 劫通关', { n: bestTrib })
                  : t('常世试炼')}
              </span>
            </strong>
            <small>
              {[
                cls,
                t('探索 {{n}} 轮', { n: row.runs || 0 }),
                t('道韵 {{n}}', { n: formatAmount(row.earned || 0) }),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          <div className='wd-rank-score'>
            <strong>
              {bestTrib > 0 ? t('第 {{n}} 劫', { n: bestTrib }) : t('0 劫')}
            </strong>
            <small>{t('最高第 {{n}} 重', { n: row.best_floors || 0 })}</small>
          </div>
          {renderSparButton(row, isMe, userId)}
        </li>
      );
    }

    if (tab === 'arena') {
      const rankTier = getArenaRank(row.rating);
      return (
        <li key={`arena-${userId}-${row.rank}`} className={rowClass}>
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong>{name}</strong>
            <small>
              {t('{{wins}} 胜 {{losses}} 负 · 战力 {{power}}', {
                wins: row.wins || 0,
                losses: row.losses || 0,
                power: formatAmount(row.power || 0),
              })}
            </small>
          </div>
          <div className='wd-rank-score'>
            <strong>{row.rating || 0}</strong>
            <small>{arenaRankNames[rankTier.key] || t('论剑积分')}</small>
          </div>
        </li>
      );
    }

    return (
      <li key={`alliance-${row.id}-${row.rank}`} className={rowClass}>
        <span className='wd-rank-num'>
          {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
        </span>
        <div className='wd-rank-info'>
          <strong>
            {row.name} · Lv.{row.level || 1}
          </strong>
          <small>
            {t('盟主 {{leader}} · 成员 {{members}}/{{cap}}', {
              leader: row.leader_name || `#${row.leader_id}`,
              members: row.members || 0,
              cap: row.cap || 0,
            })}
          </small>
        </div>
        <div className='wd-rank-score'>
          <strong>{t('妖王 {{n}} 级', { n: row.boss_level || 1 })}</strong>
          <small>{t('斩杀 {{n}} 次', { n: row.boss_kills || 0 })}</small>
        </div>
      </li>
    );
  };

  return (
    <>
      <PhoneSheet
        open={visible}
        onClose={onClose}
        sheetId={RANKINGS_SHEET_ID}
        fullHeight
        className='wd-rank-modal wd-rank-sheet'
        title={
          <span className='wd-rank-sheet-title'>
            <Trophy size={16} style={{ color: 'var(--wd-red)' }} aria-hidden />
            <span>{t('问道风云榜')}</span>
          </span>
        }
        headerExtra={
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {hasHero && (
              <button
                type='button'
                className='wd-rank-action'
                aria-haspopup='dialog'
                data-testid='rankings-dao-card-button'
                onClick={() => setDaoTarget('self')}
              >
                {t('wendao.daoCard.heading')}
              </button>
            )}
            <button
              type='button'
              className='wd-rank-action'
              aria-busy={loading}
              disabled={loading}
              aria-label={t('刷新')}
              onClick={load}
            >
              <RefreshCw size={14} aria-hidden />
            </button>
          </div>
        }
      >
        <MySparProfileCard hero={hero} t={t} />

        <div
          className='wd-rank-tabs'
          role='tablist'
          aria-label={t('问道风云榜')}
        >
          {RANK_TABS.map(({ key, Icon }) => (
            <button
              key={key}
              type='button'
              role='tab'
              aria-selected={tab === key}
              data-testid={`rank-tab-${key}`}
              className={`wd-rank-tab ${tab === key ? 'is-active' : ''}`}
              onClick={() => setTab(key)}
            >
              <Icon size={14} aria-hidden />
              <span>{tabLabels[key]}</span>
            </button>
          ))}
        </div>

        {hasHero && ['realm', 'gear', 'tower'].includes(tab) && (
          <SparAdvisorPanel
            key={tab}
            hero={hero}
            world={shell.worldState}
            sectState={shell.sectState}
            board={tab}
            data={data}
          />
        )}
        <div aria-busy={loading}>
          {loading && <p role='status'>{t('加载中')}</p>}
          {error ? (
            <div className='wd-rank-empty'>
              <p role='alert'>{error}</p>
              <button type='button' className='wd-rank-action' onClick={load}>
                {t('重试')}
              </button>
            </div>
          ) : (
            <>
              {renderMyRank()}
              {data && (
                <RankingsAdvisorPanel board={tab} data={data} hero={hero} />
              )}
              {!data ? null : rows.length === 0 ? (
                <div className='wd-rank-empty'>
                  {t('榜单虚位以待，静候道友登临')}
                </div>
              ) : (
                <ol className='wd-rank-list'>{rows.map(renderRow)}</ol>
              )}
            </>
          )}
        </div>
      </PhoneSheet>
      {sparTarget && (
        <DuelRun
          kind='spar'
          id={sparTarget.user_id}
          title={t('切磋 · {{name}}', { name: sparTarget.name })}
          onDone={() => setSparTarget(null)}
          onCancel={() => setSparTarget(null)}
        />
      )}
      {visible && daoTarget !== null && (
        <DaoCardModal
          open
          target={daoTarget}
          card={daoResponse?.data}
          loading={!daoResponse}
          switching={!!daoResult && !daoResponse}
          error={daoResponse?.error}
          onClose={() => {
            setDaoTarget(null);
            setDaoResult(null);
          }}
        />
      )}
    </>
  );
};

export default React.memo(RankingsPanel);
