import React from 'react';
import { useTranslation } from 'react-i18next';
import './beast_bonds.css';

const KIND_ORDER = ['baihu', 'lu', 'gui', 'que', 'yuan', 'hu'];

const FALLBACK_BONDS = [
  {
    id: 'element_trio',
    target: 3,
    required_kinds: ['baihu', 'lu', 'gui'],
    bonus: { cultivate_pct: 2 },
  },
  {
    id: 'element_full',
    target: 5,
    required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan'],
    bonus: { cultivate_pct: 5 },
  },
  {
    id: 'fox_aura',
    target: 1,
    required_kinds: ['hu'],
    bonus: { travel_pct: 2 },
  },
  {
    id: 'sacred_chorus',
    target: 2,
    required_kinds: KIND_ORDER,
    bonus: { travel_pct: 4 },
  },
  {
    id: 'awakened_echo',
    target: 1,
    required_kinds: KIND_ORDER,
    bonus: { cultivate_pct: 3 },
  },
  {
    id: 'heart_companions',
    target: 3,
    required_kinds: KIND_ORDER,
    bonus: { feed_exp_pct: 10 },
  },
];

const LEGACY_BONDS = [
  { id: 'element_trio', target: 3, required_kinds: ['baihu', 'lu', 'gui'] },
  {
    id: 'element_full',
    target: 5,
    required_kinds: ['baihu', 'lu', 'gui', 'que', 'yuan'],
  },
  { id: 'fox_aura', target: 1, required_kinds: ['hu'] },
  { id: 'sage_chorus', target: 2, required_kinds: KIND_ORDER },
];

const legacyNames = {
  element_trio: '五行聚灵',
  element_full: '五行圆满',
  fox_aura: '九尾灵韵',
  sage_chorus: '圣兽齐鸣',
  awakened_echo: '觉醒回响',
  heart_companions: '同心相伴',
};

const countKinds = (dex, kinds) =>
  kinds.filter((kind) => (dex?.[kind] || 0) >= 1).length;

const fallbackBonds = (hero, info) => {
  const dex = hero.beast_dex || {};
  const specs = info?.beast_bonds?.bonds?.length
    ? info.beast_bonds.bonds
    : FALLBACK_BONDS;
  const useLegacy = specs.length === LEGACY_BONDS.length;
  const source = useLegacy ? LEGACY_BONDS : specs;
  return source.map((spec) => {
    let progress = 0;
    if (spec.id === 'element_trio') progress = countKinds(dex, ['baihu', 'lu', 'gui']);
    else if (spec.id === 'element_full') progress = countKinds(dex, KIND_ORDER.slice(0, 5));
    else if (spec.id === 'fox_aura') progress = (dex.hu || 0) >= 1 ? 1 : 0;
    else if (spec.id === 'sage_chorus') progress = KIND_ORDER.filter((kind) => (dex[kind] || 0) >= 3).length;
    return {
      ...spec,
      required_kinds: spec.required_kinds || [],
      bonus: spec.bonus || {},
      progress: Math.min(progress, spec.target || 1),
      unlocked: progress >= (spec.target || 1),
      active: progress >= (spec.target || 1),
    };
  });
};

const resolveBonds = (hero, info) => {
  if (hero?.beast_bonds?.bonds?.length) return hero.beast_bonds;
  const bonds = fallbackBonds(hero || {}, info);
  return {
    bonds,
    owned_count: Object.values(hero?.beast_dex || {}).filter((tier) => tier > 0).length,
    total_count: KIND_ORDER.length,
    summary: {},
  };
};

const litKindsForBond = (bondId, beasts) => {
  const lit = new Set();
  for (const beast of beasts) {
    if (beast.hatch) continue;
    if (
      (bondId === 'sacred_chorus' && beast.stage >= 1) ||
      (bondId === 'awakened_echo' && beast.awaken >= 1) ||
      (bondId === 'heart_companions' && beast.bond >= 80) ||
      (!['sacred_chorus', 'awakened_echo', 'heart_companions'].includes(bondId))
    ) {
      lit.add(beast.kind);
    }
  }
  return lit;
};

const bondName = (t, id) =>
  t(`wendao.beastBonds.bond.${id}.name`, {
    defaultValue: legacyNames[id] || id,
  });

const bondCondition = (t, id) =>
  t(`wendao.beastBonds.bond.${id}.condition`, { defaultValue: '' });

const bonusText = (t, bonus) => {
  const parts = [];
  if (bonus?.cultivate_pct) {
    parts.push(
      t('wendao.beastBonds.bonusCultivate', {
        defaultValue: '闭关修为 +{{n}}%',
        n: bonus.cultivate_pct,
      }),
    );
  }
  if (bonus?.travel_pct) {
    parts.push(
      t('wendao.beastBonds.bonusTravel', {
        defaultValue: '游历收益 +{{n}}%',
        n: bonus.travel_pct,
      }),
    );
  }
  if (bonus?.feed_exp_pct) {
    parts.push(
      t('wendao.beastBonds.bonusFeed', {
        defaultValue: '喂养经验 +{{n}}%',
        n: bonus.feed_exp_pct,
      }),
    );
  }
  return parts.join(' · ');
};

