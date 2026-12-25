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

import { readFileSync } from 'node:fs';
import postcss from 'postcss';

const layers = [
  'tailwind-base',
  'semi',
  'tailwind-components',
  'tailwind-utils',
];

// Once a layer has been registered, a later statement cannot reorder it.
export function registersLayerOrder(root, media = '') {
  let registered = false;
  root.walkAtRules(/^(import|layer)$/i, (rule) => {
    if (rule.name.toLowerCase() === 'import') {
      throw rule.error('@import precedes the layer order');
    }
    const names = postcss.list.comma(rule.params);
    if (!names.some((name) => layers.includes(name.split('.')[0]))) return;
    if (
      (media && media !== 'all') ||
      rule.parent !== root ||
      rule.nodes !== undefined ||
      names.join(',') !== layers.join(',')
    ) {
      throw rule.error(
        `Expected unconditional @layer ${layers.join(', ')}; found @layer ${rule.params}`,
      );
    }
    registered = true;
    return false;
  });
  return registered;
}

export async function checkHead(html, file = 'index.html') {
  const sheets = [];
  let style;
  await new HTMLRewriter()
    .on('head > style', {
      element(element) {
        const type = element.getAttribute('type')?.trim().toLowerCase();
        style = null;
        if (type && type !== 'text/css') return;
        style = {
          css: '',
          media: element.getAttribute('media')?.trim().toLowerCase(),
        };
        sheets.push(style);
      },
      text(chunk) {
        if (style) style.css += chunk.text;
      },
    })
    .on('head > link', {
      element(element) {
        const rel = element.getAttribute('rel')?.toLowerCase().split(/\s+/);
        if (rel?.includes('stylesheet'))
          sheets.push({ href: element.getAttribute('href') });
      },
    })
    .transform(new Response(html))
    .arrayBuffer();

  const links = [];
  let registered = false;
  for (const sheet of sheets) {
    if ('href' in sheet) {
      if (!registered)
        throw new Error(
          `${file}: stylesheet ${sheet.href} precedes the layer order`,
        );
      links.push(sheet.href);
    } else if (!registered) {
      const root = postcss.parse(sheet.css, { from: file });
      registered = registersLayerOrder(root, sheet.media);
    }
  }
  if (!registered) throw new Error(`${file}: missing inline layer order`);
  return links;
}

// Match declarations specific to Preflight and Semi. App overrides such as
// unlayered border-radius and color on .semi-button are intentional.
function checkButtonRules(css, file, missing) {
  const root = postcss.parse(css, { from: file });
  root.walkRules(/button/, (rule) => {
    const selectors = rule.selectors;
    rule.walkDecls(/^(padding|background)/, (decl) => {
      const { prop, value } = decl;
      let layer;
      if (
        selectors.includes('button') &&
        ((prop === 'padding' && /^0(\s+0)*$/.test(value)) ||
          (/^background(-color)?$/.test(prop) &&
            /^(transparent|#0000)$/.test(value)))
      ) {
        layer = 'tailwind-base';
      } else if (
        (selectors.includes('.semi-button') &&
          /^padding(-left|-right|-inline)?$/.test(prop) &&
          /\b12px\b/.test(value)) ||
        (selectors.includes('.semi-button-primary') &&
          /^background(-color)?$/.test(prop) &&
          /var\(\s*--semi-color-primary\s*\)/.test(value))
      ) {
        layer = 'semi';
      } else {
        return;
      }

      // A nested @layer semi inside another layer belongs to that outer layer.
      let outerLayer;
      for (let node = rule.parent; node; node = node.parent) {
        if (node.type === 'atrule' && node.name === 'layer')
          outerLayer = node.params;
      }
      if (outerLayer !== layer) {
        throw decl.error(
          `${rule.selector} ${prop}: expected @layer ${layer}, found ${outerLayer ?? 'unlayered'}`,
        );
      }
      missing?.delete(`${layer} ${prop.split('-')[0]}`);
    });
  });
}

export async function checkBuild(html, assets) {
  const links = await checkHead(html, 'dist/index.html');
  const missing = new Set([
    'tailwind-base padding',
    'tailwind-base background',
    'semi padding',
    'semi background',
  ]);
  const linked = new Set();
  for (const href of links) {
    const url = new URL(href, 'https://local.invalid/');
    const file = decodeURIComponent(url.pathname.slice(1));
    if (url.origin !== 'https://local.invalid' || !assets.has(file)) {
      throw new Error(`dist/index.html: missing local stylesheet ${href}`);
    }
    linked.add(file);
    checkButtonRules(assets.get(file), `dist/${file}`, missing);
  }
  if (missing.size)
    throw new Error(
      `dist/index.html: missing button rules: ${[...missing].join(', ')}`,
    );

  // Lazy chunks may duplicate the component rules, but cannot satisfy the
  // initial page's requirements. Their directory order is irrelevant.
  for (const [file, css] of assets) {
    if (!linked.has(file) && file.startsWith('assets/')) {
      checkButtonRules(css, `dist/${file}`);
    }
  }
}

if (import.meta.main) {
  const assets = new Map();
  for (const file of new Bun.Glob('**/*.css').scanSync({ cwd: 'dist' })) {
    const normalized = file.replace(/\\/g, '/');
    assets.set(normalized, readFileSync(`dist/${normalized}`, 'utf8'));
  }
  await checkBuild(readFileSync('dist/index.html', 'utf8'), assets);
}
