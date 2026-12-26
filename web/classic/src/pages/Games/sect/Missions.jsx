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

import React, { useMemo, useState } from 'react';
import { Button, Checkbox } from '@douyinfe/semi-ui';
import { Clock, Compass, Flame, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import MissionAdvisorPanel from './MissionAdvisorPanel';
import { missionBoard, missionChance } from './mission_advisor';
import { useWendaoConfirm } from '../wendao/confirm';
import { WendaoSuspense } from '../wendao/shell';
import {
  Bar,
  CostChips,
  ElementTag,
  formatLeft,
  pillName,
  realmLabel,
  useSectText,
} from './parts';

const ExpeditionPanel = React.lazy(() => import('./ExpeditionPanel'));

function formatHours(seconds, t) {
  const hours = seconds / 3600;
  if (hours < 1)
    return t('{{count}} 分钟', { count: Math.round(seconds / 60) });
  return t('{{count}} 小时', { count: hours });
}

const ActiveMission = ({ mission, sect, now, busy, act }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const confirm = useWendaoConfirm();
  const ready = mission.end != null && mission.end <= now;
  const team = mission.team
    .map((id) => sect.disciples.find((d) => d.id === id))
    .filter(Boolean);
  const confirmRecall = () =>
    confirm({
      title: t('召回队伍'),
      content: t('提前召回的队伍没有任何收获。'),
      okType: 'danger',
      onOk: () => act('recall', { id: mission.id }),
    });
  return (
    <div className={`sc-mission is-active${ready ? ' is-ready' : ''}`}>
      <div className='sc-mission-head'>
        <Compass size={16} />
        <strong>
          {Object.hasOwn(text.missions, mission.key)
            ? text.missions[mission.key].name
            : '#' + mission.id}
        </strong>
        <span className='sc-muted'>
          {team.map((d) => text.name(d.name) || '#' + d.id).join('、')}
        </span>
      </div>
      {mission.start != null && mission.end > mission.start && (
        <Bar
          value={now - mission.start}
          max={mission.end - mission.start}
          kind={ready ? 'peak' : ''}
        />
      )}
      {mission.manual_cult_pct != null && (
        <span className='sc-muted'>
          {t(
            '出发时的秘卷加成：修为 +{{cult}}% · 成功率 +{{mission}}% · 受伤时长 -{{injury}}%',
            {
              cult: mission.manual_cult_pct,
              mission: mission.manual_mission_pct,
              injury: mission.manual_injury_pct,
            },
          )}
        </span>
      )}
      <div className='sc-building-foot'>
        <span className='sc-muted'>
          {ready
            ? t('队伍已经归来')
            : mission.end != null &&
              t('还要 {{time}}', { time: formatLeft(mission.end - now, t) })}
        </span>
        {ready ? (
          <Button
            size='small'
            theme='solid'
            disabled={busy}
            onClick={() => act('claim', { id: mission.id })}
          >
            {t('结算收获')}
          </Button>
        ) : (
          <Button
            size='small'
            type='tertiary'
            disabled={busy}
            onClick={confirmRecall}
          >
            {t('召回')}
          </Button>
        )}
      </div>
    </div>
  );
};

const MissionCard = ({ spec, sect, now, busy, act, library }) => {
  const { t } = useTranslation();
  const text = useSectText();
  const [picking, setPicking] = useState(false);
  const [team, setTeam] = useState([]);
  const { running } = spec;
  const { slotsFull, bonusPct: missionBonus } = sect;
  const home = sect.disciples.filter((d) => !d.away && d.injured <= now);
  const chosen = home.filter((d) => team.includes(d.id));
  const info = Object.hasOwn(text.missions, spec.key)
    ? text.missions[spec.key]
    : null;

  const open = () => {
    // 默认挑战力最高、五行相合的弟子。
    const sorted = [...home].sort(
      (a, b) =>
        (b.power ?? 0) +
        (b.element === spec.element ? 1e6 : 0) -
        ((a.power ?? 0) + (a.element === spec.element ? 1e6 : 0)),
    );
    setTeam(sorted.slice(0, spec.size).map((d) => d.id));
    setPicking(true);
  };
  const toggle = (id) => {
    const ids = chosen.map((d) => d.id);
    if (ids.includes(id)) setTeam(ids.filter((x) => x !== id));
    else if (ids.length < spec.size) setTeam([...ids, id]);
  };
  const dispatch = async () => {
    if (
      await act('dispatch', {
        mission: spec.key,
        team: chosen.map((d) => d.id),
      })
    )
      setPicking(false);
  };

  return (
    <div className={`sc-mission${spec.unlocked ? '' : ' is-locked'}`}>
      <div className='sc-mission-head'>
        {spec.unlocked ? <Compass size={16} /> : <Lock size={16} />}
        <strong>{info?.name ?? spec.key}</strong>
        {spec.element >= 0 && <ElementTag element={spec.element} />}
        <span className='sc-muted'>
          {spec.seconds != null && (
            <>
              <Clock size={13} /> {formatHours(spec.seconds, t)} ·{' '}
            </>
          )}
          {t('最多 {{n}} 人', { n: spec.size })}
          {spec.power != null &&
            ' · ' + t('推荐战力 {{power}}', { power: spec.power })}
        </span>
      </div>
      <p className='sc-building-desc'>{info?.desc}</p>
      <div className='sc-mission-reward'>
        <CostChips cost={spec.reward} sign='+' />
        {spec.drops?.map((drop) => (
          <span key={drop.pill} className='sc-chip is-pill'>
            {pillName(text, drop.pill)} {drop.pct}%
          </span>
        ))}
      </div>
      {!spec.unlocked ? (
        <span className='sc-hint'>
          {t('主殿 {{level}} 级解锁', { level: spec.hall })}
        </span>
      ) : picking ? (
        <div className='sc-picker'>
          {home.length === 0 && (
            <span className='sc-hint'>{t('宗门里没有空闲的弟子')}</span>
          )}
          {home.map((d) => (
            <Checkbox
              key={d.id}
              checked={team.includes(d.id)}
              onChange={() => toggle(d.id)}
            >
              <span className='sc-pick-name'>
                {text.name(d.name) || '#' + d.id}
                {d.element != null && <ElementTag element={d.element} />}
                <span className='sc-muted'>
                  {d.realm != null &&
                    d.layer != null &&
                    realmLabel(text, t, d.realm, d.layer) +
                      (d.power != null ? ' · ' : '')}
                  {d.power != null && t('战力 {{power}}', { power: d.power })}
                </span>
              </span>
            </Checkbox>
          ))}
          <div className='sc-building-foot'>
            <span>
              {t('成功率 {{chance}}%', {
                chance: chosen.length
                  ? missionChance(spec, chosen, library, missionBonus) || '–'
                  : 0,
              })}
              {missionBonus > 0 && (
                <span className='sc-muted'>
                  {' · '}
                  {t('当前加成')} +{missionBonus}%
                </span>
              )}
            </span>
            <span className='sc-spacer' />
            <Button size='small' onClick={() => setPicking(false)}>
              {t('取消')}
            </Button>
            <Button
              size='small'
              theme='solid'
              disabled={
                busy ||
                running ||
                slotsFull ||
                chosen.length === 0 ||
                chosen.length > spec.size
              }
              onClick={dispatch}
            >
              {t('出发')}
            </Button>
          </div>
        </div>
      ) : (
        <div className='sc-building-foot'>
          <span className='sc-muted'>
            {running
              ? t('已经有一队在这里历练')
              : slotsFull
                ? t('派出的队伍已满')
                : ''}
          </span>
          <Button
            size='small'
            theme='solid'
            disabled={busy || running || slotsFull || home.length === 0}
            onClick={open}
          >
            {t('派遣')}
          </Button>
        </div>
      )}
    </div>
  );
};

const Missions = ({
  sect: snapshot,
  now: clock,
  busy,
  act,
  occupied = [],
  initialMode = 'daily',
}) => {
  const { t } = useTranslation();
  const [mode, setMode] = useState(initialMode);
  const sect = useMemo(() => missionBoard(snapshot), [snapshot]);
  const now =
    Number.isSafeInteger(clock) && clock >= 0
      ? clock
      : Number.isSafeInteger(snapshot?.now) && snapshot.now >= 0
        ? snapshot.now
        : 0;
  // 有两支以上回来了，标题旁多一个一键结算，结果与一支支结算一样。
  const ready = sect.missions.filter(
    (m) => m.end != null && m.end <= now,
  ).length;
  const activeExpedition = Boolean(snapshot?.expedition?.active);
  return (
    <div className='sc-missions'>
      <div
        className='sc-missions-seg'
        role='tablist'
        aria-label={t('派遣模式')}
        data-testid='missions-mode-toggle'
      >
        <button
          type='button'
          role='tab'
          aria-selected={mode === 'daily'}
          data-testid='missions-tab-daily'
          className={`sc-missions-seg-btn${mode === 'daily' ? ' is-active' : ''}`}
          onClick={() => setMode('daily')}
        >
          <Compass size={14} aria-hidden />
          <span>{t('日常派遣')}</span>
          {ready > 0 && (
            <span className='sc-missions-seg-badge na-tabular-nums'>
              {ready}
            </span>
          )}
        </button>
        <button
          type='button'
          role='tab'
          aria-selected={mode === 'expedition'}
          data-testid='missions-tab-expedition'
          className={`sc-missions-seg-btn${mode === 'expedition' ? ' is-active' : ''}`}
          onClick={() => setMode('expedition')}
        >
          <Flame size={14} aria-hidden />
          <span>{t('苍穹远征')}</span>
          {activeExpedition && (
            <span className='sc-nav-dot' aria-hidden='true' />
          )}
        </button>
      </div>

      {mode === 'expedition' ? (
        <WendaoSuspense>
          <ExpeditionPanel
            sect={snapshot}
            now={now}
            busy={busy}
            act={act}
            occupied={occupied}
          />
        </WendaoSuspense>
      ) : (
        <>
          <MissionAdvisorPanel {...sect.view} />
          <h4 className='sc-heading'>
            <Compass size={16} />
            {t('历练队伍 {{n}} / {{slots}}', {
              n: sect.used,
              slots: sect.mission_slots || '–',
            })}
            {ready > 1 && (
              <>
                <span className='sc-spacer' />
                <Button
                  size='small'
                  theme='solid'
                  disabled={busy}
                  onClick={() => act('claim_all')}
                >
                  {t('全部结算（{{n}}）', { n: ready })}
                </Button>
              </>
            )}
          </h4>
          {sect.missions.length === 0 ? (
            <p className='sc-muted'>
              {t('派弟子外出历练：成功带回资源与丹药，失败时有弟子受伤')}
            </p>
          ) : (
            <div className='sc-mission-list'>
              {sect.missions.map((m) => (
                <ActiveMission
                  key={m.id}
                  mission={m}
                  sect={sect}
                  now={now}
                  busy={busy}
                  act={act}
                />
              ))}
            </div>
          )}
          <h4 className='sc-heading'>{t('历练去处')}</h4>
          <div className='sc-mission-list'>
            {sect.catalog.map((spec) => (
              <MissionCard
                key={spec.key}
                spec={spec}
                sect={sect}
                now={now}
                busy={busy}
                act={act}
                library={sect.library}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};

export default Missions;
