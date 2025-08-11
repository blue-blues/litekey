/**
 * Test Configuration for Cloudflare Workers OpenAI Queue System
 * 
 * This file contains centralized configuration for all testing scenarios
 * including unit tests, integration tests, performance tests, and end-to-end tests.
 */

const path = require('path');

// Load environment variables
require('dotenv').config({ path: '.env.test' });

const config = {
  // =============================================================================
  // GENERAL TEST CONFIGURATION
  // =============================================================================
  
  testEnvironment: 'miniflare',
  testTimeout: parseInt(process.env.TEST_TIMEOUT) || 30000,
  verbose: process.env.NODE_ENV === 'test',
  
  // Test file patterns
  testMatch: [
    '<rootDir>/tests/**/*.test.js',
    '<rootDir>/tests/**/*.test.ts'
  ],
  
  // Files to ignore
  testPathIgnorePatterns: [
    '/node_modules/',
    '/dist/',
    '/coverage/',
    '/.wrangler/'
  ],
  
  // Setup files
  setupFilesAfterEnv: [
    '<rootDir>/tests/setup.ts'
  ],
  
  // =============================================================================
  // COVERAGE CONFIGURATION
  // =============================================================================
  
  collectCoverage: true,
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html', 'json'],
  
  collectCoverageFrom: [
    'src/**/*.{js,ts}',
    '!src/**/*.d.ts',
    '!src/**/*.test.{js,ts}',
    '!src/**/index.{js,ts}'
  ],
  
  coverageThreshold: {
    global: {
      branches: parseInt(process.env.COVERAGE_THRESHOLD) || 80,
      functions: parseInt(process.env.COVERAGE_THRESHOLD) || 80,
      lines: parseInt(process.env.COVERAGE_THRESHOLD) || 80,
      statements: parseInt(process.env.COVERAGE_THRESHOLD) || 80
    }
  },
  
  // =============================================================================
  // MINIFLARE CONFIGURATION
  // =============================================================================
  
  testEnvironmentOptions: {
    // Miniflare options for Cloudflare Workers testing
    modules: true,
    scriptPath: 'src/router.ts',
    
    // KV Namespaces
    kvNamespaces: {
      API_KEYS: 'test-api-keys',
      RATE_LIMITS: 'test-rate-limits',
      RESULTS: 'test-results',
      CONFIG: 'test-config'
    },
    
    // Durable Objects
    durableObjects: {
      QUEUE_COORDINATOR: 'QueueCoordinator'
    },
    
    // Queues
    queueProducers: {
      OPENAI_QUEUE: 'test-openai-queue'
    },
    
    queueConsumers: {
      'test-openai-queue': {
        maxBatchSize: 10,
        maxBatchTimeout: 5,
        maxRetries: 3,
        deadLetterQueue: 'test-dlq'
      }
    },
    
    // Environment variables
    bindings: {
      ENVIRONMENT: 'test',
      OPENAI_API_KEY: process.env.OPENAI_API_KEY || 'test-key',
      JWT_SECRET: process.env.JWT_SECRET || 'test-secret',
      RATE_LIMIT_RPM: '10',
      RATE_LIMIT_RPD: '100',
      MAX_CONCURRENT_REQUESTS: '3',
      ENABLE_MOCKS: 'true'
    },
    
    // Compatibility settings
    compatibilityDate: '2023-05-18',
    compatibilityFlags: ['nodejs_compat']
  },
  
  // =============================================================================
  // TYPESCRIPT CONFIGURATION
  // =============================================================================
  
  preset: 'ts-jest',
  transform: {
    '^.+\\.tsx?$': ['ts-jest', {
      tsconfig: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'node',
        allowSyntheticDefaultImports: true,
        esModuleInterop: true,
        skipLibCheck: true,
        strict: true,
        types: ['jest', '@cloudflare/workers-types']
      }
    }]
  },
  
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx', 'json'],
  
  // =============================================================================
  // MODULE RESOLUTION
  // =============================================================================
  
  moduleNameMapping: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@tests/(.*)$': '<rootDir>/tests/$1'
  },
  
  // =============================================================================
  // PERFORMANCE TEST CONFIGURATION
  // =============================================================================
  
  performance: {
    concurrency: parseInt(process.env.LOAD_TEST_CONCURRENCY) || 5,
    duration: parseInt(process.env.LOAD_TEST_DURATION) || 10,
    rampUp: parseInt(process.env.LOAD_TEST_RAMP_UP) || 2,
    
    thresholds: {
      responseTime: parseInt(process.env.RESPONSE_TIME_THRESHOLD) || 1000,
      errorRate: parseFloat(process.env.ERROR_RATE_THRESHOLD) || 1,
      throughput: parseInt(process.env.THROUGHPUT_THRESHOLD) || 10
    }
  },
  
  // =============================================================================
  // MOCK CONFIGURATION
  // =============================================================================
  
  mocks: {
    enabled: process.env.ENABLE_MOCKS === 'true',
    
    openai: {
      baseURL: process.env.MOCK_OPENAI_BASE_URL || 'http://localhost:3001',
      apiKey: process.env.MOCK_OPENAI_API_KEY || 'mock-key',
      delay: parseInt(process.env.MOCK_OPENAI_DELAY) || 100
    },
    
    cloudflare: {
      kvStorage: process.env.MOCK_KV_STORAGE === 'true',
      durableObjects: process.env.MOCK_DURABLE_OBJECTS === 'true',
      queues: process.env.MOCK_QUEUES === 'true'
    }
  },
  
  // =============================================================================
  // TEST DATA CONFIGURATION
  // =============================================================================
  
  testData: {
    generate: process.env.GENERATE_TEST_DATA === 'true',
    size: process.env.TEST_DATA_SIZE || 'small',
    
    users: {
      testUser: {
        apiKey: process.env.TEST_USER_API_KEY || 'test-user-key',
        permissions: ['chat.completions']
      },
      adminUser: {
        apiKey: process.env.TEST_ADMIN_API_KEY || 'test-admin-key',
        permissions: ['*']
      }
    },
    
    requests: {
      valid: {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Test message' }],
        max_tokens: 10
      },
      invalid: {
        model: 'invalid-model',
        messages: 'invalid-messages'
      }
    }
  },
  
  // =============================================================================
  // REPORTING CONFIGURATION
  // =============================================================================
  
  reporters: [
    'default',
    ...(process.env.JUNIT_OUTPUT === 'true' ? [
      ['jest-junit', {
        outputDirectory: process.env.JUNIT_OUTPUT_DIR || 'test-results',
        outputName: 'junit.xml'
      }]
    ] : [])
  ],
  
  // =============================================================================
  // PARALLEL TESTING CONFIGURATION
  // =============================================================================
  
  maxWorkers: process.env.PARALLEL_TESTS === 'true' 
    ? parseInt(process.env.MAX_WORKERS) || 2 
    : 1,
  
  // =============================================================================
  // CI/CD CONFIGURATION
  // =============================================================================
  
  ci: {
    enabled: process.env.CI === 'true',
    githubActions: process.env.GITHUB_ACTIONS === 'true',
    
    // CI-specific settings
    bail: true,
    verbose: false,
    silent: true
  },
  
  // =============================================================================
  // DEBUGGING CONFIGURATION
  // =============================================================================
  
  debug: {
    enabled: process.env.DEBUG_MODE === 'true',
    logLevel: process.env.LOG_LEVEL || 'info',
    
    // Debug options
    detectOpenHandles: true,
    detectLeaks: true,
    forceExit: true
  }
};

