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

import { useState, useMemo, useCallback } from 'react';

const EMPTY_ANNOUNCEMENTS = [];

const getAnnouncementKey = (a) =>
  `${a?.publishDate || ''}-${(a?.content || '').slice(0, 30)}`;

function readNoticeReadKeys() {
  try {
    const parsed = JSON.parse(localStorage.getItem('notice_read_keys'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

export const useNotifications = (statusState) => {
  const [noticeVisible, setNoticeVisible] = useState(false);
  const [readVersion, setReadVersion] = useState(0);

  const announcements =
    statusState?.status?.announcements || EMPTY_ANNOUNCEMENTS;

  const unreadKeys = useMemo(() => {
    if (!announcements.length) return EMPTY_ANNOUNCEMENTS;
    const readSet = new Set(readNoticeReadKeys());
    return announcements
      .filter((a) => !readSet.has(getAnnouncementKey(a)))
      .map(getAnnouncementKey);
    // readVersion forces recomputation only when notices are marked read
  }, [announcements, readVersion]);

  const unreadCount = unreadKeys.length;

  const getUnreadKeys = useCallback(() => unreadKeys, [unreadKeys]);

  const handleNoticeOpen = useCallback(() => {
    setNoticeVisible(true);
  }, []);

  const handleNoticeClose = useCallback(() => {
    setNoticeVisible(false);
    if (announcements.length) {
      const readKeys = readNoticeReadKeys();
      const mergedKeys = Array.from(
        new Set([...readKeys, ...announcements.map(getAnnouncementKey)]),
      );
      localStorage.setItem('notice_read_keys', JSON.stringify(mergedKeys));
      setReadVersion((v) => v + 1);
    }
  }, [announcements]);

  return {
    noticeVisible,
    unreadCount,
    unreadKeys,
    announcements,
    handleNoticeOpen,
    handleNoticeClose,
    getUnreadKeys,
  };
};
