import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: "#FAFAF7",
        panel: "#FFFFFF",
        ink: {
          DEFAULT: "#16161A",
          2: "#55555C",
          3: "#8B8B92",
        },
        line: {
          DEFAULT: "#E7E6E1",
          strong: "#D6D5CF",
        },
        accent: {
          DEFAULT: "#8F4E12",
          soft: "#F8F0E4",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: {
        DEFAULT: "6px",
        md: "6px",
        lg: "6px",
        xl: "8px",
      },
    },
  },
  plugins: [],
};

export default config;
