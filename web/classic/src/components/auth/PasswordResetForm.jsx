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

import React, { useContext, useEffect, useRef, useState } from 'react';
import {
  API,
  getLogo,
  showError,
  showInfo,
  showSuccess,
  getSystemName,
} from '../../helpers';
import Turnstile from 'react-turnstile';
import { Button, Card, Form, Typography } from '@douyinfe/semi-ui';
import { IconMail } from '@douyinfe/semi-icons';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { StatusContext } from '../../context/Status';

const { Text, Title } = Typography;

const PasswordResetForm = () => {
  const { t } = useTranslation();
  const [statusState] = useContext(StatusContext);
  const [inputs, setInputs] = useState({
    email: '',
  });
  const { email } = inputs;

  const [loading, setLoading] = useState(false);
  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileWidgetKey, setTurnstileWidgetKey] = useState(0);
  const submitting = useRef(false);
  const [disableButton, setDisableButton] = useState(false);
  const [countdown, setCountdown] = useState(30);

  const logo = getLogo();
  const systemName = getSystemName();

  useEffect(() => {
    const status = statusState?.status;
    if (status) {
      setTurnstileEnabled(Boolean(status.turnstile_check));
      setTurnstileSiteKey(status.turnstile_site_key || '');
      return;
    }
    let saved = localStorage.getItem('status');
    if (saved) {
      saved = JSON.parse(saved);
      if (saved.turnstile_check) {
        setTurnstileEnabled(true);
        setTurnstileSiteKey(saved.turnstile_site_key || '');
      }
    }
  }, [statusState?.status]);

  useEffect(() => {
    let countdownInterval = null;
    if (disableButton && countdown > 0) {
      countdownInterval = setInterval(() => {
        setCountdown(countdown - 1);
      }, 1000);
    } else if (countdown === 0) {
      setDisableButton(false);
      setCountdown(30);
    }
    return () => clearInterval(countdownInterval);
  }, [disableButton, countdown]);

  function handleChange(value) {
    setInputs((inputs) => ({ ...inputs, email: value }));
  }

  async function handleSubmit(e) {
    e?.preventDefault();
    if (submitting.current || disableButton) return;
    if (!email) {
      showError(t('请输入邮箱地址'));
      return;
    }
    if (turnstileEnabled && turnstileToken === '') {
      showInfo(t('请稍后几秒重试，Turnstile 正在检查用户环境！'));
      return;
    }
    submitting.current = true;
    const token = turnstileToken;
    setTurnstileToken('');
    setDisableButton(true);
    setLoading(true);
    try {
      const res = await API.get(
        `/api/reset_password?email=${encodeURIComponent(email)}&turnstile=${encodeURIComponent(token)}`,
      );
      const { success, message } = res.data;
      if (success) {
        showSuccess(t('重置邮件发送成功，请检查邮箱！'));
      } else {
        showError(message);
      }
    } catch (error) {
      showError(t('操作失败，请重试'));
    } finally {
      submitting.current = false;
      setTurnstileToken('');
      setTurnstileWidgetKey((value) => value + 1);
      setLoading(false);
    }
  }

  return (
    <div className='na-auth-canvas relative overflow-hidden bg-semi-color-bg-0 flex items-center justify-center min-h-[calc(100vh-64px)] py-12 px-4 sm:px-6 lg:px-8'>
      {/* 背景模糊晕染球 */}
      <div
        className='blur-ball blur-ball-indigo z-0'
        aria-hidden='true'
        style={{
          top: '-80px',
          right: '-80px',
          transform: 'none',
        }}
      />
      <div
        className='blur-ball blur-ball-teal z-0'
        aria-hidden='true'
        style={{
          top: '50%',
          left: '-120px',
        }}
      />
      <div className='relative z-10 w-full max-w-[420px] mt-[40px] sm:mt-[56px]'>
        <div className='flex flex-col items-center'>
          <div className='w-full'>
            <div className='flex items-center justify-center mb-6 gap-2.5'>
              <img
                src={logo}
                alt='Logo'
                className='h-10 w-10 rounded-full object-cover shadow-sm'
              />
              <Title
                heading={3}
                className='!text-semi-color-text-0 !mb-0 tracking-tight'
              >
                {systemName}
              </Title>
            </div>

            <Card className='na-auth-card !rounded-2xl overflow-hidden'>
              <div className='flex justify-center pt-5 pb-2'>
                <Title heading={3} className='!text-semi-color-text-0 !mb-0'>
                  {t('密码重置')}
                </Title>
              </div>
              <div className='px-2 sm:px-4 py-6'>
                <Form className='space-y-3'>
                  <Form.Input
                    field='email'
                    label={t('邮箱')}
                    placeholder={t('请输入您的邮箱地址')}
                    name='email'
                    value={email}
                    onChange={handleChange}
                    prefix={<IconMail />}
                    size='large'
                  />

                  <div className='space-y-2 pt-3'>
                    <Button
                      theme='solid'
                      size='large'
                      className='na-hero-cta w-full !rounded-full font-medium'
                      type='primary'
                      htmlType='submit'
                      onClick={handleSubmit}
                      loading={loading}
                      disabled={disableButton}
                    >
                      {disableButton
                        ? `${t('重试')} (${countdown})`
                        : t('提交')}
                    </Button>
                  </div>
                </Form>

                <div className='mt-6 text-center text-sm'>
                  <Text type='secondary'>
                    {t('想起来了？')}{' '}
                    <Link
                      to='/login'
                      className='text-semi-color-link hover:text-semi-color-link-hover font-medium transition-colors'
                    >
                      {t('登录')}
                    </Link>
                  </Text>
                </div>
              </div>
            </Card>

            {turnstileEnabled && (
              <div className='flex justify-center mt-6'>
                <Turnstile
                  key={turnstileWidgetKey}
                  sitekey={turnstileSiteKey}
                  refreshExpired='auto'
                  onVerify={(token) => {
                    if (!submitting.current) setTurnstileToken(token);
                  }}
                  onExpire={() => setTurnstileToken('')}
                  onError={() => setTurnstileToken('')}
                  onTimeout={() => setTurnstileToken('')}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default PasswordResetForm;
