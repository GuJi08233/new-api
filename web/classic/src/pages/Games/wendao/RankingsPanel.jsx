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

import React, { useCallback, useEffect, useState } from 'react';
import { Button, Spin } from '@douyinfe/semi-ui';
import {
  Castle,
  Crown,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { gameGet } from '../common/api';
import { getClassText } from '../dungeon/text';
import { getArenaRank, getArenaRankText, getRealmNames } from '../sect/text';
import { formatAmount } from '../sect/parts';
import DuelRun from './duel/DuelRun';
import PhoneSheet from './Sheet';
import { useWendao } from './store';

const RANKINGS_SHEET_ID = 'rankings';

const RANK_TABS = [
  { key: 'realm', Icon: Sparkles },
  { key: 'rift', Icon: Castle },
  { key: 'arena', Icon: Swords },
  { key: 'alliance', Icon: Shield },
];

const RankingsPanel = ({ visible, onClose }) => {
  const { t } = useTranslation();
  const shell = useWendao();
  const hasHero = Boolean(shell?.heroState?.hero);
  const [tab, setTab] = useState('realm');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sparTarget, setSparTarget] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const response = await gameGet('/api/game/wendao/rankings', t);
    setLoading(false);
    if (response.data) {
      setData(response.data);
    } else {
      setError(response.error || t('加载榜单失败'));
    }
  }, [t]);

  useEffect(() => {
    if (visible) {
      load();
    }
  }, [visible, load]);

  const tabLabels = {
    realm: t('修为榜'),
    rift: t('九幽秘境榜'),
    arena: t('宗门论剑榜'),
    alliance: t('仙盟榜'),
  };

  const classes = getClassText(t);
  const realms = getRealmNames(t);
  const arenaRankNames = getArenaRankText(t);
  const rows = data?.[tab] || [];
  const selfId = data?.self || 0;
  const myRanks = data?.my_ranks || {};

  const renderSparButton = (row, isMe) => {
    if (isMe || !hasHero || !row.user_id || !row.class) return null;
    const label = row.name || `#${row.user_id}`;
    return (
      <Button
        size='small'
        theme='light'
        className='wd-rank-spar-btn'
        icon={<Swords size={12} />}
        onClick={() => setSparTarget({ user_id: row.user_id, name: label })}
      >
        {t('切磋')}
      </Button>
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
      const allianceId = myRanks.alliance_id || 0;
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
    const myRank = myRanks[tab] || 0;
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
    const isMe =
      tab === 'alliance'
        ? row.id > 0 && row.id === myRanks.alliance_id
        : row.user_id > 0 && row.user_id === selfId;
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

    if (tab === 'realm') {
      const cls = classes[row.class]?.name || '';
      const realmName = realms[row.realm ?? 0] || '';
      return (
        <li key={`realm-${row.user_id}-${row.rank}`} className={rowClass}>
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong>{row.name || `#${row.user_id}`}</strong>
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
          {renderSparButton(row, isMe)}
        </li>
      );
    }

    if (tab === 'rift') {
      const cls = classes[row.class]?.name || '';
      return (
        <li key={`rift-${row.user_id}-${row.rank}`} className={rowClass}>
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong>{row.name || `#${row.user_id}`}</strong>
            {cls && <small>{cls}</small>}
          </div>
          <div className='wd-rank-score'>
            <strong>{t('第 {{n}} 重', { n: row.floors || 0 })}</strong>
            <small>
              {t('评分 {{n}}', { n: formatAmount(row.score || 0) })}
            </small>
          </div>
          {renderSparButton(row, isMe)}
        </li>
      );
    }

    if (tab === 'arena') {
      const rankTier = getArenaRank(row.rating);
      return (
        <li key={`arena-${row.user_id}-${row.rank}`} className={rowClass}>
          <span className='wd-rank-num'>
            {row.rank === 1 ? <Crown size={14} aria-hidden /> : row.rank}
          </span>
          <div className='wd-rank-info'>
            <strong>{row.name || `#${row.user_id}`}</strong>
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
          <Button
            size='small'
            theme='borderless'
            icon={<RefreshCw size={14} />}
            loading={loading}
            aria-label={t('刷新')}
            onClick={load}
          />
        }
      >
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
              className={`wd-rank-tab ${tab === key ? 'is-active' : ''}`}
              onClick={() => setTab(key)}
            >
              <Icon size={14} aria-hidden />
              <span>{tabLabels[key]}</span>
            </button>
          ))}
        </div>

        <Spin spinning={loading}>
          {error ? (
            <div className='wd-rank-empty'>
              <p role='alert'>{error}</p>
              <Button size='small' onClick={load}>
                {t('重试')}
              </Button>
            </div>
          ) : (
            <>
              {renderMyRank()}
              {rows.length === 0 ? (
                <div className='wd-rank-empty'>
                  {t('榜单虚位以待，静候道友登临')}
                </div>
              ) : (
                <ol className='wd-rank-list'>{rows.map(renderRow)}</ol>
              )}
            </>
          )}
        </Spin>
      </PhoneSheet>
      {sparTarget && (
        <DuelRun
          kind='spar'
          id={sparTarget.user_id}
          title={t('切磋 · {{name}}', { name: sparTarget.name })}
          onDone={() => {
            setSparTarget(null);
            load();
          }}
          onCancel={() => setSparTarget(null)}
        />
      )}
    </>
  );
};

export default RankingsPanel;
