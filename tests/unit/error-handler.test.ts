import { APIError, ErrorHandler, CircuitBreaker, RetryHandler } from '../../src/error-handler';
import { ErrorCategory } from '../../src/types';

// Mock global setTimeout for testing
const mockSetTimeout = jest.fn((callback: Function, delay: number) => {
  // Execute callback immediately for testing
  callback();
  return 1; // Return a timer ID
});

// Mock global Response
const mockResponse = jest.fn();

beforeAll(() => {
  (globalThis as any).setTimeout = mockSetTimeout;
  (globalThis as any).Response = mockResponse;
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSetTimeout.mockClear();
  mockResponse.mockClear();
});

describe('APIError', () => {
  describe('constructor', () => {
    it('should create APIError with all properties', () => {
      const details = {
        category: ErrorCategory.CLIENT_ERROR,
        code: 'test_error',
        message: 'Test error message',
        retryable: true,
        retryDelay: 5,
        maxRetries: 3,
        context: { field: 'test' },
        httpStatus: 400
      };

      const error = new APIError(details);

      expect(error.name).toBe('APIError');
      expect(error.category).toBe(ErrorCategory.CLIENT_ERROR);
      expect(error.code).toBe('test_error');
      expect(error.message).toBe('Test error message');
      expect(error.httpStatus).toBe(400);
      expect(error.retryable).toBe(true);
      expect(error.retryDelay).toBe(5);
      expect(error.maxRetries).toBe(3);
      expect(error.context).toEqual({ field: 'test' });
    });

    it('should use default HTTP status when not provided', () => {
      const error = new APIError({
        category: ErrorCategory.AUTH_ERROR,
        code: 'auth_failed',
        message: 'Authentication failed',
        retryable: false
      });

      expect(error.httpStatus).toBe(401);
    });

    it('should set correct default HTTP status for each error category', () => {
      const testCases = [
        { category: ErrorCategory.CLIENT_ERROR, expectedStatus: 400 },
        { category: ErrorCategory.AUTH_ERROR, expectedStatus: 401 },
        { category: ErrorCategory.VALIDATION_ERROR, expectedStatus: 422 },
        { category: ErrorCategory.RATE_LIMIT_ERROR, expectedStatus: 429 },
        { category: ErrorCategory.SERVER_ERROR, expectedStatus: 500 },
        { category: ErrorCategory.TIMEOUT_ERROR, expectedStatus: 504 },
        { category: ErrorCategory.NETWORK_ERROR, expectedStatus: 502 },
        { category: ErrorCategory.SYSTEM_ERROR, expectedStatus: 500 }
      ];

      testCases.forEach(({ category, expectedStatus }) => {
        const error = new APIError({
          category,
          code: 'test',
          message: 'test',
          retryable: false
        });
        expect(error.httpStatus).toBe(expectedStatus);
      });
    });
  });

  describe('toResponse', () => {
    it('should create error response with all required fields', () => {
      const error = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'internal_error',
        message: 'Internal server error',
        retryable: true,
        retryDelay: 10
      });

      const requestId = 'test-request-123';
      const response = error.toResponse(requestId);

      expect(response.error.type).toBe(ErrorCategory.SERVER_ERROR);
      expect(response.error.code).toBe('internal_error');
      expect(response.error.message).toBe('Internal server error');
      expect(response.error.request_id).toBe(requestId);
      expect(response.error.timestamp).toBeDefined();
      expect(response.error.retry_after).toBe(10);
    });

    it('should not include retry_after when retryDelay is undefined', () => {
      const error = new APIError({
        category: ErrorCategory.CLIENT_ERROR,
        code: 'bad_request',
        message: 'Bad request',
        retryable: false
      });

      const response = error.toResponse('test-request');

      expect(response.error.retry_after).toBeUndefined();
    });
  });
});

