/** BarberFlow — identidade visual oficial: preto, branco, azul e vermelho. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          black: '#0A0A0A',
          surface: '#101010',
          elevated: '#171717',
          border: '#292929',
          white: '#FFFFFF',
          blue: '#2563EB',
          red: '#DC2626',
          50: '#EFF6FF',
          600: '#2563EB',
          700: '#1D4ED8',
          900: '#172554',
        },
      },
      boxShadow: {
        panel: '0 18px 50px rgba(0, 0, 0, 0.22)',
      },
    },
  },
  plugins: [],
};
