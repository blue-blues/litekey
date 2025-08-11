#!/usr/bin/env node

/**
 * API Testing Script for Deployed Cloudflare Workers OpenAI Queue System
 * 
 * This script tests the deployed API endpoints with real authentication
 * and validates complete functionality including:
 * - Health checks
 * - Authentication
 * - Chat completion requests
 * - Queue status monitoring
 * - Result retrieval
 * - Error handling
 * - Rate limiting
 * - CORS headers
 */

const https = require('https');
const { performance } = require('perf_hooks');

class APITester {
  constructor(config) {
    this.baseURL = config.baseURL;
    this.apiKey = config.apiKey;
    this.verbose = config.verbose || false;
    this.timeout = config.timeout || 30000;
    this.results = {
      passed: 0,
      failed: 0,
      tests: []
    };
  }

  /**
   * Make HTTP request with proper error handling
   */
  async makeRequest(path, options = {}) {
    const url = new URL(path, this.baseURL);
    const requestOptions = {
      method: options.method || 'GET',
      headers: {
        'User-Agent': 'API-Tester/1.0',
        ...options.headers
      },
      timeout: this.timeout
    };

    if (options.body) {
      requestOptions.headers['Content-Type'] = 'application/json';
      requestOptions.headers['Content-Length'] = Buffer.byteLength(options.body);
    }

    return new Promise((resolve, reject) => {
      const startTime = performance.now();
      
      const req = https.request(url, requestOptions, (res) => {
        let data = '';
        
        res.on('data', (chunk) => {
          data += chunk;
        });
        
        res.on('end', () => {
          const endTime = performance.now();
          const responseTime = endTime - startTime;
          
          let parsedData;
          try {
            parsedData = data ? JSON.parse(data) : null;
          } catch (e) {
            parsedData = data;
          }
          
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data: parsedData,
            responseTime,
            rawData: data
          });
        });
      });

      req.on('error', (error) => {
        reject(error);
      });

      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Request timeout'));
      });

      if (options.body) {
        req.write(options.body);
      }
      
      req.end();
    });
  }

  /**
   * Log test results
   */
  log(message, type = 'info') {
    const timestamp = new Date().toISOString();
    const colors = {
      info: '\x1b[36m',    // Cyan
      success: '\x1b[32m', // Green
      error: '\x1b[31m',   // Red
      warning: '\x1b[33m', // Yellow
      reset: '\x1b[0m'
    };
    
    if (this.verbose || type !== 'info') {
      console.log(`${colors[type]}[${timestamp}] ${message}${colors.reset}`);
    }
  }

  /**
   * Assert test condition
   */
  assert(condition, testName, message) {
    const result = {
      name: testName,
      passed: !!condition,
      message: message || (condition ? 'Passed' : 'Failed'),
      timestamp: new Date().toISOString()
    };

    this.results.tests.push(result);
    
    if (condition) {
      this.results.passed++;
      this.log(`✓ ${testName}: ${result.message}`, 'success');
    } else {
      this.results.failed++;
      this.log(`✗ ${testName}: ${result.message}`, 'error');
    }
    
    return condition;
  }

  /**
   * Test health endpoint
   */
  async testHealth() {
    this.log('Testing health endpoint...', 'info');
    
    try {
      const response = await this.makeRequest('/health');
      
      this.assert(
        response.status === 200,
        'Health Check Status',
        `Expected 200, got ${response.status}`
      );
      
      this.assert(
        response.data && response.data.status === 'healthy',
        'Health Check Response',
        `Expected healthy status, got ${response.data?.status}`
      );
      
      this.assert(
        response.responseTime < 5000,
        'Health Check Performance',
        `Response time: ${response.responseTime.toFixed(2)}ms`
      );
      
      // Check CORS headers
      this.assert(
        response.headers['access-control-allow-origin'],
        'CORS Headers Present',
        'Access-Control-Allow-Origin header found'
      );
      
    } catch (error) {
      this.assert(false, 'Health Check Request', `Request failed: ${error.message}`);
    }
  }

  /**
   * Test authentication
   */
  async testAuthentication() {
    this.log('Testing authentication...', 'info');
    
    // Test without API key
    try {
      const response = await this.makeRequest('/v1/chat/completions', {
        method: 'POST',
        body: JSON.stringify({
          model: 'gpt-3.5-turbo',
          messages: [{ role: 'user', content: 'test' }]
        })
      });
      
      this.assert(
        response.status === 401,
        'Missing Auth Header',
        `Expected 401, got ${response.status}`
      );
      
    } catch (error) {
      this.assert(false, 'Missing Auth Test', `Request failed: ${error.message}`);
    }
    
    // Test with invalid API key
    try {
      const response = await this.makeRequest('/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer invalid-key'
        },
        body: JSON.stringify({
          model: 'gpt-3.5-turbo',
          messages: [{ role: 'user', content: 'test' }]
        })
      });
      
      this.assert(
        response.status === 401,
        'Invalid API Key',
        `Expected 401, got ${response.status}`
      );
      
    } catch (error) {
      this.assert(false, 'Invalid Auth Test', `Request failed: ${error.message}`);
    }
  }

  /**
   * Test chat completion request
   */
  async testChatCompletion() {
    this.log('Testing chat completion...', 'info');
    
    if (!this.apiKey) {
      this.assert(false, 'Chat Completion', 'No API key provided');
      return null;
    }
    
    try {
      const requestBody = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Say "Hello, API test!" and nothing else.' }
        ],
        max_tokens: 10,
        temperature: 0
      };
      
      const response = await this.makeRequest('/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'X-Queue-Priority': '5'
        },
        body: JSON.stringify(requestBody)
      });
      
      this.assert(
        response.status === 202,
        'Chat Completion Status',
        `Expected 202, got ${response.status}`
      );
      
      this.assert(
        response.data && response.data.request_id,
        'Request ID Present',
        `Request ID: ${response.data?.request_id}`
      );
      
      this.assert(
        response.data && typeof response.data.queue_position === 'number',
        'Queue Position Present',
        `Queue position: ${response.data?.queue_position}`
      );
      
      this.assert(
        response.data && response.data.status_url,
        'Status URL Present',
        'Status URL provided'
      );
      
      this.assert(
        response.data && response.data.result_url,
        'Result URL Present',
        'Result URL provided'
      );
      
      return response.data;
      
    } catch (error) {
      this.assert(false, 'Chat Completion Request', `Request failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Test request status monitoring
   */
  async testRequestStatus(requestInfo) {
    if (!requestInfo || !requestInfo.request_id) {
      this.assert(false, 'Request Status', 'No request ID available');
      return null;
    }
    
    this.log(`Testing request status for ${requestInfo.request_id}...`, 'info');
    
    try {
      const response = await this.makeRequest(`/v1/status/${requestInfo.request_id}`, {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      });
      
      this.assert(
        response.status === 200,
        'Status Check Status',
        `Expected 200, got ${response.status}`
      );
      
      this.assert(
        response.data && response.data.request_id === requestInfo.request_id,
        'Status Request ID Match',
        'Request ID matches'
      );
      
      this.assert(
        response.data && ['queued', 'processing', 'completed', 'failed'].includes(response.data.status),
        'Valid Status Value',
        `Status: ${response.data?.status}`
      );
      
      return response.data;
      
    } catch (error) {
      this.assert(false, 'Request Status Check', `Request failed: ${error.message}`);
      return null;
    }
  }

  /**
   * Test result retrieval
   */
  async testResultRetrieval(requestInfo, maxWaitTime = 60000) {
    if (!requestInfo || !requestInfo.request_id) {
      this.assert(false, 'Result Retrieval', 'No request ID available');
      return;
    }
    
    this.log(`Testing result retrieval for ${requestInfo.request_id}...`, 'info');
    
    const startTime = Date.now();
    let status = null;
    
    // Poll for completion
    while (Date.now() - startTime < maxWaitTime) {
      try {
        status = await this.testRequestStatus(requestInfo);
        
        if (status && (status.status === 'completed' || status.status === 'failed')) {
          break;
        }
        
        // Wait before next poll
        await new Promise(resolve => setTimeout(resolve, 2000));
        
      } catch (error) {
        this.log(`Status polling error: ${error.message}`, 'warning');
        break;
      }
    }
    
    if (!status || (status.status !== 'completed' && status.status !== 'failed')) {
      this.assert(false, 'Request Completion', 'Request did not complete within timeout');
      return;
    }
    
    // Test result retrieval
    try {
      const response = await this.makeRequest(`/v1/result/${requestInfo.request_id}`, {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      });
      
      this.assert(
        response.status === 200,
        'Result Retrieval Status',
        `Expected 200, got ${response.status}`
      );
      
      if (status.status === 'completed') {
        this.assert(
          response.data && response.data.result,
          'Result Data Present',
          'Completion result found'
        );
        
        this.assert(
          response.data && response.data.metadata,
          'Result Metadata Present',
          'Processing metadata found'
        );
        
        // Validate OpenAI response structure
        if (response.data.result) {
          this.assert(
            response.data.result.choices && Array.isArray(response.data.result.choices),
            'OpenAI Response Structure',
            'Valid OpenAI response format'
          );
        }
      } else {
        this.assert(
          response.data && response.data.error,
          'Error Information Present',
          'Error details provided for failed request'
        );
      }
      
    } catch (error) {
      this.assert(false, 'Result Retrieval Request', `Request failed: ${error.message}`);
    }
  }

  /**
   * Test queue status endpoint
   */
  async testQueueStatus() {
    this.log('Testing queue status...', 'info');
    
    if (!this.apiKey) {
      this.assert(false, 'Queue Status', 'No API key provided');
      return;
    }
    
    try {
      const response = await this.makeRequest('/v1/queue/status', {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      });
      
      this.assert(
        response.status === 200,
        'Queue Status Status',
        `Expected 200, got ${response.status}`
      );
      
      this.assert(
        response.data && typeof response.data.queue_depth === 'number',
        'Queue Depth Present',
        `Queue depth: ${response.data?.queue_depth}`
      );
      
      this.assert(
        response.data && response.data.average_wait_time !== undefined,
        'Average Wait Time Present',
        `Average wait: ${response.data?.average_wait_time}s`
      );
      
    } catch (error) {
      this.assert(false, 'Queue Status Request', `Request failed: ${error.message}`);
    }
  }

  /**
   * Test rate limiting
   */
  async testRateLimiting() {
    this.log('Testing rate limiting...', 'info');
    
    if (!this.apiKey) {
      this.assert(false, 'Rate Limiting', 'No API key provided');
      return;
    }
    
    // Make multiple rapid requests to trigger rate limiting
    const requests = [];
    for (let i = 0; i < 5; i++) {
      requests.push(
        this.makeRequest('/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.apiKey}`
          },
          body: JSON.stringify({
            model: 'gpt-3.5-turbo',
            messages: [{ role: 'user', content: `Test ${i}` }]
          })
        })
      );
    }
    
    try {
      const responses = await Promise.all(requests);
      
      // Check for rate limit headers
      const firstResponse = responses[0];
      this.assert(
        firstResponse.headers['x-ratelimit-limit'],
        'Rate Limit Headers',
        'Rate limit headers present'
      );
      
      // Check if any requests were rate limited
      const rateLimitedResponses = responses.filter(r => r.status === 429);
      this.log(`Rate limited responses: ${rateLimitedResponses.length}/5`, 'info');
      
    } catch (error) {
      this.assert(false, 'Rate Limiting Test', `Request failed: ${error.message}`);
    }
  }

  /**
   * Test error handling
   */
  async testErrorHandling() {
    this.log('Testing error handling...', 'info');
    
    if (!this.apiKey) {
      this.assert(false, 'Error Handling', 'No API key provided');
      return;
    }
    
    // Test invalid request body
    try {
      const response = await this.makeRequest('/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: 'invalid-model',
          messages: 'invalid-messages'
        })
      });
      
      this.assert(
        response.status >= 400 && response.status < 500,
        'Invalid Request Handling',
        `Expected 4xx, got ${response.status}`
      );
      
      this.assert(
        response.data && response.data.error,
        'Error Response Format',
        'Error object present in response'
      );
      
      this.assert(
        response.data.error && response.data.error.type,
        'Error Type Present',
        `Error type: ${response.data.error?.type}`
      );
      
    } catch (error) {
      this.assert(false, 'Error Handling Test', `Request failed: ${error.message}`);
    }
  }

  /**
   * Test CORS headers
   */
  async testCORS() {
    this.log('Testing CORS headers...', 'info');
    
    try {
      const response = await this.makeRequest('/v1/chat/completions', {
        method: 'OPTIONS',
        headers: {
          'Origin': 'https://example.com',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Authorization, Content-Type'
        }
      });
      
      this.assert(
        response.status === 200 || response.status === 204,
        'CORS Preflight Status',
        `Expected 200/204, got ${response.status}`
      );
      
      this.assert(
        response.headers['access-control-allow-origin'],
        'CORS Allow Origin',
        'Access-Control-Allow-Origin header present'
      );
      
      this.assert(
        response.headers['access-control-allow-methods'],
        'CORS Allow Methods',
        'Access-Control-Allow-Methods header present'
      );
      
      this.assert(
        response.headers['access-control-allow-headers'],
        'CORS Allow Headers',
        'Access-Control-Allow-Headers header present'
      );
      
    } catch (error) {
      this.assert(false, 'CORS Test', `Request failed: ${error.message}`);
    }
  }

  /**
   * Run all tests
   */
  async runAllTests() {
    this.log('Starting API tests...', 'info');
    const startTime = performance.now();
    
    // Basic connectivity and health
    await this.testHealth();
    await this.testCORS();
    
    // Authentication
    await this.testAuthentication();
    
    // Core functionality (only if API key provided)
    if (this.apiKey) {
      await this.testQueueStatus();
      
      // Submit a request and test the full flow
      const requestInfo = await this.testChatCompletion();
      if (requestInfo) {
        await this.testResultRetrieval(requestInfo);
      }
      
      // Rate limiting and error handling
      await this.testRateLimiting();
    }
    
    await this.testErrorHandling();
    
    const endTime = performance.now();
    const totalTime = endTime - startTime;
    
    // Print summary
    this.printSummary(totalTime);
  }

  /**
   * Print test summary
   */
  printSummary(totalTime) {
    console.log('\n' + '='.repeat(60));
    console.log('API TEST SUMMARY');
    console.log('='.repeat(60));
    console.log(`Total Tests: ${this.results.passed + this.results.failed}`);
    console.log(`Passed: \x1b[32m${this.results.passed}\x1b[0m`);
    console.log(`Failed: \x1b[31m${this.results.failed}\x1b[0m`);
    console.log(`Success Rate: ${((this.results.passed / (this.results.passed + this.results.failed)) * 100).toFixed(1)}%`);
    console.log(`Total Time: ${(totalTime / 1000).toFixed(2)}s`);
    console.log('='.repeat(60));
    
    if (this.results.failed > 0) {
      console.log('\nFAILED TESTS:');
      this.results.tests
        .filter(test => !test.passed)
        .forEach(test => {
          console.log(`\x1b[31m✗ ${test.name}: ${test.message}\x1b[0m`);
        });
    }
    
    console.log('\n');
  }
}