describe('ErrorHandler', () => {
  describe('createClientError', () => {
    it('should create client error with correct properties', () => {
      const error = ErrorHandler.createClientError('invalid_input', 'Invalid input provided');

      expect(error.category).toBe(ErrorCategory.CLIENT_ERROR);
      expect(error.code).toBe('invalid_input');
      expect(error.message).toBe('Invalid input provided');
      expect(error.retryable).toBe(false);
      expect(error.httpStatus).toBe(400);
    });

    it('should include context when provided', () => {
      const context = { field: 'email', value: 'invalid-email' };
      const error = ErrorHandler.createClientError('validation_error', 'Invalid email', context);

      expect(error.context).toEqual(context);
    });

    it('should not include context when not provided', () => {
      const error = ErrorHandler.createClientError('bad_request', 'Bad request');

      expect(error.context).toBeUndefined();
    });
  });

  describe('createAuthError', () => {
    it('should create auth error with 401 status by default', () => {
      const error = ErrorHandler.createAuthError('invalid_token', 'Invalid authentication token');

      expect(error.category).toBe(ErrorCategory.AUTH_ERROR);
      expect(error.code).toBe('invalid_token');
      expect(error.message).toBe('Invalid authentication token');
      expect(error.retryable).toBe(false);
      expect(error.httpStatus).toBe(401);
    });

    it('should create auth error with 403 status for access_denied', () => {
      const error = ErrorHandler.createAuthError('access_denied', 'Access denied');

      expect(error.httpStatus).toBe(403);
    });
  });

  describe('createValidationError', () => {
    it('should create validation error without field context', () => {
      const error = ErrorHandler.createValidationError('Validation failed');

      expect(error.category).toBe(ErrorCategory.VALIDATION_ERROR);
      expect(error.code).toBe('validation_failed');
      expect(error.message).toBe('Validation failed');
      expect(error.retryable).toBe(false);
      expect(error.httpStatus).toBe(422);
      expect(error.context).toBeUndefined();
    });

    it('should create validation error with field context', () => {
      const error = ErrorHandler.createValidationError('Invalid email format', 'email');

      expect(error.context).toEqual({ field: 'email' });
    });
  });

  describe('createRateLimitError', () => {
    it('should create rate limit error with retry configuration', () => {
      const error = ErrorHandler.createRateLimitError(30);

      expect(error.category).toBe(ErrorCategory.RATE_LIMIT_ERROR);
      expect(error.code).toBe('rate_limit_exceeded');
      expect(error.message).toBe('Rate limit exceeded. Please retry after 30 seconds.');
      expect(error.retryable).toBe(true);
      expect(error.retryDelay).toBe(30);
      expect(error.maxRetries).toBe(5);
      expect(error.httpStatus).toBe(429);
    });
  });

  describe('createServerError', () => {
    it('should create retryable server error by default', () => {
      const error = ErrorHandler.createServerError('database_error', 'Database connection failed');

      expect(error.category).toBe(ErrorCategory.SERVER_ERROR);
      expect(error.code).toBe('database_error');
      expect(error.message).toBe('Database connection failed');
      expect(error.retryable).toBe(true);
      expect(error.retryDelay).toBe(5);
      expect(error.maxRetries).toBe(3);
      expect(error.httpStatus).toBe(500);
    });

    it('should create non-retryable server error when specified', () => {
      const error = ErrorHandler.createServerError('fatal_error', 'Fatal system error', false);

      expect(error.retryable).toBe(false);
      expect(error.retryDelay).toBeUndefined();
      expect(error.maxRetries).toBe(0);
    });
  });

  describe('createTimeoutError', () => {
    it('should create timeout error with default message', () => {
      const error = ErrorHandler.createTimeoutError();

      expect(error.category).toBe(ErrorCategory.TIMEOUT_ERROR);
      expect(error.code).toBe('timeout');
      expect(error.message).toBe('Request timeout');
      expect(error.retryable).toBe(true);
      expect(error.retryDelay).toBe(5);
      expect(error.maxRetries).toBe(3);
      expect(error.httpStatus).toBe(504);
    });

    it('should create timeout error with custom message', () => {
      const error = ErrorHandler.createTimeoutError('Custom timeout message');

      expect(error.message).toBe('Custom timeout message');
    });
  });

  describe('createNetworkError', () => {
    it('should create network error with default message', () => {
      const error = ErrorHandler.createNetworkError();

      expect(error.category).toBe(ErrorCategory.NETWORK_ERROR);
      expect(error.code).toBe('network_error');
      expect(error.message).toBe('Network error');
      expect(error.retryable).toBe(true);
      expect(error.retryDelay).toBe(10);
      expect(error.maxRetries).toBe(3);
      expect(error.httpStatus).toBe(502);
    });

    it('should create network error with custom message', () => {
      const error = ErrorHandler.createNetworkError('Connection refused');

      expect(error.message).toBe('Connection refused');
    });
  });

  describe('createSystemError', () => {
    it('should create system error', () => {
      const error = ErrorHandler.createSystemError('config_error', 'Configuration error');

      expect(error.category).toBe(ErrorCategory.SYSTEM_ERROR);
      expect(error.code).toBe('config_error');
      expect(error.message).toBe('Configuration error');
      expect(error.retryable).toBe(false);
      expect(error.httpStatus).toBe(500);
    });
  });

  describe('fromHttpStatus', () => {
    it('should create auth error for 401 status', () => {
      const error = ErrorHandler.fromHttpStatus(401, 'Unauthorized');

      expect(error.category).toBe(ErrorCategory.AUTH_ERROR);
      expect(error.code).toBe('unauthorized');
      expect(error.message).toBe('Unauthorized');
    });

    it('should create auth error for 403 status', () => {
      const error = ErrorHandler.fromHttpStatus(403);

      expect(error.category).toBe(ErrorCategory.AUTH_ERROR);
      expect(error.code).toBe('unauthorized');
      expect(error.message).toBe('HTTP 403 error');
    });

    it('should create rate limit error for 429 status', () => {
      const error = ErrorHandler.fromHttpStatus(429);

      expect(error.category).toBe(ErrorCategory.RATE_LIMIT_ERROR);
      expect(error.code).toBe('rate_limit_exceeded');
    });

    it('should create client error for 4xx status', () => {
      const error = ErrorHandler.fromHttpStatus(404, 'Not found');

      expect(error.category).toBe(ErrorCategory.CLIENT_ERROR);
      expect(error.code).toBe('http_404');
      expect(error.message).toBe('Not found');
    });

    it('should create timeout error for 504 status', () => {
      const error = ErrorHandler.fromHttpStatus(504);

      expect(error.category).toBe(ErrorCategory.TIMEOUT_ERROR);
      expect(error.code).toBe('timeout');
    });

    it('should create server error for 5xx status', () => {
      const error = ErrorHandler.fromHttpStatus(500, 'Internal server error');

      expect(error.category).toBe(ErrorCategory.SERVER_ERROR);
      expect(error.code).toBe('http_500');
      expect(error.message).toBe('Internal server error');
    });

    it('should create system error for other status codes', () => {
      const error = ErrorHandler.fromHttpStatus(200, 'Unexpected success');

      expect(error.category).toBe(ErrorCategory.SYSTEM_ERROR);
      expect(error.code).toBe('http_200');
      expect(error.message).toBe('Unexpected success');
    });
  });

  describe('calculateRetryDelay', () => {
    it('should calculate exponential backoff delay', () => {
      const baseDelay = 1000;
      const delay0 = ErrorHandler.calculateRetryDelay(baseDelay, 0);
      const delay1 = ErrorHandler.calculateRetryDelay(baseDelay, 1);
      const delay2 = ErrorHandler.calculateRetryDelay(baseDelay, 2);

      // Should be approximately baseDelay * 2^retryCount with jitter
      expect(delay0).toBeGreaterThanOrEqual(900); // 1000 - 10% jitter
      expect(delay0).toBeLessThanOrEqual(1100); // 1000 + 10% jitter
      
      expect(delay1).toBeGreaterThanOrEqual(1800); // 2000 - 10% jitter
      expect(delay1).toBeLessThanOrEqual(2200); // 2000 + 10% jitter
      
      expect(delay2).toBeGreaterThanOrEqual(3600); // 4000 - 10% jitter
      expect(delay2).toBeLessThanOrEqual(4400); // 4000 + 10% jitter
    });

    it('should respect maximum delay limit', () => {
      const baseDelay = 1000;
      const maxDelay = 5000;
      const delay = ErrorHandler.calculateRetryDelay(baseDelay, 10, maxDelay);

      expect(delay).toBeLessThanOrEqual(maxDelay);
    });
  });

  describe('shouldRetry', () => {
    it('should return false for non-retryable errors', () => {
      const error = new APIError({
        category: ErrorCategory.CLIENT_ERROR,
        code: 'bad_request',
        message: 'Bad request',
        retryable: false
      });

      expect(ErrorHandler.shouldRetry(error, 0)).toBe(false);
      expect(ErrorHandler.shouldRetry(error, 1)).toBe(false);
    });

    it('should return true when retry count is below max retries', () => {
      const error = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true,
        maxRetries: 3
      });

      expect(ErrorHandler.shouldRetry(error, 0)).toBe(true);
      expect(ErrorHandler.shouldRetry(error, 2)).toBe(true);
    });

    it('should return false when retry count reaches max retries', () => {
      const error = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true,
        maxRetries: 3
      });

      expect(ErrorHandler.shouldRetry(error, 3)).toBe(false);
      expect(ErrorHandler.shouldRetry(error, 5)).toBe(false);
    });

    it('should use default max retries when not specified', () => {
      const error = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true
      });

      expect(ErrorHandler.shouldRetry(error, 2)).toBe(true);
      expect(ErrorHandler.shouldRetry(error, 3)).toBe(false);
    });
  });

  describe('createErrorResponse', () => {
    it('should create Response with correct status and headers', () => {
      const error = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true,
        retryDelay: 30,
        httpStatus: 500
      });

      const requestId = 'test-request-123';
      ErrorHandler.createErrorResponse(error, requestId);

      expect(mockResponse).toHaveBeenCalledWith(
        expect.stringContaining('"type":"server_error"'),
        {
          status: 500,
          headers: {
            'Content-Type': 'application/json',
            'X-Request-ID': requestId,
            'Retry-After': '30'
          }
        }
      );
    });

    it('should not include Retry-After header when no retry delay', () => {
      const error = new APIError({
        category: ErrorCategory.CLIENT_ERROR,
        code: 'bad_request',
        message: 'Bad request',
        retryable: false,
        httpStatus: 400
      });

      const requestId = 'test-request-123';
      ErrorHandler.createErrorResponse(error, requestId);

      expect(mockResponse).toHaveBeenCalledWith(
        expect.any(String),
        {
          status: 400,
          headers: {
            'Content-Type': 'application/json',
            'X-Request-ID': requestId
          }
        }
      );
    });
  });

  describe('logError', () => {
    let mockConsoleError: jest.SpyInstance;

    beforeEach(() => {
      mockConsoleError = jest.spyOn(console, 'error').mockImplementation();
    });

    afterEach(() => {
      mockConsoleError.mockRestore();
    });

    it('should log error with all details', () => {
      const error = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true,
        context: { service: 'database' }
      });

      const requestId = 'test-request-123';
      const additionalContext = { userId: 'user-456' };

      ErrorHandler.logError(error, requestId, additionalContext);

      expect(mockConsoleError).toHaveBeenCalledWith(
        'API Error:',
        expect.stringContaining('"requestId":"test-request-123"')
      );

      const loggedData = JSON.parse(mockConsoleError.mock.calls[0][1]);
      expect(loggedData.requestId).toBe(requestId);
      expect(loggedData.error.category).toBe(ErrorCategory.SERVER_ERROR);
      expect(loggedData.error.code).toBe('server_error');
      expect(loggedData.error.message).toBe('Server error');
      expect(loggedData.context).toEqual({ service: 'database', userId: 'user-456' });
    });

    it('should log error without additional context', () => {
      const error = new APIError({
        category: ErrorCategory.CLIENT_ERROR,
        code: 'bad_request',
        message: 'Bad request',
        retryable: false
      });

      ErrorHandler.logError(error, 'test-request');

      expect(mockConsoleError).toHaveBeenCalled();
    });
  });
});

