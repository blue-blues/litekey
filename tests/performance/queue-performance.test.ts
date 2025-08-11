import { QueueCoordinator } from '../../src/queue-coordinator';
import { OpenAIInterface } from '../../src/openai-interface';
import { AuthService, RateLimiter } from '../../src/auth';
import { QueueItem, ChatCompletionRequest, Env } from '../../src/types';

// Mock environment for performance testing
const createMockEnv = (): Env => ({
  ENVIRONMENT: 'development',
  SAMURAI_API_URL: 'https://api.samurai.test',
  SAMURAI_API_KEY: 'test-samurai-key',
  LOG_LEVEL: 'error', // Reduce logging for performance tests
  ENABLE_METRICS: 'true',
  API_KEYS: {
    get: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn()
  } as any,
  RESULTS: {
    get: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn()
  } as any,
  RATE_LIMITS: {
    get: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn()
  } as any,
  OPENAI_QUEUE: {
    send: jest.fn(),
    sendBatch: jest.fn()
  } as any,
  OPENAI_DLQ: {
    send: jest.fn(),
    sendBatch: jest.fn()
  } as any,
  QUEUE_COORDINATOR: {
    get: jest.fn(),
    newUniqueId: jest.fn(),
    idFromName: jest.fn(),
    idFromString: jest.fn()
  } as any,
  JWT_SECRET: 'test-jwt-secret',
  ENCRYPTION_KEY: 'test-encryption-key'
});

// Mock DurableObjectState for performance testing
const createMockState = () => ({
  storage: {
    get: jest.fn().mockResolvedValue(null),
    put: jest.fn().mockResolvedValue(undefined),
    delete: jest.fn().mockResolvedValue(true),
    list: jest.fn().mockResolvedValue(new Map())
  },
  waitUntil: jest.fn(),
  id: { toString: () => 'test-id' }
});

// Performance measurement utilities
class PerformanceTimer {
  private startTime: number = 0;
  private endTime: number = 0;

  start(): void {
    this.startTime = performance.now();
  }

  stop(): number {
    this.endTime = performance.now();
    return this.endTime - this.startTime;
  }

  getDuration(): number {
    return this.endTime - this.startTime;
  }
}

class PerformanceMetrics {
  private measurements: number[] = [];

  addMeasurement(duration: number): void {
    this.measurements.push(duration);
  }

  getAverage(): number {
    return this.measurements.reduce((sum, val) => sum + val, 0) / this.measurements.length;
  }

  getMedian(): number {
    const sorted = [...this.measurements].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  }

  getPercentile(percentile: number): number {
    const sorted = [...this.measurements].sort((a, b) => a - b);
    const index = Math.ceil((percentile / 100) * sorted.length) - 1;
    return sorted[Math.max(0, index)];
  }

  getMin(): number {
    return Math.min(...this.measurements);
  }

  getMax(): number {
    return Math.max(...this.measurements);
  }

  getCount(): number {
    return this.measurements.length;
  }

  getThroughput(durationMs: number): number {
    return (this.measurements.length / durationMs) * 1000; // operations per second
  }
}

