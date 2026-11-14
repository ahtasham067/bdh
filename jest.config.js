module.exports = {
  preset: 'ts-jest',
  testEnvironment: '<rootDir>/jest.environment.js',
  roots: ['<rootDir>/lib', '<rootDir>/__tests__'],
  testMatch: ['**/__tests__/**/*.test.ts', '**/__tests__/**/*.test.tsx'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    // Server-only modules are unit-tested outside Next's react-server environment.
    '^server-only$': '<rootDir>/node_modules/server-only/empty.js',
  },
  transform: {
    '^.+\\.tsx?$': 'ts-jest',
  },
};
