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

import React, { Suspense, useContext, useMemo } from 'react';
import { Route, Routes, useParams } from 'react-router-dom';
import { lazyWithRetry } from './components/common/lazyWithRetry';
import Loading from './components/common/ui/Loading';
import { AuthRedirect, PrivateRoute, AdminRoute, RootRoute } from './helpers';
import SecurityVerificationGate from './components/auth/SecurityVerificationGate';
import { StatusContext } from './context/Status';
import SetupCheck from './components/layout/SetupCheck';
import { routeModuleLoaders } from './routes/routeLoaders';

const lazyRoute = (loader) =>
  lazyWithRetry(loader, <Loading fullscreen={false} />);

const User = lazyRoute(routeModuleLoaders.User);
const RegisterForm = lazyRoute(routeModuleLoaders.RegisterForm);
const LoginForm = lazyRoute(routeModuleLoaders.LoginForm);
const NotFound = lazyRoute(routeModuleLoaders.NotFound);
const Forbidden = lazyRoute(routeModuleLoaders.Forbidden);
const Setting = lazyRoute(routeModuleLoaders.Setting);
const PasswordResetForm = lazyRoute(routeModuleLoaders.PasswordResetForm);
const PasswordResetConfirm = lazyRoute(routeModuleLoaders.PasswordResetConfirm);
const Channel = lazyRoute(routeModuleLoaders.Channel);
const Token = lazyRoute(routeModuleLoaders.Token);
const Redemption = lazyRoute(routeModuleLoaders.Redemption);
const SystemInfo = lazyRoute(routeModuleLoaders.SystemInfo);
const TradeAdmin = lazyRoute(routeModuleLoaders.TradeAdmin);
const GameAdmin = lazyRoute(routeModuleLoaders.GameAdmin);
const InvitationCode = lazyRoute(routeModuleLoaders.InvitationCode);
const TopUp = lazyRoute(routeModuleLoaders.TopUp);
const Log = lazyRoute(routeModuleLoaders.Log);
const Chat = lazyRoute(routeModuleLoaders.Chat);
const Chat2Link = lazyRoute(routeModuleLoaders.Chat2Link);
const Midjourney = lazyRoute(routeModuleLoaders.Midjourney);
const Pricing = lazyRoute(routeModuleLoaders.Pricing);
const Task = lazyRoute(routeModuleLoaders.Task);
const ModelPage = lazyRoute(routeModuleLoaders.ModelPage);
const ModelDeploymentPage = lazyRoute(routeModuleLoaders.ModelDeploymentPage);
const Playground = lazyRoute(routeModuleLoaders.Playground);
const Subscription = lazyRoute(routeModuleLoaders.Subscription);
const OAuth2Callback = lazyRoute(routeModuleLoaders.OAuth2Callback);
const PersonalSetting = lazyRoute(routeModuleLoaders.PersonalSetting);
const Setup = lazyRoute(routeModuleLoaders.Setup);

const Home = lazyRoute(routeModuleLoaders.Home);
const Dashboard = lazyRoute(routeModuleLoaders.Dashboard);
const RiskControl = lazyRoute(routeModuleLoaders.RiskControl);
const TaskPlugin = lazyRoute(routeModuleLoaders.TaskPlugin);
const About = lazyRoute(routeModuleLoaders.About);
const UserAgreement = lazyRoute(routeModuleLoaders.UserAgreement);
const PrivacyPolicy = lazyRoute(routeModuleLoaders.PrivacyPolicy);
const Rankings = lazyRoute(routeModuleLoaders.Rankings);
const Trade = lazyRoute(routeModuleLoaders.Trade);
const Games = lazyRoute(routeModuleLoaders.Games);
const GameLobby = lazyRoute(routeModuleLoaders.GameLobby);
const GamePage = lazyRoute(routeModuleLoaders.GamePage);

function DynamicOAuth2Callback() {
  const { provider } = useParams();
  return <OAuth2Callback type={provider} />;
}

