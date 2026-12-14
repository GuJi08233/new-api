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

import React, { useContext, useEffect, useState } from 'react';
import {
  Button,
  Typography,
  Input,
  ScrollList,
  ScrollItem,
} from '@douyinfe/semi-ui';
import {
  API,
  showError,
  copy,
  showSuccess,
  sanitizeRichHTML,
} from '../../helpers';
import { useIsMobile } from '../../hooks/common/useIsMobile';
import { API_ENDPOINTS } from '../../constants/common.constant';
import { StatusContext } from '../../context/Status';
import { useActualTheme } from '../../context/Theme';
import { marked } from 'marked';
import { useTranslation } from 'react-i18next';
import {
  IconGithubLogo,
  IconPlay,
  IconFile,
  IconCopy,
} from '@douyinfe/semi-icons';
import { Link } from 'react-router-dom';
import NoticeModal from '../../components/layout/NoticeModal';
import Moonshot from '@lobehub/icons/es/Moonshot';
import OpenAI from '@lobehub/icons/es/OpenAI';
import XAI from '@lobehub/icons/es/XAI';
import Zhipu from '@lobehub/icons/es/Zhipu';
import Volcengine from '@lobehub/icons/es/Volcengine';
import Cohere from '@lobehub/icons/es/Cohere';
import Claude from '@lobehub/icons/es/Claude';
import Gemini from '@lobehub/icons/es/Gemini';
import Suno from '@lobehub/icons/es/Suno';
import Minimax from '@lobehub/icons/es/Minimax';
import Wenxin from '@lobehub/icons/es/Wenxin';
import Spark from '@lobehub/icons/es/Spark';
import Qingyan from '@lobehub/icons/es/Qingyan';
import DeepSeek from '@lobehub/icons/es/DeepSeek';
import Qwen from '@lobehub/icons/es/Qwen';
import Midjourney from '@lobehub/icons/es/Midjourney';
import Grok from '@lobehub/icons/es/Grok';
import AzureAI from '@lobehub/icons/es/AzureAI';
import Hunyuan from '@lobehub/icons/es/Hunyuan';
import Xinference from '@lobehub/icons/es/Xinference';

const { Text } = Typography;

const ENDPOINT_ITEMS = API_ENDPOINTS.map((e) => ({ value: e }));

const VENDOR_ITEMS = [
  { key: 'moonshot', label: 'Moonshot', icon: <Moonshot size={28} /> },
  { key: 'openai', label: 'OpenAI', icon: <OpenAI size={28} /> },
  { key: 'xai', label: 'xAI', icon: <XAI size={28} /> },
  { key: 'zhipu', label: 'Zhipu', icon: <Zhipu.Color size={28} /> },
  {
    key: 'volcengine',
    label: 'Volcengine',
    icon: <Volcengine.Color size={28} />,
  },
  { key: 'cohere', label: 'Cohere', icon: <Cohere.Color size={28} /> },
  { key: 'claude', label: 'Claude', icon: <Claude.Color size={28} /> },
  { key: 'gemini', label: 'Gemini', icon: <Gemini.Color size={28} /> },
  { key: 'suno', label: 'Suno', icon: <Suno size={28} /> },
  { key: 'minimax', label: 'MiniMax', icon: <Minimax.Color size={28} /> },
  { key: 'wenxin', label: 'Wenxin', icon: <Wenxin.Color size={28} /> },
  { key: 'spark', label: 'Spark', icon: <Spark.Color size={28} /> },
  { key: 'qingyan', label: 'Qingyan', icon: <Qingyan.Color size={28} /> },
  { key: 'deepseek', label: 'DeepSeek', icon: <DeepSeek.Color size={28} /> },
  { key: 'qwen', label: 'Qwen', icon: <Qwen.Color size={28} /> },
  { key: 'midjourney', label: 'Midjourney', icon: <Midjourney size={28} /> },
  { key: 'grok', label: 'Grok', icon: <Grok size={28} /> },
  { key: 'azureai', label: 'Azure AI', icon: <AzureAI.Color size={28} /> },
  { key: 'hunyuan', label: 'Hunyuan', icon: <Hunyuan.Color size={28} /> },
  {
    key: 'xinference',
    label: 'Xinference',
    icon: <Xinference.Color size={28} />,
  },
];

