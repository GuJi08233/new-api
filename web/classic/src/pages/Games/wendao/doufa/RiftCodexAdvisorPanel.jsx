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

import React, { useId, useMemo, useState } from 'react';
import { ChevronDown, Compass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import * as advisor from './rift_codex_advisor';
import { getBlessingText } from './text';
import './rift_codex_advisor.css';

function RiftCodexAdvice({ report, t }) {
  const names = useMemo(() => getBlessingText(t), [t]);
  const blessingNames = (ids) => ids.map((id) => names[id].name).join(' · ');
  const progress = (target, gap) =>
    gap === 0
      ? t('games.wendao.riftCodexAdvisor.complete', { target })
      : t('games.wendao.riftCodexAdvisor.missing', { target, gap });

  return (
    <div data-testid='rift-codex-advisor-report'>
      <h4>
        {t('games.wendao.riftCodexAdvisor.risk', { floor: report.floor })}
      </h4>
      <dl>
        {report.levels.map(({ name, selected, hpPct, dmgPct, bonus }) => (
          <div key={name} aria-current={selected ? 'true' : undefined}>
            <dt>
              {selected
                ? t('games.wendao.riftCodexAdvisor.selected', { name: t(name) })
                : t(name)}
            </dt>
            <dd>
              {t('games.wendao.riftCodexAdvisor.enemy', {
                hp: hpPct,
                dmg: dmgPct,
              })}
            </dd>
            <dd>{t('games.wendao.riftCodexAdvisor.bonus', { bonus })}</dd>
          </div>
        ))}
      </dl>
      <p>{t('games.wendao.riftCodexAdvisor.rules')}</p>
      <h4>
        {t('games.wendao.riftCodexAdvisor.core', {
          names: blessingNames(report.core),
        })}
      </h4>
      <dl>
        {report.schools.map(
          ({ tag, count, needTwo, needThree, suggestions }) => (
            <div key={tag}>
              <dt>
                {t('games.wendao.riftCodexAdvisor.school', {
                  school: t(`wendao.riftSynergy.${tag}`),
                  n: count,
                })}
              </dt>
              <dd>
                {progress(2, needTwo)} · {progress(3, needThree)}
              </dd>
              {suggestions.length > 0 && (
                <dd>
                  {t('games.wendao.riftCodexAdvisor.suggest', {
                    names: blessingNames(suggestions),
                  })}
                </dd>
              )}
            </div>
          ),
        )}
      </dl>
    </div>
  );
}

const RiftCodexAdvisorPanel = React.memo(function RiftCodexAdvisorPanel({
  simulation,
  level,
  core,
  blessings,
}) {
  const { t } = useTranslation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const getReport = useMemo(() => {
    let report;
    return () => {
      if (report === undefined) {
        report = advisor.deriveRiftCodexAdvisor({
          simulation,
          level,
          core,
          blessings,
        });
      }
      return report;
    };
  }, [simulation, level, core, blessings]);
  const report = open ? getReport() : null;

  return (
    <section
      className='wd-rift-codex-advisor'
      data-testid='rift-codex-advisor-panel'
      aria-labelledby={id + '-title'}
    >
      <button
        type='button'
        data-testid='rift-codex-advisor-toggle'
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <Compass size={17} aria-hidden />
        <strong id={id + '-title'}>
          {t('games.wendao.riftCodexAdvisor.title')}
        </strong>
        <ChevronDown size={16} aria-hidden />
      </button>
      <div id={id} hidden={!open}>
        {report && <RiftCodexAdvice report={report} t={t} />}
        {open && !report && (
          <p>{t('games.wendao.riftCodexAdvisor.unavailable')}</p>
        )}
      </div>
    </section>
  );
});

export default RiftCodexAdvisorPanel;