function App() {
  const [statusState] = useContext(StatusContext);

  const { pricingRequireAuth, rankingsRequireAuth } = useMemo(() => {
    const headerNavModulesConfig = statusState?.status?.HeaderNavModules;
    if (!headerNavModulesConfig) {
      return { pricingRequireAuth: false, rankingsRequireAuth: false };
    }
    try {
      const modules = JSON.parse(headerNavModulesConfig);
      return {
        pricingRequireAuth:
          typeof modules.pricing === 'boolean'
            ? false
            : modules.pricing?.requireAuth === true,
        rankingsRequireAuth:
          typeof modules.rankings === 'boolean'
            ? false
            : modules.rankings?.requireAuth === true,
      };
    } catch (error) {
      console.error('解析顶栏模块配置失败:', error);
      return { pricingRequireAuth: false, rankingsRequireAuth: false };
    }
  }, [statusState?.status?.HeaderNavModules]);

  return (
    <>
      <SecurityVerificationGate />
      <SetupCheck>
        <Suspense fallback={<Loading fullscreen={false} />}>
          <Routes>
            <Route path='/' element={<Home />} />
            <Route path='/setup' element={<Setup />} />
            <Route path='/forbidden' element={<Forbidden />} />
            <Route
              path='/console/models'
              element={
                <AdminRoute>
                  <ModelPage />
                </AdminRoute>
              }
            />
            <Route
              path='/console/deployment'
              element={
                <AdminRoute>
                  <ModelDeploymentPage />
                </AdminRoute>
              }
            />
            <Route
              path='/console/subscription'
              element={
                <AdminRoute>
                  <Subscription />
                </AdminRoute>
              }
            />
            <Route
              path='/console/channel'
              element={
                <AdminRoute>
                  <Channel />
                </AdminRoute>
              }
            />
            <Route
              path='/console/token'
              element={
                <PrivateRoute>
                  <Token />
                </PrivateRoute>
              }
            />
            <Route
              path='/console/playground'
              element={
                <PrivateRoute>
                  <Playground />
                </PrivateRoute>
              }
            />
            <Route
              path='/console/redemption'
              element={
                <AdminRoute>
                  <Redemption />
                </AdminRoute>
              }
            />
            <Route
              path='/console/invitation_code'
              element={
                <AdminRoute>
                  <InvitationCode />
                </AdminRoute>
              }
            />
            <Route
              path='/console/user'
              element={
                <AdminRoute>
                  <User />
                </AdminRoute>
              }
            />
            <Route
              path='/console/risk_control'
              element={
                <AdminRoute>
                  <RiskControl />
                </AdminRoute>
              }
            />
            <Route
              path='/console/system_info'
              element={
                <RootRoute>
                  <SystemInfo />
                </RootRoute>
              }
            />
            <Route
              path='/console/trade'
              element={
                <RootRoute>
                  <TradeAdmin />
                </RootRoute>
              }
            />
            <Route
              path='/console/game'
              element={
                <RootRoute>
                  <GameAdmin />
                </RootRoute>
              }
            />
            <Route
              path='/console/task_plugin'
              element={
                <RootRoute>
                  <TaskPlugin />
                </RootRoute>
              }
            />
            <Route path='/user/reset' element={<PasswordResetConfirm />} />
            <Route
              path='/login'
              element={
                <AuthRedirect>
                  <LoginForm />
                </AuthRedirect>
              }
            />
            <Route
              path='/register'
              element={
                <AuthRedirect>
                  <RegisterForm />
                </AuthRedirect>
              }
            />
            <Route path='/reset' element={<PasswordResetForm />} />
            <Route
              path='/oauth/github'
              element={<OAuth2Callback type='github' />}
            />
            <Route
              path='/oauth/discord'
              element={<OAuth2Callback type='discord' />}
            />
            <Route
              path='/oauth/oidc'
              element={<OAuth2Callback type='oidc' />}
            />
            <Route
              path='/oauth/linuxdo'
              element={<OAuth2Callback type='linuxdo' />}
            />
            <Route
              path='/oauth/:provider'
              element={<DynamicOAuth2Callback />}
            />
            <Route
              path='/console/setting'
              element={
                <AdminRoute>
                  <Setting />
                </AdminRoute>
              }
            />
            <Route
              path='/console/personal'
              element={
                <PrivateRoute>
                  <PersonalSetting />
                </PrivateRoute>
              }
            />
            <Route
              path='/console/topup'
              element={
                <PrivateRoute>
                  <TopUp />
                </PrivateRoute>
              }
            />
            <Route
              path='/console/log'
              element={
                <PrivateRoute>
                  <Log />
                </PrivateRoute>
              }
            />
            <Route
              path='/console'
              element={
                <PrivateRoute>
                  <Dashboard />
                </PrivateRoute>
              }
            />
            <Route
              path='/console/midjourney'
              element={
                <PrivateRoute>
                  <Midjourney />
                </PrivateRoute>
              }
            />
            <Route
              path='/console/task'
              element={
                <PrivateRoute>
                  <Task />
                </PrivateRoute>
              }
            />
            <Route
              path='/pricing'
              element={
                pricingRequireAuth ? (
                  <PrivateRoute>
                    <Pricing />
                  </PrivateRoute>
                ) : (
                  <Pricing />
                )
              }
            />
            <Route
              path='/rankings'
              element={
                rankingsRequireAuth ? (
                  <PrivateRoute>
                    <Rankings />
                  </PrivateRoute>
                ) : (
                  <Rankings />
                )
              }
            />
            <Route
              path='/trade/*'
              element={
                <PrivateRoute>
                  <Trade />
                </PrivateRoute>
              }
            />
            <Route
              path='/games'
              element={
                <PrivateRoute>
                  <Games />
                </PrivateRoute>
              }
            />
            <Route
              path='/games/lobby'
              element={
                <PrivateRoute>
                  <GameLobby />
                </PrivateRoute>
              }
            />
            <Route
              path='/games/:game'
              element={
                <PrivateRoute>
                  <GamePage />
                </PrivateRoute>
              }
            />
            <Route path='/about' element={<About />} />
            <Route path='/user-agreement' element={<UserAgreement />} />
            <Route path='/privacy-policy' element={<PrivacyPolicy />} />
            <Route path='/console/chat/:id?' element={<Chat />} />
            {/* 方便使用chat2link直接跳转聊天... */}
            <Route
              path='/chat2link'
              element={
                <PrivateRoute>
                  <Chat2Link />
                </PrivateRoute>
              }
            />
            <Route path='*' element={<NotFound />} />
          </Routes>
        </Suspense>
      </SetupCheck>
    </>
  );
}

export default App;