describe('CircuitBreaker', () => {
  let circuitBreaker: CircuitBreaker;

  beforeEach(() => {
    circuitBreaker = new CircuitBreaker(3, 60000, 30000);
  });

  describe('execute', () => {
    it('should execute operation successfully when circuit is closed', async () => {
      const operation = jest.fn().mockResolvedValue('success');

      const result = await circuitBreaker.execute(operation);

      expect(result).toBe('success');
      expect(operation).toHaveBeenCalledTimes(1);
      expect(circuitBreaker.getState()).toBe('closed');
      expect(circuitBreaker.getFailureCount()).toBe(0);
    });

    it('should track failures and open circuit after threshold', async () => {
      const operation = jest.fn().mockRejectedValue(new Error('Operation failed'));

      // Execute operations to reach failure threshold
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(operation);
        } catch (error) {
          // Expected to fail
        }
      }

      expect(circuitBreaker.getState()).toBe('open');
      expect(circuitBreaker.getFailureCount()).toBe(3);
    });

    it('should reject immediately when circuit is open', async () => {
      const operation = jest.fn().mockRejectedValue(new Error('Operation failed'));

      // Trigger circuit to open
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(operation);
        } catch (error) {
          // Expected to fail
        }
      }

      // Now circuit should be open and reject immediately
      await expect(circuitBreaker.execute(operation)).rejects.toThrow('Service temporarily unavailable');
      
      // Operation should not be called when circuit is open
      expect(operation).toHaveBeenCalledTimes(3); // Only the initial 3 calls
    });

    it('should transition to half-open after timeout', async () => {
      const operation = jest.fn().mockRejectedValue(new Error('Operation failed'));

      // Open the circuit
      for (let i = 0; i < 3; i++) {
        try {
          await circuitBreaker.execute(operation);
        } catch (error) {
          // Expected to fail
        }
      }

      expect(circuitBreaker.getState()).toBe('open');

      // Mock Date.now to simulate timeout passage
      const originalDateNow = Date.now;
      Date.now = jest.fn().mockReturnValue(originalDateNow() + 31000); // 31 seconds later

      // Next execution should transition to half-open
      operation.mockResolvedValueOnce('success');
      const result = await circuitBreaker.execute(operation);

      expect(result).toBe('success');
      expect(circuitBreaker.getState()).toBe('closed');
      expect(circuitBreaker.getFailureCount()).toBe(0);

      // Restore Date.now
      Date.now = originalDateNow;
    });

    it('should reset failures on successful execution', async () => {
      const operation = jest.fn();

      // Fail twice
      operation.mockRejectedValueOnce(new Error('Fail 1'));
      operation.mockRejectedValueOnce(new Error('Fail 2'));
      operation.mockResolvedValueOnce('success');

      try {
        await circuitBreaker.execute(operation);
      } catch (error) {
        // Expected first failure
      }

      try {
        await circuitBreaker.execute(operation);
      } catch (error) {
        // Expected second failure
      }

      expect(circuitBreaker.getFailureCount()).toBe(2);

      // Successful execution should reset failures
      const result = await circuitBreaker.execute(operation);
      expect(result).toBe('success');
      expect(circuitBreaker.getFailureCount()).toBe(0);
      expect(circuitBreaker.getState()).toBe('closed');
    });
  });

  describe('getState', () => {
    it('should return current circuit state', () => {
      expect(circuitBreaker.getState()).toBe('closed');
    });
  });

  describe('getFailureCount', () => {
    it('should return current failure count', () => {
      expect(circuitBreaker.getFailureCount()).toBe(0);
    });
  });
});