const BeastBondsPanel = React.memo(function BeastBondsPanel({
  hero,
  info,
  kinds,
  stages,
}) {
  const { t } = useTranslation();
  const data = resolveBonds(hero, info);
  const bonds = data.bonds || [];
  const active = bonds.filter((bond) => bond.unlocked ?? bond.active).length;
  const currentBeasts = hero?.beasts || [];
  const total = data.total_count || KIND_ORDER.length;
  const owned = data.current_owned_count ?? data.owned_count ?? 0;
  const summary = data.summary || {};

  return (
    <section className='beast-bonds-panel' data-testid='beast-dex-panel'>
      <div className='beast-bonds-summary-bar'>
        <div>
          <h5 className='cv-title'>
            {t('wendao.beastBonds.title', { defaultValue: '万灵图鉴与羁绊' })}
          </h5>
          <span className='beast-bonds-count na-tabular-nums'>
            {t('wendao.beastBonds.codex', {
              defaultValue: '图鉴 {{have}} / {{total}} · 羁绊 {{active}} / {{bonds}}',
              have: owned,
              total,
              active,
              bonds: bonds.length,
            })}
          </span>
        </div>
        <span className='beast-bonds-bonus'>
          {bonusText(t, summary) ||
            t('wendao.beastBonds.noBonus', { defaultValue: '尚未激活洞府加成' })}
        </span>
      </div>
      <p className='cv-room-desc'>
        {t('wendao.beastBonds.subtitle', {
          defaultValue: '羁绊由当前已孵化灵兽实时派生，放生后会重新计算。加成只作用于洞府修行，不进入九幽秘境。',
        })}
      </p>
      <details className='beast-bonds-details'>
        <summary>
          {t('wendao.beastBonds.expand', { defaultValue: '展开羁绊画卷' })}
        </summary>
        <div className='beast-bonds-codex'>
          {KIND_ORDER.map((kind) => {
            const tier = hero?.beast_dex?.[kind] || 0;
            const kindInfo = kinds?.[kind];
            const stage = tier > 0 ? stages?.[Math.min(tier - 1, (stages?.length || 1) - 1)] :
              t('wendao.beastBonds.unrecorded', { defaultValue: '未收录' });
            return (
              <div
                key={kind}
                className={`beast-bonds-kind${tier > 0 ? ' is-owned' : ''}`}
                data-testid={`beast-dex-${kind}`}
              >
                <div className='beast-bonds-kind-head'>
                  <strong>{kindInfo?.name || kind}</strong>
                  {kindInfo?.element >= 0 ? (
                    <span className='beast-bonds-element' aria-hidden>
                      {kindInfo.element + 1}
                    </span>
                  ) : null}
                </div>
                <span>{stage}</span>
              </div>
            );
          })}
        </div>
        <div className='beast-bonds-grid'>
          {bonds.map((bond) => {
            const unlocked = bond.unlocked ?? bond.active;
            const requiredKinds = bond.required_kinds || [];
            const condition = bondCondition(t, bond.id);
            const litKinds = litKindsForBond(bond.id, currentBeasts);
            return (
              <article
                key={bond.id}
                className={`beast-bond-card${unlocked ? ' is-unlocked' : ' is-locked'}`}
                data-testid={`beast-bond-${bond.id}`}
              >
                <div className='beast-bond-card-head'>
                  <strong>{bondName(t, bond.id)}</strong>
                  <span className='beast-bond-state na-tabular-nums'>
                    {unlocked
                      ? t('wendao.beastBonds.unlocked', { defaultValue: '已激活' })
                      : t('wendao.beastBonds.progress', {
                          defaultValue: '未激活 {{have}} / {{need}}',
                          have: bond.progress || 0,
                          need: bond.target || 1,
                        })}
                  </span>
                </div>
                <p className='beast-bond-condition'>
                  {condition || bond.summary || ''}
                </p>
                <div className='beast-bond-required'>
                  {requiredKinds.map((kind) => (
                    <span
                      key={kind}
                      className={`beast-bond-kind-dot${litKinds.has(kind) ? ' is-lit' : ''}`}
                    >
                      {kinds?.[kind]?.name || kind}
                    </span>
                  ))}
                </div>
                <span className='beast-bond-bonus'>{bonusText(t, bond.bonus || bond.mods)}</span>
              </article>
            );
          })}
        </div>
      </details>
    </section>
  );
});

export default BeastBondsPanel;
