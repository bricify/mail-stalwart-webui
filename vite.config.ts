import { defineConfig } from 'vite';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import pkg from './package.json' with { type: 'json' };

const webuiRevision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const serverRevision = process.env.BRICIFY_SERVER_REVISION || 'main';

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __WEBUI_SOURCE_URL__: JSON.stringify(`https://github.com/bricify/mail-stalwart-webui/tree/${webuiRevision}`),
    __SERVER_SOURCE_URL__: JSON.stringify(`https://github.com/bricify/mail-stalwart/tree/${serverRevision}`),
  },
  plugins: [
    {
      name: 'community-license-gate',
      generateBundle() {
        for (const id of this.getModuleIds()) {
          if (!id.startsWith(path.resolve(import.meta.dirname, 'src') + path.sep)) continue;
          const sourcePath = id.split('?')[0];
          const source = readFileSync(sourcePath, 'utf8');
          if (/\.sel\.[cm]?[jt]sx?$/.test(sourcePath) ||
              [...source.matchAll(/^\s*(?:(?:\*|\/\/|\/\*+|#)\s*)?SPDX-License-Identifier:\s*(.*LicenseRef-SEL.*)$/gm)]
                .some((match) => match[1].replace(/\*\/$/, '').trim() !== 'AGPL-3.0-only OR LicenseRef-SEL')) {
            this.error(`Proprietary module reached bundle: ${sourcePath}`);
          }
        }
        const notices = new Map<string, string>();
        const missingNotices: string[] = [];
        // CSS font assets are not necessarily present in getModuleIds().
        // Include the declared font packages even when only their assets ship.
        const fontManifests = Object.keys(pkg.dependencies)
          .filter((name) => /^@fontsource(?:-variable)?\//.test(name))
          .map((name) => path.resolve(import.meta.dirname, 'node_modules', name, 'package.json'));
        for (const id of [...this.getModuleIds(), ...fontManifests]) {
          if (!id.includes(`${path.sep}node_modules${path.sep}`)) continue;
          let directory = path.dirname(id.split('?')[0]);
          while (directory !== path.dirname(directory)) {
            const manifest = path.join(directory, 'package.json');
            if (existsSync(manifest)) {
              const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
              if (pkg.name && pkg.version) {
                if (!notices.has(directory)) {
                  const license = typeof pkg.license === 'string' ? pkg.license : JSON.stringify(pkg.license);
                  if (license?.includes('LicenseRef-SEL')) this.error(`Proprietary dependency: ${pkg.name}`);
                  const files = readdirSync(directory, { withFileTypes: true })
                    .filter((file) => file.isFile() && /^(licen[sc]e|notice|copying|ofl)([.-]|$)/i.test(file.name));
                  const supplemental = path.resolve(import.meta.dirname, 'LICENSES/third-party', `${pkg.name.replace('/', '__')}@${pkg.version}.txt`);
                  if (!files.length && !existsSync(supplemental)) missingNotices.push(`${pkg.name}@${pkg.version}`);
                  notices.set(directory, `${pkg.name}@${pkg.version} (${license})\n` +
                    files.map((file) => readFileSync(path.join(directory, file.name), 'utf8')).join('\n') +
                    (existsSync(supplemental) ? readFileSync(supplemental, 'utf8') : ''));
                }
                break;
              }
            }
            directory = path.dirname(directory);
          }
        }
        if (missingNotices.length) this.error(`Missing bundled dependency license notices: ${missingNotices.join(', ')}`);
        this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_LICENSES.txt', source: [...notices.values()].sort().join('\n\n-----\n\n') });
        this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync(path.resolve(import.meta.dirname, 'LICENSES/AGPL-3.0-only.txt'), 'utf8') });
        this.emitFile({ type: 'asset', fileName: 'SOURCE.txt', source: `Bricify community WebUI, derived from Stalwart WebUI.\nOriginal copyright notices are retained in the corresponding source.\nWebUI source: https://github.com/bricify/mail-stalwart-webui/tree/${webuiRevision}\nServer source: https://github.com/bricify/mail-stalwart/tree/${serverRevision}\n` });
      },
    },
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    {
      name: 'emit-app-manifest',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'stalwart-app.json',
          source: JSON.stringify({
            id: 'webui',
            version: pkg.version,
            minServerVersion: pkg.stalwart.minServerVersion,
          }),
        });
      },
    },
  ],
  build: {
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'icons', test: /[\\/]node_modules[\\/]lucide-react[\\/]/, includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
