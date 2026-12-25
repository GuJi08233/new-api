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

import React, { useEffect, useRef, useState } from 'react';
import { Button, Modal } from '@douyinfe/semi-ui';
import { useTranslation } from 'react-i18next';
import { gamePostOnce, newRequestId } from '../../common/api';
import { playSound } from '../../common/sound';
import { eventSentence, useSectText } from '../../sect/parts';
import { FPS, encodeInputs } from '../doufa/engine';
import Fight from '../doufa/Fight';
import { getDuelShell, loadDuelShell } from './shellBridge';
import { getDuelKindNames } from './text';
import '../doufa/doufa.css';

const API = '/api/game/wendao/duel';

const formatTime = (ticks) => {
  const seconds = Math.floor(ticks / FPS);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

const isReadyRoom = (val) =>
  Boolean(val && typeof val === 'object' && val.token && val.setup && val.seed);

const ConnectedOverlay = ({
  PhoneOverlay,
  useWendao,
  useWendaoConfirm,
  shellRef,
  confirmRef,
  lockCombat,
  onBack,
  children,
}) => {
  const shell = useWendao();
  const confirm = useWendaoConfirm();
  shellRef.current = shell;
  confirmRef.current = confirm;
  return (
    <PhoneOverlay
      open
      lockCombat={lockCombat}
      zIndex={120}
      onBack={onBack}
      className='df-combat-overlay'
    >
      {children}
    </PhoneOverlay>
  );
};

// DuelRun 打一场斗法契约(入门试炼、宗门任务、悬赏)：在手机壳沉浸式浮层中完成开局、60 FPS 实时战斗、幂等重放结算与放弃确认。
// onDone 在回到原页时调用，参数是最新回应(契约、身份、宗门的新状态)，放弃或出错时可能为空。
export default function DuelRun({
  active,
  kind,
  id,
  day,
  title,
  onDone,
  onCancel,
}) {
  const { t } = useTranslation();
  const text = useSectText();
  const [shellMod, setShellMod] = useState(getDuelShell);
  const shellRef = useRef(null);
  const confirmRef = useRef(null);

  const preloadedRoom = isReadyRoom(active) ? active : null;
  const [phase, setPhase] = useState(preloadedRoom ? 'fight' : 'starting');
  const [room, setRoom] = useState(preloadedRoom);
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const started = useRef(Boolean(preloadedRoom));
  const startRequest = useRef(null);
  const lastRun = useRef(null);
  const clearRequest = useRef(null);
  const roomAction = useRef(null);
  const currentRoom = active === false ? null : room;

  useEffect(() => {
    roomAction.current = { room: currentRoom, pending: false };
    return () => {
      roomAction.current = null;
    };
  }, [currentRoom]);

  useEffect(() => {
    if (shellMod) return undefined;
    let alive = true;
    loadDuelShell().then((mod) => {
      if (alive && mod) setShellMod(mod);
    });
    return () => {
      alive = false;
    };
  }, [shellMod]);

  const startDuel = async () => {
    if (!startRequest.current) {
      startRequest.current =
        kind === 'spar'
          ? { target_user_id: Number(id), request_id: newRequestId() }
          : {
              kind,
              id,
              ...(day ? { day } : {}),
              request_id: newRequestId(),
            };
    }
    const url = kind === 'spar' ? `${API}/spar` : `${API}/start`;
    const res = await gamePostOnce(url, startRequest.current, t);
    if (res.error || !res.data?.duel) {
      setError(res.error || t('这一场已经开始过了，只能放弃'));
      setPhase('error');
      return;
    }
    shellRef.current?.patchState?.(res.data);
    setRoom(res.data.duel);
    setPhase('fight');
    playSound('start');
  };

  useEffect(() => {
    if (active === false || started.current) return;
    started.current = true;
    startDuel();
  }, [active, kind, id, day, t]);

  if (active === false) return null;

  const finish = () => onDone?.(answer);
  const cancel = () => (onCancel ? onCancel() : onDone?.(null));
  const canSubmit = () =>
    room && roomAction.current?.room === room && !roomAction.current.pending;

  const submit = async (run) => {
    if (!canSubmit()) return;
    const action = roomAction.current;
    action.pending = true;
    lastRun.current = run;
    if (!clearRequest.current) {
      clearRequest.current = {
        inputs: encodeInputs(run.inputs),
        battle_token: room.token,
        request_id: newRequestId(),
      };
    }
    setPhase('check');
    setError('');
    const res = await gamePostOnce(`${API}/clear`, clearRequest.current, t);
    if (roomAction.current !== action) return;
    if (res.error) {
      action.pending = false;
      setError(res.error);
      setPhase('error');
      return;
    }
    shellRef.current?.patchState?.(res.data);
    shellRef.current?.refreshAgenda?.();
    // 升级前已结算的旧收据可能没有胜负快照，回到当前状态，避免把缺少结果当作失败。
    if (typeof res.data.won !== 'boolean') {
      onDone?.(res.data);
      return;
    }
    setAnswer(res.data);
    setPhase('result');
    playSound(res.data.won ? 'win' : 'lose');
  };

  const giveUp = () => {
    if (lastRun.current || !canSubmit()) return;
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      document.exitFullscreen?.();
    }
    const openConfirm =
      confirmRef.current || ((options) => Modal.confirm(options));
    openConfirm({
      title: t('放弃这一场'),
      content: t('离开后无法续战，本次挑战次数不退，确定放弃吗？'),
      okType: 'danger',
      onOk: async () => {
        if (lastRun.current || !canSubmit()) return;
        const action = roomAction.current;
        action.pending = true;
        const res = await gamePostOnce(
          `${API}/giveup`,
          { battle_token: room.token },
          t,
        );
        if (roomAction.current !== action) return;
        if (res.error) {
          setError(res.error);
          setPhase('error');
          return;
        }
        if (res.data) {
          shellRef.current?.patchState?.(res.data);
          shellRef.current?.refreshAgenda?.();
        }
        onDone?.(res.data || null);
      },
    });
  };

  const resolvedKind = room?.kind || kind;
  const isSpar = resolvedKind === 'spar';
  const kindNames = getDuelKindNames(t);
  const resolvedTitle = title || kindNames[resolvedKind] || t('斗法');
  const lockCombat =
    phase === 'fight' || phase === 'starting' || phase === 'check';
  const onBack =
    phase === 'result' ? finish : phase === 'error' ? cancel : null;

  let body = null;
  if (phase === 'fight' && room) {
    body = (
      <>
        <Fight
          key={room.seed}
          seed={room.seed}
          setup={room.setup}
          title={resolvedTitle}
          onEnd={submit}
          onExit={giveUp}
          exitLabel={t('放弃')}
        />
        <p className='df-combat-foot-note'>
          {isSpar
            ? t('切磋中离开本页将结束本场切磋，可随时再次挑战道友镜像。')
            : t('战斗中离开本页会放弃这一场，用掉的挑战不退。')}
        </p>
      </>
    );
  } else if (phase === 'result' && answer) {
    const lines = [];
    for (const ev of answer.events || []) {
      if (ev.k === 'res') {
        lines.push(`${text.resources[ev.s]} ${ev.n > 0 ? '+' : ''}${ev.n}`);
      } else if (ev.k === 'essence') {
        lines.push(t('器魂 +{{n}}', { n: ev.n }));
      } else {
        const line = eventSentence(ev, text, t);
        if (line) lines.push(line);
      }
    }
    body = (
      <div className='df-overlay-stage'>
        <div className={`df-card df-result ${answer.won ? 'is-won' : ''}`}>
          <div className='df-title'>
            {answer.won ? t('凯旋') : t('败下阵来')}
          </div>
          <ul className='df-stats'>
            <li>{t('用时 {{time}}', { time: formatTime(answer.ticks) })}</li>
            <li>{t('击败 {{n}}', { n: answer.kills })}</li>
          </ul>
          {lines.length > 0 && <p className='df-lead'>{lines.join(' · ')}</p>}
          {answer.won && isSpar && lines.length === 0 && (
            <p className='df-muted'>
              {t('今日有奖切磋已达上限，此次为友谊切磋。')}
            </p>
          )}
          {!answer.won && (
            <p className='df-muted'>
              {isSpar
                ? t('切磋惜败，可随时再向道友讨教。')
                : t('这一场没打赢，用掉了一次挑战。')}
            </p>
          )}
          <div className='df-actions'>
            <Button theme='solid' onClick={finish}>
              {t('回去')}
            </Button>
          </div>
        </div>
      </div>
    );
  } else if (phase === 'error') {
    body = (
      <div className='df-overlay-stage'>
        <div className='df-card'>
          <div className='df-error'>{error}</div>
          {lastRun.current && (
            <p className='df-muted'>
              {t(
                '本场已结束且操作记录仍保留在本页，请优先原样重新提交核对，重复提交不会多扣挑战次数。',
              )}
            </p>
          )}
          <div className='df-actions'>
            {startRequest.current && !room && (
              <Button theme='solid' onClick={startDuel}>
                {t('重试')}
              </Button>
            )}
            {lastRun.current && (
              <Button theme='solid' onClick={() => submit(lastRun.current)}>
                {t('重新提交')}
              </Button>
            )}
            <Button onClick={cancel}>{t('回去')}</Button>
          </div>
        </div>
      </div>
    );
  } else {
    body = (
      <div className='df-overlay-stage df-overlay-loading'>
        <div className='df-muted'>
          {phase === 'check' ? t('正在核对这一间房…') : t('正在接下…')}
        </div>
      </div>
    );
  }

  if (shellMod) {
    return (
      <ConnectedOverlay
        PhoneOverlay={shellMod.PhoneOverlay}
        useWendao={shellMod.useWendao}
        useWendaoConfirm={shellMod.useWendaoConfirm}
        shellRef={shellRef}
        confirmRef={confirmRef}
        lockCombat={lockCombat}
        onBack={onBack}
      >
        {body}
      </ConnectedOverlay>
    );
  }

  return (
    <div
      className='wd-immersive-overlay df-combat-overlay'
      data-testid='wendao-immersive-overlay'
    >
      {body}
    </div>
  );
}
