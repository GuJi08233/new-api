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
import React, { useRef } from 'react';
import { Dices, Flame, Package, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useWendaoNow } from './context';
import './spark.css';

const choices = [
  { key: 'safe', Icon: Package },
  { key: 'growth', Icon: Flame },
  { key: 'luck', Icon: Dices },
];

function sparkHarvest(t, reward) {
  if (reward.n === 0) return t('wendao.spark.harvest.safe', reward);
  if (reward.n === 1) {
    if (!reward.exp) return t('wendao.spark.harvest.capped', reward);
    return t('wendao.spark.harvest.growth', {
      essence: reward.essence,
      exp: Number(reward.exp.toFixed(2)),
    });
  }
  return reward.essence
    ? t('wendao.spark.harvest.critical', reward)
    : t('wendao.spark.harvest.guarantee', reward);
}

function SparkCard({ spark, act, busy, notify }) {
  const { t } = useTranslation();
  const claiming = useRef(false);
  const minutes = useWendaoNow((now) =>
    spark ? Math.max(0, Math.ceil((spark.expires_at - now) / 60)) : 0,
  );
  if (!spark?.id || minutes <= 0) return null;

  // 复用所在板块的写锁和 gamePostOnce，断网重发沿用原 request_id。
  const claim = async (choice) => {
    if (busy || claiming.current) return;
    claiming.current = true;
    try {
      const data = await act('claim_spark', { spark_id: spark.id, choice });
      const reward = data?.events?.find((ev) => ev.k === 'hero_spark');
      if (reward) notify?.(sparkHarvest(t, reward), 'success');
    } finally {
      claiming.current = false;
    }
  };

  return (
    <section className='wd-spark' aria-label={t('wendao.spark.title')}>
      <div className='wd-spark-heading' aria-live='polite'>
        <strong>
          <Sparkles aria-hidden size={15} />
          {t('wendao.spark.title')}
        </strong>
        <span>{t(`wendao.spark.theme.${spark.kind}`)}</span>
        <small>
          {t('wendao.spark.remaining', {
            n: spark.remaining,
            limit: spark.limit,
            minutes,
          })}
        </small>
      </div>
      <div className='wd-spark-choices'>
        {choices.map(({ key, Icon }, index) => (
          <button
            key={key}
            type='button'
            className={`wd-spark-${key}`}
            disabled={busy}
            onClick={() => claim(index)}
          >
            <strong>
              <Icon aria-hidden size={14} />
              {t(`wendao.spark.${key}.title`)}
            </strong>
            <span>{t(`wendao.spark.${key}.detail`)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export default React.memo(SparkCard);
