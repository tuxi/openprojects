import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    screens: { sm: "640px", md: "768px", md2: "860px", lg: "1024px", xl: "1280px", "2xl": "1536px" },
    extend: {
      colors: {
        ink: {
          50: "var(--surface-muted)", 100: "#f0f0f3", 200: "var(--line)", 300: "var(--control-line)",
          400: "#666671", 500: "#60606a", 600: "var(--muted)", 700: "#3c3c46", 800: "#28282f", 900: "var(--text)",
        },
        accent: { 50: "var(--brand-soft)", 100: "#e6e3f8", 500: "var(--focus)", 600: "var(--brand)" },
      },
      fontFamily: {
        sans: ["-apple-system", "BlinkMacSystemFont", "Segoe UI", "PingFang SC", "Microsoft YaHei", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
