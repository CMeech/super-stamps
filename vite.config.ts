import type { Config } from '@sveltejs/kit/vite';

import { builtinModules } from 'node:module';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { esmExternalRequirePlugin } from 'vite';
import { defineConfig } from 'vitest/config';

const directives = {
  'default-src': ['none'],
  'script-src': ['self'],
  // Svelte captures image load and error events before hydration.
  'script-src-attr': ['unsafe-hashes', 'sha256-7dQwUgLau1NFCCGjfn9FsYptB6ZtWxJin6VohGIu20I='],
  // ModeWatcher injects this style while switching themes.
  'style-src': ['self', 'sha256-OWM7eqRFZQb+Ir51EYZz6GAUUG4Oy2fNwCWX0peasbE='],
  'style-src-attr': ['unsafe-inline'],
  'font-src': ['self'],
  'img-src': ['self', 'data:', 'https://lh3.googleusercontent.com'],
  'connect-src': ['self'],
  'frame-ancestors': ['none'],
  'base-uri': ['none'],
  'form-action': ['self']
} satisfies NonNullable<Config['csp']>['directives'];

export default defineConfig({
  environments: {
    ssr: {
      build: {
        rolldownOptions: {
          // The adapter rebundles SSR for Workers, where the generated createRequire shim fails.
          plugins: [esmExternalRequirePlugin({ external: [...builtinModules, /^node:/] })]
        }
      }
    }
  },
  plugins: [
    tailwindcss(),
    sveltekit({
      adapter: adapter(),

      csp: {
        mode: 'auto',
        directives,
        reportOnly: {
          ...directives,
          // Reserve a group without registering an endpoint or transmitting report data.
          'report-to': ['csp']
        }
      },

      experimental: {
        remoteFunctions: true
      },

      compilerOptions: {
        experimental: {
          async: true
        }
      },

      preprocess: vitePreprocess()
    })
  ],
  test: {
    expect: { requireAssertions: true },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/**/*.{test,spec}.{js,ts}', 'tests/unit/**/*.{test,spec}.{js,ts}'],
          exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'tests/e2e/**']
        }
      }
    ]
  }
});
