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

// 过关的评价：用了理论最少步数得三星，不超过一倍半得两星，其余一星。不知道最少步数时不评。
export function starsFor(moves, minimum) {
  if (!(minimum > 0) || !(moves > 0)) return 0;
  if (moves <= minimum) return 3;
  if (moves <= Math.ceil(minimum * 1.5)) return 2;
  return 1;
}
