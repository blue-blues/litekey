module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'miniflare',
  testEnvironmentOptions: {
    // Miniflare configuration
    modules: true,
    scriptPath: './src/index.ts',
    wranglerConfigPath: './wrangler.toml',
    wranglerConfigEnv: 'development',
    packagePath: true,
    // Mock Cloudflare services for testing
    kvNamespaces: ['API_KEYS', 'RESULTS', 'RATE_LIMITS'],
    durableObjects: {
      QUEUE_COORDINATOR: 'QueueCoordinator'
    },
    queueProducers: ['OPENAI_QUEUE', 'OPENAI_DLQ'],
    bindings: {
      ENVIRONMENT: 'test',
      SAMURAI_API_URL: 'https://mock-samurai-api.test',
      SAMURAI_API_KEY: 'test-api-key',
      LOG_LEVEL: 'debug',
      ENABLE_METRICS: 'true',
      JWT_SECRET: 'test-jwt-secret',
      ENCRYPTION_KEY: 'test-encryption-key-32-chars-long'
    }
  },
  roots: ['<rootDir>/src', '<rootDir>/tests'],
  testMatch: [
    '**/__tests__/**/*.ts',
    '**/?(*.)+(spec|test).ts'
  ],
  transform: {
    '^.+\\.ts$': 'ts-jest'
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
    '!src/types/**/*'
  ],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  moduleNameMapping: {
    '^@/(.*)$': '<rootDir>/src/$1'
  },
  testTimeout: 30000,
  verbose: true
};