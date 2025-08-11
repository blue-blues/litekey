#!/usr/bin/env node

/**
 * Load Testing Script for Cloudflare Workers OpenAI Queue System
 * 
 * This script performs comprehensive load testing to validate:
 * - Concurrent request handling
 * - Queue performance under load
 * - Rate limiting behavior
 * - System stability
 * - Response time distribution
 * - Error rates under stress
 */

const https = require('https');
const { performance } = require('perf_hooks');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

class LoadTester {
  constructor(config) {
    this.baseURL = config.baseURL;
    this.apiKey = config.apiKey;
    this.concurrency = config.concurrency || 10;
    this.duration = config.duration || 60; // seconds
    this.rampUp = config.rampUp || 10; // seconds
    this.verbose = config.verbose || false;
    this.timeout = config.timeout || 30000;
    
    this.stats = {
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      responseTimes: [],
      errorCounts: {},
      statusCodes: {},
      startTime: null,
      endTime: null
    };
  }

  /**
   * Make HTTP request with timing
   */
  async makeRequest(path, options = {}) {
    const url = new URL(path, this.baseURL);
    const requestOptions = {
      method: options.method || 'GET',
      headers: {
        'User-Agent': 'Load-Tester/1.0',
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
            success: res.statusCode >= 200 && res.statusCode < 400
          });
        });
      });

      req.on('error', (error) => {
        const endTime = performance.now();
        const responseTime = endTime - startTime;
        
        reject({
          error: error.message,
          responseTime,
          success: false
        });
      });

      req.on('timeout', () => {
        req.destroy();
        const endTime = performance.now();
        const responseTime = endTime - startTime;
        
        reject({
          error: 'Request timeout',
          responseTime,
          success: false
        });
      });

      if (options.body) {
        req.write(options.body);
      }
      
      req.end();
    });
  }

  /**
   * Generate test request payload
   */
  generateTestPayload(requestId) {
    return {
      model: 'gpt-3.5-turbo',
      messages: [
        {
          role: 'user',
          content: `Load test request ${requestId}. Please respond with a short acknowledgment.`
        }
      ],
      max_tokens: 50,
      temperature: 0.7
    };
  }

  /**
   * Execute single request
   */
  async executeRequest(requestId) {
    try {
      const payload = this.generateTestPayload(requestId);
      
      const response = await this.makeRequest('/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'X-Request-ID': `load-test-${requestId}`
        },
        body: JSON.stringify(payload)
      });
      
      this.recordResult(response, requestId);
      return response;
      
    } catch (error) {
      this.recordResult(error, requestId);
      return error;
    }
  }

  /**
   * Record test result
   */
  recordResult(result, requestId) {
    this.stats.totalRequests++;
    this.stats.responseTimes.push(result.responseTime);
    
    if (result.success) {
      this.stats.successfulRequests++;
    } else {
      this.stats.failedRequests++;
      
      const errorKey = result.error || `HTTP_${result.status}`;
      this.stats.errorCounts[errorKey] = (this.stats.errorCounts[errorKey] || 0) + 1;
    }
    
    if (result.status) {
      this.stats.statusCodes[result.status] = (this.stats.statusCodes[result.status] || 0) + 1;
    }
    
    if (this.verbose && requestId % 10 === 0) {
      console.log(`Completed ${requestId} requests...`);
    }
  }

  /**
   * Calculate statistics
   */
  calculateStats() {
    const responseTimes = this.stats.responseTimes.sort((a, b) => a - b);
    const totalTime = this.stats.endTime - this.stats.startTime;
    
    return {
      summary: {
        totalRequests: this.stats.totalRequests,
        successfulRequests: this.stats.successfulRequests,
        failedRequests: this.stats.failedRequests,
        successRate: (this.stats.successfulRequests / this.stats.totalRequests * 100).toFixed(2),
        requestsPerSecond: (this.stats.totalRequests / (totalTime / 1000)).toFixed(2),
        totalDuration: (totalTime / 1000).toFixed(2)
      },
      responseTimes: {
        min: Math.min(...responseTimes).toFixed(2),
        max: Math.max(...responseTimes).toFixed(2),
        mean: (responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length).toFixed(2),
        median: responseTimes[Math.floor(responseTimes.length / 2)].toFixed(2),
        p95: responseTimes[Math.floor(responseTimes.length * 0.95)].toFixed(2),
        p99: responseTimes[Math.floor(responseTimes.length * 0.99)].toFixed(2)
      },
      statusCodes: this.stats.statusCodes,
      errors: this.stats.errorCounts
    };
  }

  /**
   * Run load test with gradual ramp-up
   */
  async runLoadTest() {
    console.log(`Starting load test...`);
    console.log(`Target: ${this.baseURL}`);
    console.log(`Concurrency: ${this.concurrency}`);
    console.log(`Duration: ${this.duration}s`);
    console.log(`Ramp-up: ${this.rampUp}s`);
    console.log('');
    
    this.stats.startTime = performance.now();
    
    const workers = [];
    const rampUpInterval = (this.rampUp * 1000) / this.concurrency;
    
    // Start workers with ramp-up
    for (let i = 0; i < this.concurrency; i++) {
      setTimeout(() => {
        const worker = this.createWorker(i);
        workers.push(worker);
      }, i * rampUpInterval);
    }
    
    // Wait for test duration
    await new Promise(resolve => setTimeout(resolve, (this.rampUp + this.duration) * 1000));
    
    // Stop all workers
    workers.forEach(worker => {
      if (worker && !worker.terminated) {
        worker.terminate();
      }
    });
    
    this.stats.endTime = performance.now();
    
    // Calculate and display results
    const results = this.calculateStats();
    this.displayResults(results);
    
    return results;
  }

  /**
   * Create worker thread for concurrent requests
   */
  createWorker(workerId) {
    if (isMainThread) {
      const worker = new Worker(__filename, {
        workerData: {
          baseURL: this.baseURL,
          apiKey: this.apiKey,
          workerId,
          duration: this.duration,
          timeout: this.timeout
        }
      });
      
      worker.on('message', (result) => {
        this.recordResult(result, result.requestId);
      });
      
      worker.on('error', (error) => {
        console.error(`Worker ${workerId} error:`, error);
      });
      
      return worker;
    }
  }

  /**
   * Display test results
   */
  displayResults(results) {
    console.log('\n' + '='.repeat(80));
    console.log('LOAD TEST RESULTS');
    console.log('='.repeat(80));
    
    console.log('\nSUMMARY:');
    console.log(`Total Requests: ${results.summary.totalRequests}`);
    console.log(`Successful: ${results.summary.successfulRequests}`);
    console.log(`Failed: ${results.summary.failedRequests}`);
    console.log(`Success Rate: ${results.summary.successRate}%`);
    console.log(`Requests/sec: ${results.summary.requestsPerSecond}`);
    console.log(`Duration: ${results.summary.totalDuration}s`);
    
    console.log('\nRESPONSE TIMES (ms):');
    console.log(`Min: ${results.responseTimes.min}`);
    console.log(`Max: ${results.responseTimes.max}`);
    console.log(`Mean: ${results.responseTimes.mean}`);
    console.log(`Median: ${results.responseTimes.median}`);
    console.log(`95th percentile: ${results.responseTimes.p95}`);
    console.log(`99th percentile: ${results.responseTimes.p99}`);
    
    console.log('\nSTATUS CODES:');
    Object.entries(results.statusCodes).forEach(([code, count]) => {
      console.log(`${code}: ${count}`);
    });
    
    if (Object.keys(results.errors).length > 0) {
      console.log('\nERRORS:');
      Object.entries(results.errors).forEach(([error, count]) => {
        console.log(`${error}: ${count}`);
      });
    }
    
    console.log('\n' + '='.repeat(80));
  }

  /**
   * Run spike test
   */
  async runSpikeTest(spikeMultiplier = 5, spikeDuration = 30) {
    console.log(`Running spike test (${spikeMultiplier}x load for ${spikeDuration}s)...`);
    
    const originalConcurrency = this.concurrency;
    const originalDuration = this.duration;
    
    this.concurrency = this.concurrency * spikeMultiplier;
    this.duration = spikeDuration;
    this.rampUp = 5; // Quick ramp-up for spike
    
    const results = await this.runLoadTest();
    
    // Restore original settings
    this.concurrency = originalConcurrency;
    this.duration = originalDuration;
    
    return results;
  }

  /**
   * Run endurance test
   */
  async runEnduranceTest(enduranceDuration = 300) {
    console.log(`Running endurance test (${enduranceDuration}s)...`);
    
    const originalDuration = this.duration;
    this.duration = enduranceDuration;
    
    const results = await this.runLoadTest();
    
    // Restore original duration
    this.duration = originalDuration;
    
    return results;
  }
}

