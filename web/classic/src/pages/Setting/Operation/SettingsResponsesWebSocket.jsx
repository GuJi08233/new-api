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
import { useTranslation } from 'react-i18next';
import {
  compareObjects,
  API,
  showError,
  showSuccess,
  showWarning,
} from '../../../helpers';

const DEFAULT_INPUTS = {
  'responses_ws_setting.enabled': true,
  'responses_ws_setting.max_concurrent_turns_per_conn': 1,
  'responses_ws_setting.max_frame_bytes': 4194304,
  'responses_ws_setting.read_timeout_seconds': 60,
  'responses_ws_setting.idle_timeout_seconds': 300,
  'responses_ws_setting.max_conn_duration_seconds': 3600,
  'responses_ws_setting.ping_interval_seconds': 30,
  'responses_ws_setting.pong_timeout_seconds': 15,
  'responses_ws_setting.max_conns_per_user': 10,
  'responses_ws_setting.upstream_dial_timeout_seconds': 15,
};

const NUMERIC_BOUNDS = {
  'responses_ws_setting.max_concurrent_turns_per_conn': {
    min: 1,
    max: 16,
    labelKey: '单连接最大并发轮次',
  },
  'responses_ws_setting.max_frame_bytes': {
    min: 1024,
    max: 67108864,
    labelKey: '单帧最大字节数',
  },
  'responses_ws_setting.read_timeout_seconds': {
    min: 5,
    max: 3600,
    labelKey: '读超时时间',
  },
  'responses_ws_setting.idle_timeout_seconds': {
    min: 10,
    max: 86400,
    labelKey: '空闲超时时间',
  },
  'responses_ws_setting.max_conn_duration_seconds': {
    min: 60,
    max: 86400,
    labelKey: '连接最大存活时长',
  },
  'responses_ws_setting.ping_interval_seconds': {
    min: 5,
    max: 600,
    labelKey: '心跳 Ping 间隔',
  },
  'responses_ws_setting.pong_timeout_seconds': {
    min: 5,
    max: 300,
    labelKey: '心跳 Pong 超时',
  },
  'responses_ws_setting.max_conns_per_user': {
    min: 1,
    max: 1000,
    labelKey: '每用户最大连接数',
  },
  'responses_ws_setting.upstream_dial_timeout_seconds': {
    min: 2,
    max: 120,
    labelKey: '上游建连超时',
  },
};

