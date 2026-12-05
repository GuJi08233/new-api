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
import { Card, Avatar, Tag, Divider, Empty } from '@douyinfe/semi-ui';
import { Server, Gauge, ExternalLink, Copy } from 'lucide-react';
import {
  IllustrationConstruction,
  IllustrationConstructionDark,
} from '@douyinfe/semi-illustrations';
import ScrollableContainer from '../common/ui/ScrollableContainer';

const ACTION_TAG_STYLE = {
  backgroundColor: 'var(--semi-color-fill-0)',
  color: 'var(--semi-color-text-1)',
  border: '1px solid var(--semi-color-border)',
};

const ApiInfoPanel = ({
  apiInfoData,
  handleCopyUrl,
  handleSpeedTest,
  CARD_PROPS,
  FLEX_CENTER_GAP2,
  ILLUSTRATION_SIZE,
  t,
}) => {
  return (
    <Card
      {...CARD_PROPS}
      className='!rounded-2xl'
      title={
        <div
          className={`${FLEX_CENTER_GAP2} text-semi-color-text-0 font-semibold`}
        >
          <Server size={16} className='text-na-accent-text' />
          {t('API信息')}
        </div>
      }
      bodyStyle={{ padding: 0 }}
    >
      <ScrollableContainer maxHeight='24rem'>
        {apiInfoData.length > 0 ? (
          <div className='p-2'>
            {apiInfoData.map((api, idx) => (
              <React.Fragment key={api.id}>
                <div className='flex p-2.5 hover:bg-semi-color-fill-0 rounded-xl transition-colors cursor-pointer'>
                  <div className='flex-shrink-0 mr-3'>
                    <Avatar size='extra-small' color={api.color}>
                      {api.route.substring(0, 2)}
                    </Avatar>
                  </div>
                  <div className='flex-1 min-w-0'>
                    <div className='flex flex-wrap items-center justify-between mb-1 w-full gap-2'>
                      <span className='text-sm font-semibold text-semi-color-text-0 break-all'>
                        {api.route}
                      </span>
                      <div className='flex items-center gap-1.5 mt-1 lg:mt-0'>
                        <Tag
                          prefixIcon={<Gauge size={12} />}
                          size='small'
                          shape='circle'
                          style={ACTION_TAG_STYLE}
                          onClick={() => handleSpeedTest(api.url)}
                          className='cursor-pointer hover:opacity-85 text-xs'
                        >
                          {t('测速')}
                        </Tag>
                        <Tag
                          prefixIcon={<ExternalLink size={12} />}
                          size='small'
                          shape='circle'
                          style={ACTION_TAG_STYLE}
                          onClick={() =>
                            window.open(
                              api.url,
                              '_blank',
                              'noopener,noreferrer',
                            )
                          }
                          className='cursor-pointer hover:opacity-85 text-xs'
                        >
                          {t('跳转')}
                        </Tag>
                      </div>
                    </div>
                    <div className='flex items-center gap-1.5 mb-1'>
                      <span
                        className='text-na-accent-text font-mono text-xs sm:text-sm break-all cursor-pointer hover:underline'
                        onClick={() => handleCopyUrl(api.url)}
                      >
                        {api.url}
                      </span>
                      <Copy
                        size={14}
                        className='flex-shrink-0 text-semi-color-text-2 hover:text-na-accent-text cursor-pointer transition-colors'
                        onClick={() => handleCopyUrl(api.url)}
                      />
                    </div>
                    <div className='text-xs text-semi-color-text-2 leading-relaxed'>
                      {api.description}
                    </div>
                  </div>
                </div>
                {idx < apiInfoData.length - 1 && <Divider margin='4px' />}
              </React.Fragment>
            ))}
          </div>
        ) : (
          <div className='flex justify-center items-center min-h-[20rem] w-full'>
            <Empty
              image={<IllustrationConstruction style={ILLUSTRATION_SIZE} />}
              darkModeImage={
                <IllustrationConstructionDark style={ILLUSTRATION_SIZE} />
              }
              title={t('暂无API信息')}
              description={t('请联系管理员在系统设置中配置API信息')}
            />
          </div>
        )}
      </ScrollableContainer>
    </Card>
  );
};

export default ApiInfoPanel;
