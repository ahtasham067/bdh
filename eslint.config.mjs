// ESLint (flat config): Next's recommended rules with Core Web Vitals, and TypeScript. CI runs
// `npm run lint` and fails on errors; rules that only flag style in code carried over from the
// Rails era stay warnings until that code is touched.
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const config = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    ignores: [
      '.next/**',
      'node_modules/**',
      'tmp/**',
      'test-results/**',
      'Ink-Paper-html/**',
      'public/**',
      'scripts/parity/golden/**',
      'next-env.d.ts',
    ],
  },
  {
    rules: {
      // Loading data in an effect and storing it is how every page here fetches; the React
      // Compiler rule that flags it is advice for code the compiler optimizes.
      'react-hooks/set-state-in-effect': 'warn',
      // Typing the remaining `any`s (mostly API JSON in older route handlers) is follow-up work.
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // CommonJS config files.
    files: ['jest.config.js', 'jest.environment.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
];

export default config;
