import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    // 三个决策性断点：
    //   md2 860  — 出现左侧筛选栏（再窄就折叠成顶部抽屉）
    //   sm  640  — 卡片从 2 列变 3 列
    //   lg 1024  — 卡片从 3 列变 4 列；1024 以下一律 3 列（640 以下手机 2 列）
    // 容器固定 max-w-6xl，超宽屏两边留白，不靠加宽主区换列数。
    screens: {
      sm: "640px",
      md: "768px",
      md2: "860px",
      lg: "1024px",
      xl: "1280px",
      "2xl": "1536px",
    },
    extend: {
      colors: {
        ink: {
          50: "#f7f6f3",
          100: "#eeece6",
          200: "#dcd8cf",
          400: "#8b8579",
          600: "#5b564d",
          800: "#2e2c28",
          900: "#1b1a17",
        },
        accent: {
          50: "#eef4ff",
          100: "#dbe7ff",
          500: "#3f6fd8",
          600: "#345ec0",
        },
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
