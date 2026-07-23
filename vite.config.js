import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const poolApiOrigin = env.POOL_API_ORIGIN || "https://api.hashlume.xyz";

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        "/api/stats": {
          target: poolApiOrigin,
          changeOrigin: true,
          secure: true,
          rewrite: () => "/pool/stats",
        },
      },
    },
  };
});