// CLI interface
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    baseURL: null,
    apiKey: null,
    verbose: false,
    timeout: 30000
  };
  
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--url':
      case '-u':
        config.baseURL = args[++i];
        break;
      case '--api-key':
      case '-k':
        config.apiKey = args[++i];
        break;
      case '--verbose':
      case '-v':
        config.verbose = true;
        break;
      case '--timeout':
      case '-t':
        config.timeout = parseInt(args[++i]) * 1000;
        break;
      case '--help':
      case '-h':
        console.log(`
API Testing Script for Cloudflare Workers OpenAI Queue

Usage: node test-api.js [options]

Options:
  -u, --url <url>        Base URL of the API (required)
  -k, --api-key <key>    API key for authentication (optional)
  -v, --verbose          Enable verbose logging
  -t, --timeout <sec>    Request timeout in seconds (default: 30)
  -h, --help             Show this help message

Examples:
  node test-api.js --url https://api.example.com
  node test-api.js --url https://api.example.com --api-key your-key --verbose
  
Environment Variables:
  API_BASE_URL          Base URL of the API
  API_KEY               API key for authentication
`);
        process.exit(0);
        break;
    }
  }
  
  // Check environment variables
  config.baseURL = config.baseURL || process.env.API_BASE_URL;
  config.apiKey = config.apiKey || process.env.API_KEY;
  
  if (!config.baseURL) {
    console.error('Error: Base URL is required. Use --url or set API_BASE_URL environment variable.');
    process.exit(1);
  }
  
  return config;
}

// Main execution
async function main() {
  try {
    const config = parseArgs();
    const tester = new APITester(config);
    
    console.log(`Testing API at: ${config.baseURL}`);
    if (config.apiKey) {
      console.log(`Using API key: ${config.apiKey.substring(0, 8)}...`);
    } else {
      console.log('No API key provided - some tests will be skipped');
    }
    console.log('');
    
    await tester.runAllTests();
    
    // Exit with error code if tests failed
    process.exit(tester.results.failed > 0 ? 1 : 0);
    
  } catch (error) {
    console.error('Test execution failed:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { APITester };