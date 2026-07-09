import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

const apiProxy = {
  "/api": {
    target: process.env.API_ORIGIN ?? "http://localhost:3001",
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [
    react(),
    // Offline mode (proposal §2.3): the app shell is precached, and GET /api
    // responses are cached network-first, so materials, deadlines, grades and
    // announcements a student has already seen stay readable with no signal.
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "EUI App",
        short_name: "EUI App",
        description: "A learning and career platform built by EUI, for EUI",
        theme_color: "#123b6b",
        background_color: "#f4f6fa",
        display: "standalone",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
      },
      workbox: {
        navigateFallback: "/index.html",
        runtimeCaching: [
          {
            urlPattern: /\/api\//,
            handler: "NetworkFirst",
            options: {
              cacheName: "eui-api",
              networkTimeoutSeconds: 4,
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 500, maxAgeSeconds: 7 * 24 * 3600 },
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: apiProxy,
  },
  preview: {
    port: 4173,
    proxy: apiProxy,
  },
});
