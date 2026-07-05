import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// GitHub Pages 配信時はリポジトリ名をサブパスにする必要がある。
// 環境変数 VITE_BASE か、CI(GitHub Actions)の GITHUB_REPOSITORY から自動導出。
const repo = process.env.GITHUB_REPOSITORY?.split("/")[1];
const base = process.env.VITE_BASE || (process.env.GITHUB_ACTIONS && repo ? `/${repo}/` : "/");

export default defineConfig({
  base,
  plugins: [react()],
  test: {
    environment: "node",
    include: ["src/**/*.test.js"],
  },
});