describe('RetryHandler', () => {
  describe('withRetry', () => {
    it('should succeed on first attempt', async () => {
      const operation = jest.fn().mockResolvedValue('success');

      const result = await RetryHandler.withRetry(operation);

      expect(result).toBe('success');
      expect(operation).toHaveBeenCalledTimes(1);
      expect(mockSetTimeout).not.toHaveBeenCalled();
    });

    it('should retry on retryable errors', async () => {
      const operation = jest.fn();
      const retryableError = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true
      });

      operation.mockRejectedValueOnce(retryableError);
      operation.mockRejectedValueOnce(retryableError);
      operation.mockResolvedValueOnce('success');

      const result = await RetryHandler.withRetry(operation);

      expect(result).toBe('success');
      expect(operation).toHaveBeenCalledTimes(3);
      expect(mockSetTimeout).toHaveBeenCalledTimes(2);
    });

    it('should not retry on non-retryable errors', async () => {
      const operation = jest.fn();
      const nonRetryableError = new APIError({
        category: ErrorCategory.CLIENT_ERROR,
        code: 'bad_request',
        message: 'Bad request',
        retryable: false
      });

      operation.mockRejectedValue(nonRetryableError);

      await expect(RetryHandler.withRetry(operation)).rejects.toThrow('Bad request');
      expect(operation).toHaveBeenCalledTimes(1);
      expect(mockSetTimeout).not.toHaveBeenCalled();
    });

    it('should respect maxRetries limit', async () => {
      const operation = jest.fn();
      const retryableError = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true
      });

      operation.mockRejectedValue(retryableError);

      await expect(RetryHandler.withRetry(operation, { maxRetries: 2 })).rejects.toThrow('Server error');
      expect(operation).toHaveBeenCalledTimes(3); // Initial + 2 retries
      expect(mockSetTimeout).toHaveBeenCalledTimes(2);
    });

    it('should use custom shouldRetry function', async () => {
      const operation = jest.fn();
      const customError = new Error('Custom error');
      const customShouldRetry = jest.fn().mockReturnValue(true);

      operation.mockRejectedValueOnce(customError);
      operation.mockResolvedValueOnce('success');

      const result = await RetryHandler.withRetry(operation, {
        shouldRetry: customShouldRetry
      });

      expect(result).toBe('success');
      expect(customShouldRetry).toHaveBeenCalledWith(customError);
      expect(operation).toHaveBeenCalledTimes(2);
    });

    it('should use custom delay parameters', async () => {
      const operation = jest.fn();
      const retryableError = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true
      });

      operation.mockRejectedValueOnce(retryableError);
      operation.mockResolvedValueOnce('success');

      await RetryHandler.withRetry(operation, {
        baseDelay: 2000,
        maxDelay: 10000
      });

      expect(operation).toHaveBeenCalledTimes(2);
      expect(mockSetTimeout).toHaveBeenCalledTimes(1);
    });

    it('should throw last error when all retries exhausted', async () => {
      const operation = jest.fn();
      const retryableError = new APIError({
        category: ErrorCategory.SERVER_ERROR,
        code: 'server_error',
        message: 'Server error',
        retryable: true
      });

      operation.mockRejectedValue(retryableError);

      await expect(RetryHandler.withRetry(operation, { maxRetries: 1 })).rejects.toThrow('Server error');
      expect(operation).toHaveBeenCalledTimes(2); // Initial + 1 retry
    });
  });
});