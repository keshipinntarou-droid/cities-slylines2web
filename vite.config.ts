import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/cities-slylines2web/',
  plugins: [react()],
})
