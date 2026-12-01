import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const API_TARGET = env.OBJC_API_BASE || "http://127.0.0.1:8080";

  return {
    plugins: [react()],
    server: {
      proxy: {
        "/admin/api": { target: API_TARGET, changeOrigin: true },
      },
    },
    build: { outDir: "dist" },
  };
});
