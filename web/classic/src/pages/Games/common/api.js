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

// 游戏页共用的请求与格式化工具。

// 把请求结果换成 { data } 或 { error }：服务端的拒绝原因原样给玩家看；登录过期交给全局处理(跳转登录页)；
// 限流与网络错误给出通用提示。network 为真表示请求没有得到答复或服务端暂时出错，结果可能已经结算或者可以原样重交，
// 页面要保留这一局、重新读取或让玩家重新提交；limited 为真表示被限流、请求没有执行，稍后可以原样重试。
// auth 为真表示需要重新登录，应保留本地进度；code 是服务端给出的稳定错误标识，不依赖提示语的语言。
// The application helpers also initialize UI modules. Load them only when a
// request is made so importing game rules and pages stays safe without a DOM.
function gameResult(request, t) {
  return import('../../../helpers')
    .then(({ API }) => request(API))
    .then(
      (res) =>
        res.data.success
          ? { data: res.data.data }
          : {
              error: res.data.message,
              ...(res.data.code ? { code: res.data.code } : {}),
              ...(res.data.details !== undefined
                ? { details: res.data.details }
                : {}),
            },
      async (error) => {
        const status = error?.response?.status;
        if (status === 401) {
          const { showError } = await import('../../../helpers');
          showError(error);
          return { error: t('登录已过期，请重新登录'), auth: true };
        }
        if (status === 429) {
          return { error: t('操作太快了，请稍后再试'), limited: true };
        }
        const message = error?.response?.data?.message;
        if (status && status < 500 && message) {
          // 服务端给出了拒绝原因，例如 IP 已被风控封禁。
          return { error: message };
        }
        // 5xx 是服务端暂时出错(例如结算时数据库出错，这一局原样重交就能结算)，带着原因时照样给玩家看。
        return {
          error:
            status >= 500 && message
              ? message
              : t('网络异常，本次结果以游戏币明细为准'),
          network: true,
        };
      },
    );
}

export function gamePost(url, body, t) {
  return gameResult(
    (api) => api.post(url, body, { skipErrorHandler: true }),
    t,
  );
}

// 没有得到答复时隔这么久(毫秒)用同一个请求编号重发一次。
const RETRY_DELAY = 800;

// 一次写操作的请求编号：安全上下文里用 randomUUID，普通 http 页面没有它，退回 getRandomValues 拼一个。
export function newRequestId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// gamePostOnce 是带请求编号的写操作，给服务端认得请求收据的接口用(问道的历练、宗门操作、两个商店，以及所有单局即开即结下注游戏，
// 见 pkg/wendao/receipt.go 与 controller/game_wager.go)：同一个编号服务端只做一次。没有得到答复(network)时用同一个编号重发一次，
// 上一次其实已经做完的，服务端不再做，交回当时那次的结果并标上 replayed；还没做的这一次照常做。
export async function gamePostOnce(url, body, t) {
  const payload = { ...body, request_id: body.request_id || newRequestId() };
  const first = await gamePost(url, payload, t);
  if (!first.network) return first;
  await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY));
  return gamePost(url, payload, t);
}

// 为一次冻结参数的下注请求分配或复用 request_id：上一次返回了明确的成功或拒绝时清空，下次(或改了下注参数时)换新编号；
// 若上一次遇到不明确的网络错误，再用同一组参数重试时会复用同一个编号直到拿到明确答复。
export function requestReceiptFor(pendingRef, key) {
  if (pendingRef.current?.key === key) return pendingRef.current.id;
  const id = newRequestId();
  pendingRef.current = { key, id };
  return id;
}

export function settleRequestReceipt(pendingRef, response) {
  if (!response?.network) pendingRef.current = null;
}

export function gameGet(url, t, config = {}) {
  return gameResult(
    (api) => api.get(url, { ...config, skipErrorHandler: true }),
    t,
  );
}

// 领免费奖励的请求带上一次性的 Turnstile 令牌(查询参数 turnstile)。
export function withTurnstile(url, token) {
  return token ? `${url}?turnstile=${encodeURIComponent(token)}` : url;
}

// 游戏币数量的显示：游戏币可以有小数(按额度单位记账，最多 6 位)，去掉多余的零并按千分位分组。
export function formatCoins(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 6,
  });
}

// 游戏币数量换成分(0.01 个币)，不足一分的舍去。下注、押注最多两位小数，按分加减不会有浮点误差。
export function toCoinCents(value) {
  return Math.floor(Number(value || 0) * 100 + 1e-6);
}

// 带正负号的游戏币数量，用于今日输赢。
export function signed(value) {
  const number = Number(value || 0);
  return number > 0 ? `+${formatCoins(number)}` : formatCoins(number);
}

// 百分比，去掉多余的零：0.9644 → 96.44%。
export function percent(ratio, digits = 2) {
  return `${Number((ratio * 100).toFixed(digits))}%`;
}

export const formatNumber = (value) => formatCoins(value);