describe('Queue Performance Tests', () => {
  let mockEnv: Env;
  let mockState: any;
  let coordinator: QueueCoordinator;
  let openaiInterface: OpenAIInterface;

  beforeEach(() => {
    jest.clearAllMocks();
    mockEnv = createMockEnv();
    mockState = createMockState();
    coordinator = new QueueCoordinator(mockState, mockEnv);
    openaiInterface = new OpenAIInterface(mockEnv);

    // Disable console logging for performance tests
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Queue Coordinator Performance', () => {
    it('should handle high-volume enqueue operations efficiently', async () => {
      const metrics = new PerformanceMetrics();
      const timer = new PerformanceTimer();
      const numRequests = 1000;

      timer.start();

      const promises: Promise<void>[] = [];
      for (let i = 0; i < numRequests; i++) {
        const queueItem: QueueItem = {
          requestId: `req_${i.toString().padStart(6, '0')}`,
          clientId: `client_${i % 10}`, // 10 different clients
          status: 'queued',
          queuedAt: Date.now(),
          retryCount: 0,
          priority: Math.floor(Math.random() * 10) + 1
        };

        const itemTimer = new PerformanceTimer();
        itemTimer.start();

        const promise = coordinator['handleEnqueue']({
          json: () => Promise.resolve(queueItem)
        }).then(() => {
          metrics.addMeasurement(itemTimer.stop());
        });

        promises.push(promise);
      }

      await Promise.all(promises);
      const totalDuration = timer.stop();

      // Performance assertions
      expect(metrics.getCount()).toBe(numRequests);
      expect(metrics.getAverage()).toBeLessThan(10); // Average < 10ms per operation
      expect(metrics.getPercentile(95)).toBeLessThan(50); // 95th percentile < 50ms
      expect(metrics.getThroughput(totalDuration)).toBeGreaterThan(100); // > 100 ops/sec

      console.log(`Enqueue Performance:
        - Total requests: ${numRequests}
        - Total duration: ${totalDuration.toFixed(2)}ms
        - Average: ${metrics.getAverage().toFixed(2)}ms
        - Median: ${metrics.getMedian().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms
        - Throughput: ${metrics.getThroughput(totalDuration).toFixed(2)} ops/sec`);
    });

    it('should efficiently handle queue position calculations', async () => {
      const metrics = new PerformanceMetrics();
      const numItems = 500;

      // Pre-populate queue with items
      for (let i = 0; i < numItems; i++) {
        const queueItem: QueueItem = {
          requestId: `req_${i.toString().padStart(6, '0')}`,
          clientId: `client_${i % 10}`,
          status: 'queued',
          queuedAt: Date.now() - (numItems - i) * 1000, // Stagger queue times
          retryCount: 0,
          priority: Math.floor(Math.random() * 10) + 1
        };

        coordinator['requestQueue'].set(queueItem.requestId, queueItem);
      }

      // Measure queue position calculation performance
      for (let i = 0; i < 100; i++) {
        const requestId = `req_${i.toString().padStart(6, '0')}`;
        const timer = new PerformanceTimer();
        
        timer.start();
        coordinator['calculateQueuePosition'](requestId);
        metrics.addMeasurement(timer.stop());
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(5); // Average < 5ms
      expect(metrics.getPercentile(95)).toBeLessThan(20); // 95th percentile < 20ms

      console.log(`Queue Position Calculation Performance:
        - Queue size: ${numItems}
        - Average: ${metrics.getAverage().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms`);
    });

    it('should handle concurrent dequeue operations efficiently', async () => {
      const metrics = new PerformanceMetrics();
      const numItems = 100;

      // Pre-populate queue
      for (let i = 0; i < numItems; i++) {
        const queueItem: QueueItem = {
          requestId: `req_${i.toString().padStart(6, '0')}`,
          clientId: `client_${i % 10}`,
          status: 'queued',
          queuedAt: Date.now(),
          retryCount: 0,
          priority: Math.floor(Math.random() * 10) + 1
        };

        coordinator['requestQueue'].set(queueItem.requestId, queueItem);
      }

      // Simulate concurrent dequeue attempts
      const promises: Promise<void>[] = [];
      for (let i = 0; i < 50; i++) {
        const timer = new PerformanceTimer();
        timer.start();

        const promise = coordinator['handleDequeue']({}).then(() => {
          metrics.addMeasurement(timer.stop());
        });

        promises.push(promise);
      }

      await Promise.all(promises);

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(15); // Average < 15ms
      expect(metrics.getPercentile(95)).toBeLessThan(50); // 95th percentile < 50ms

      console.log(`Dequeue Performance:
        - Average: ${metrics.getAverage().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms`);
    });

    it('should efficiently handle status queries', async () => {
      const metrics = new PerformanceMetrics();
      const numItems = 1000;

      // Pre-populate queue
      for (let i = 0; i < numItems; i++) {
        const queueItem: QueueItem = {
          requestId: `req_${i.toString().padStart(6, '0')}`,
          clientId: `client_${i % 10}`,
          status: i % 4 === 0 ? 'processing' : 'queued',
          queuedAt: Date.now(),
          retryCount: 0,
          priority: Math.floor(Math.random() * 10) + 1
        };

        coordinator['requestQueue'].set(queueItem.requestId, queueItem);
      }

      // Measure status query performance
      for (let i = 0; i < 200; i++) {
        const requestId = `req_${i.toString().padStart(6, '0')}`;
        const timer = new PerformanceTimer();
        
        timer.start();
        await coordinator['handleStatus']({
          url: `https://test.com/status?requestId=${requestId}`
        });
        metrics.addMeasurement(timer.stop());
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(10); // Average < 10ms
      expect(metrics.getPercentile(95)).toBeLessThan(30); // 95th percentile < 30ms

      console.log(`Status Query Performance:
        - Queue size: ${numItems}
        - Average: ${metrics.getAverage().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms`);
    });
  });

  describe('OpenAI Interface Performance', () => {
    it('should validate requests efficiently at scale', async () => {
      const metrics = new PerformanceMetrics();
      const numRequests = 1000;

      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Hello, how are you today?' }
        ],
        temperature: 0.7,
        max_tokens: 100
      };

      for (let i = 0; i < numRequests; i++) {
        const timer = new PerformanceTimer();
        
        timer.start();
        openaiInterface.validateChatCompletionRequest(validRequest);
        metrics.addMeasurement(timer.stop());
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(1); // Average < 1ms
      expect(metrics.getPercentile(95)).toBeLessThan(5); // 95th percentile < 5ms

      console.log(`Request Validation Performance:
        - Total validations: ${numRequests}
        - Average: ${metrics.getAverage().toFixed(3)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(3)}ms`);
    });

    it('should generate request IDs efficiently', async () => {
      const metrics = new PerformanceMetrics();
      const numIds = 10000;
      const generatedIds = new Set<string>();

      for (let i = 0; i < numIds; i++) {
        const timer = new PerformanceTimer();
        
        timer.start();
        const requestId = openaiInterface.generateRequestId();
        metrics.addMeasurement(timer.stop());
        
        generatedIds.add(requestId);
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(0.1); // Average < 0.1ms
      expect(generatedIds.size).toBe(numIds); // All IDs should be unique

      console.log(`Request ID Generation Performance:
        - Total IDs: ${numIds}
        - Unique IDs: ${generatedIds.size}
        - Average: ${metrics.getAverage().toFixed(3)}ms`);
    });

    it('should sanitize requests efficiently', async () => {
      const metrics = new PerformanceMetrics();
      const numRequests = 1000;

      const unsafeRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'user',
            content: 'Hello <script>alert("xss")</script> world! This is a test message with some potentially unsafe content.',
            name: 'user<>name'
          }
        ],
        user: 'javascript:alert("xss")'
      };

      for (let i = 0; i < numRequests; i++) {
        const timer = new PerformanceTimer();
        
        timer.start();
        openaiInterface.sanitizeRequest(unsafeRequest);
        metrics.addMeasurement(timer.stop());
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(2); // Average < 2ms
      expect(metrics.getPercentile(95)).toBeLessThan(10); // 95th percentile < 10ms

      console.log(`Request Sanitization Performance:
        - Total sanitizations: ${numRequests}
        - Average: ${metrics.getAverage().toFixed(3)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(3)}ms`);
    });
  });

  describe('Authentication Performance', () => {
    it('should handle API key validation efficiently', async () => {
      const metrics = new PerformanceMetrics();
      const authService = new AuthService(mockEnv);
      const numValidations = 1000;

      // Mock KV responses for performance testing
      (mockEnv.API_KEYS.get as jest.Mock).mockResolvedValue(JSON.stringify({
        keyId: 'test-key-id',
        keyHash: 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3',
        clientId: 'test-client-123',
        status: 'active',
        permissions: ['chat.completions'],
        rateLimit: {
          requestsPerMinute: 60,
          requestsPerDay: 1000,
          concurrentRequests: 5
        }
      }));

      for (let i = 0; i < numValidations; i++) {
        const timer = new PerformanceTimer();
        
        timer.start();
        await authService.authenticateRequest('hello'); // This will hash to the stored key
        metrics.addMeasurement(timer.stop());
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(5); // Average < 5ms
      expect(metrics.getPercentile(95)).toBeLessThan(20); // 95th percentile < 20ms

      console.log(`API Key Validation Performance:
        - Total validations: ${numValidations}
        - Average: ${metrics.getAverage().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms`);
    });

    it('should handle rate limiting checks efficiently', async () => {
      const metrics = new PerformanceMetrics();
      const rateLimiter = new RateLimiter(mockEnv);
      const numChecks = 1000;

      const rateLimit = {
        requestsPerMinute: 60,
        requestsPerDay: 1000,
        concurrentRequests: 5
      };

      // Mock KV responses
      (mockEnv.RATE_LIMITS.get as jest.Mock).mockResolvedValue(JSON.stringify({
        requestsThisMinute: 10,
        requestsToday: 100,
        concurrentRequests: 2,
        windowStart: Date.now() - 30000,
        dayStart: Date.now() - 3600000
      }));

      for (let i = 0; i < numChecks; i++) {
        const timer = new PerformanceTimer();
        
        timer.start();
        await rateLimiter.checkRateLimit('test-client', rateLimit);
        metrics.addMeasurement(timer.stop());
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(3); // Average < 3ms
      expect(metrics.getPercentile(95)).toBeLessThan(15); // 95th percentile < 15ms

      console.log(`Rate Limiting Performance:
        - Total checks: ${numChecks}
        - Average: ${metrics.getAverage().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms`);
    });
  });

  describe('Memory Usage and Scalability', () => {
    it('should handle large queue sizes without memory issues', async () => {
      const numItems = 10000;
      const timer = new PerformanceTimer();

      timer.start();

      // Add large number of items to queue
      for (let i = 0; i < numItems; i++) {
        const queueItem: QueueItem = {
          requestId: `req_${i.toString().padStart(8, '0')}`,
          clientId: `client_${i % 100}`, // 100 different clients
          status: 'queued',
          queuedAt: Date.now() + i, // Stagger times
          retryCount: 0,
          priority: Math.floor(Math.random() * 10) + 1
        };

        coordinator['requestQueue'].set(queueItem.requestId, queueItem);
      }

      const setupDuration = timer.stop();

      // Test operations on large queue
      timer.start();
      
      // Test queue position calculation
      const position = coordinator['calculateQueuePosition'](`req_${Math.floor(numItems / 2).toString().padStart(8, '0')}`);
      
      // Test getting next request
      const nextRequest = coordinator['getNextRequestToProcess']();
      
      const operationDuration = timer.stop();

      // Assertions
      expect(coordinator['requestQueue'].size).toBe(numItems);
      expect(position).toBeGreaterThan(0);
      expect(nextRequest).toBeDefined();
      expect(setupDuration).toBeLessThan(5000); // Setup < 5 seconds
      expect(operationDuration).toBeLessThan(100); // Operations < 100ms

      console.log(`Large Queue Performance:
        - Queue size: ${numItems}
        - Setup time: ${setupDuration.toFixed(2)}ms
        - Operation time: ${operationDuration.toFixed(2)}ms
        - Memory usage: ${(globalThis as any).process?.memoryUsage?.()?.heapUsed / 1024 / 1024 || 'N/A'} MB`);
    });

    it('should handle concurrent operations without performance degradation', async () => {
      const metrics = new PerformanceMetrics();
      const numConcurrentOps = 100;
      const numItemsPerOp = 10;

      const promises: Promise<void>[] = [];

      for (let i = 0; i < numConcurrentOps; i++) {
        const promise = (async () => {
          const timer = new PerformanceTimer();
          timer.start();

          // Perform multiple operations concurrently
          const operations: Promise<any>[] = [];
          
          for (let j = 0; j < numItemsPerOp; j++) {
            const queueItem: QueueItem = {
              requestId: `req_${i}_${j}`,
              clientId: `client_${i}`,
              status: 'queued',
              queuedAt: Date.now(),
              retryCount: 0,
              priority: Math.floor(Math.random() * 10) + 1
            };

            operations.push(
              coordinator['handleEnqueue']({
                json: () => Promise.resolve(queueItem)
              })
            );
          }

          await Promise.all(operations);
          metrics.addMeasurement(timer.stop());
        })();

        promises.push(promise);
      }

      await Promise.all(promises);

      // Performance assertions
      expect(metrics.getCount()).toBe(numConcurrentOps);
      expect(metrics.getAverage()).toBeLessThan(100); // Average < 100ms per batch
      expect(metrics.getPercentile(95)).toBeLessThan(500); // 95th percentile < 500ms

      console.log(`Concurrent Operations Performance:
        - Concurrent operations: ${numConcurrentOps}
        - Items per operation: ${numItemsPerOp}
        - Average batch time: ${metrics.getAverage().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms`);
    });
  });

  describe('End-to-End Performance', () => {
    it('should handle complete request lifecycle efficiently', async () => {
      const metrics = new PerformanceMetrics();
      const numRequests = 100;

      for (let i = 0; i < numRequests; i++) {
        const timer = new PerformanceTimer();
        timer.start();

        // Simulate complete request lifecycle
        const requestId = openaiInterface.generateRequestId();
        
        // Validate request
        const validRequest: ChatCompletionRequest = {
          model: 'gpt-3.5-turbo',
          messages: [{ role: 'user', content: `Test message ${i}` }]
        };
        
        const validation = openaiInterface.validateChatCompletionRequest(validRequest);
        expect(validation.valid).toBe(true);

        // Create queue item
        const queueItem: QueueItem = {
          requestId,
          clientId: `client_${i % 10}`,
          status: 'queued',
          queuedAt: Date.now(),
          retryCount: 0,
          priority: Math.floor(Math.random() * 10) + 1
        };

        // Enqueue
        await coordinator['handleEnqueue']({
          json: () => Promise.resolve(queueItem)
        });

        // Check status
        await coordinator['handleStatus']({
          url: `https://test.com/status?requestId=${requestId}`
        });

        metrics.addMeasurement(timer.stop());
      }

      // Performance assertions
      expect(metrics.getAverage()).toBeLessThan(20); // Average < 20ms per complete cycle
      expect(metrics.getPercentile(95)).toBeLessThan(50); // 95th percentile < 50ms

      console.log(`End-to-End Performance:
        - Total requests: ${numRequests}
        - Average cycle time: ${metrics.getAverage().toFixed(2)}ms
        - 95th percentile: ${metrics.getPercentile(95).toFixed(2)}ms
        - Throughput: ${metrics.getThroughput(metrics.getAverage() * numRequests).toFixed(2)} requests/sec`);
    });
  });
});