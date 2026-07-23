import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const poolApiOrigin = env.POOL_API_ORIGIN || "https://api.hashlume.xyz";
  const soloApiOrigin = env.SOLO_API_ORIGIN || "https://api.hashlume.xyz";

  return {
    plugins: [react()],
    server: {
      host: "127.0.0.1",
      port: 5173,
      proxy: {
        "/api/stats": {
          target: poolApiOrigin,
          changeOrigin: true,
          secure: true,
          rewrite: () => "/pool/stats",
        },
        "/api/solo/stats": {
          target: soloApiOrigin,
          changeOrigin: true,
          secure: true,
          rewrite: () => "/solo/stats",
        },
      },
    },
  };
});
