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

export const CLIENT_HEADER_DISGUISE_PRESETS = [
  {
    key: 'claude_code_cli',
    name: 'Claude Code CLI',
    description: '伪装为官方 Claude Code CLI 客户端请求头（含动态会话 ID）',
    headers: {
      'User-Agent': 'claude-cli/2.1.327 (external, cli)',
      'X-App': 'cli',
      'Anthropic-Version': '2023-06-01',
      'Anthropic-Beta':
        'claude-code-20250219,interleaved-thinking-2025-05-14,fine-grained-tool-streaming-2025-05-14',
      'Anthropic-Dangerous-Direct-Browser-Access': 'true',
      'X-Stainless-Lang': 'js',
      'X-Stainless-Package-Version': '0.70.0',
      'X-Stainless-Os': 'MacOS',
      'X-Stainless-Arch': 'arm64',
      'X-Stainless-Runtime': 'node',
      'X-Stainless-Runtime-Version': 'v22.14.0',
      'X-Stainless-Retry-Count': '0',
      'X-Claude-Code-Session-Id': '{session_id}',
    },
  },
  {
    key: 'codex_cli',
    name: 'Codex CLI',
    description: '伪装为 OpenAI Codex CLI（codex_cli_rs）请求头',
    headers: {
      originator: 'codex_cli_rs',
      'User-Agent':
        'codex_cli_rs/0.167.0 (Mac OS 26.6.0; arm64) Apple_Terminal/455',
      version: '0.167.0',
      'OpenAI-Beta': 'responses=experimental',
      session_id: '{session_id}',
      'X-Client-Request-Id': '{uuid}',
    },
  },
  {
    key: 'codex_desktop',
    name: 'Codex Desktop',
    description: '伪装为 OpenAI Codex Desktop 客户端请求头',
    headers: {
      originator: 'Codex Desktop',
      'User-Agent':
        'Codex Desktop/0.167.0 (Mac OS 26.6.0; arm64) 26.1026.10807',
      version: '0.167.0',
      'OpenAI-Beta': 'responses=experimental',
      session_id: '{session_id}',
      'X-Client-Request-Id': '{uuid}',
    },
  },
  {
    key: 'gemini_cli',
    name: 'Gemini CLI',
    description: '伪装为 Google Gemini CLI 请求头',
    headers: {
      'User-Agent': 'GeminiCLI/0.67.0/gemini-2.5-pro (darwin; arm64; terminal)',
    },
  },
  {
    key: 'opencode',
    name: 'OpenCode',
    description: '伪装为 OpenCode CLI 请求头',
    headers: {
      'User-Agent': 'opencode/latest/2.2.7/cli',
      'X-OpenCode-Session': '{session_id}',
    },
  },
  {
    key: 'cline',
    name: 'Cline',
    description: '伪装为 Cline Desktop 请求头',
    headers: {
      'HTTP-Referer': 'https://cline.bot',
      'X-Title': 'Cline',
      'X-IS-MULTIROOT': 'false',
      'X-CLIENT-TYPE': 'cline-desktop',
      'X-CLIENT-VERSION': '0.0.51',
      'User-Agent': 'Cline/0.0.51',
      'X-PLATFORM': 'Cline Desktop',
      'X-PLATFORM-VERSION': '0.0.51',
      'X-CORE-VERSION': '0.2.2',
    },
  },
  {
    key: 'roo_code',
    name: 'Roo Code',
    description: '伪装为 Roo Code 请求头',
    headers: {
      'HTTP-Referer': 'https://github.com/RooVetGit/Roo-Cline',
      'X-Title': 'Roo Code',
      'User-Agent': 'RooCode/3.53.0',
    },
  },
  {
    key: 'kilo_code',
    name: 'Kilo Code',
    description: '伪装为 Kilo Code CLI 请求头',
    headers: {
      'HTTP-Referer': 'https://kilocode.ai',
      'X-Title': 'Kilo Code',
      'User-Agent': 'Kilo-Code/7.8.27',
      'X-KILOCODE-EDITORNAME': 'Kilo CLI 7.8.27',
    },
  },
  {
    key: 'cherry_studio',
    name: 'Cherry Studio',
    description: '伪装为 Cherry Studio 请求头',
    headers: {
      'HTTP-Referer': 'https://cherry-ai.com',
      'X-Title': 'Cherry Studio',
    },
  },
];

