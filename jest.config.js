module.exports = {
  preset: 'ts-jest',
  testEnvironment: '<rootDir>/jest.environment.js',
  roots: ['<rootDir>/lib', '<rootDir>/__tests__'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],
  // `npm run test:coverage` (CI) measures the shared and server code the unit tests are for.
  collectCoverageFrom: ['lib/**/*.{ts,tsx}', '!lib/**/__tests__/**', '!lib/**/*.d.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    // Server-only modules are unit-tested outside Next's react-server environment.
    '^server-only$': '<rootDir>/node_modules/server-only/empty.js',
  },
  transform: {
    '^.+\\.tsx?$': 'ts-jest',
  },
};
