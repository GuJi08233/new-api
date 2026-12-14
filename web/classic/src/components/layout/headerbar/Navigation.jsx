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

import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { preloadRoute } from '../../../routes/routeLoaders';
import SkeletonWrapper from '../components/SkeletonWrapper';

const Navigation = ({
  mainNavLinks,
  isMobile,
  isLoading,
  userState,
  pricingRequireAuth,
  rankingsRequireAuth,
}) => {
  const location = useLocation();

  const renderNavLinks = () => {
    const mobileSizing = isMobile ? '!px-2.5 !py-1 !text-xs' : '';

    return mainNavLinks.map((link) => {
      const linkContent = <span>{link.text}</span>;

      if (link.isExternal) {
        return (
          <a
            key={link.itemKey}
            href={link.externalLink}
            target='_blank'
            rel='noopener noreferrer'
            className={`na-nav-link flex-shrink-0 ${mobileSizing}`}
          >
            {linkContent}
          </a>
        );
      }

      let targetPath = link.to;
      if (link.itemKey === 'console' && !userState.user) {
        targetPath = '/login';
      }
      if (link.itemKey === 'pricing' && pricingRequireAuth && !userState.user) {
        targetPath = '/login';
      }
      if (
        link.itemKey === 'rankings' &&
        rankingsRequireAuth &&
        !userState.user
      ) {
        targetPath = '/login';
      }
      // 游戏中心始终要求登录
      if (link.itemKey === 'games' && !userState.user) {
        targetPath = '/login';
      }

      const isActive =
        link.to === '/'
          ? location.pathname === '/'
          : location.pathname === link.to ||
            location.pathname.startsWith(`${link.to}/`);

      return (
        <Link
          key={link.itemKey}
          to={targetPath}
          aria-current={isActive ? 'page' : undefined}
          onPointerEnter={() => preloadRoute(targetPath)}
          onFocus={() => preloadRoute(targetPath)}
          onTouchStart={() => preloadRoute(targetPath)}
          className={`na-nav-link flex-shrink-0 ${mobileSizing} ${
            isActive ? 'na-nav-link-active' : ''
          }`}
        >
          {linkContent}
        </Link>
      );
    });
  };

  return (
    <nav className='flex flex-1 items-center gap-1 lg:gap-1.5 mx-2 md:mx-4 overflow-x-auto whitespace-nowrap scrollbar-hide'>
      <SkeletonWrapper
        loading={isLoading}
        type='navigation'
        count={4}
        width={60}
        height={16}
        isMobile={isMobile}
      >
        {renderNavLinks()}
      </SkeletonWrapper>
    </nav>
  );
};

export default Navigation;