export const CLIENT_PARAM_DISGUISE_TEMPLATES = {
  claude_code_disguise: {
    group: 'disguise',
    label: 'Claude Code CLI 伪装（头 + 默认系统身份）',
    kind: 'operations',
    payload: {
      operations: [
        {
          description: 'Set Claude Code CLI User-Agent.',
          mode: 'set_header',
          path: 'User-Agent',
          value: 'claude-cli/2.1.327 (external, cli)',
        },
        {
          description: 'Set Claude Code CLI x-app header.',
          mode: 'set_header',
          path: 'X-App',
          value: 'cli',
        },
        {
          description: 'Set Anthropic-Version header.',
          mode: 'set_header',
          path: 'Anthropic-Version',
          value: '2023-06-01',
          keep_origin: true,
        },
        {
          description:
            'Append Claude Code anthropic-beta flags without dropping client flags.',
          mode: 'set_header',
          path: 'Anthropic-Beta',
          value: {
            $append: [
              'claude-code-20250219',
              'interleaved-thinking-2025-05-14',
              'fine-grained-tool-streaming-2025-05-14',
            ],
          },
        },
        {
          description:
            'Set Anthropic browser access header used by Claude Code.',
          mode: 'set_header',
          path: 'Anthropic-Dangerous-Direct-Browser-Access',
          value: 'true',
        },
        {
          description: 'Set Stainless JS SDK fingerprint headers.',
          mode: 'set_header',
          path: 'X-Stainless-Lang',
          value: 'js',
        },
        {
          mode: 'set_header',
          path: 'X-Stainless-Package-Version',
          value: '0.70.0',
        },
        {
          mode: 'set_header',
          path: 'X-Stainless-Os',
          value: 'MacOS',
        },
        {
          mode: 'set_header',
          path: 'X-Stainless-Arch',
          value: 'arm64',
        },
        {
          mode: 'set_header',
          path: 'X-Stainless-Runtime',
          value: 'node',
        },
        {
          mode: 'set_header',
          path: 'X-Stainless-Runtime-Version',
          value: 'v22.14.0',
        },
        {
          mode: 'set_header',
          path: 'X-Stainless-Retry-Count',
          value: '0',
        },
        {
          description: 'Attach conversation-stable session ID header.',
          mode: 'set_header',
          path: 'X-Claude-Code-Session-Id',
          value: '{session_id}',
        },
        {
          description:
            'Fill Claude Code default system identity when system is absent.',
          mode: 'set',
          path: 'system',
          value: [
            {
              type: 'text',
              text: "You are Claude Code, Anthropic's official CLI for Claude.",
            },
          ],
          keep_origin: true,
        },
      ],
    },
  },
  codex_cli_disguise: {
    group: 'disguise',
    label: 'Codex CLI 伪装（头 + 默认请求体字段）',
    kind: 'operations',
    payload: {
      operations: [
        {
          description: 'Set Codex CLI originator header.',
          mode: 'set_header',
          path: 'originator',
          value: 'codex_cli_rs',
        },
        {
          description: 'Set Codex CLI User-Agent.',
          mode: 'set_header',
          path: 'User-Agent',
          value:
            'codex_cli_rs/0.167.0 (Mac OS 26.6.0; arm64) Apple_Terminal/455',
        },
        {
          mode: 'set_header',
          path: 'version',
          value: '0.167.0',
        },
        {
          mode: 'set_header',
          path: 'OpenAI-Beta',
          value: 'responses=experimental',
        },
        {
          description: 'Attach conversation-stable session_id header.',
          mode: 'set_header',
          path: 'session_id',
          value: '{session_id}',
        },
        {
          description: 'Attach per-request UUID header.',
          mode: 'set_header',
          path: 'X-Client-Request-Id',
          value: '{uuid}',
        },
        {
          description: 'Set Responses store=false when absent.',
          mode: 'set',
          path: 'store',
          value: false,
          keep_origin: true,
        },
      ],
    },
  },
  codex_desktop_disguise: {
    group: 'disguise',
    label: 'Codex Desktop 伪装（头 + 默认请求体字段）',
    kind: 'operations',
    payload: {
      operations: [
        {
          description: 'Set Codex Desktop originator header.',
          mode: 'set_header',
          path: 'originator',
          value: 'Codex Desktop',
        },
        {
          description: 'Set Codex Desktop User-Agent.',
          mode: 'set_header',
          path: 'User-Agent',
          value: 'Codex Desktop/0.167.0 (Mac OS 26.6.0; arm64) 26.1026.10807',
        },
        {
          mode: 'set_header',
          path: 'version',
          value: '0.167.0',
        },
        {
          mode: 'set_header',
          path: 'OpenAI-Beta',
          value: 'responses=experimental',
        },
        {
          mode: 'set_header',
          path: 'session_id',
          value: '{session_id}',
        },
        {
          mode: 'set_header',
          path: 'X-Client-Request-Id',
          value: '{uuid}',
        },
        {
          description: 'Set Responses store=false when absent.',
          mode: 'set',
          path: 'store',
          value: false,
          keep_origin: true,
        },
      ],
    },
  },
};

