/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        "bg-obsidian": "#050507",
        "bg-midnight": "#0B0E14",
        "card-glass": "rgba(18, 20, 30, 0.65)",
        "card-border": "rgba(255, 255, 255, 0.08)",
        "bg-0": "#07080a",
        "bg-1": "#0c0e12",
        "bg-2": "#12151a",
        "bg-3": "#1a1e25",
        "neon-lime": "#d2ff3a",
        "neon-blue": "#3B82F6",
        "neon-purple": "#8B5CF6",
        "neon-cyan": "#00f2ff",
        "neon-magenta": "#d946ef",
        "neon-green": "#00ff88",
        "color-up": "#3ddc97",
        "color-down": "#ff5a6a",
        "accent-cyan": "#22D3EE",
        "status-trading": "#6D28D9",
        "text-primary": "#F3F4F6",
        "text-secondary": "#9CA3AF",
        "trade-green": "#10B981",
        "trade-red": "#EF4444",
        primary: {
          50: "#f0f9ff",
          100: "#e0f2fe",
          200: "#bae6fd",
          300: "#7dd3fc",
          400: "#38bdf8",
          500: "#0ea5e9",
          600: "#0284c7",
          700: "#0369a1",
          800: "#075985",
          900: "#0c4a6e",
        },
        accent: {
          400: "#a78bfa",
          500: "#8b5cf6",
          600: "#7c3aed",
        },
      },
      boxShadow: {
        'glow-blue': '0 0 20px rgba(59, 130, 246, 0.15)',
        'glow-purple': '0 0 25px rgba(139, 92, 246, 0.15)',
        'glow-cyan': '0 0 25px rgba(0, 242, 255, 0.2)',
        'glow-green': '0 0 20px rgba(0, 255, 136, 0.25)',
        'glow-magenta': '0 0 25px rgba(217, 70, 239, 0.2)',
        'neon-card': '0 0 0 1px rgba(0,242,255,0.15), 0 0 30px rgba(0,242,255,0.05)',
        'card': '0 8px 32px 0 rgba(0, 0, 0, 0.37)',
      },
      animation: {
        'marquee': 'marquee 25s linear infinite',
      },
      keyframes: {
        dotPulse: {
          "0%, 100%": { transform: "scale(1)" },
          "50%": { transform: "scale(1.5)" },
        },
        marquee: {
          '0%': { transform: 'translateX(100%)' },
          '100%': { transform: 'translateX(-100%)' },
        }
      },
    },
  },
  plugins: [],
};
