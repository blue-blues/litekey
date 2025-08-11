import { OpenAIInterface, isStreamingRequest, extractPriority, extractClientId, createSuccessResponse, createAcceptedResponse } from '../../src/openai-interface';
import { ChatCompletionRequest, ChatCompletionResponse, Env } from '../../src/types';
import { APIError } from '../../src/error-handler';

// Mock global fetch
const mockFetch = jest.fn();
(globalThis as any).fetch = mockFetch;

// Mock global Response constructor
const mockResponse = jest.fn();
(globalThis as any).Response = mockResponse;

// Mock global TextEncoder
const mockTextEncoder = jest.fn().mockImplementation(() => ({
  encode: jest.fn().mockReturnValue(new Uint8Array())
}));
(globalThis as any).TextEncoder = mockTextEncoder;

// Mock global ReadableStream
const mockReadableStream = jest.fn();
(globalThis as any).ReadableStream = mockReadableStream;

// Mock environment
const createMockEnv = (): Env => ({
  ENVIRONMENT: 'development',
  SAMURAI_API_URL: 'https://api.samurai.test',
  SAMURAI_API_KEY: 'test-samurai-key',
  LOG_LEVEL: 'debug',
  ENABLE_METRICS: 'true',
  API_KEYS: {} as any,
  RESULTS: {} as any,
  RATE_LIMITS: {} as any,
  OPENAI_QUEUE: {} as any,
  OPENAI_DLQ: {} as any,
  QUEUE_COORDINATOR: {} as any,
  JWT_SECRET: 'test-jwt-secret',
  ENCRYPTION_KEY: 'test-encryption-key'
});