// Worker thread code
if (!isMainThread) {
  const { baseURL, apiKey, workerId, duration, timeout } = workerData;
  
  async function workerLoop() {
    const startTime = Date.now();
    let requestId = 0;
    
    while (Date.now() - startTime < duration * 1000) {
      try {
        const result = await makeWorkerRequest(requestId++);
        parentPort.postMessage({ ...result, requestId: `${workerId}-${requestId}` });
        
        // Small delay to prevent overwhelming
        await new Promise(resolve => setTimeout(resolve, 100));
        
      } catch (error) {
        parentPort.postMessage({
          error: error.message,
          success: false,
          responseTime: 0,
          requestId: `${workerId}-${requestId}`
        });
      }
    }
  }
  
  async function makeWorkerRequest(requestId) {
    const url = new URL('/v1/chat/completions', baseURL);
    const payload = JSON.stringify({
      model: 'gpt-3.5-turbo',
      messages: [
        {
          role: 'user',
          content: `Worker ${workerId} request ${requestId}`
        }
      ],
      max_tokens: 20
    });
    
    const requestOptions = {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        'User-Agent': 'Load-Tester-Worker/1.0'
      },
      timeout
    };

    return new Promise((resolve, reject) => {
      const startTime = performance.now();
      
      const req = https.request(url, requestOptions, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          const endTime = performance.now();
          resolve({
            status: res.statusCode,
            responseTime: endTime - startTime,
            success: res.statusCode >= 200 && res.statusCode < 400
          });
        });
      });

      req.on('error', reject);
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('timeout'));
      });

      req.write(payload);
      req.end();
    });
  }
  
  workerLoop().catch(console.error);
}

