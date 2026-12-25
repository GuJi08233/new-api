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

import React, { useState } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Flame,
  Hammer,
  PawPrint,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { canAfford, formatAmount, useSectText } from '../../sect/parts';

const TIDE_ICONS = {
  star_surge: Sparkles,
  alchemy_flame: Flame,
  jade_rain: CloudRain,
  iron_vein: Hammer,
  sword_wind: Swords,
  beast_harmony: PawPrint,
};

function getTideMeta(t) {
  return {
    star_surge: {
      name: t('星辉灵潮'),
      buff: t('闭关与灵脉打坐修为 +15%'),
      accent: 'is-star',
    },
    alchemy_flame: {
      name: t('地火丹旺'),
      buff: t('洞府炼丹品质 +12'),
      accent: 'is-flame',
    },
    jade_rain: {
      name: t('甘霖润田'),
      buff: t('宗门灵田收成 +15%'),
      accent: 'is-rain',
    },
    iron_vein: {
      name: t('玄铁脉涌'),
      buff: t('锻器花费 -15% · 熔炼器魂 +20%'),
      accent: 'is-iron',
    },
    sword_wind: {
      name: t('剑气凌霄'),
      buff: t('外出游历收获 +15%'),
      accent: 'is-sword',
    },
    beast_harmony: {
      name: t('百兽朝宗'),
      buff: t('灵兽喂养经验 +25%'),
      accent: 'is-beast',
    },
  };
}

function getEncounterMeta(t) {
  return {
    stargaze_terrace: {
      title: t('观星台悟道'),
      desc: t('星河垂野，古观星台灵光如瀑，石碑纹路隐现太古道韵。'),
      choices: {
        absorb: {
          title: t('吐纳星辉'),
          desc: t('引星力入体，兼淬器魂'),
        },
        inscribe: {
          title: t('拓印星碑'),
          desc: t('临摹星图残碑，易石扬名'),
        },
      },
    },
    wandering_alchemist: {
      title: t('游方丹师换火'),
      desc: t('地火喷涌之际，背负赤铜炉的游方丹师停步林间，邀道友共品丹火。'),
      choices: {
        trade_herb: {
          title: t('以草易丹'),
          desc: t('以灵草换取手炉聚气丹与灵石'),
        },
        learn_fire: {
          title: t('观火悟诀'),
          desc: t('旁观控火法门，悟得器魂与声望'),
        },
      },
    },
    spirit_rain_sprout: {
      title: t('灵雨催芽'),
      desc: t('绵绵灵雨润泽山川，溪畔灵草吐露新芽，泥土泛起灵辉。'),
      choices: {
        gather_dew: {
          title: t('采撷灵露'),
          desc: t('趁雨采集灵草与凝露回春丹'),
        },
        bless_soil: {
          title: t('润土培根'),
          desc: t('疏通灵脉沃土，得灵石、灵草与朱果'),
        },
      },
    },
    ancient_sword_tomb: {
      title: t('古剑冢拾铁'),
      desc: t('地脉轻颤，荒原古剑冢露出半截玄铁残锋，剑气清越。'),
      choices: {
        salvage_ore: {
          title: t('采掘古铁'),
          desc: t('拾取玄铁并温养残剑器魂'),
        },
        offer_respect: {
          title: t('敬香祭剑'),
          desc: t('焚香致礼先贤，得声望与灵石'),
        },
      },
    },
    plank_road_escort: {
      title: t('栈道护商'),
      desc: t('苍崖栈道罡风猎猎，行商车队被流寇截阻，正呼求修士援手。'),
      choices: {
        escort: {
          title: t('护送商队'),
          desc: t('稳护车队过栈道，获灵石与声望'),
        },
        spar_bandit: {
          title: t('剑退劫匪'),
          desc: t('挥剑击退劫匪，缴获器魂与玄铁'),
        },
      },
    },
    spirit_cub_feeding: {
      title: t('灵兽幼崽投喂'),
      desc: t('百兽应潮齐鸣，一只灵兽幼崽衔草而来，怯生生地蹭近道袍。'),
      choices: {
        feed_beast: {
          title: t('灵草亲近'),
          desc: t('安抚幼崽，出战灵兽同感亲密'),
        },
        share_stone: {
          title: t('赠石结缘'),
          desc: t('留石结缘，幼崽衔来聚气丹回礼'),
        },
      },
    },
  };
}

function formatRewardChips(choice, text, t) {
  const chips = [];
  const resNames = text?.resources || {
    stone: t('灵石'),
    herb: t('灵草'),
    ore: t('玄铁'),
    rep: t('声望'),
  };
  const pillNames = text?.pills || {};
  const rareNames = text?.rares || {};

  if (choice.exp > 0) {
    chips.push({
      key: 'exp',
      label: t('修为 +{{n}}', { n: formatAmount(choice.exp) }),
    });
  }
  if (choice.essence > 0) {
    chips.push({
      key: 'essence',
      label: t('器魂 +{{n}}', { n: formatAmount(choice.essence) }),
    });
  }
  for (const resKey of ['stone', 'herb', 'ore', 'rep']) {
    const n = choice.reward?.[resKey] || 0;
    if (n > 0) {
      chips.push({
        key: `res-${resKey}`,
        label: `${resNames[resKey] || resKey} +${formatAmount(n)}`,
      });
    }
  }
  for (const [pillKey, count] of Object.entries(choice.pills || {})) {
    if (count > 0) {
      const name = pillNames[pillKey]?.name || pillKey;
      chips.push({
        key: `pill-${pillKey}`,
        label: `${name} ×${count}`,
      });
    }
  }
  for (const [rareKey, count] of Object.entries(choice.rare || {})) {
    if (count > 0) {
      const name = rareNames[rareKey]?.name || rareKey;
      chips.push({
        key: `rare-${rareKey}`,
        label: `${name} ×${count}`,
      });
    }
  }
  if (choice.beast_bond > 0) {
    chips.push({
      key: 'beast-bond',
      label: t('出战灵兽亲密 +{{n}}', { n: choice.beast_bond }),
    });
  }
  return chips;
}

