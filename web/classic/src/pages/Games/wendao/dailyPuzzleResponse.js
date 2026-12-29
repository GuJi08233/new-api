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

// 只接受响应自身的数据属性。访问器、继承值或失效代理都不能证明登录失效或结算成功。
export function puzzleResponseField(source, key) {
  if (!source || typeof source !== 'object') return undefined;
  try {
    const field = Object.getOwnPropertyDescriptor(source, key);
    if (field && Object.hasOwn(field, 'value')) return field.value;
  } catch {
    return undefined;
  }
}

export function isPuzzleUnauthorized(error) {
  const response = puzzleResponseField(error, 'response');
  return puzzleResponseField(response, 'status') === 401;
}