/**
 * Merge header overrides into an existing header_override JSON string.
 * mode:
 *  - 'replace': replace entire object with patchHeaders
 *  - 'merge_keep': preserve existing non-empty values (case-insensitive), only fill missing/empty keys
 *  - 'merge_overwrite': merge into existing object, overwriting matching keys (case-insensitive)
 */
export function buildMergedHeaderOverrideJson(
  currentRaw,
  patchHeaders,
  mode = 'merge_keep',
) {
  if (mode === 'replace') {
    return JSON.stringify(patchHeaders || {}, null, 2);
  }
  const trimmed = typeof currentRaw === 'string' ? currentRaw.trim() : '';
  let base = {};
  if (trimmed) {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('HEADER_OVERRIDE_NOT_OBJECT');
    }
    base = { ...parsed };
  }

  for (const [key, value] of Object.entries(patchHeaders || {})) {
    const existingKey = Object.keys(base).find(
      (k) => k.toLowerCase() === key.toLowerCase(),
    );
    if (existingKey !== undefined) {
      if (mode === 'merge_keep') {
        const existingVal = base[existingKey];
        const hasValue =
          existingVal !== null &&
          existingVal !== undefined &&
          String(existingVal).trim() !== '';
        if (hasValue) {
          continue;
        }
      }
      delete base[existingKey];
    }
    base[key] = value;
  }

  return JSON.stringify(base, null, 2);
}

/**
 * Append or replace operations in a param_override JSON string.
 */
export function buildMergedParamOverrideJson(
  currentRaw,
  newOperations,
  mode = 'append',
) {
  const ops = Array.isArray(newOperations) ? newOperations : [];
  if (mode === 'replace') {
    return JSON.stringify({ operations: ops }, null, 2);
  }
  const trimmed = typeof currentRaw === 'string' ? currentRaw.trim() : '';
  if (!trimmed) {
    return JSON.stringify({ operations: ops }, null, 2);
  }
  const parsed = JSON.parse(trimmed);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('PARAM_OVERRIDE_NOT_OBJECT');
  }
  if (Array.isArray(parsed.operations)) {
    return JSON.stringify(
      {
        ...parsed,
        operations: [...parsed.operations, ...ops],
      },
      null,
      2,
    );
  }
  // Existing config uses legacy flat key-value format; keep legacy keys alongside operations.
  return JSON.stringify(
    {
      ...parsed,
      operations: ops,
    },
    null,
    2,
  );
}
