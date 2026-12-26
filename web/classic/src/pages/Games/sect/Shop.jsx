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

import React, { useContext } from 'react';
import { Button } from '@douyinfe/semi-ui';
import {
  FlaskConical,
  Footprints,
  Pill,
  ScrollText,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StatusContext } from '../../../context/Status';
import GameShop from '../common/GameShop';
import { useWendaoState } from '../wendao/context';
import { useSectText } from './parts';
import SectShopAdvisorPanel from './SectShopAdvisorPanel';
import { sectShopAdvisorView, shopItems, shopStock } from './sect_shop_advisor';
import { getItemText, TALISMANS } from './text';

const ITEM_ICONS = {
  spirit_talisman: Sparkles,
  recruit_order: UserPlus,
  swift_talisman: Footprints,
  pill_heal: Pill,
  pill_qi: FlaskConical,
  pill_break: ScrollText,
};

// 商店页：上面是背包里的符箓(点一下就用)，下面是用游戏币买道具的商店。丹药买了直接进丹房，在丹房页里看数量。
// 三种符箓都只对宗门有用：没开宗时不列背包，商店也只卖丹药(服务端同样不收)。
const Shop = ({ info, sect, busy, act, onBuy }) => {
  const { t } = useTranslation();
  const itemText = useSectText()?.items ?? getItemText(t);
  const shell = useWendaoState();
  const quotaPerUnit = useContext(StatusContext)?.[0]?.status?.quota_per_unit;
  if (!sect) return null;
  const founded = sect.founded === true;
  const view = sectShopAdvisorView({
    info,
    sect,
    balance: shell?.info?.balance,
    quotaPerUnit,
    hero: shell?.heroState?.hero,
    res: shell?.heroState?.res,
    pills: shell?.heroState?.pills,
    standing: shell?.sectState?.standing,
    book: shell?.worldState?.duelBook,
  });
  // 背包里的件数：符箓按背包计，丹药按丹房里的库存计。
  const owned = {};
  for (const id of TALISMANS) owned[id] = shopStock(sect.items, id) ?? 0;
  for (const pill of ['heal', 'qi', 'break'])
    owned[`pill_${pill}`] = shopStock(view.pills, pill) ?? 0;
  const bag = TALISMANS.filter((id) => owned[id] > 0);
  const shop = info?.shop && {
    enabled: view.enabled === true,
    items: shopItems(view.prices).filter(
      (item) => founded || item.id.startsWith('pill_'),
    ),
  };
  return (
    <div className='sc-shop'>
      {founded && <h4 className='sc-heading'>{t('背包')}</h4>}
      {!founded ? null : bag.length === 0 ? (
        <p className='sc-muted'>{t('背包里还没有符箓')}</p>
      ) : (
        <div className='sc-bag'>
          {bag.map((id) => {
            const Icon = ITEM_ICONS[id];
            return (
              <div key={id} className='sc-bag-item'>
                <Icon size={16} />
                <div>
                  <strong>
                    {itemText[id].name} × {owned[id]}
                  </strong>
                  <span className='sc-muted'>{itemText[id].desc}</span>
                </div>
                <Button
                  size='small'
                  theme='solid'
                  disabled={busy}
                  onClick={() => act('item', { item: id })}
                >
                  {t('使用')}
                </Button>
              </div>
            );
          })}
        </div>
      )}
      <SectShopAdvisorPanel {...view} />
      <GameShop
        shop={shop}
        texts={itemText}
        icons={ITEM_ICONS}
        owned={owned}
        maxStack={view.stack}
        symbol={typeof info?.symbol === 'string' ? info.symbol : undefined}
        busy={busy}
        note={
          founded
            ? t('符箓放进背包，丹药直接放进丹房；用掉一件少一件')
            : t('丹药直接放进库房；符箓只对自己的宗门有用，开宗立派以后才卖')
        }
        onBuy={onBuy}
      />
    </div>
  );
};

export default Shop;
