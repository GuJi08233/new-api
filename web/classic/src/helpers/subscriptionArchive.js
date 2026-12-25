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

// 与 countUserSubscriptionsByPlanWithWindow 一致，只有 active 按订阅状态释放。
function purchaseSlotReleaseTime(plan, subscription, isCurrent) {
  const period = plan.max_purchase_reset_period;
  const start = Number(subscription.start_time || 0);
  if (period === 'active') return isCurrent ? Number(subscription.end_time) : 0;
  if (period === 'custom') {
    const seconds = Number(plan.max_purchase_reset_custom_seconds);
    // 服务端按整秒比较 start_time >= now - seconds，起点这一秒仍占名额。
    return seconds > 0 ? start + seconds + 1 : Infinity;
  }
  if (!['daily', 'weekly', 'monthly'].includes(period)) return Infinity;

  const date = new Date(start * 1000);
  date.setHours(0, 0, 0, 0);
  if (period === 'monthly') {
    date.setMonth(date.getMonth() + 1, 1);
  } else if (period === 'weekly') {
    const weekday = date.getDay() || 7;
    date.setDate(date.getDate() + (8 - weekday));
  } else {
    date.setDate(date.getDate() + 1);
  }
  return date.getTime() / 1000;
}

export function partitionSubscriptionArchive(subscriptions, now, plans = []) {
  const currentSubscriptions = [];
  const archivedSubscriptions = [];
  const limitedPlans = new Map();
  for (const item of plans) {
    const plan = item?.plan;
    if (plan?.max_purchase_per_user > 0) limitedPlans.set(plan.id, plan);
  }
  const planPurchaseCountMap = new Map();
  let nextPurchaseRelease = Infinity;
  let activeCount = 0;
  let inactiveCount = 0;
  let nextExpiry = 0;

  for (const summary of subscriptions || []) {
    const subscription = summary?.subscription;
    const endTime = Number(subscription?.end_time || 0);
    const status = subscription?.status;
    const isCurrent =
      (status === 'active' || status === 'inactive') &&
      Number.isFinite(endTime) &&
      endTime > now;

    const plan = limitedPlans.get(subscription?.plan_id);
    if (plan) {
      const release = purchaseSlotReleaseTime(plan, subscription, isCurrent);
      if (release > now) {
        planPurchaseCountMap.set(
          plan.id,
          (planPurchaseCountMap.get(plan.id) || 0) + 1,
        );
        nextPurchaseRelease = Math.min(nextPurchaseRelease, release);
      }
    }

    if (!isCurrent) {
      archivedSubscriptions.push(summary);
      continue;
    }

    currentSubscriptions.push(summary);
    if (status === 'active') activeCount++;
    else inactiveCount++;
    if (!nextExpiry || endTime < nextExpiry) nextExpiry = endTime;
  }

  return {
    currentSubscriptions,
    archivedSubscriptions,
    activeCount,
    inactiveCount,
    nextExpiry,
    planPurchaseCountMap,
    nextPurchaseRelease,
  };
}
