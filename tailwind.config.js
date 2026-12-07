/** BarberFlow — preto, cinza-chumbo, branco, azul e vermelho. */
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          black: '#111111',
          surface: '#202020',
          elevated: '#2B2B2B',
          border: '#3A3A3A',
          white: '#E5E5E5',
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
