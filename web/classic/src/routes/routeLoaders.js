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

export function createCachedLoader(loader) {
  let promise = null;
  return () => {
    if (!promise) {
      promise = Promise.resolve()
        .then(loader)
        .catch((error) => {
          promise = null;
          throw error;
        });
    }
    return promise;
  };
}

export const routeModuleLoaders = {
  User: createCachedLoader(() => import('../pages/User')),
  RegisterForm: createCachedLoader(
    () => import('../components/auth/RegisterForm'),
  ),
  LoginForm: createCachedLoader(() => import('../components/auth/LoginForm')),
  NotFound: createCachedLoader(() => import('../pages/NotFound')),
  Forbidden: createCachedLoader(() => import('../pages/Forbidden')),
  Setting: createCachedLoader(() => import('../pages/Setting')),
  PasswordResetForm: createCachedLoader(
    () => import('../components/auth/PasswordResetForm'),
  ),
  PasswordResetConfirm: createCachedLoader(
    () => import('../components/auth/PasswordResetConfirm'),
  ),
  Channel: createCachedLoader(() => import('../pages/Channel')),
  Token: createCachedLoader(() => import('../pages/Token')),
  Redemption: createCachedLoader(() => import('../pages/Redemption')),
  SystemInfo: createCachedLoader(() => import('../pages/SystemInfo')),
  TradeAdmin: createCachedLoader(() => import('../pages/TradeAdmin')),
  GameAdmin: createCachedLoader(() => import('../pages/GameAdmin')),
  InvitationCode: createCachedLoader(() => import('../pages/InvitationCode')),
  TopUp: createCachedLoader(() => import('../pages/TopUp')),
  Log: createCachedLoader(() => import('../pages/Log')),
  Chat: createCachedLoader(() => import('../pages/Chat')),
  Chat2Link: createCachedLoader(() => import('../pages/Chat2Link')),
  Midjourney: createCachedLoader(() => import('../pages/Midjourney')),
  Pricing: createCachedLoader(() => import('../pages/Pricing')),
  Task: createCachedLoader(() => import('../pages/Task')),
  ModelPage: createCachedLoader(() => import('../pages/Model')),
  ModelDeploymentPage: createCachedLoader(
    () => import('../pages/ModelDeployment'),
  ),
  Playground: createCachedLoader(() => import('../pages/Playground')),
  Subscription: createCachedLoader(() => import('../pages/Subscription')),
  OAuth2Callback: createCachedLoader(
    () => import('../components/auth/OAuth2Callback'),
  ),
  PersonalSetting: createCachedLoader(
    () => import('../components/settings/PersonalSetting'),
  ),
  Setup: createCachedLoader(() => import('../pages/Setup')),
  Home: createCachedLoader(() => import('../pages/Home')),
  Dashboard: createCachedLoader(() => import('../pages/Dashboard')),
  RiskControl: createCachedLoader(() => import('../pages/RiskControl')),
  TaskPlugin: createCachedLoader(() => import('../pages/TaskPlugin')),
  About: createCachedLoader(() => import('../pages/About')),
  UserAgreement: createCachedLoader(() => import('../pages/UserAgreement')),
  PrivacyPolicy: createCachedLoader(() => import('../pages/PrivacyPolicy')),
  Rankings: createCachedLoader(() => import('../pages/Rankings')),
  Trade: createCachedLoader(() => import('../pages/Trade')),
  Games: createCachedLoader(() => import('../pages/Games')),
  GameLobby: createCachedLoader(() => import('../pages/Games/GameLobby')),
  GamePage: createCachedLoader(() => import('../pages/Games/GamePage')),
};

const EXACT_PATH_LOADERS = {
  '/': routeModuleLoaders.Home,
  '/setup': routeModuleLoaders.Setup,
  '/forbidden': routeModuleLoaders.Forbidden,
  '/login': routeModuleLoaders.LoginForm,
  '/register': routeModuleLoaders.RegisterForm,
  '/reset': routeModuleLoaders.PasswordResetForm,
  '/user/reset': routeModuleLoaders.PasswordResetConfirm,
  '/about': routeModuleLoaders.About,
  '/user-agreement': routeModuleLoaders.UserAgreement,
  '/privacy-policy': routeModuleLoaders.PrivacyPolicy,
  '/pricing': routeModuleLoaders.Pricing,
  '/rankings': routeModuleLoaders.Rankings,
  '/trade': routeModuleLoaders.Trade,
  '/games': routeModuleLoaders.Games,
  '/games/lobby': routeModuleLoaders.GameLobby,
  '/chat2link': routeModuleLoaders.Chat2Link,
  '/console': routeModuleLoaders.Dashboard,
  '/console/models': routeModuleLoaders.ModelPage,
  '/console/deployment': routeModuleLoaders.ModelDeploymentPage,
  '/console/subscription': routeModuleLoaders.Subscription,
  '/console/channel': routeModuleLoaders.Channel,
  '/console/token': routeModuleLoaders.Token,
  '/console/playground': routeModuleLoaders.Playground,
  '/console/redemption': routeModuleLoaders.Redemption,
  '/console/invitation_code': routeModuleLoaders.InvitationCode,
  '/console/user': routeModuleLoaders.User,
  '/console/risk_control': routeModuleLoaders.RiskControl,
  '/console/system_info': routeModuleLoaders.SystemInfo,
  '/console/trade': routeModuleLoaders.TradeAdmin,
  '/console/game': routeModuleLoaders.GameAdmin,
  '/console/task_plugin': routeModuleLoaders.TaskPlugin,
  '/console/setting': routeModuleLoaders.Setting,
  '/console/personal': routeModuleLoaders.PersonalSetting,
  '/console/topup': routeModuleLoaders.TopUp,
  '/console/log': routeModuleLoaders.Log,
  '/console/midjourney': routeModuleLoaders.Midjourney,
  '/console/task': routeModuleLoaders.Task,
  '/console/chat': routeModuleLoaders.Chat,
};

function normalizeRoutePath(path) {
  if (typeof path !== 'string' || !path) {
    return '';
  }
  const clean = path.split(/[?#]/, 1)[0].replace(/\/+$/, '');
  return clean || '/';
}

export function resolveRouteLoader(path) {
  const normalized = normalizeRoutePath(path);
  if (!normalized) {
    return null;
  }
  if (EXACT_PATH_LOADERS[normalized]) {
    return EXACT_PATH_LOADERS[normalized];
  }
  if (normalized.startsWith('/console/chat/')) {
    return routeModuleLoaders.Chat;
  }
  if (normalized.startsWith('/trade/')) {
    return routeModuleLoaders.Trade;
  }
  if (normalized.startsWith('/games/')) {
    return routeModuleLoaders.GamePage;
  }
  if (normalized.startsWith('/oauth/')) {
    return routeModuleLoaders.OAuth2Callback;
  }
  return null;
}

export function preloadRoute(path) {
  const loader = resolveRouteLoader(path);
  if (!loader) {
    return null;
  }
  return loader().catch(() => null);
}
