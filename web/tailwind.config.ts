import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      screens: {
        wide: "900px",
      },
      colors: {
        paper: "#F6F2EA",
        card: "#FBF9F4",
        ink: {
          DEFAULT: "#1C1A17",
          2: "#57514A",
        },
        mute: "#8E867B",
        line: {
          DEFAULT: "#E4DDD0",
          2: "#D6CDBD",
        },
        accent: {
          DEFAULT: "#6E2B22",
          soft: "#F1E4DF",
        },
        ok: "#3F5B45",
      },
      fontFamily: {
        serif: [
          '"Iowan Old Style"',
          '"Palatino Linotype"',
          "Palatino",
          '"Book Antiqua"',
          "Georgia",
          "serif",
        ],
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          '"SF Pro Text"',
          '"Helvetica Neue"',
          "Helvetica",
          "Arial",
          "sans-serif",
        ],
        mono: ['"SF Mono"', "ui-monospace", "Menlo", "monospace"],
      },
      borderRadius: {
        DEFAULT: "14px",
      },
      boxShadow: {
        card: "inset 0 1px 0 rgba(255,255,255,.8), 0 20px 40px -32px rgba(60,40,20,.25)",
      },
    },
  },
  plugins: [],
};

export default config;
