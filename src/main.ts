import { createApp } from 'vue'
import App from './App.vue'
import './styles/index.css'
import { registerPwa } from './stores/pwaStatus'

createApp(App).mount('#app')
registerPwa()
