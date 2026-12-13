import { defineConfig } from 'vite';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
              /^\s*(?:\*|\/\/|#)\s*SPDX-License-Identifier:\s*LicenseRef-SEL\s*$/m.test(source)) {
            this.error(`Proprietary module reached bundle: ${sourcePath}`);
          }
        }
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
