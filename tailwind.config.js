/** Identidade visual definitiva está PENDENTE. Tokens provisórios, trocar em um só lugar. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#f1f7f5', 600: '#1f6f5c', 700: '#195a4b', 900: '#0f352d' },
      },
    },
  },
  plugins: [],
};
