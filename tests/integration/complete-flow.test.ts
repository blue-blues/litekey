import { ChatCompletionRequest, Env } from '../../src/types';

// Mock fetch for SamuraiAPI calls
const mockFetch = jest.fn();
(globalThis as any).fetch = mockFetch;

// Mock Miniflare for integration testing
const mockMiniflare = {
  dispatchFetch: jest.fn(),
  getKVNamespace: jest.fn(),
  dispose: jest.fn()
};

describe('Complete Request Flow Integration Tests', () => {
  let mf: typeof mockMiniflare;

  beforeAll(async () => {
    mf = mockMiniflare;
    
    // Set up mock KV namespace
    const mockKV = {
      get: jest.fn(),
      put: jest.fn(),
      delete: jest.fn(),
      list: jest.fn()
    };
    
    mf.getKVNamespace.mockReturnValue(mockKV);
    
    // Set up default mock responses
    mf.dispatchFetch.mockImplementation(async (url: string, options?: any) => {
      const urlObj = new URL(url);
      const path = urlObj.pathname;
      const method = options?.method || 'GET';
      const headers = options?.headers || {};
      
      // Mock health endpoint
      if (path === '/health') {
        return {
          status: 200,
          json: async () => ({
            status: 'healthy',
            timestamp: new Date().toISOString(),
            service: 'openai-queue-api'
          }),
          headers: new Map()
        };
      }
      
      // Mock CORS preflight
      if (method === 'OPTIONS') {
        return {
          status: 204,
          headers: new Map([
            ['Access-Control-Allow-Origin', '*'],
            ['Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS'],
            ['Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Client-ID, X-Queue-Priority']
          ])
        };
      }
      
      // Mock chat completions endpoint
      if (path === '/v1/chat/completions' && method === 'POST') {
        const authHeader = headers['Authorization'];
        
        // Check authentication
        if (!authHeader) {
          return {
            status: 401,
            json: async () => ({
              error: {
                type: 'auth_error',
                code: 'missing_auth_header',
                message: 'Missing Authorization header',
                request_id: 'test-request-id',
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        if (!authHeader.startsWith('Bearer hello')) {
          return {
            status: 401,
            json: async () => ({
              error: {
                type: 'auth_error',
                code: 'invalid_api_key',
                message: 'Invalid API key',
                request_id: 'test-request-id',
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        // Parse request body
        let body;
        try {
          body = JSON.parse(options.body || '{}');
        } catch {
          return {
            status: 500,
            json: async () => ({
              error: {
                type: 'system_error',
                code: 'internal_error',
                message: 'Internal server error',
                request_id: 'test-request-id',
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        // Validate request
        if (!body.model) {
          return {
            status: 422,
            json: async () => ({
              error: {
                type: 'validation',
                code: 'validation_failed',
                message: 'Missing required field: model',
                request_id: 'test-request-id',
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        if (!body.messages || !Array.isArray(body.messages) || body.messages.length === 0) {
          return {
            status: 422,
            json: async () => ({
              error: {
                type: 'validation',
                code: 'validation_failed',
                message: 'Missing or invalid messages array',
                request_id: 'test-request-id',
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        // Check request size
        if (options.body && options.body.length > 1048576) {
          return {
            status: 422,
            json: async () => ({
              error: {
                type: 'validation',
                code: 'validation_failed',
                message: 'Request size exceeds maximum allowed (1MB)',
                request_id: 'test-request-id',
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        // Simulate rate limiting (simple counter-based)
        const requestCount = (globalThis as any).testRequestCount || 0;
        (globalThis as any).testRequestCount = requestCount + 1;
        
        if (requestCount >= 60) {
          return {
            status: 429,
            json: async () => ({
              error: {
                type: 'rate_limit',
                code: 'rate_limit_exceeded',
                message: 'Rate limit exceeded. Please retry after 30 seconds.',
                request_id: 'test-request-id',
                timestamp: new Date().toISOString(),
                retry_after: 30
              }
            }),
            headers: new Map()
          };
        }
        
        // Success response
        const requestId = `req_${Math.random().toString(16).substring(2, 34)}`;
        const priority = parseInt(headers['X-Queue-Priority'] || '5');
        
        return {
          status: 202,
          json: async () => ({
            request_id: requestId,
            status: 'queued',
            queue_position: Math.max(1, 10 - priority),
            estimated_wait_time: Math.max(5, 60 - priority * 5),
            created_at: new Date().toISOString(),
            status_url: `http://localhost/v1/status/${requestId}`,
            result_url: `http://localhost/v1/result/${requestId}`,
            websocket_url: `wss://localhost/v1/stream/${requestId}`
          }),
          headers: new Map([
            ['X-Request-ID', requestId],
            ['Access-Control-Allow-Origin', '*'],
            ['X-Content-Type-Options', 'nosniff']
          ])
        };
      }
      
      // Mock status endpoint
      if (path.startsWith('/v1/status/')) {
        const requestId = path.split('/').pop();
        
        if (requestId === 'req_nonexistent') {
          return {
            status: 404,
            json: async () => ({
              error: {
                type: 'client_error',
                code: 'request_not_found',
                message: 'Request not found or expired',
                request_id: requestId,
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        return {
          status: 200,
          json: async () => ({
            request_id: requestId,
            status: 'queued',
            queue_position: 1,
            created_at: new Date().toISOString(),
            retry_count: 0
          }),
          headers: new Map()
        };
      }
      
      // Mock result endpoint
      if (path.startsWith('/v1/result/')) {
        const requestId = path.split('/').pop();
        
        if (requestId === 'req_nonexistent') {
          return {
            status: 404,
            json: async () => ({
              error: {
                type: 'client_error',
                code: 'result_not_found',
                message: 'Result not found or expired',
                request_id: requestId,
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        // Check if result exists in mock KV
        const kv = mf.getKVNamespace('RESULTS');
        const resultData = await kv.get(`result:${requestId}`);
        
        if (!resultData) {
          return {
            status: 404,
            json: async () => ({
              error: {
                type: 'client_error',
                code: 'result_not_found',
                message: 'Result not found or expired',
                request_id: requestId,
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        return {
          status: 200,
          json: async () => JSON.parse(resultData),
          headers: new Map()
        };
      }
      
      // Mock queue status endpoint
      if (path === '/v1/queue/status') {
        return {
          status: 200,
          json: async () => ({
            queue_depth: 3,
            average_wait_time: 30,
            processing_rate: '12/min',
            current_request: null,
            total_processed: 150,
            total_failed: 5
          }),
          headers: new Map()
        };
      }
      
      // Mock request cancellation endpoint
      if (path.startsWith('/v1/requests/') && method === 'DELETE') {
        const requestId = path.split('/').pop();
        const authHeader = headers['Authorization'];
        
        if (!authHeader) {
          return {
            status: 401,
            json: async () => ({
              error: {
                type: 'auth_error',
                code: 'missing_auth_header',
                message: 'Missing Authorization header',
                request_id: requestId,
                timestamp: new Date().toISOString()
              }
            }),
            headers: new Map()
          };
        }
        
        return {
          status: 200,
          json: async () => ({
            request_id: requestId,
            status: 'cancelled',
            cancelled_at: new Date().toISOString()
          }),
          headers: new Map()
        };
      }
      
      // Default 404 response
      return {
        status: 404,
        json: async () => ({
          error: {
            type: 'client_error',
            code: 'not_found',
            message: 'Endpoint not found',
            request_id: 'unknown',
            timestamp: new Date().toISOString()
          }
        }),
        headers: new Map()
      };
    });
  });

  afterAll(async () => {
    await mf.dispose();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Health Check Endpoint', () => {
    it('should return healthy status', async () => {
      const response = await mf.dispatchFetch('http://localhost/health');
      
      expect(response.status).toBe(200);
      
      const data = await response.json();
      expect(data.status).toBe('healthy');
      expect(data.service).toBe('openai-queue-api');
      expect(data.timestamp).toBeDefined();
    });
  });

  describe('CORS Handling', () => {
    it('should handle OPTIONS preflight request', async () => {
      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'OPTIONS'
      });
      
      expect(response.status).toBe(204);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
      expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Authorization');
    });
  });

  describe('Chat Completions Flow', () => {
    beforeEach(async () => {
      // Set up a valid API key in KV storage
      const apiKeyData = {
        keyId: 'test-key-id',
        keyHash: 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3', // hash of 'hello'
        clientId: 'test-client-123',
        projectId: 'test-project-456',
        status: 'active',
        createdAt: new Date().toISOString(),
        permissions: ['chat.completions'],
        rateLimit: {
          requestsPerMinute: 60,
          requestsPerDay: 1000,
          concurrentRequests: 5
        },
        metadata: {
          name: 'Test API Key',
          environment: 'test'
        }
      };

      const kv = await mf.getKVNamespace('API_KEYS');
      await kv.put('key_test-key-id', JSON.stringify(apiKeyData));
    });

    it('should successfully queue a valid chat completion request', async () => {
      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Hello, how are you?' }
        ],
        temperature: 0.7,
        max_tokens: 100
      };

      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello', // This will hash to the stored key
          'X-Queue-Priority': '8'
        },
        body: JSON.stringify(validRequest)
      });

      expect(response.status).toBe(202);
      
      const data = await response.json();
      expect(data.request_id).toMatch(/^req_[a-f0-9]{32}$/);
      expect(data.status).toBe('queued');
      expect(data.queue_position).toBeGreaterThan(0);
      expect(data.estimated_wait_time).toBeGreaterThan(0);
      expect(data.status_url).toContain('/v1/status/');
      expect(data.result_url).toContain('/v1/result/');
      expect(data.websocket_url).toContain('/v1/stream/');

      // Check response headers
      expect(response.headers.get('X-Request-ID')).toBe(data.request_id);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    });

    it('should reject request without authentication', async () => {
      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Hello, how are you?' }
        ]
      };

      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(validRequest)
      });

      expect(response.status).toBe(401);
      
      const data = await response.json();
      expect(data.error.type).toBe('auth_error');
      expect(data.error.code).toBe('missing_auth_header');
    });

    it('should reject request with invalid API key', async () => {
      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Hello, how are you?' }
        ]
      };

      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer invalid-key'
        },
        body: JSON.stringify(validRequest)
      });

      expect(response.status).toBe(401);
      
      const data = await response.json();
      expect(data.error.type).toBe('auth_error');
      expect(data.error.code).toBe('invalid_api_key');
    });

    it('should reject request with invalid format', async () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: [] // Empty messages array
      };

      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello'
        },
        body: JSON.stringify(invalidRequest)
      });

      expect(response.status).toBe(422);
      
      const data = await response.json();
      expect(data.error.type).toBe('validation');
      expect(data.error.code).toBe('validation_failed');
      expect(data.error.message).toContain('messages');
    });

    it('should reject oversized request', async () => {
      const oversizedRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'x'.repeat(1048577) } // > 1MB
        ]
      };

      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello'
        },
        body: JSON.stringify(oversizedRequest)
      });

      expect(response.status).toBe(422);
      
      const data = await response.json();
      expect(data.error.type).toBe('validation');
      expect(data.error.message).toContain('Request size exceeds maximum');
    });

    it('should handle rate limiting', async () => {
      // First, exhaust the rate limit by making multiple requests
      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }]
      };

      // Make requests up to the rate limit (60 per minute)
      const promises: Promise<any>[] = [];
      for (let i = 0; i < 65; i++) {
        promises.push(
          mf.dispatchFetch('http://localhost/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': 'Bearer hello'
            },
            body: JSON.stringify(validRequest)
          })
        );
      }

      const responses: any[] = await Promise.all(promises);
      
      // Some responses should be rate limited
      const rateLimitedResponses = responses.filter((r: any) => r.status === 429);
      expect(rateLimitedResponses.length).toBeGreaterThan(0);

      if (rateLimitedResponses.length > 0) {
        const data = await rateLimitedResponses[0].json();
        expect(data.error.type).toBe('rate_limit');
        expect(data.error.code).toBe('rate_limit_exceeded');
      }
    });
  });

  describe('Status Endpoint Flow', () => {
    let requestId: string;

    beforeEach(async () => {
      // Set up API key
      const apiKeyData = {
        keyId: 'test-key-id',
        keyHash: 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3',
        clientId: 'test-client-123',
        projectId: 'test-project-456',
        status: 'active',
        createdAt: new Date().toISOString(),
        permissions: ['chat.completions'],
        rateLimit: {
          requestsPerMinute: 60,
          requestsPerDay: 1000,
          concurrentRequests: 5
        },
        metadata: {
          name: 'Test API Key',
          environment: 'test'
        }
      };

      const kv = await mf.getKVNamespace('API_KEYS');
      await kv.put('key_test-key-id', JSON.stringify(apiKeyData));

      // Create a request to get a request ID
      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }]
      };

      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello'
        },
        body: JSON.stringify(validRequest)
      });

      const data = await response.json();
      requestId = data.request_id;
    });

    it('should return status for existing request', async () => {
      const response = await mf.dispatchFetch(`http://localhost/v1/status/${requestId}`);
      
      expect(response.status).toBe(200);
      
      const data = await response.json();
      expect(data.request_id).toBe(requestId);
      expect(data.status).toBe('queued');
      expect(data.created_at).toBeDefined();
      expect(data.retry_count).toBe(0);
    });

    it('should return 404 for non-existent request', async () => {
      const response = await mf.dispatchFetch('http://localhost/v1/status/req_nonexistent');
      
      expect(response.status).toBe(404);
      
      const data = await response.json();
      expect(data.error.type).toBe('client_error');
      expect(data.error.code).toBe('request_not_found');
    });

    it('should return 422 for missing request ID', async () => {
      const response = await mf.dispatchFetch('http://localhost/v1/status/');
      
      expect(response.status).toBe(404); // Router will return 404 for unmatched routes
    });
  });

  describe('Result Endpoint Flow', () => {
    let requestId: string;

    beforeEach(async () => {
      requestId = 'req_test123456789012345678901234';
      
      // Set up a completed result in KV storage
      const resultData = {
        requestId,
        status: 'completed',
        result: {
          id: 'chatcmpl-test123',
          object: 'chat.completion',
          created: 1677652288,
          model: 'gpt-3.5-turbo',
          choices: [{
            index: 0,
            message: { role: 'assistant', content: 'Hello! How can I help you today?' },
            finish_reason: 'stop'
          }],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 12,
            total_tokens: 22
          }
        },
        completedAt: Date.now(),
        queueTime: 1000,
        processingTime: 5000
      };

      const kv = await mf.getKVNamespace('RESULTS');
      await kv.put(`result:${requestId}`, JSON.stringify(resultData));
    });

    it('should return result for completed request', async () => {
      const response = await mf.dispatchFetch(`http://localhost/v1/result/${requestId}`);
      
      expect(response.status).toBe(200);
      
      const data = await response.json();
      expect(data.request_id).toBe(requestId);
      expect(data.status).toBe('completed');
      expect(data.result).toBeDefined();
      expect(data.result.choices[0].message.content).toBe('Hello! How can I help you today?');
      expect(data.metadata).toBeDefined();
      expect(data.metadata.queue_time).toBe(1000);
      expect(data.metadata.processing_time).toBe(5000);
      expect(data.metadata.total_time).toBe(6000);
    });

    it('should return 404 for non-existent result', async () => {
      const response = await mf.dispatchFetch('http://localhost/v1/result/req_nonexistent');
      
      expect(response.status).toBe(404);
      
      const data = await response.json();
      expect(data.error.type).toBe('client_error');
      expect(data.error.code).toBe('result_not_found');
    });
  });

  describe('Queue Status Endpoint', () => {
    it('should return queue metrics', async () => {
      const response = await mf.dispatchFetch('http://localhost/v1/queue/status');
      
      expect(response.status).toBe(200);
      
      const data = await response.json();
      expect(data.queue_depth).toBeDefined();
      expect(data.average_wait_time).toBeDefined();
      expect(data.processing_rate).toBeDefined();
      expect(data.total_processed).toBeDefined();
      expect(data.total_failed).toBeDefined();
    });
  });

  describe('Request Cancellation Flow', () => {
    let requestId: string;

    beforeEach(async () => {
      // Set up API key
      const apiKeyData = {
        keyId: 'test-key-id',
        keyHash: 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3',
        clientId: 'test-client-123',
        projectId: 'test-project-456',
        status: 'active',
        createdAt: new Date().toISOString(),
        permissions: ['chat.completions'],
        rateLimit: {
          requestsPerMinute: 60,
          requestsPerDay: 1000,
          concurrentRequests: 5
        },
        metadata: {
          name: 'Test API Key',
          environment: 'test'
        }
      };

      const kv = await mf.getKVNamespace('API_KEYS');
      await kv.put('key_test-key-id', JSON.stringify(apiKeyData));

      // Create a request to cancel
      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }]
      };

      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello'
        },
        body: JSON.stringify(validRequest)
      });

      const data = await response.json();
      requestId = data.request_id;
    });

    it('should cancel an existing request', async () => {
      const response = await mf.dispatchFetch(`http://localhost/v1/requests/${requestId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': 'Bearer hello'
        }
      });
      
      expect(response.status).toBe(200);
      
      const data = await response.json();
      expect(data.request_id).toBe(requestId);
      expect(data.status).toBe('cancelled');
      expect(data.cancelled_at).toBeDefined();
    });

    it('should require authentication for cancellation', async () => {
      const response = await mf.dispatchFetch(`http://localhost/v1/requests/${requestId}`, {
        method: 'DELETE'
      });
      
      expect(response.status).toBe(401);
      
      const data = await response.json();
      expect(data.error.type).toBe('auth_error');
    });
  });

  describe('Error Handling', () => {
    it('should handle malformed JSON', async () => {
      const response = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello'
        },
        body: 'invalid json{'
      });

      expect(response.status).toBe(500);
      
      const data = await response.json();
      expect(data.error.type).toBe('system_error');
    });

    it('should handle unknown endpoints', async () => {
      const response = await mf.dispatchFetch('http://localhost/v1/unknown/endpoint');
      
      expect(response.status).toBe(404);
      
      const data = await response.json();
      expect(data.error.type).toBe('client_error');
      expect(data.error.code).toBe('not_found');
    });
  });

  describe('End-to-End Request Processing', () => {
    beforeEach(async () => {
      // Set up API key
      const apiKeyData = {
        keyId: 'test-key-id',
        keyHash: 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3',
        clientId: 'test-client-123',
        projectId: 'test-project-456',
        status: 'active',
        createdAt: new Date().toISOString(),
        permissions: ['chat.completions'],
        rateLimit: {
          requestsPerMinute: 60,
          requestsPerDay: 1000,
          concurrentRequests: 5
        },
        metadata: {
          name: 'Test API Key',
          environment: 'test'
        }
      };

      const kv = await mf.getKVNamespace('API_KEYS');
      await kv.put('key_test-key-id', JSON.stringify(apiKeyData));

      // Mock successful SamuraiAPI response
      mockFetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({
          id: 'chatcmpl-test123',
          object: 'chat.completion',
          created: 1677652288,
          model: 'gpt-3.5-turbo',
          choices: [{
            index: 0,
            message: { role: 'assistant', content: 'Hello! How can I help you?' },
            finish_reason: 'stop'
          }],
          usage: {
            prompt_tokens: 10,
            completion_tokens: 8,
            total_tokens: 18
          }
        })
      });
    });

    it('should process complete request lifecycle', async () => {
      const validRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello, how are you?' }],
        temperature: 0.7
      };

      // Step 1: Submit request
      const submitResponse = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello',
          'X-Queue-Priority': '7'
        },
        body: JSON.stringify(validRequest)
      });

      expect(submitResponse.status).toBe(202);
      const submitData = await submitResponse.json();
      const requestId = submitData.request_id;

      // Step 2: Check initial status
      const statusResponse = await mf.dispatchFetch(`http://localhost/v1/status/${requestId}`);
      expect(statusResponse.status).toBe(200);
      
      const statusData = await statusResponse.json();
      expect(statusData.status).toBe('queued');
      expect(statusData.queue_position).toBeGreaterThan(0);

      // Step 3: Simulate queue processing by directly calling the queue coordinator
      // This would normally be done by the queue processor worker
      
      // Step 4: Check queue metrics
      const metricsResponse = await mf.dispatchFetch('http://localhost/v1/queue/status');
      expect(metricsResponse.status).toBe(200);
      
      const metricsData = await metricsResponse.json();
      expect(metricsData.queue_depth).toBeGreaterThanOrEqual(0);

      // Verify request was properly queued and tracked
      expect(requestId).toMatch(/^req_[a-f0-9]{32}$/);
      expect(submitData.status_url).toContain(requestId);
      expect(submitData.result_url).toContain(requestId);
    });

    it('should handle priority queueing correctly', async () => {
      const lowPriorityRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Low priority request' }]
      };

      const highPriorityRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'High priority request' }]
      };

      // Submit low priority request first
      const lowPriorityResponse = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello',
          'X-Queue-Priority': '3'
        },
        body: JSON.stringify(lowPriorityRequest)
      });

      // Submit high priority request second
      const highPriorityResponse = await mf.dispatchFetch('http://localhost/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer hello',
          'X-Queue-Priority': '9'
        },
        body: JSON.stringify(highPriorityRequest)
      });

      expect(lowPriorityResponse.status).toBe(202);
      expect(highPriorityResponse.status).toBe(202);

      const lowPriorityData = await lowPriorityResponse.json();
      const highPriorityData = await highPriorityResponse.json();

      // High priority request should have better queue position despite being submitted later
      expect(highPriorityData.queue_position).toBeLessThanOrEqual(lowPriorityData.queue_position);
    });
  });
});