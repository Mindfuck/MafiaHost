import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      onwarn(warning, forward) {
        if (warning.code !== 'MODULE_LEVEL_DIRECTIVE') forward(warning)
      },
    },
  },
})