describe('OpenAIInterface', () => {
  let openaiInterface: OpenAIInterface;
  let mockEnv: Env;

  beforeEach(() => {
    jest.clearAllMocks();
    mockEnv = createMockEnv();
    openaiInterface = new OpenAIInterface(mockEnv);
  });

  describe('validateChatCompletionRequest', () => {
    it('should validate a valid request', () => {
      const validRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Hello, world!' }
        ]
      };

      const result = openaiInterface.validateChatCompletionRequest(validRequest);

      expect(result.valid).toBe(true);
      expect(result.request).toEqual({
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Hello, world!' }
        ]
      });
    });

    it('should reject request without model', () => {
      const invalidRequest = {
        messages: [
          { role: 'user', content: 'Hello, world!' }
        ]
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Missing required field: model');
    });

    it('should reject request without messages', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo'
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Missing or invalid messages array');
    });

    it('should reject request with empty messages array', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: []
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Missing or invalid messages array');
    });

    it('should reject request with invalid message role', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'invalid', content: 'Hello, world!' }
        ]
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Invalid message role');
    });

    it('should reject request with invalid message content', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 123 }
        ]
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Invalid message content');
    });

    it('should validate temperature range', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }],
        temperature: 3.0
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Temperature must be between 0 and 2');
    });

    it('should validate max_tokens is positive', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }],
        max_tokens: -1
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('max_tokens must be positive');
    });

    it('should validate top_p range', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }],
        top_p: 1.5
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('top_p must be between 0 and 1');
    });

    it('should validate numeric fields', () => {
      const invalidRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }],
        temperature: 'invalid'
      };

      const result = openaiInterface.validateChatCompletionRequest(invalidRequest);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Invalid temperature: must be a number');
    });

    it('should include optional fields in validated request', () => {
      const requestWithOptionals = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }],
        temperature: 0.7,
        max_tokens: 100,
        top_p: 0.9,
        n: 1,
        stream: false,
        stop: ['\\n'],
        presence_penalty: 0.1,
        frequency_penalty: 0.2,
        logit_bias: { '123': 0.5 },
        user: 'test-user'
      };

      const result = openaiInterface.validateChatCompletionRequest(requestWithOptionals);

      expect(result.valid).toBe(true);
      expect(result.request).toEqual(requestWithOptionals);
    });

    it('should handle JSON parsing errors', () => {
      // Simulate a case where the body causes an error during processing
      const result = openaiInterface.validateChatCompletionRequest(null);

      expect(result.valid).toBe(false);
      expect(result.error).toBe('Invalid JSON format');
    });
  });

  describe('createQueueResponse', () => {
    it('should create a proper queue response', () => {
      const requestId = 'req_123';
      const queuePosition = 5;
      const estimatedWaitTime = 30;
      const baseUrl = 'https://api.example.com';

      const response = openaiInterface.createQueueResponse(requestId, queuePosition, estimatedWaitTime, baseUrl);

      expect(response.request_id).toBe(requestId);
      expect(response.status).toBe('queued');
      expect(response.queue_position).toBe(queuePosition);
      expect(response.estimated_wait_time).toBe(estimatedWaitTime);
      expect(response.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(response.status_url).toBe(`${baseUrl}/v1/status/${requestId}`);
      expect(response.result_url).toBe(`${baseUrl}/v1/result/${requestId}`);
      expect(response.websocket_url).toBe(`wss://api.example.com/v1/stream/${requestId}`);
    });
  });

  describe('createStatusResponse', () => {
    it('should create status response with all fields', () => {
      const response = openaiInterface.createStatusResponse(
        'req_123',
        'processing',
        2,
        '2023-01-01T10:00:00.000Z',
        '2023-01-01T10:05:00.000Z',
        '2023-01-01T10:10:00.000Z',
        1,
        'Some error'
      );

      expect(response.request_id).toBe('req_123');
      expect(response.status).toBe('processing');
      expect(response.queue_position).toBe(2);
      expect(response.created_at).toBe('2023-01-01T10:00:00.000Z');
      expect(response.started_processing_at).toBe('2023-01-01T10:05:00.000Z');
      expect(response.estimated_completion).toBe('2023-01-01T10:10:00.000Z');
      expect(response.retry_count).toBe(1);
      expect(response.error).toBe('Some error');
    });

    it('should create status response with minimal fields', () => {
      const response = openaiInterface.createStatusResponse('req_123', 'queued');

      expect(response.request_id).toBe('req_123');
      expect(response.status).toBe('queued');
      expect(response.queue_position).toBeUndefined();
      expect(response.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(response.started_processing_at).toBeUndefined();
      expect(response.estimated_completion).toBeUndefined();
      expect(response.retry_count).toBe(0);
      expect(response.error).toBeUndefined();
    });
  });

  describe('createResultResponse', () => {
    it('should create result response for completed request', () => {
      const mockResult: ChatCompletionResponse = {
        id: 'chatcmpl-123',
        object: 'chat.completion',
        created: 1677652288,
        model: 'gpt-3.5-turbo',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Hello!' },
          finish_reason: 'stop'
        }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          total_tokens: 15
        }
      };

      const response = openaiInterface.createResultResponse(
        'req_123',
        'completed',
        mockResult,
        1000,
        5000,
        0
      );

      expect(response.request_id).toBe('req_123');
      expect(response.status).toBe('completed');
      expect(response.result).toEqual(mockResult);
      expect(response.metadata).toEqual({
        queue_time: 1000,
        processing_time: 5000,
        total_time: 6000,
        retry_count: 0
      });
    });

    it('should create result response for failed request', () => {
      const error = { code: 'server_error', message: 'Internal error' };

      const response = openaiInterface.createResultResponse(
        'req_123',
        'failed',
        undefined,
        undefined,
        undefined,
        2,
        error
      );

      expect(response.request_id).toBe('req_123');
      expect(response.status).toBe('failed');
      expect(response.result).toBeUndefined();
      expect(response.metadata).toBeUndefined();
      expect(response.error).toEqual(error);
    });
  });

  describe('forwardToSamuraiAPI', () => {
    const mockRequest: ChatCompletionRequest = {
      model: 'gpt-3.5-turbo',
      messages: [{ role: 'user', content: 'Hello' }]
    };

    it('should successfully forward request to SamuraiAPI', async () => {
      const mockApiResponse: ChatCompletionResponse = {
        id: 'chatcmpl-123',
        object: 'chat.completion',
        created: 1677652288,
        model: 'gpt-3.5-turbo',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Hello!' },
          finish_reason: 'stop'
        }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          total_tokens: 15
        }
      };

      mockFetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(mockApiResponse)
      });

      const result = await openaiInterface.forwardToSamuraiAPI(mockRequest);

      expect(mockFetch).toHaveBeenCalledWith(
        'https://api.samurai.test/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer test-samurai-key',
            'User-Agent': 'CloudflareWorkers-OpenAI-Queue/1.0'
          },
          body: JSON.stringify(mockRequest)
        }
      );
      expect(result).toEqual(mockApiResponse);
    });

    it('should throw error when API key is missing', async () => {
      const envWithoutKey = { ...mockEnv, SAMURAI_API_KEY: '' };
      const interfaceWithoutKey = new OpenAIInterface(envWithoutKey);

      await expect(interfaceWithoutKey.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('SamuraiAPI key not configured');
    });

    it('should handle 429 rate limit error', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 429,
        text: jest.fn().mockResolvedValue('{"error":{"message":"Rate limit exceeded"}}')
      });

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('Rate limit exceeded');
    });

    it('should handle 500 server error', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 500,
        text: jest.fn().mockResolvedValue('{"error":{"message":"Internal server error"}}')
      });

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('Internal server error');
    });

    it('should handle timeout errors', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 504,
        text: jest.fn().mockResolvedValue('{"error":{"message":"Gateway timeout"}}')
      });

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('Gateway timeout');
    });

    it('should handle client errors', async () => {
      mockFetch.mockResolvedValue({
        ok: false,
        status: 400,
        text: jest.fn().mockResolvedValue('{"error":{"message":"Bad request"}}')
      });

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('Bad request');
    });

    it('should handle invalid response format', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue({ invalid: 'response' })
      });

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('Invalid response format from SamuraiAPI');
    });

    it('should handle network errors', async () => {
      mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('Failed to connect to SamuraiAPI');
    });

    it('should handle unknown errors', async () => {
      mockFetch.mockRejectedValue(new Error('Unknown error'));

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toThrow('SamuraiAPI request failed: Unknown error');
    });

    it('should re-throw APIError instances', async () => {
      const apiError = new APIError({
        category: 'server_error' as any,
        code: 'test_error',
        message: 'Test error',
        retryable: false
      });

      mockFetch.mockRejectedValue(apiError);

      await expect(openaiInterface.forwardToSamuraiAPI(mockRequest))
        .rejects.toBe(apiError);
    });
  });

  describe('generateRequestId', () => {
    it('should generate a valid request ID', () => {
      const requestId = openaiInterface.generateRequestId();

      expect(requestId).toMatch(/^req_[a-f0-9]{32}$/);
    });

    it('should generate unique request IDs', () => {
      const id1 = openaiInterface.generateRequestId();
      const id2 = openaiInterface.generateRequestId();

      expect(id1).not.toBe(id2);
    });
  });

  describe('calculateEstimatedWaitTime', () => {
    it('should calculate wait time based on queue position', () => {
      const waitTime = openaiInterface.calculateEstimatedWaitTime(3, 4000);

      expect(waitTime).toBe(12); // (3 * 4000) / 1000 = 12 seconds
    });

    it('should use default processing time when not provided', () => {
      const waitTime = openaiInterface.calculateEstimatedWaitTime(2);

      expect(waitTime).toBe(10); // (2 * 5000) / 1000 = 10 seconds
    });
  });

  describe('addQueueMetadata', () => {
    it('should add queue metadata to response', () => {
      const originalResponse: ChatCompletionResponse = {
        id: 'chatcmpl-123',
        object: 'chat.completion',
        created: 1677652288,
        model: 'gpt-3.5-turbo',
        choices: [{
          index: 0,
          message: { role: 'assistant', content: 'Hello!' },
          finish_reason: 'stop'
        }],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 5,
          total_tokens: 15
        }
      };

      const metadata = {
        requestId: 'req_123',
        queueTime: 1000,
        processingTime: 5000
      };

      const result = openaiInterface.addQueueMetadata(originalResponse, metadata);

      expect(result).toEqual({
        ...originalResponse,
        queue_metadata: {
          request_id: 'req_123',
          queue_time: 1000,
          processing_time: 5000,
          total_time: 6000
        }
      });
    });
  });

  describe('createStreamingResponse', () => {
    it('should create a streaming response', () => {
      const requestId = 'req_123';
      
      openaiInterface.createStreamingResponse(requestId);

      expect(mockReadableStream).toHaveBeenCalled();
      expect(mockResponse).toHaveBeenCalledWith(
        expect.any(Object),
        {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Cache-Control'
          }
        }
      );
    });
  });

  describe('validateRequestSize', () => {
    it('should validate request size within limit', () => {
      const smallBody = 'small request';
      
      const result = openaiInterface.validateRequestSize(smallBody, 1000);

      expect(result).toBe(true);
    });

    it('should reject request size exceeding limit', () => {
      const largeBody = 'x'.repeat(2000);
      
      const result = openaiInterface.validateRequestSize(largeBody, 1000);

      expect(result).toBe(false);
    });

    it('should use default size limit', () => {
      const body = 'x'.repeat(1048577); // 1MB + 1 byte
      
      const result = openaiInterface.validateRequestSize(body);

      expect(result).toBe(false);
    });
  });

  describe('sanitizeRequest', () => {
    it('should sanitize request messages', () => {
      const unsafeRequest: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          {
            role: 'user',
            content: 'Hello <script>alert("xss")</script> world',
            name: 'user<>name'
          }
        ],
        user: 'javascript:alert("xss")'
      };

      const sanitized = openaiInterface.sanitizeRequest(unsafeRequest);

      expect(sanitized.messages[0].content).toBe('Hello alert("xss") world');
      expect(sanitized.messages[0].name).toBe('username');
      expect(sanitized.user).toBe('alert("xss")');
    });

    it('should limit string length', () => {
      const longContent = 'x'.repeat(15000);
      const request: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: longContent }]
      };

      const sanitized = openaiInterface.sanitizeRequest(request);

      expect(sanitized.messages[0].content.length).toBe(10000);
    });
  });

  describe('createCORSHeaders', () => {
    it('should return proper CORS headers', () => {
      const headers = openaiInterface.createCORSHeaders();

      expect(headers).toEqual({
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-ID, X-Queue-Priority',
        'Access-Control-Max-Age': '86400'
      });
    });
  });

  describe('createSecurityHeaders', () => {
    it('should return proper security headers', () => {
      const headers = openaiInterface.createSecurityHeaders();

      expect(headers).toEqual({
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'X-XSS-Protection': '1; mode=block',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'X-API-Version': 'v1'
      });
    });
  });
});

