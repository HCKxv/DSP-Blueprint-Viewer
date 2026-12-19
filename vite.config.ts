import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    vue(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'Loog.svg'],
      // 由 pwaStatus 自行注册
      injectRegister: null,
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
        // 机甲静态资源由 IndexedDB 按需缓存，不放进 Service Worker 预缓存
        globIgnores: ['changelog.json', 'assets/mecha/**'],
        // workbox 默认 2 MiB 上限。
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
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
        assetFileNames(assetInfo) {
          const info = assetInfo as { names?: string[]; name?: string; originalFileNames?: string[] }
          const names = info.originalFileNames?.length
            ? info.originalFileNames
            : info.names?.length
              ? info.names
              : [info.name ?? '']
          const isMechaAsset = names.some((name) =>
            name.replace(/\\/g, '/').includes('src/assets/mecha/'),
          )
          return isMechaAsset ? 'assets/mecha/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]'
        },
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
})