// =============================================================================
// ENVIRONMENT-SPECIFIC OVERRIDES
// =============================================================================

if (process.env.NODE_ENV === 'ci') {
  // CI environment overrides
  config.testTimeout = 60000;
  config.maxWorkers = 1;
  config.verbose = false;
  config.collectCoverage = true;
}

if (process.env.NODE_ENV === 'development') {
  // Development environment overrides
  config.verbose = true;
  config.collectCoverage = false;
  config.watchMode = true;
}

// =============================================================================
// HELPER FUNCTIONS
// =============================================================================

/**
 * Get test configuration for specific test type
 */
function getTestConfig(testType) {
  const baseConfig = { ...config };
  
  switch (testType) {
    case 'unit':
      return {
        ...baseConfig,
        testMatch: ['<rootDir>/tests/unit/**/*.test.{js,ts}'],
        collectCoverage: true
      };
      
    case 'integration':
      return {
        ...baseConfig,
        testMatch: ['<rootDir>/tests/integration/**/*.test.{js,ts}'],
        testTimeout: 60000
      };
      
    case 'performance':
      return {
        ...baseConfig,
        testMatch: ['<rootDir>/tests/performance/**/*.test.{js,ts}'],
        testTimeout: 300000,
        collectCoverage: false
      };
      
    case 'e2e':
      return {
        ...baseConfig,
        testMatch: ['<rootDir>/tests/e2e/**/*.test.{js,ts}'],
        testTimeout: 120000,
        collectCoverage: false
      };
      
    default:
      return baseConfig;
  }
}

/**
 * Validate test configuration
 */
function validateConfig() {
  const required = [
    'OPENAI_API_KEY',
    'JWT_SECRET'
  ];
  
  const missing = required.filter(key => !process.env[key]);
  
  if (missing.length > 0) {
    console.warn(`Warning: Missing test environment variables: ${missing.join(', ')}`);
    console.warn('Some tests may fail. Please check your .env.test file.');
  }
  
  return missing.length === 0;
}

// Validate configuration on load
validateConfig();

module.exports = {
  ...config,
  getTestConfig,
  validateConfig
};