const Home = () => {
  const { t, i18n } = useTranslation();
  const [statusState] = useContext(StatusContext);
  const actualTheme = useActualTheme();
  const [homePageContentLoaded, setHomePageContentLoaded] = useState(false);
  const [homePageContent, setHomePageContent] = useState('');
  const [noticeVisible, setNoticeVisible] = useState(false);
  const isMobile = useIsMobile();
  const isDemoSiteMode = statusState?.status?.demo_site_enabled || false;
  const docsLink = statusState?.status?.docs_link || '';
  const serverAddress =
    statusState?.status?.server_address || `${window.location.origin}`;
  const [endpointIndex, setEndpointIndex] = useState(0);
  const isChinese = i18n.language.startsWith('zh');

  const displayHomePageContent = async () => {
    setHomePageContent(localStorage.getItem('home_page_content') || '');
    try {
      const res = await API.get('/api/home_page_content');
      const { success, message, data } = res.data;
      if (success) {
        let content = data;
        if (!data.startsWith('https://')) {
          content = marked.parse(data);
        }
        setHomePageContent(content);
        localStorage.setItem('home_page_content', content);

        // 如果内容是 URL，则发送主题模式
        if (data.startsWith('https://')) {
          const iframe = document.querySelector('iframe');
          if (iframe) {
            iframe.onload = () => {
              iframe.contentWindow.postMessage({ themeMode: actualTheme }, '*');
              iframe.contentWindow.postMessage({ lang: i18n.language }, '*');
            };
          }
        }
      } else {
        showError(message);
        setHomePageContent('加载首页内容失败...');
      }
    } catch (error) {
      console.error('获取首页内容失败:', error);
    } finally {
      setHomePageContentLoaded(true);
    }
  };

  const handleCopyBaseURL = async () => {
    const ok = await copy(serverAddress);
    if (ok) {
      showSuccess(t('已复制到剪切板'));
    }
  };

  useEffect(() => {
    const checkNoticeAndShow = async () => {
      const lastCloseDate = localStorage.getItem('notice_close_date');
      const today = new Date().toDateString();
      if (lastCloseDate !== today) {
        try {
          const res = await API.get('/api/notice');
          const { success, data } = res.data;
          if (success && data && data.trim() !== '') {
            setNoticeVisible(true);
          }
        } catch (error) {
          console.error('获取公告失败:', error);
        }
      }
    };

    checkNoticeAndShow();
  }, []);

  useEffect(() => {
    displayHomePageContent();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setEndpointIndex((prev) => (prev + 1) % ENDPOINT_ITEMS.length);
    }, 3000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className='w-full overflow-x-hidden'>
      <NoticeModal
        visible={noticeVisible}
        onClose={() => setNoticeVisible(false)}
        isMobile={isMobile}
      />
      {homePageContentLoaded && homePageContent === '' ? (
        <div className='w-full overflow-x-hidden'>
          {/* Banner 部分 */}
          <div className='na-hero-section w-full border-b border-semi-color-border min-h-[540px] md:min-h-[620px] lg:min-h-[700px] relative overflow-hidden'>
            {/* 建筑微网格与主题自适应环境光晕 */}
            <div className='na-hero-grid' aria-hidden='true' />
            <div
              className='blur-ball blur-ball-indigo z-0'
              aria-hidden='true'
            />
            <div className='blur-ball blur-ball-teal z-0' aria-hidden='true' />
            <div className='relative z-10 flex items-center justify-center h-full px-4 py-20 md:py-28 lg:py-32 mt-10'>
              {/* 居中内容区 */}
              <div className='flex flex-col items-center justify-center text-center max-w-4xl mx-auto w-full'>
                <div className='flex flex-col items-center justify-center mb-7 md:mb-9 w-full'>
                  <h1
                    className={`text-4xl md:text-5xl lg:text-6xl xl:text-7xl font-bold text-semi-color-text-0 leading-[1.15] ${isChinese ? 'tracking-wide md:tracking-wider' : 'tracking-tight'}`}
                  >
                    <>
                      {t('统一的')}
                      <br />
                      <span className='shine-text'>{t('大模型接口网关')}</span>
                    </>
                  </h1>
                  <p className='text-base md:text-lg lg:text-xl text-semi-color-text-1 mt-4 md:mt-6 max-w-2xl leading-relaxed'>
                    {t('更好的价格，更好的稳定性，只需要将模型基址替换为：')}
                  </p>
                  {/* BASE URL 与端点选择 */}
                  <div className='na-hero-url-bar flex flex-col md:flex-row items-center justify-center gap-2 w-full mt-5 md:mt-7 max-w-lg'>
                    <Input
                      readonly
                      value={serverAddress}
                      className='flex-1 !rounded-full !border-0 !bg-transparent'
                      style={{ boxShadow: 'none' }}
                      size={isMobile ? 'default' : 'large'}
                      suffix={
                        <div className='flex items-center gap-2'>
                          <ScrollList
                            bodyHeight={32}
                            style={{ border: 'unset', boxShadow: 'unset' }}
                          >
                            <ScrollItem
                              mode='wheel'
                              cycled={true}
                              list={ENDPOINT_ITEMS}
                              selectedIndex={endpointIndex}
                              onSelect={({ index }) => setEndpointIndex(index)}
                            />
                          </ScrollList>
                          <Button
                            theme='solid'
                            type='primary'
                            onClick={handleCopyBaseURL}
                            icon={<IconCopy />}
                            className='!rounded-full'
                          />
                        </div>
                      }
                    />
                  </div>
                </div>

                {/* 操作按钮 */}
                <div className='flex flex-wrap flex-row gap-3 sm:gap-4 justify-center items-center'>
                  <Link to='/console'>
                    <Button
                      theme='solid'
                      type='primary'
                      size={isMobile ? 'default' : 'large'}
                      className='na-hero-cta !rounded-full px-8 py-2 font-medium'
                      icon={<IconPlay />}
                    >
                      {t('获取密钥')}
                    </Button>
                  </Link>
                  {isDemoSiteMode && statusState?.status?.version ? (
                    <Button
                      theme='outline'
                      type='tertiary'
                      size={isMobile ? 'default' : 'large'}
                      className='flex items-center !rounded-full px-6 py-2 bg-semi-color-bg-1 border border-semi-color-border'
                      icon={<IconGithubLogo />}
                      onClick={() =>
                        window.open(
                          'https://github.com/QuantumNous/new-api',
                          '_blank',
                        )
                      }
                    >
                      {statusState.status.version}
                    </Button>
                  ) : (
                    docsLink && (
                      <Button
                        theme='outline'
                        type='tertiary'
                        size={isMobile ? 'default' : 'large'}
                        className='flex items-center !rounded-full px-6 py-2 bg-semi-color-bg-1 border border-semi-color-border'
                        icon={<IconFile />}
                        onClick={() => window.open(docsLink, '_blank')}
                      >
                        {t('文档')}
                      </Button>
                    )
                  )}
                </div>

                {/* 框架兼容性图标 */}
                <div className='mt-14 md:mt-18 lg:mt-20 w-full'>
                  <div className='flex items-center mb-6 md:mb-8 justify-center'>
                    <Text
                      type='tertiary'
                      className='text-sm md:text-base font-medium tracking-wide'
                    >
                      {t('支持众多的大模型供应商')}
                    </Text>
                  </div>
                  <div className='flex flex-wrap items-center justify-center gap-2.5 sm:gap-3.5 md:gap-4 max-w-4xl mx-auto px-2'>
                    {VENDOR_ITEMS.map((vendor) => (
                      <div
                        key={vendor.key}
                        title={vendor.label}
                        className='na-vendor-chip w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center text-semi-color-text-0'
                      >
                        {vendor.icon}
                      </div>
                    ))}
                    <div className='na-vendor-chip w-12 h-12 sm:w-14 sm:h-14 flex items-center justify-center'>
                      <Typography.Text
                        className='na-tabular-nums !text-sm sm:!text-base font-bold'
                        style={{ color: 'var(--na-accent-text)' }}
                      >
                        30+
                      </Typography.Text>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className='overflow-x-hidden w-full'>
          {homePageContent.startsWith('https://') ? (
            <iframe
              src={homePageContent}
              className='w-full h-screen border-none'
            />
          ) : (
            <div
              className='mt-[60px]'
              dangerouslySetInnerHTML={{
                __html: sanitizeRichHTML(homePageContent),
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default Home;