export default function SettingsResponsesWebSocket(props) {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [inputs, setInputs] = useState(DEFAULT_INPUTS);
  const [inputsRow, setInputsRow] = useState(DEFAULT_INPUTS);
  const refForm = useRef();

  function handleFieldChange(fieldName) {
    return (value) => {
      setInputs((prev) => ({ ...prev, [fieldName]: value }));
    };
  }

  function onSubmit() {
    const updateArray = compareObjects(inputs, inputsRow);
    if (!updateArray.length) return showWarning(t('你似乎并没有修改什么'));

    for (const item of updateArray) {
      const bound = NUMERIC_BOUNDS[item.key];
      if (bound) {
        const num = Number(inputs[item.key]);
        if (!Number.isInteger(num) || num < bound.min || num > bound.max) {
          return showError(
            t('{{label}} 必须是 {{min}} 到 {{max}} 之间的整数', {
              label: t(bound.labelKey),
              min: bound.min,
              max: bound.max,
            }),
          );
        }
      }
    }

    const requestQueue = updateArray.map((item) =>
      API.put('/api/option/', {
        key: item.key,
        value: String(inputs[item.key]),
      }),
    );

    setLoading(true);
    Promise.all(requestQueue)
      .then((res) => {
        if (requestQueue.length === 1) {
          if (res.includes(undefined)) return;
        } else if (requestQueue.length > 1) {
          if (res.includes(undefined)) {
            return showError(t('部分保存失败，请重试'));
          }
        }
        const failed = res.find((r) => r?.data?.success === false);
        if (failed) {
          return showError(failed.data.message || t('保存失败，请重试'));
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
    const currentInputs = { ...DEFAULT_INPUTS };
    for (const key in DEFAULT_INPUTS) {
      if (
        props.options &&
        Object.prototype.hasOwnProperty.call(props.options, key) &&
        props.options[key] !== undefined &&
        props.options[key] !== ''
      ) {
        if (typeof DEFAULT_INPUTS[key] === 'boolean') {
          currentInputs[key] =
            props.options[key] === true || props.options[key] === 'true';
        } else {
          const parsed = Number(props.options[key]);
          if (Number.isFinite(parsed)) {
            currentInputs[key] = parsed;
          }
        }
      }
    }
    setInputs(currentInputs);
    setInputsRow(structuredClone(currentInputs));
    refForm.current?.setValues(currentInputs);
  }, [props.options]);

  return (
    <>
      <Spin spinning={loading}>
        <Form
          values={inputs}
          getFormApi={(formAPI) => (refForm.current = formAPI)}
          style={{ marginBottom: 15 }}
        >
          <Form.Section text={t('Responses WebSocket 设置')}>
            <Typography.Text
              type='tertiary'
              style={{ marginBottom: 16, display: 'block' }}
            >
              {t(
                '控制 OpenAI / Codex Responses over WebSocket 的入站连接限制与超时参数',
              )}
            </Typography.Text>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.Switch
                  field={'responses_ws_setting.enabled'}
                  label={t('启用 Responses WebSocket')}
                  extraText={t(
                    '允许客户端通过 WebSocket 接入 Responses API，关闭后将拒绝新的 WebSocket 连接',
                  )}
                  size='default'
                  checkedText='｜'
                  uncheckedText='〇'
                  onChange={handleFieldChange('responses_ws_setting.enabled')}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.max_concurrent_turns_per_conn'}
                  label={t('单连接最大并发轮次')}
                  extraText={t(
                    '单条 WebSocket 连接允许同时进行的最大请求轮次（1-16，默认 1）',
                  )}
                  min={1}
                  max={16}
                  step={1}
                  precision={0}
                  onChange={handleFieldChange(
                    'responses_ws_setting.max_concurrent_turns_per_conn',
                  )}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.max_conns_per_user'}
                  label={t('每用户最大连接数')}
                  extraText={t(
                    '单个用户同时允许保持的最大 WebSocket 连接数（1-1000，默认 10）',
                  )}
                  min={1}
                  max={1000}
                  step={1}
                  precision={0}
                  onChange={handleFieldChange(
                    'responses_ws_setting.max_conns_per_user',
                  )}
                />
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.max_frame_bytes'}
                  label={t('单帧最大字节数')}
                  extraText={t(
                    '允许接收的单个 WebSocket 消息帧最大大小（1024-67108864 字节，默认 4194304 即 4 MiB）',
                  )}
                  min={1024}
                  max={67108864}
                  step={1024}
                  precision={0}
                  suffix={t('字节')}
                  onChange={handleFieldChange(
                    'responses_ws_setting.max_frame_bytes',
                  )}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.read_timeout_seconds'}
                  label={t('读超时时间')}
                  extraText={t(
                    '等待客户端或上游读取数据的超时时间（5-3600 秒，默认 60）',
                  )}
                  min={5}
                  max={3600}
                  step={1}
                  precision={0}
                  suffix={t('秒')}
                  onChange={handleFieldChange(
                    'responses_ws_setting.read_timeout_seconds',
                  )}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.idle_timeout_seconds'}
                  label={t('空闲超时时间')}
                  extraText={t(
                    '连接无活动超过该时长后自动断开（10-86400 秒，默认 300）',
                  )}
                  min={10}
                  max={86400}
                  step={1}
                  precision={0}
                  suffix={t('秒')}
                  onChange={handleFieldChange(
                    'responses_ws_setting.idle_timeout_seconds',
                  )}
                />
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.max_conn_duration_seconds'}
                  label={t('连接最大存活时长')}
                  extraText={t(
                    '单条 WebSocket 连接允许保持的最长总时长（60-86400 秒，默认 3600）',
                  )}
                  min={60}
                  max={86400}
                  step={60}
                  precision={0}
                  suffix={t('秒')}
                  onChange={handleFieldChange(
                    'responses_ws_setting.max_conn_duration_seconds',
                  )}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.ping_interval_seconds'}
                  label={t('心跳 Ping 间隔')}
                  extraText={t(
                    '服务端发送 WebSocket Ping 心跳帧的时间间隔（5-600 秒，默认 30）',
                  )}
                  min={5}
                  max={600}
                  step={1}
                  precision={0}
                  suffix={t('秒')}
                  onChange={handleFieldChange(
                    'responses_ws_setting.ping_interval_seconds',
                  )}
                />
              </Col>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.pong_timeout_seconds'}
                  label={t('心跳 Pong 超时')}
                  extraText={t(
                    '等待客户端响应 Pong 心跳帧的超时时间（5-300 秒，默认 15）',
                  )}
                  min={5}
                  max={300}
                  step={1}
                  precision={0}
                  suffix={t('秒')}
                  onChange={handleFieldChange(
                    'responses_ws_setting.pong_timeout_seconds',
                  )}
                />
              </Col>
            </Row>
            <Row gutter={16}>
              <Col xs={24} sm={12} md={8} lg={8} xl={8}>
                <Form.InputNumber
                  field={'responses_ws_setting.upstream_dial_timeout_seconds'}
                  label={t('上游建连超时')}
                  extraText={t(
                    '连接上游 WebSocket 服务端时的握手超时时间（2-120 秒，默认 15）',
                  )}
                  min={2}
                  max={120}
                  step={1}
                  precision={0}
                  suffix={t('秒')}
                  onChange={handleFieldChange(
                    'responses_ws_setting.upstream_dial_timeout_seconds',
                  )}
                />
              </Col>
            </Row>
            <Row>
              <Button size='default' onClick={onSubmit}>
                {t('保存 Responses WebSocket 设置')}
              </Button>
            </Row>
          </Form.Section>
        </Form>
      </Spin>
    </>
  );
}
