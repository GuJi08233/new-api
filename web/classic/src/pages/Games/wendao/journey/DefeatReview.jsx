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

import React, { useId, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getRealmNames } from '../../sect/text';
import DefeatReviewAdvisorPanel from './DefeatReviewAdvisorPanel';
import { readDefeatReview } from './defeat_review_advisor';

// 每条变强的路点了去哪：突破与闭关直达角色抽屉，洞府直达洞府主标签对应分栏，法宝/丹符/功法直达历练抽屉。
const TIP_TARGETS = {
  break: { part: 'journey', tab: 'hero' },
  cultivate: { part: 'journey', tab: 'hero' },
  team: { part: 'journey', tab: 'map' },
  spring: { part: 'cave', view: 'rooms' },
  cuiti: { part: 'cave', view: 'furnace' },
  jingang: { part: 'cave', view: 'furnace' },
  longhu: { part: 'cave', view: 'furnace' },
  jiuzhuan: { part: 'cave', view: 'furnace' },
  refine_vital: { part: 'cave', view: 'forge' },
  refine_guard: { part: 'cave', view: 'forge' },
  refine_edge: { part: 'cave', view: 'forge' },
  beast: { part: 'cave', view: 'beasts' },
  wear: { part: 'journey', tab: 'gear' },
  potions: { part: 'journey', tab: 'gear' },
  upgrade: { part: 'journey', tab: 'cards' },
};

// 输法与变强建议都由服务端重放结果给出；点建议跳到对应的养成页面，并提供无消耗试剑与回到本关入口。
const DefeatReview = ({
  events,
  snapshot = events,
  onGo,
  onPractice,
  onReturnStage,
}) => {
  const { t } = useTranslation();
  const id = useId();
  const review = useMemo(() => readDefeatReview(snapshot), [snapshot]);
  const { cause, tips } = review;
  if (!cause && !onPractice && !onReturnStage) return null;
  const realms = getRealmNames(t);
  const causes = {
    close: t('差一点就赢了：最后一波敌人的总生命最多还剩四分之一。'),
    burst: t('被打得太快：生命和护体扛不住敌人的攻势，先把这两样补上。'),
    slow: t('输出跟不上：先提升伤害，试着换一套法宝与法术。'),
  };
  const tipText = ({ s: key, n }) => {
    switch (key) {
      case 'break':
        return t('突破到{{realm}}：最大生命、力量与法宝栏都会涨', {
          realm: realms[n],
        });
      case 'cultivate':
        return t('闭关或服聚气丹修到下一层，每层最大生命 +{{n}}', { n });
      case 'spring':
        return t('扩建洞府的灵泉，每级最大生命 +{{n}}', { n });
      case 'cuiti':
        return t('服淬体丹永久加最大生命，这个境界还能加 {{n}} 点', { n });
      case 'jingang':
        return t('服一颗金刚丹，之后几场开战先有护体(下品 {{n}} 点)', { n });
      case 'longhu':
        return t('服一颗龙虎丹，之后几场开战力量 +{{n}}', { n });
      case 'jiuzhuan':
        return t('炼九转金丹，每颗永久力量 +1，还能服 {{n}} 颗', { n });
      case 'refine_vital':
        return t('在器室祭炼戴着的命路法宝，每级最大生命 +{{n}}', { n });
      case 'refine_guard':
        return t('在器室祭炼戴着的御路法宝，每级开战护体 +{{n}}', { n });
      case 'refine_edge':
        return t('在器室祭炼戴着的锋路法宝，每 {{n}} 级力量 +1', { n });
      case 'wear':
        return t('法宝栏还空着 {{n}} 格，把收着的法宝戴上', { n });
      case 'potions':
        return t('行囊里没有丹符：到丹房炼几枚，开战时会自动带上');
      case 'team':
        return t('带上随行弟子(现在有 {{n}} 名能去)，他们会给斗法加成', {
          n,
        });
      case 'beast':
        return t('让一只灵兽出战，为整场斗法提供加成');
      case 'upgrade':
        return t('还有 {{n}} 张功法可以参悟，提高斗法伤害', { n });
      default:
        return null;
    }
  };

  return (
    <div className='jn-review'>
      {cause && (
        <>
          <p className='jn-review-cause'>{causes[cause]}</p>
          <DefeatReviewAdvisorPanel snapshot={review} />
        </>
      )}
      {tips.length > 0 && (
        <>
          <h4 className='jn-review-head'>{t('可以从这里变强')}</h4>
          <ul className='jn-review-tips'>
            {tips.map((tip) => (
              <li key={tip.s}>
                <span id={id + '-' + tip.s}>{tipText(tip)}</span>
                {typeof onGo === 'function' &&
                  Object.hasOwn(TIP_TARGETS, tip.s) && (
                    <button
                      type='button'
                      className='jn-review-link'
                      aria-describedby={id + '-' + tip.s}
                      onClick={() => onGo(TIP_TARGETS[tip.s])}
                    >
                      {t('去看看')}
                    </button>
                  )}
              </li>
            ))}
          </ul>
        </>
      )}
      {(onPractice || onReturnStage) && (
        <div className='jn-review-actions'>
          {onPractice && (
            <p className='jn-muted jn-review-practice-note'>
              {t('练习不影响正式进度')}
            </p>
          )}
          <div className='jn-review-action-row'>
            {onPractice && (
              <button
                type='button'
                data-testid='defeat-review-practice'
                onClick={onPractice}
              >
                {t('去试剑')}
              </button>
            )}
            {onReturnStage && (
              <button
                type='button'
                className='jn-review-return'
                data-testid='defeat-review-return'
                onClick={onReturnStage}
              >
                {t('回到本关')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default DefeatReview;
