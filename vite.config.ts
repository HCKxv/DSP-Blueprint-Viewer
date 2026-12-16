import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.')
  const enablePwa = env.VITE_ENABLE_PWA === 'true'
  return {
    plugins: [
      vue(),
      VitePWA({
        disable: !enablePwa,
        registerType: 'autoUpdate',
        includeAssets: ['favicon.ico', 'Loog.svg'],
        injectRegister: 'auto',
        manifest: {
          name: '戴森球计划蓝图工具',
          short_name: '蓝图工具',
          description: '《戴森球计划》的蓝图工具，支持蓝图预览、编辑、发电量计算。',
          theme_color: '#0b1020',
          background_color: '#0b1020',
          display: 'standalone',
          start_url: './',
          scope: './',
          orientation: 'any',
          icons: [
            {
              src: 'Loog.svg',
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,svg,png,json,bin,mecha}'],
          globIgnores: ['changelog.json', 'footer-links.json'],
          // workbox 默认 2 MiB 上限。
          maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        },
        // 开发服务器不启用 PWA
        devOptions: {
          enabled: false,
        },
      }),
    ],
    base: './',
    worker: {
      format: 'es',
    },
    build: {
      assetsInlineLimit: 0,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/')) {
              if (id.includes('/fflate/')) return 'fflate'
              if (id.includes('/three/')) return 'three'
              if (id.includes('/@vercount/vue/') || id.includes('/@vercount/core/')) return 'vercount'
              if (id.includes('/vue/') || id.includes('/@vue/')) return 'vue'
            }
          },
        },
      },
    },
  }
})