function formatCostChips(cost, text, t) {
  if (!cost) return [];
  const resNames = text?.resources || {
    stone: t('灵石'),
    herb: t('灵草'),
    ore: t('玄铁'),
    rep: t('声望'),
  };
  const chips = [];
  for (const resKey of ['stone', 'herb', 'ore', 'rep']) {
    const n = cost[resKey] || 0;
    if (n > 0) {
      chips.push({
        key: `cost-${resKey}`,
        label: t('耗 {{name}} {{n}}', {
          name: resNames[resKey] || resKey,
          n: formatAmount(n),
        }),
      });
    }
  }
  return chips;
}

const TideBanner = React.memo(function TideBanner({
  tide,
  res,
  busy = false,
  error = '',
  onResolve,
}) {
  const { t } = useTranslation();
  const text = useSectText();
  const [expanded, setExpanded] = useState(() => !tide?.done);

  if (!tide?.tide?.key) return null;

  const tideKey = tide.tide.key;
  const tideMetaMap = getTideMeta(t);
  const tideMeta = tideMetaMap[tideKey] || {
    name: tideKey,
    buff: '',
    accent: 'is-star',
  };
  const Icon = TIDE_ICONS[tideKey] || Sparkles;
  const encounter = tide.encounter || null;
  const encMetaMap = getEncounterMeta(t);
  const encMeta = encounter ? encMetaMap[encounter.key] : null;
  const done = Boolean(tide.done);

  return (
    <section
      className={`wd-tide-banner ${tideMeta.accent} ${done ? 'is-done' : ''}`}
      data-testid='world-tide-banner'
      aria-label={t('今日天象')}
    >
      <div className='wd-tide-head'>
        <div className='wd-tide-title-wrap'>
          <span className='wd-tide-seal'>
            <Icon size={13} aria-hidden />
            {t('今日天象')}
          </span>
          <strong className='wd-tide-name'>{tideMeta.name}</strong>
          <span className='wd-tide-buff' data-testid='world-tide-buff'>
            {tideMeta.buff}
          </span>
        </div>

        {encounter && (
          <button
            type='button'
            className={`wd-tide-toggle ${done ? 'is-done' : ''}`}
            data-testid='world-tide-toggle'
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {done ? (
              <>
                <CheckCircle2 size={13} aria-hidden />
                <span>{t('今日奇遇已结缘')}</span>
              </>
            ) : (
              <span>{t('今日山河奇遇')}</span>
            )}
            {expanded ? (
              <ChevronUp size={13} aria-hidden />
            ) : (
              <ChevronDown size={13} aria-hidden />
            )}
          </button>
        )}
      </div>

      {encounter && expanded && (
        <div className='wd-tide-encounter' data-testid='world-tide-encounter'>
          <div className='wd-tide-enc-head'>
            <strong className='wd-tide-enc-title'>
              {t('「{{title}}」', { title: encMeta?.title || encounter.key })}
            </strong>
            {tide.count > 0 && (
              <span className='wd-tide-count na-tabular-nums'>
                {t('累计结缘 {{n}} 次', { n: tide.count })}
              </span>
            )}
          </div>
          {encMeta?.desc && <p className='wd-tide-enc-desc'>{encMeta.desc}</p>}

          {done ? (
            <div
              className='wd-tide-resolved'
              role='status'
              data-testid='world-tide-resolved'
            >
              <CheckCircle2 size={14} aria-hidden />
              <span>{t('今日山河奇遇已了结，待明日天象流转再赴新缘。')}</span>
            </div>
          ) : (
            <div className='wd-tide-choices'>
              {(encounter.choices || []).map((choice) => {
                const choiceText = encMeta?.choices?.[choice.key] || {
                  title: choice.key,
                  desc: '',
                };
                const costChips = formatCostChips(choice.cost, text, t);
                const rewardChips = formatRewardChips(choice, text, t);
                const affordable = !res || canAfford(choice.cost, res);
                return (
                  <div
                    key={choice.option}
                    className='wd-tide-choice'
                    data-testid={`world-tide-choice-${choice.option}`}
                  >
                    <div className='wd-tide-choice-info'>
                      <strong>{choiceText.title}</strong>
                      {choiceText.desc && (
                        <span className='wd-tide-choice-desc'>
                          {choiceText.desc}
                        </span>
                      )}
                      <div className='wd-tide-chips'>
                        {costChips.map((chip) => (
                          <span
                            key={chip.key}
                            className={`wd-tide-chip is-cost ${!affordable ? 'is-short' : ''}`}
                          >
                            {chip.label}
                          </span>
                        ))}
                        {rewardChips.map((chip) => (
                          <span key={chip.key} className='wd-tide-chip'>
                            {chip.label}
                          </span>
                        ))}
                      </div>
                    </div>
                    <Button
                      size='small'
                      theme='solid'
                      disabled={busy || !affordable}
                      data-testid={`world-tide-pick-${choice.option}`}
                      onClick={() => onResolve?.(choice.option)}
                    >
                      {t('抉择')}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
          {error && (
            <div className='df-error' role='alert'>
              {error}
            </div>
          )}
        </div>
      )}
    </section>
  );
});

export default TideBanner;
