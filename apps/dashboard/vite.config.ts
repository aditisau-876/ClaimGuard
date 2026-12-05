
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],

  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,

    proxy: {
      "/api/watcher": {
        target: "http://127.0.0.1:4320",
        changeOrigin: true,
      },

      "/api/inspector": {
        target: "http://127.0.0.1:4330",
        changeOrigin: true,
      },

      "/api/builder": {
        target: "http://127.0.0.1:4330",
        changeOrigin: true,
      },

      "/api/live-checks": {
        target: "http://127.0.0.1:4330",
        changeOrigin: true,
      },

      "/api": {
        target: "http://127.0.0.1:4318",
        changeOrigin: true,
      },

      "/claimguard-api": {
        target: "http://127.0.0.1:4330",
        changeOrigin: false,
        rewrite: (path) => path.replace(/^\/claimguard-api/, ""),
      },
    },
  },
});
