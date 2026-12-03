import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));

/**
 * Injects a strict Content-Security-Policy meta tag in production builds
 * while allowing Vite's React Refresh inline preamble during local dev.
 */
function cspPlugin(extraConnectOrigins: string[]): Plugin {
  return {
    name: 'inject-csp',
    transformIndexHtml(html, ctx) {
      const isServe = Boolean(ctx.server);
      const scriptSrc = isServe ? "script-src 'self' 'unsafe-inline'" : "script-src 'self'";
      const posthogOrigins = [
        'https://us.i.posthog.com',
        'https://eu.i.posthog.com',
        'https://*.posthog.com',
        ...extraConnectOrigins,
      ].join(' ');
      const connectSrc = isServe
        ? `connect-src 'self' ws://localhost:5173 http://localhost:5173 ${posthogOrigins}`
        : `connect-src 'self' ${posthogOrigins}`;

      const csp = [
        "default-src 'self'",
        scriptSrc,
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        connectSrc,
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ');

      return html.replace(
        '<head>',
        `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, 'VITE_');
  const extraOrigins: string[] = [];
  if (env.VITE_POSTHOG_HOST) {
    try {
      const parsed = new URL(env.VITE_POSTHOG_HOST);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        extraOrigins.push(parsed.origin);
      }
    } catch {
      // Ignore invalid URL in env
    }
  }

  return {
    plugins: [react(), cspPlugin(extraOrigins)],
    base: './',
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version || '1.0.0'),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    server: {
      port: 5173,
      strictPort: true,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
    },
  };
});
