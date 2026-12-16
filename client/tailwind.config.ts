import type { Config } from 'tailwindcss';

export default { content: ['./index.html', './src/**/*.{ts,tsx}'], theme: { extend: { fontFamily: { sans: ['Be Vietnam Pro', 'sans-serif'] } } }, plugins: [] } satisfies Config;
