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

import { useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { UserContext } from '../../context/User';
import { API, showError } from '../../helpers';
import { requestLanguage } from '../../i18n/i18n';

export const useLanguagePreference = () => {
  const [{ user }, dispatch] = useContext(UserContext);
  const { t } = useTranslation();

  return useCallback(
    async (language) => {
      let saveError;
      const save = async (target) => {
        saveError = t('保存失败，请重试');
        const { data } = await API.put('/api/user/self', { language: target });
        if (!data.success) {
          saveError = data.message || saveError;
          throw new Error(saveError);
        }
      };

      try {
        const applied = await requestLanguage(language, {
          save: user?.id ? save : undefined,
        });
        if (!applied || !user?.id) return applied;

        let settings = {};
        try {
          settings = JSON.parse(user.setting || '{}') || {};
        } catch {
          // Preserve the language even if the previous settings are malformed.
        }
        const nextUser = {
          ...user,
          setting: JSON.stringify({ ...settings, language }),
        };
        dispatch({ type: 'login', payload: nextUser });
        localStorage.setItem('user', JSON.stringify(nextUser));
        return true;
      } catch {
        showError(saveError || t('加载失败'));
        return false;
      }
    },
    [user, dispatch, t],
  );
};