// CLI interface
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    baseURL: null,
    apiKey: null,
    concurrency: 10,
    duration: 60,
    rampUp: 10,
    verbose: false,
    timeout: 30000,
    testType: 'load'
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
      case '--concurrency':
      case '-c':
        config.concurrency = parseInt(args[++i]);
        break;
      case '--duration':
      case '-d':
        config.duration = parseInt(args[++i]);
        break;
      case '--ramp-up':
      case '-r':
        config.rampUp = parseInt(args[++i]);
        break;
      case '--test-type':
      case '-t':
        config.testType = args[++i];
        break;
      case '--verbose':
      case '-v':
        config.verbose = true;
        break;
      case '--timeout':
        config.timeout = parseInt(args[++i]) * 1000;
        break;
      case '--help':
      case '-h':
        console.log(`
Load Testing Script for Cloudflare Workers OpenAI Queue

Usage: node load-test.js [options]

Options:
  -u, --url <url>           Base URL of the API (required)
  -k, --api-key <key>       API key for authentication (required)
  -c, --concurrency <num>   Number of concurrent users (default: 10)
  -d, --duration <sec>      Test duration in seconds (default: 60)
  -r, --ramp-up <sec>       Ramp-up time in seconds (default: 10)
  -t, --test-type <type>    Test type: load, spike, endurance (default: load)
  -v, --verbose             Enable verbose logging
  --timeout <sec>           Request timeout in seconds (default: 30)
  -h, --help                Show this help message

Test Types:
  load        Standard load test with gradual ramp-up
  spike       Spike test with sudden load increase
  endurance   Long-running endurance test

Examples:
  node load-test.js --url https://api.example.com --api-key your-key
  node load-test.js -u https://api.example.com -k your-key -c 20 -d 120
  node load-test.js -u https://api.example.com -k your-key -t spike
  node load-test.js -u https://api.example.com -k your-key -t endurance -d 600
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
  
  if (!config.apiKey) {
    console.error('Error: API key is required. Use --api-key or set API_KEY environment variable.');
    process.exit(1);
  }
  
  return config;
}

// Main execution
async function main() {
  if (!isMainThread) return;
  
  try {
    const config = parseArgs();
    const tester = new LoadTester(config);
    
    let results;
    
    switch (config.testType) {
      case 'spike':
        results = await tester.runSpikeTest();
        break;
      case 'endurance':
        results = await tester.runEnduranceTest();
        break;
      case 'load':
      default:
        results = await tester.runLoadTest();
        break;
    }
    
    // Exit with error code if success rate is below threshold
    const successRate = parseFloat(results.summary.successRate);
    if (successRate < 95) {
      console.log(`\nWarning: Success rate (${successRate}%) below 95% threshold`);
      process.exit(1);
    }
    
    process.exit(0);
    
  } catch (error) {
    console.error('Load test execution failed:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { LoadTester };