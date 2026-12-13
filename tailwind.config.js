/** Identidade visual BarberFlow: preto, cinza-chumbo, azul e vermelho. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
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
