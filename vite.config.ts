import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { VitePWA } from 'vite-plugin-pwa';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  
  return {
    plugins: [
      react(), 
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: ['icon.svg', 'pwa-192x192.png', 'pwa-512x512.png', 'manifest.webmanifest'],
        devOptions: {
          enabled: true,
          type: 'module'
        },
        manifest: {
          name: 'SIRÇA AKADEMİ',
          short_name: 'SırçaAkademi',
          description: 'Sırça Akademi Eğitim Platformu - KPSS, PAEM, YDS ve Sınav Hazırlık',
          theme_color: '#0b0f19',
          background_color: '#0b0f19',
          start_url: '/',
          id: '/',
          scope: '/',
          display: 'standalone',
          display_override: ['standalone', 'minimal-ui'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any'
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable'
            }
          ]
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 15000000,
          cleanupOutdatedCaches: true,
          skipWaiting: true,
          clientsClaim: true,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365
                },
                cacheableResponse: {
                  statuses: [0, 200]
                }
              }
            }
          ]
        }
      })
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      target: ['es2018', 'chrome70', 'safari12'],
      cssTarget: ['chrome70', 'safari12'],
      outDir: 'dist',
      sourcemap: false,
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
           manualChunks(id) {
            if (id.includes('src/components/KpssMapGame.tsx')) {
              return 'kpss-map-data';
            }
            if (id.includes('src/components/LessonView.tsx')) {
              return 'lesson-view';
            }
            if (id.includes('node_modules')) {
              if (id.includes('pdfjs-dist')) {
                return 'pdfjs';
              }
              if (id.includes('jspdf') || id.includes('docx') || id.includes('pptxgenjs') || id.includes('mammoth')) {
                return 'document-libs';
              }
              if (id.includes('firebase')) {
                return 'firebase';
              }
              if (id.includes('/node_modules/katex/')) {
                return 'katex';
              }
              if (id.includes('lucide-react')) {
                return 'lucide-react';
              }
              if (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/') || id.includes('/node_modules/scheduler/')) {
                return 'react-core';
              }
              return 'vendor';
            }
          }
        }
      }
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      hmr: process.env.DISABLE_HMR !== 'true',
    },
  };
});