describe('Utility Functions', () => {
  describe('isStreamingRequest', () => {
    it('should return true for streaming request', () => {
      const request: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }],
        stream: true
      };

      expect(isStreamingRequest(request)).toBe(true);
    });

    it('should return false for non-streaming request', () => {
      const request: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }],
        stream: false
      };

      expect(isStreamingRequest(request)).toBe(false);
    });

    it('should return false when stream is undefined', () => {
      const request: ChatCompletionRequest = {
        model: 'gpt-3.5-turbo',
        messages: [{ role: 'user', content: 'Hello' }]
      };

      expect(isStreamingRequest(request)).toBe(false);
    });
  });

  describe('extractPriority', () => {
    it('should extract priority from headers', () => {
      const headers = new Map([['X-Queue-Priority', '8']]);
      const mockHeaders = { get: (key: string) => headers.get(key) };

      expect(extractPriority(mockHeaders)).toBe(8);
    });

    it('should clamp priority to valid range', () => {
      const highHeaders = { get: () => '15' };
      const lowHeaders = { get: () => '-5' };

      expect(extractPriority(highHeaders)).toBe(10);
      expect(extractPriority(lowHeaders)).toBe(1);
    });

    it('should return default priority when header is missing', () => {
      const headers = { get: () => null };

      expect(extractPriority(headers)).toBe(5);
    });

    it('should return default priority for invalid values', () => {
      const headers = { get: () => 'invalid' };

      expect(extractPriority(headers)).toBe(5);
    });
  });

  describe('extractClientId', () => {
    it('should extract client ID from headers', () => {
      const headers = { get: (key: string) => key === 'X-Client-ID' ? 'client-123' : null };

      expect(extractClientId(headers)).toBe('client-123');
    });

    it('should return undefined when header is missing', () => {
      const headers = { get: () => null };

      expect(extractClientId(headers)).toBeUndefined();
    });
  });

  describe('createSuccessResponse', () => {
    beforeEach(() => {
      mockResponse.mockClear();
    });

    it('should create success response with data', () => {
      const data = { message: 'success' };
      
      createSuccessResponse(data);

      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify(data),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json'
          }
        }
      );
    });

    it('should create success response with custom headers', () => {
      const data = { message: 'success' };
      const customHeaders = { 'X-Custom': 'value' };
      
      createSuccessResponse(data, customHeaders);

      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify(data),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-Custom': 'value'
          }
        }
      );
    });
  });

  describe('createAcceptedResponse', () => {
    beforeEach(() => {
      mockResponse.mockClear();
    });

    it('should create accepted response with data', () => {
      const data = { message: 'accepted' };
      
      createAcceptedResponse(data);

      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify(data),
        {
          status: 202,
          headers: {
            'Content-Type': 'application/json'
          }
        }
      );
    });

    it('should create accepted response with custom headers', () => {
      const data = { message: 'accepted' };
      const customHeaders = { 'X-Custom': 'value' };
      
      createAcceptedResponse(data, customHeaders);

      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify(data),
        {
          status: 202,
          headers: {
            'Content-Type': 'application/json',
            'X-Custom': 'value'
          }
        }
      );
    });
  });
});