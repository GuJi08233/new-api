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

import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import i18next from 'i18next';
import { supportedLanguages } from './language';

const depositWarning =
  '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币不支持换回余额且需通过游戏产出置换后方可链上提现，转入后不可撤回。';
const conversionDisabled = '游戏币兑换额度已关闭';
const timedFloodResult = '全盘同色，用了 {{moves}} 步、{{seconds}} 秒';
const floodResult = '全盘同色，用了 {{moves}} 步';

const gameKeys = [
  '玩游戏赚取游戏币，体验各类休闲与竞技玩法。',
  '玩游戏赚取游戏币。游戏币可以兑换为账户额度，也可以提现到链上钱包。',
  '玩游戏赚取游戏币。游戏币可以兑换为账户额度，也可以参与更多玩法。',
  '玩游戏赚取游戏币。游戏币可用于购买订阅套餐，也可以提现到链上钱包。',
  '玩游戏赚取游戏币。游戏币可参与更多玩法，也可以提现到链上钱包。',
  '玩游戏赚取游戏币。游戏币可用于购买订阅套餐，也可以参与更多玩法。',
  '充入的游戏币不支持换回余额，需通过游戏产出置换后方可链上提现，可畅玩运气玩法或转入模拟盘',
  '充入的游戏币需通过游戏产出置换后方可链上提现；完成 {{mult}} 倍有效下注或模拟盘交易后可换回余额或买订阅',
  '充入的游戏币需通过游戏产出置换后方可链上提现；完成 {{mult}} 倍有效下注或模拟盘交易后可换回余额',
  '充入的游戏币需通过游戏产出置换后方可链上提现，可畅玩运气玩法或转入模拟盘',
  '充入的游戏币不支持换回余额，需通过游戏产出置换后方可链上提现；完成 {{mult}} 倍有效下注或模拟盘交易后可用于购买订阅',
  '充入的游戏币不支持换回余额，需通过游戏产出置换后方可链上提现，可用于游戏玩法、模拟盘或购买订阅',
  depositWarning,
  '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币需通过游戏产出置换后方可链上提现，完成 {{mult}} 倍有效流水后可兑换回余额或购买订阅。',
  '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币需通过游戏产出置换后方可链上提现，完成 {{mult}} 倍有效流水后可兑换回余额。',
  '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币需通过游戏产出置换后方可链上提现，可畅玩运气玩法或转入模拟盘。',
  '将扣除 {{quota}} 平台余额换取 {{coins}} {{symbol}}。转入的游戏币不支持换回余额且需通过游戏产出置换后方可链上提现，完成 {{mult}} 倍有效流水后可用于购买订阅。',
  '还需完成 {{wager}} {{symbol}} 有效下注（刺激玩法/对战/奖池）或模拟盘交易流水即可解锁游戏币购买订阅。',
  '1 个游戏币 = {{quota}} 额度，支持小数，打满有效流水后可兑换或用于购买订阅套餐',
  '1 个游戏币 = {{quota}} 额度，支持小数，打满有效流水后可兑换',
  conversionDisabled,
  timedFloodResult,
  floodResult,
];

const placeholders = (text) => (text.match(/{{[^}]+}}/g) || []).sort();

async function loadGameLocale(language) {
  const file = new URL(`./locales/${language}.json`, import.meta.url);
  const locale = JSON.parse(readFileSync(file, 'utf8'));
  const i18n = i18next.createInstance();
  await i18n.init({
    lng: language,
    fallbackLng: false,
    nsSeparator: false,
    resources: { [language]: { translation: locale.translation } },
  });
  return { locale, i18n };
}

test.each(supportedLanguages)(
  '%s resolves game coin and Flood messages in the translation namespace',
  async (language) => {
    const { locale, i18n } = await loadGameLocale(language);
    for (const key of gameKeys) {
      expect(Object.hasOwn(locale, key), key).toBe(false);
      expect(Object.hasOwn(locale.translation, key), key).toBe(true);
      const value = locale.translation[key];
      expect(value.trim(), key).not.toBe('');
      expect(placeholders(value), key).toEqual(placeholders(key));
      expect(i18n.exists(key), key).toBe(true);
    }
  },
);

test('English renders the irreversible deposit warning, disabled conversion and both Flood results', async () => {
  const { i18n } = await loadGameLocale('en');
  expect(
    i18n.t(depositWarning, { quota: '$2', coins: 200, symbol: 'GC' }),
  ).toBe(
    'Deducts $2 API credit for 200 GC. Deposited coins cannot be converted back to credit and must be played through games before on-chain withdrawal. This transfer is irreversible.',
  );
  expect(i18n.t(conversionDisabled)).toBe(
    'Game coin conversion to quota is disabled',
  );
  expect(i18n.t(floodResult, { moves: 16 })).toBe('Board unified in 16 moves');
  expect(i18n.t(timedFloodResult, { moves: 16, seconds: 9 })).toBe(
    'Board unified in 16 moves, 9s',
  );
});
