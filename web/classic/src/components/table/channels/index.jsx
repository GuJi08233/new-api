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

import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Banner } from '@douyinfe/semi-ui';
import { IconAlertTriangle } from '@douyinfe/semi-icons';
import CardPro from '../../common/ui/CardPro';
import ChannelsTable from './ChannelsTable';
import ChannelsActions from './ChannelsActions';
import ChannelsFilters from './ChannelsFilters';
import ChannelsTabs from './ChannelsTabs';
import { useChannelsData } from '../../../hooks/channels/useChannelsData';
import { useIsMobile } from '../../../hooks/common/useIsMobile';
import BatchTagModal from './modals/BatchTagModal';
import ColumnSelectorModal from './modals/ColumnSelectorModal';
import { createCardProPagination } from '../../../helpers/utils';

const EditChannelModal = lazy(() => import('./modals/EditChannelModal'));
const EditTagModal = lazy(() => import('./modals/EditTagModal'));
const ModelTestModal = lazy(() => import('./modals/ModelTestModal'));
const MultiKeyManageModal = lazy(() => import('./modals/MultiKeyManageModal'));
const ChannelUpstreamUpdateModal = lazy(
  () => import('./modals/ChannelUpstreamUpdateModal'),
);
const ChannelRequestCaptureModal = lazy(
  () => import('./modals/ChannelRequestCaptureModal'),
);

const ChannelsPage = () => {
  const channelsData = useChannelsData();
  const isMobile = useIsMobile();
  const [showVirtualCaptureModal, setShowVirtualCaptureModal] = useState(false);
  const [mountedModals, setMountedModals] = useState({});

  useEffect(() => {
    setMountedModals((prev) => {
      const flags = {
        edit: channelsData.showEdit,
        editTag: channelsData.showEditTag,
        modelTest: channelsData.showModelTestModal,
        multiKey: channelsData.showMultiKeyManageModal,
        upstreamUpdate: channelsData.showUpstreamUpdateModal,
        virtualCapture: showVirtualCaptureModal,
      };
      let next = prev;
      for (const [key, open] of Object.entries(flags)) {
        if (open && !next[key]) {
          if (next === prev) {
            next = { ...prev };
          }
          next[key] = true;
        }
      }
      return next;
    });
  }, [
    channelsData.showEdit,
    channelsData.showEditTag,
    channelsData.showModelTestModal,
    channelsData.showMultiKeyManageModal,
    channelsData.showUpstreamUpdateModal,
    showVirtualCaptureModal,
  ]);

  return (
    <>
      {/* Modals */}
      <ColumnSelectorModal {...channelsData} />
      {(channelsData.showEditTag || mountedModals.editTag) && (
        <Suspense fallback={null}>
          <EditTagModal
            visible={channelsData.showEditTag}
            tag={channelsData.editingTag}
            handleClose={() => channelsData.setShowEditTag(false)}
            refresh={channelsData.refresh}
          />
        </Suspense>
      )}
      {(channelsData.showEdit || mountedModals.edit) && (
        <Suspense fallback={null}>
          <EditChannelModal
            refresh={channelsData.refresh}
            visible={channelsData.showEdit}
            handleClose={channelsData.closeEdit}
            editingChannel={channelsData.editingChannel}
          />
        </Suspense>
      )}
      <BatchTagModal {...channelsData} />
      {(channelsData.showModelTestModal || mountedModals.modelTest) && (
        <Suspense fallback={null}>
          <ModelTestModal {...channelsData} />
        </Suspense>
      )}
      {(channelsData.showMultiKeyManageModal || mountedModals.multiKey) && (
        <Suspense fallback={null}>
          <MultiKeyManageModal
            visible={channelsData.showMultiKeyManageModal}
            onCancel={() => channelsData.setShowMultiKeyManageModal(false)}
            channel={channelsData.currentMultiKeyChannel}
            onRefresh={channelsData.refresh}
          />
        </Suspense>
      )}
      {(channelsData.showUpstreamUpdateModal ||
        mountedModals.upstreamUpdate) && (
        <Suspense fallback={null}>
          <ChannelUpstreamUpdateModal
            visible={channelsData.showUpstreamUpdateModal}
            addModels={channelsData.upstreamUpdateAddModels}
            removeModels={channelsData.upstreamUpdateRemoveModels}
            preferredTab={channelsData.upstreamUpdatePreferredTab}
            confirmLoading={channelsData.upstreamApplyLoading}
            onConfirm={channelsData.applyUpstreamUpdates}
            onCancel={channelsData.closeUpstreamUpdateModal}
          />
        </Suspense>
      )}
      {(showVirtualCaptureModal || mountedModals.virtualCapture) && (
        <Suspense fallback={null}>
          <ChannelRequestCaptureModal
            visible={showVirtualCaptureModal}
            onCancel={() => setShowVirtualCaptureModal(false)}
            initialMode='virtual'
          />
        </Suspense>
      )}

      {/* Main Content */}
      {channelsData.globalPassThroughEnabled ? (
        <Banner
          type='warning'
          closeIcon={null}
          icon={
            <IconAlertTriangle
              size='large'
              style={{ color: 'var(--semi-color-warning)' }}
            />
          }
          description={channelsData.t(
            '已开启全局请求透传：参数覆写、模型重定向、渠道适配等 NewAPI 内置功能将失效，非最佳实践；如因此产生问题，请勿提交 issue 反馈。',
          )}
          style={{ marginBottom: 12 }}
        />
      ) : null}
      <CardPro
        type='type3'
        tabsArea={<ChannelsTabs {...channelsData} />}
        actionsArea={
          <ChannelsActions
            {...channelsData}
            onOpenVirtualCapture={() => setShowVirtualCaptureModal(true)}
          />
        }
        searchArea={<ChannelsFilters {...channelsData} />}
        paginationArea={createCardProPagination({
          currentPage: channelsData.activePage,
          pageSize: channelsData.pageSize,
          total: channelsData.channelCount,
          onPageChange: channelsData.handlePageChange,
          onPageSizeChange: channelsData.handlePageSizeChange,
          isMobile: isMobile,
          t: channelsData.t,
        })}
        t={channelsData.t}
      >
        <ChannelsTable {...channelsData} />
      </CardPro>
    </>
  );
};

export default ChannelsPage;
