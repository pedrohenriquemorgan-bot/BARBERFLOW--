/** Identidade visual provisória do BarberFlow: grafite + violeta. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#f5f3ff', 600: '#7c3aed', 700: '#6d28d9', 900: '#4c1d95' },
      },
    },
  },
  plugins: [],
};
