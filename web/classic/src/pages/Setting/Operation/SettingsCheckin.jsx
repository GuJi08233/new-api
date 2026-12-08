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

import React, { useEffect, useState, useRef } from 'react';
import { Button, Col, Form, Row, Spin, Typography } from '@douyinfe/semi-ui';
import {
  compareObjects,
  API,
  showError,
  showSuccess,
  showWarning,
  getCurrencyConfig,
} from '../../../helpers';
import {
  quotaToDisplayAmount,
  displayAmountToQuota,
} from '../../../helpers/quota';
import { useTranslation } from 'react-i18next';

export default function SettingsCheckin(props) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const defaultInputs = {
    'checkin_setting.enabled': false,
    'checkin_setting.min_quota': 100000,
    'checkin_setting.min_quota_amount': 0,
    'checkin_setting.max_quota': 500000,
    'checkin_setting.max_quota_amount': 0,
    'checkin_setting.special_enabled': false,
    'checkin_setting.special_weekday': 1,
    'checkin_setting.special_quota': 0,
    'checkin_setting.special_quota_amount': 0,
    'checkin_setting.expire_enabled': false,
    'checkin_setting.client_check_enabled': false,
  };
  const [inputs, setInputs] = useState(defaultInputs);
  const refForm = useRef();
  const [inputsRow, setInputsRow] = useState(defaultInputs);

  function handleFieldChange(fieldName) {
    return (value) => {
      const updates = { [fieldName]: value };
      // 金额和额度双向转换
      if (fieldName === 'checkin_setting.min_quota_amount') {
        const amount = value === '' || value == null ? '' : value;
        const quota = amount === '' ? 0 : displayAmountToQuota(amount);
        updates['checkin_setting.min_quota'] = quota;
      } else if (fieldName === 'checkin_setting.min_quota') {
        const quota = value === '' || value == null ? '' : value;
        const amount =
          quota === '' ? '' : Number(quotaToDisplayAmount(quota).toFixed(6));
        updates['checkin_setting.min_quota_amount'] = amount;
      } else if (fieldName === 'checkin_setting.max_quota_amount') {
        const amount = value === '' || value == null ? '' : value;
        const quota = amount === '' ? 0 : displayAmountToQuota(amount);
        updates['checkin_setting.max_quota'] = quota;
      } else if (fieldName === 'checkin_setting.max_quota') {
        const quota = value === '' || value == null ? '' : value;
        const amount =
          quota === '' ? '' : Number(quotaToDisplayAmount(quota).toFixed(6));
        updates['checkin_setting.max_quota_amount'] = amount;
      } else if (fieldName === 'checkin_setting.special_quota_amount') {
        const amount = value === '' || value == null ? '' : value;
        const quota = amount === '' ? 0 : displayAmountToQuota(amount);
        updates['checkin_setting.special_quota'] = quota;
      } else if (fieldName === 'checkin_setting.special_quota') {
        const quota = value === '' || value == null ? '' : value;
        const amount =
          quota === '' ? '' : Number(quotaToDisplayAmount(quota).toFixed(6));
        updates['checkin_setting.special_quota_amount'] = amount;
      }
      setInputs((inputs) => ({ ...inputs, ...updates }));
    };
  }

  function onSubmit() {
    const updateArray = compareObjects(inputs, inputsRow).filter(
      (item) => !item.key.endsWith('_quota_amount'),
    );
    if (!updateArray.length) return showWarning(t('你似乎并没有修改什么'));
    const requestQueue = updateArray.map((item) => {
      const value = String(inputs[item.key]);
      return API.put('/api/option/', {
        key: item.key,
        value,
      });
    });
    setLoading(true);
    Promise.all(requestQueue)
      .then((res) => {
        if (requestQueue.length === 1) {
          if (res.includes(undefined)) return;
        } else if (requestQueue.length > 1) {
          if (res.includes(undefined))
            return showError(t('部分保存失败，请重试'));
        }
        showSuccess(t('保存成功'));
        props.refresh();
      })
      .catch(() => {
        showError(t('保存失败，请重试'));
      })
      .finally(() => {
        setLoading(false);
      });
  }

  useEffect(() => {
    const currentInputs = { ...defaultInputs };
    for (let key in props.options) {
      if (Object.prototype.hasOwnProperty.call(defaultInputs, key)) {
        currentInputs[key] = props.options[key];
      }
    }
    currentInputs['checkin_setting.special_weekday'] =
      Number(currentInputs['checkin_setting.special_weekday']) || 1;
    currentInputs['checkin_setting.special_quota'] =
      Number(currentInputs['checkin_setting.special_quota']) || 0;
    // 初始化金额字段
    currentInputs['checkin_setting.min_quota_amount'] = Number(
      quotaToDisplayAmount(
        currentInputs['checkin_setting.min_quota'] || 0,
      ).toFixed(6),
    );
    currentInputs['checkin_setting.max_quota_amount'] = Number(
      quotaToDisplayAmount(
        currentInputs['checkin_setting.max_quota'] || 0,
      ).toFixed(6),
    );
    currentInputs['checkin_setting.special_quota_amount'] = Number(
      quotaToDisplayAmount(
        currentInputs['checkin_setting.special_quota'] || 0,
      ).toFixed(6),
    );
    setInputs(currentInputs);
    setInputsRow(structuredClone(currentInputs));
    refForm.current.setValues(currentInputs);
  }, [props.options]);

  const weekdayOptions = [
    { value: 1, label: t('星期一') },
    { value: 2, label: t('星期二') },
    { value: 3, label: t('星期三') },
    { value: 4, label: t('星期四') },
    { value: 5, label: t('星期五') },
    { value: 6, label: t('星期六') },
    { value: 7, label: t('星期日') },
  ];

  return (
    <>
      <Spin spinning={loading}>
        <Form
          values={inputs}
          getFormApi={(formAPI) => (refForm.current = formAPI)}
          style={{ marginBottom: 15 }}
        >
          <Form.Section text={t('签到设置')}>
            <Typography.Text
              type='tertiary'
              style={{ marginBottom: 16, display: 'block' }}
            >
              {t('签到功能允许用户每日签到获取随机额度奖励')}
            </Typography.Text>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.Switch
                  field={'checkin_setting.enabled'}
                  label={t('启用签到功能')}
                  size='default'
                  checkedText='｜'
                  uncheckedText='〇'
                  onChange={handleFieldChange('checkin_setting.enabled')}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'checkin_setting.min_quota_amount'}
                  label={t('签到最小金额')}
                  placeholder={t('签到奖励的最小金额')}
                  onChange={handleFieldChange(
                    'checkin_setting.min_quota_amount',
                  )}
                  min={0}
                  step={0.000001}
                  precision={6}
                  prefix={getCurrencyConfig().symbol}
                  disabled={!inputs['checkin_setting.enabled']}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'checkin_setting.min_quota'}
                  label={t('签到最小额度')}
                  placeholder={t('签到奖励的最小额度')}
                  onChange={handleFieldChange('checkin_setting.min_quota')}
                  min={0}
                  step={500000}
                  suffix={'Token'}
                  disabled={!inputs['checkin_setting.enabled']}
                />
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'checkin_setting.max_quota_amount'}
                  label={t('签到最大金额')}
                  placeholder={t('签到奖励的最大金额')}
                  onChange={handleFieldChange(
                    'checkin_setting.max_quota_amount',
                  )}
                  min={0}
                  step={0.000001}
                  precision={6}
                  prefix={getCurrencyConfig().symbol}
                  disabled={!inputs['checkin_setting.enabled']}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'checkin_setting.max_quota'}
                  label={t('签到最大额度')}
                  placeholder={t('签到奖励的最大额度')}
                  onChange={handleFieldChange('checkin_setting.max_quota')}
                  min={0}
                  step={500000}
                  suffix={'Token'}
                  disabled={!inputs['checkin_setting.enabled']}
                />
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.Switch
                  field={'checkin_setting.expire_enabled'}
                  label={t('签到额度当日有效')}
                  extraText={t(
                    '开启后，签到赠送的额度优先消费且仅当日有效，次日自动回收未使用部分',
                  )}
                  size='default'
                  checkedText='｜'
                  uncheckedText='〇'
                  disabled={!inputs['checkin_setting.enabled']}
                  onChange={handleFieldChange('checkin_setting.expire_enabled')}
                />
              </Col>
              <Col xs={24} sm={12} md={16} lg={16} xl={16}>
                <Form.Switch
                  field={'checkin_setting.client_check_enabled'}
                  label={t('启用签到风控（静默抑制）')}
                  extraText={t(
                    '对脚本请求、定时签到与同设备多账号聚集自动压低奖励至区间下沿，不在用户侧暴露判定结果，低分记录会汇总到风控告警',
                  )}
                  size='default'
                  checkedText='｜'
                  uncheckedText='〇'
                  disabled={!inputs['checkin_setting.enabled']}
                  onChange={handleFieldChange(
                    'checkin_setting.client_check_enabled',
                  )}
                />
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={6} lg={6} xl={6}>
                <Form.Switch
                  field={'checkin_setting.special_enabled'}
                  label={t('启用特殊星期固定奖励')}
                  size='default'
                  checkedText='｜'
                  uncheckedText='〇'
                  disabled={!inputs['checkin_setting.enabled']}
                  onChange={handleFieldChange(
                    'checkin_setting.special_enabled',
                  )}
                />
              </Col>
              <Col xs={24} sm={12} md={6} lg={6} xl={6}>
                <Form.Select
                  field={'checkin_setting.special_weekday'}
                  label={t('特殊星期')}
                  optionList={weekdayOptions}
                  style={{ width: '100%' }}
                  disabled={
                    !inputs['checkin_setting.enabled'] ||
                    !inputs['checkin_setting.special_enabled']
                  }
                  onChange={handleFieldChange(
                    'checkin_setting.special_weekday',
                  )}
                />
              </Col>
              <Col xs={24} sm={12} md={6} lg={6} xl={6}>
                <Form.InputNumber
                  field={'checkin_setting.special_quota_amount'}
                  label={t('特殊星期固定金额')}
                  placeholder={t('特殊星期固定奖励金额')}
                  onChange={handleFieldChange(
                    'checkin_setting.special_quota_amount',
                  )}
                  min={0}
                  step={0.000001}
                  precision={6}
                  prefix={getCurrencyConfig().symbol}
                  disabled={
                    !inputs['checkin_setting.enabled'] ||
                    !inputs['checkin_setting.special_enabled']
                  }
                />
              </Col>
              <Col xs={24} sm={12} md={6} lg={6} xl={6}>
                <Form.InputNumber
                  field={'checkin_setting.special_quota'}
                  label={t('特殊星期固定额度')}
                  placeholder={t('特殊星期固定奖励额度')}
                  onChange={handleFieldChange('checkin_setting.special_quota')}
                  min={0}
                  step={500000}
                  suffix={'Token'}
                  disabled={
                    !inputs['checkin_setting.enabled'] ||
                    !inputs['checkin_setting.special_enabled']
                  }
                />
              </Col>
            </Row>
            <Row>
              <Button size='default' onClick={onSubmit}>
                {t('保存签到设置')}
              </Button>
            </Row>
          </Form.Section>
        </Form>
      </Spin>
    </>
  );
}
