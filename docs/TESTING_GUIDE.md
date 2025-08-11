# Testing Guide

This comprehensive guide covers all aspects of testing the Cloudflare Workers OpenAI Queue system, including setup, execution, and best practices.

## Table of Contents

- [Overview](#overview)
- [Test Structure](#test-structure)
- [Setup and Configuration](#setup-and-configuration)
- [Running Tests](#running-tests)
- [Test Types](#test-types)
- [API Testing](#api-testing)
- [Performance Testing](#performance-testing)
- [Monitoring and Health Checks](#monitoring-and-health-checks)
- [CI/CD Integration](#cicd-integration)
- [Troubleshooting](#troubleshooting)
- [Best Practices](#best-practices)

## Overview

The testing suite provides comprehensive coverage for the OpenAI Queue system with multiple testing approaches:

- **Unit Tests**: Test individual components in isolation
- **Integration Tests**: Test component interactions and workflows
- **Performance Tests**: Validate system performance under load
- **API Tests**: Test deployed endpoints with real authentication
- **Monitoring**: Continuous health and performance monitoring

## Test Structure

```
tests/
├── setup.ts                 # Global test setup and utilities
├── unit/                    # Unit tests
│   ├── auth.test.ts         # Authentication service tests
│   ├── error-handler.test.ts # Error handling tests
│   ├── queue-coordinator.test.ts # Queue management tests
│   └── openai-interface.test.ts # OpenAI interface tests
├── integration/             # Integration tests
│   └── complete-flow.test.ts # End-to-end workflow tests
├── performance/             # Performance tests
│   └── queue-performance.test.ts # Load and stress tests
└── e2e/                     # End-to-end tests (future)

scripts/
├── test-api.js              # API testing script
├── load-test.js             # Load testing script
└── monitor.js               # Monitoring script

docs/
├── ENVIRONMENT_SETUP.md     # Environment setup guide
├── API_DOCUMENTATION.md     # API documentation
└── TESTING_GUIDE.md         # This guide
```

## Setup and Configuration

### 1. Environment Setup

Copy the test environment configuration:

```bash
cp .env.example .env.test
```

Edit `.env.test` with your test-specific values:

```bash
# Required for testing
OPENAI_API_KEY=your-test-openai-key
JWT_SECRET=your-test-jwt-secret
CLOUDFLARE_ACCOUNT_ID=your-account-id
CLOUDFLARE_API_TOKEN=your-api-token
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Verify Setup

```bash
npm run test:setup
```

## Running Tests

### All Tests

```bash
# Run all tests
npm test

# Run with coverage
npm run test:coverage

# Run in watch mode
npm run test:watch
```

### Specific Test Types

```bash
# Unit tests only
npm run test:unit

# Integration tests only
npm run test:integration

# Performance tests only
npm run test:performance
```

### Individual Test Files

```bash
# Run specific test file
npm test tests/unit/auth.test.ts

# Run with verbose output
npm test -- --verbose tests/unit/auth.test.ts
```

## Test Types

### Unit Tests

Unit tests validate individual components in isolation using mocked dependencies.

**Location**: `tests/unit/`

**Coverage**:
- Authentication service (`auth.test.ts`)
- Error handling (`error-handler.test.ts`)
- Queue coordination (`queue-coordinator.test.ts`)
- OpenAI interface (`openai-interface.test.ts`)

**Example**:
```bash
npm run test:unit
```

### Integration Tests

Integration tests validate component interactions and complete workflows.

**Location**: `tests/integration/`

**Coverage**:
- Complete request lifecycle
- Authentication and authorization flows
- Rate limiting integration
- Error handling across components

**Example**:
```bash
npm run test:integration
```

### Performance Tests

Performance tests validate system behavior under load and stress conditions.

**Location**: `tests/performance/`

**Coverage**:
- Queue processing performance
- Concurrent request handling
- Memory usage patterns
- Response time distribution

**Example**:
```bash
npm run test:performance
```

## API Testing

### Testing Deployed APIs

Use the API testing script to validate deployed endpoints:

```bash
# Basic API test
node scripts/test-api.js --url https://your-api.workers.dev

# With authentication
node scripts/test-api.js \
  --url https://your-api.workers.dev \
  --api-key your-api-key \
  --verbose

# Using environment variables
export API_BASE_URL=https://your-api.workers.dev
export API_KEY=your-api-key
node scripts/test-api.js
```

### Test Coverage

The API testing script validates:

- ✅ Health endpoint functionality
- ✅ CORS headers and preflight requests
- ✅ Authentication and authorization
- ✅ Chat completion request submission
- ✅ Queue status monitoring
- ✅ Result retrieval
- ✅ Rate limiting behavior
- ✅ Error handling and responses

### Example Output

```
[2023-01-01T12:00:00.000Z] Testing API at: https://your-api.workers.dev
[2023-01-01T12:00:00.000Z] Using API key: sk-abc123...

✓ Health Check Status: Expected 200, got 200
✓ Health Check Response: Expected healthy status, got healthy
✓ Health Check Performance: Response time: 245.67ms
✓ CORS Headers Present: Access-Control-Allow-Origin header found
✓ Missing Auth Header: Expected 401, got 401
✓ Invalid API Key: Expected 401, got 401
✓ Chat Completion Status: Expected 202, got 202
✓ Request ID Present: Request ID: req_abc123def456

============================================================
API TEST SUMMARY
============================================================
Total Tests: 15
Passed: 15
Failed: 0
Success Rate: 100.0%
Total Time: 12.34s
============================================================
```

## Performance Testing

### Load Testing

Use the load testing script to validate performance under load:

```bash
# Basic load test
node scripts/load-test.js \
  --url https://your-api.workers.dev \
  --api-key your-api-key \
  --concurrency 10 \
  --duration 60

# Spike test
node scripts/load-test.js \
  --url https://your-api.workers.dev \
  --api-key your-api-key \
  --test-type spike

# Endurance test
node scripts/load-test.js \
  --url https://your-api.workers.dev \
  --api-key your-api-key \
  --test-type endurance \
  --duration 600
```

### Performance Metrics

The load testing script measures:

- **Throughput**: Requests per second
- **Response Times**: Min, max, mean, median, 95th, 99th percentiles
- **Error Rates**: Success/failure ratios
- **Status Codes**: Distribution of HTTP response codes
- **Concurrency**: Behavior under concurrent load

### Example Output

```
================================================================================
LOAD TEST RESULTS
================================================================================

SUMMARY:
Total Requests: 1200
Successful: 1195
Failed: 5
Success Rate: 99.58%
Requests/sec: 20.15
Duration: 59.56s

RESPONSE TIMES (ms):
Min: 145.23
Max: 2341.67
Mean: 487.34
Median: 423.12
95th percentile: 892.45
99th percentile: 1456.78

STATUS CODES:
202: 1195
429: 3
500: 2

ERRORS:
rate_limit_exceeded: 3
processing_failed: 2
================================================================================
```

## Monitoring and Health Checks

### Continuous Monitoring

Use the monitoring script for continuous health monitoring:

```bash
# Start monitoring
node scripts/monitor.js \
  --url https://your-api.workers.dev \
  --api-key your-api-key \
  --interval 60

# Single health check
node scripts/monitor.js check \
  --url https://your-api.workers.dev

# View status report
node scripts/monitor.js status
```

### Monitoring Features

- **Health Checks**: Endpoint availability and response validation
- **Performance Monitoring**: Response times and error rates
- **Queue Metrics**: Queue depth and processing rates
- **Alert Generation**: Configurable thresholds and notifications
- **Uptime Tracking**: Service availability statistics

### Alert Configuration

Configure alerts via environment variables or command line:

```bash
node scripts/monitor.js \
  --url https://your-api.workers.dev \
  --api-key your-api-key \
  --response-time-threshold 5000 \
  --error-rate-threshold 5 \
  --queue-depth-threshold 100 \
  --alert-webhook https://hooks.slack.com/your/webhook
```

## CI/CD Integration

### GitHub Actions

Example workflow for automated testing:

```yaml
name: Test Suite

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    steps:
    - uses: actions/checkout@v3
    
    - name: Setup Node.js
      uses: actions/setup-node@v3
      with:
        node-version: '18'
        cache: 'npm'
    
    - name: Install dependencies
      run: npm ci
    
    - name: Run unit tests
      run: npm run test:unit
      env:
        OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
        JWT_SECRET: ${{ secrets.JWT_SECRET }}
    
    - name: Run integration tests
      run: npm run test:integration
      env:
        OPENAI_API_KEY: ${{ secrets.OPENAI_API_KEY }}
        JWT_SECRET: ${{ secrets.JWT_SECRET }}
    
    - name: Upload coverage
      uses: codecov/codecov-action@v3
      with:
        file: ./coverage/lcov.info
```

### Pre-deployment Testing

```yaml
  deploy-test:
    needs: test
    runs-on: ubuntu-latest
    
    steps:
    - name: Deploy to staging
      run: npm run deploy:staging
      env:
        CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
    
    - name: Test deployed API
      run: node scripts/test-api.js
      env:
        API_BASE_URL: ${{ secrets.STAGING_API_URL }}
        API_KEY: ${{ secrets.STAGING_API_KEY }}
    
    - name: Run load tests
      run: node scripts/load-test.js
      env:
        API_BASE_URL: ${{ secrets.STAGING_API_URL }}
        API_KEY: ${{ secrets.STAGING_API_KEY }}
```

## Troubleshooting

### Common Issues

#### 1. Test Environment Setup

**Problem**: Tests fail with "Missing environment variables"

**Solution**:
```bash
# Copy and configure test environment
cp .env.example .env.test
# Edit .env.test with required values
```

#### 2. Miniflare Configuration

**Problem**: "Cannot resolve module" errors

**Solution**:
```bash
# Ensure Miniflare is properly configured
npm install --save-dev miniflare @cloudflare/workers-types
```

#### 3. API Key Authentication

**Problem**: API tests fail with 401 errors

**Solution**:
```bash
# Verify API key is valid and has correct permissions
export API_KEY=your-valid-api-key
node scripts/test-api.js --url your-api-url
```

#### 4. Performance Test Timeouts

**Problem**: Load tests timeout or fail

**Solution**:
```bash
# Reduce concurrency and duration for initial testing
node scripts/load-test.js \
  --concurrency 5 \
  --duration 30 \
  --timeout 60
```

### Debug Mode

Enable debug mode for detailed logging:

```bash
# Enable debug mode
export DEBUG_MODE=true
export LOG_LEVEL=debug

# Run tests with verbose output
npm test -- --verbose
```

### Log Analysis

Check log files for detailed information:

```bash
# View test logs
cat monitoring.log

# View metrics
cat metrics.json | jq '.'
```

## Best Practices

### Test Organization

1. **Isolation**: Each test should be independent and not rely on other tests
2. **Mocking**: Use mocks for external dependencies in unit tests
3. **Data**: Use test-specific data that doesn't affect production
4. **Cleanup**: Clean up test data and resources after tests complete

### Performance Testing

1. **Gradual Load**: Start with low load and gradually increase
2. **Realistic Data**: Use realistic request payloads and patterns
3. **Environment**: Test in an environment similar to production
4. **Monitoring**: Monitor system resources during load tests

### API Testing

1. **Authentication**: Test both valid and invalid authentication scenarios
2. **Error Handling**: Verify proper error responses and status codes
3. **Rate Limiting**: Test rate limiting behavior and recovery
4. **CORS**: Validate CORS headers for browser compatibility

### Monitoring

1. **Thresholds**: Set realistic alert thresholds based on SLA requirements
2. **Frequency**: Balance monitoring frequency with resource usage
3. **Alerting**: Configure alerts for critical issues only
4. **Documentation**: Document alert procedures and escalation paths

### CI/CD Integration

1. **Fast Feedback**: Run quick tests first, slower tests later
2. **Parallel Execution**: Run independent tests in parallel
3. **Environment Parity**: Keep test environments similar to production
4. **Rollback**: Have automated rollback procedures for failed deployments

## Test Coverage Goals

- **Unit Tests**: 90%+ code coverage
- **Integration Tests**: All critical user journeys
- **Performance Tests**: All major endpoints under expected load
- **API Tests**: All public endpoints and error scenarios
- **Monitoring**: 24/7 availability and performance tracking

## Reporting

### Coverage Reports

```bash
# Generate coverage report
npm run test:coverage

# View HTML report
open coverage/lcov-report/index.html
```

### Performance Reports

```bash
# Generate performance report
node scripts/load-test.js --verbose > performance-report.txt

# View metrics
node scripts/monitor.js status > status-report.json
```

### Test Results

```bash
# Generate JUnit XML for CI
npm test -- --reporters=jest-junit

# View test results
cat test-results/junit.xml
```

This comprehensive testing guide ensures robust validation of the Cloudflare Workers OpenAI Queue system across all deployment scenarios and usage patterns.