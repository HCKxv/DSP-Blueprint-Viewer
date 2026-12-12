import { createApp, h } from 'vue'
import { VercountProvider } from '@vercount/vue'
import App from './App.vue'
import './styles/index.css'

const visitorStatsEnabled = import.meta.env.VITE_VISITOR_STATS === 'true'
const pathname = window.location.pathname

createApp({
  render: () =>
    visitorStatsEnabled
      ? h(VercountProvider, { pathname }, { default: () => h(App) })
      : h(App),
}).mount('#app')
