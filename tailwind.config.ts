import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1680px",
      },
    },
    extend: {
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
          hover: "hsl(var(--primary-hover))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
          subtle: "hsl(var(--warning-subtle))",
          text: "hsl(var(--warning-text))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
          muted: "hsl(var(--sidebar-muted))",
        },
        tbt: {
          ink: "hsl(var(--tbt-ink))",
          mute: "hsl(var(--tbt-mute))",
          line: "hsl(var(--tbt-line))",
          panel: "hsl(var(--tbt-panel))",
          canvas: "hsl(var(--tbt-canvas))",
          surface: "hsl(var(--tbt-surface))",
          hivis: "hsl(var(--tbt-hivis))",
          primary: "hsl(var(--tbt-primary))",
          ok: { DEFAULT: "hsl(var(--tbt-ok))", bg: "hsl(var(--tbt-ok-bg))" },
          warn: { DEFAULT: "hsl(var(--tbt-warn))", bg: "hsl(var(--tbt-warn-bg))" },
          bad: { DEFAULT: "hsl(var(--tbt-bad))", bg: "hsl(var(--tbt-bad-bg))" },
          info: { DEFAULT: "hsl(var(--tbt-info))", bg: "hsl(var(--tbt-info-bg))" },
          claude: { DEFAULT: "hsl(var(--tbt-claude))", bg: "hsl(var(--tbt-claude-bg))" },
          winter: "hsl(var(--tbt-winter))",
          spring: "hsl(var(--tbt-spring))",
          summer: "hsl(var(--tbt-summer))",
          autumn: "hsl(var(--tbt-autumn))",
        },
      },
      borderColor: {
        hairline: "hsl(var(--border-hairline))",
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        "tbt-heading": ['"Barlow Condensed"', 'Inter', 'system-ui', 'sans-serif'],
        "tbt-sub": ['Barlow', 'Inter', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        xs: ["var(--text-xs)", { lineHeight: "var(--text-xs-lh)" }],
        sm: ["var(--text-sm)", { lineHeight: "var(--text-sm-lh)" }],
        base: ["var(--text-base)", { lineHeight: "var(--text-base-lh)" }],
        lg: ["var(--text-lg)", { lineHeight: "var(--text-lg-lh)" }],
      },
      borderRadius: {
        lg: "var(--radius-lg)",
        md: "var(--radius)",
        sm: "var(--radius-sm)",
      },
      boxShadow: {
        'glow': 'var(--shadow-glow)',
        'card': 'var(--shadow-md)',
        'card-hover': 'var(--shadow-lg)',
        'pop': 'var(--shadow-pop)',
        'hover': 'var(--shadow-hover)',
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-in": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.95)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in": "fade-in 0.5s ease-out forwards",
        "scale-in": "scale-in 0.3s ease-out forwards",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
