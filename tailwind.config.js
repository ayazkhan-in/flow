/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: '#faf9f6',
        panel: '#ffffff',
        subtle: '#f4f3ef',
        border: '#e7e5e4',
        'border-subtle': '#f0eeea',
        foreground: '#18181b',
        muted: '#71717a',
        faint: '#a1a1aa',
        primary: '#18181b',
        accent: '#2563eb',
      },
      fontFamily: {
        sans: ['Geist', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        mono: ['"Geist Mono"', 'monospace'],
      },
    },
  },
  plugins: [],
}
