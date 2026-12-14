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

import { useDeferredValue, useMemo } from 'react';

// 工具函数：将 tags 字符串转为小写去重数组
const normalizeTags = (tags = '') =>
  tags
    .toLowerCase()
    .split(/[,;|]+/)
    .map((t) => t.trim())
    .filter(Boolean);

/**
 * 统一计算模型筛选后的各种集合与动态计数，供多个组件复用
 */
export const usePricingFilterCounts = ({
  models = [],
  filterGroup = 'all',
  filterQuotaType = 'all',
  filterEndpointType = 'all',
  filterVendor = 'all',
  filterTag = 'all',
  searchValue = '',
}) => {
  // 均使用同一份模型列表，避免创建新引用
  const allModels = models;
  const deferredSearchValue = useDeferredValue(searchValue);
  const tagLower = filterTag !== 'all' ? filterTag.toLowerCase() : '';
  const searchTerm = deferredSearchValue
    ? deferredSearchValue.toLowerCase()
    : '';

  /**
   * 通用过滤函数
   * @param {Object} model
   * @param {string} ignore 需要忽略的单个过滤条件 key
   * @returns {boolean}
   */
  const matchesFilters = (model, ignore = '') => {
    // 分组
    if (ignore !== 'group' && filterGroup !== 'all') {
      if (!model.enable_groups || !model.enable_groups.includes(filterGroup))
        return false;
    }

    // 计费类型
    if (ignore !== 'quota' && filterQuotaType !== 'all') {
      if (model.quota_type !== filterQuotaType) return false;
    }

    // 端点类型
    if (ignore !== 'endpoint' && filterEndpointType !== 'all') {
      if (
        !model.supported_endpoint_types ||
        !model.supported_endpoint_types.includes(filterEndpointType)
      )
        return false;
    }

    // 供应商
    if (ignore !== 'vendor' && filterVendor !== 'all') {
      if (filterVendor === 'unknown') {
        if (model.vendor_name) return false;
      } else if (model.vendor_name !== filterVendor) {
        return false;
      }
    }

    // 标签
    if (ignore !== 'tag' && tagLower) {
      if (model._normalizedTagsSet) {
        if (!model._normalizedTagsSet.has(tagLower)) return false;
      } else {
        const tagsArr = normalizeTags(model.tags);
        if (!tagsArr.includes(tagLower)) return false;
      }
    }

    // 搜索
    if (ignore !== 'search' && searchTerm) {
      const name =
        model._searchName !== undefined
          ? model._searchName
          : (model.model_name || '').toLowerCase();
      const desc =
        model._searchDesc !== undefined
          ? model._searchDesc
          : (model.description || '').toLowerCase();
      const tags =
        model._searchTags !== undefined
          ? model._searchTags
          : (model.tags || '').toLowerCase();
      const vendor =
        model._searchVendor !== undefined
          ? model._searchVendor
          : (model.vendor_name || '').toLowerCase();
      if (
        !(
          name.includes(searchTerm) ||
          desc.includes(searchTerm) ||
          tags.includes(searchTerm) ||
          vendor.includes(searchTerm)
        )
      )
        return false;
    }

    return true;
  };

  // 生成不同视图所需的模型集合
  const quotaTypeModels = useMemo(
    () => allModels.filter((m) => matchesFilters(m, 'quota')),
    [
      allModels,
      filterGroup,
      filterEndpointType,
      filterVendor,
      tagLower,
      searchTerm,
    ],
  );

  const endpointTypeModels = useMemo(
    () => allModels.filter((m) => matchesFilters(m, 'endpoint')),
    [
      allModels,
      filterGroup,
      filterQuotaType,
      filterVendor,
      tagLower,
      searchTerm,
    ],
  );

  const vendorModels = useMemo(
    () => allModels.filter((m) => matchesFilters(m, 'vendor')),
    [
      allModels,
      filterGroup,
      filterQuotaType,
      filterEndpointType,
      tagLower,
      searchTerm,
    ],
  );

  const tagModels = useMemo(
    () => allModels.filter((m) => matchesFilters(m, 'tag')),
    [
      allModels,
      filterGroup,
      filterQuotaType,
      filterEndpointType,
      filterVendor,
      searchTerm,
    ],
  );

  const groupCountModels = useMemo(
    () => allModels.filter((m) => matchesFilters(m, 'group')),
    [
      allModels,
      filterQuotaType,
      filterEndpointType,
      filterVendor,
      tagLower,
      searchTerm,
    ],
  );

  return {
    quotaTypeModels,
    endpointTypeModels,
    vendorModels,
    groupCountModels,
    tagModels,
  };
};
