import { ErrorCategory, ErrorDetails, ErrorResponse } from './types';

export class APIError extends Error {
  public readonly category: ErrorCategory;
  public readonly code: string;
  public readonly httpStatus: number;
  public readonly retryable: boolean;
  public readonly retryDelay: number | undefined;
  public readonly maxRetries: number | undefined;
  public readonly context: Record<string, any> | undefined;

  constructor(details: ErrorDetails & { httpStatus?: number }) {
    super(details.message);
    this.name = 'APIError';
    this.category = details.category;
    this.code = details.code;
    this.httpStatus = details.httpStatus || this.getDefaultHttpStatus(details.category);
    this.retryable = details.retryable;
    this.retryDelay = details.retryDelay;
    this.maxRetries = details.maxRetries;
    this.context = details.context;
  }

  private getDefaultHttpStatus(category: ErrorCategory): number {
    switch (category) {
      case ErrorCategory.CLIENT_ERROR:
        return 400;
      case ErrorCategory.AUTH_ERROR:
        return 401;
      case ErrorCategory.VALIDATION_ERROR:
        return 422;
      case ErrorCategory.RATE_LIMIT_ERROR:
        return 429;
      case ErrorCategory.SERVER_ERROR:
        return 500;
      case ErrorCategory.TIMEOUT_ERROR:
        return 504;
      case ErrorCategory.NETWORK_ERROR:
        return 502;
      case ErrorCategory.SYSTEM_ERROR:
        return 500;
      default:
        return 500;
    }
  }

  public toResponse(requestId: string): ErrorResponse {
    const errorResponse: ErrorResponse = {
      error: {
        type: this.category,
        code: this.code,
        message: this.message,
        request_id: requestId,
        timestamp: new Date().toISOString()
      }
    };
    
    if (this.retryDelay !== undefined) {
      errorResponse.error.retry_after = this.retryDelay;
    }
    
    return errorResponse;
  }
}

export class ErrorHandler {
  public static createClientError(code: string, message: string, context?: Record<string, any>): APIError {
    const details: ErrorDetails = {
      category: ErrorCategory.CLIENT_ERROR,
      code,
      message,
      retryable: false
    };
    
    if (context !== undefined) {
      details.context = context;
    }
    
    return new APIError(details);
  }

  public static createAuthError(code: string, message: string): APIError {
    return new APIError({
      category: ErrorCategory.AUTH_ERROR,
      code,
      message,
      retryable: false,
      httpStatus: code === 'access_denied' ? 403 : 401
    });
  }

  public static createValidationError(message: string, field?: string): APIError {
    const details: ErrorDetails = {
      category: ErrorCategory.VALIDATION_ERROR,
      code: 'validation_failed',
      message,
      retryable: false
    };
    
    if (field !== undefined) {
      details.context = { field };
    }
    
    return new APIError(details);
  }

  public static createRateLimitError(retryAfter: number): APIError {
    return new APIError({
      category: ErrorCategory.RATE_LIMIT_ERROR,
      code: 'rate_limit_exceeded',
      message: `Rate limit exceeded. Please retry after ${retryAfter} seconds.`,
      retryable: true,
      retryDelay: retryAfter,
      maxRetries: 5
    });
  }

  public static createServerError(code: string, message: string, retryable = true): APIError {
    const details: ErrorDetails = {
      category: ErrorCategory.SERVER_ERROR,
      code,
      message,
      retryable,
      maxRetries: retryable ? 3 : 0
    };
    
    if (retryable) {
      details.retryDelay = 5;
    }
    
    return new APIError(details);
  }

  public static createTimeoutError(message = 'Request timeout'): APIError {
    return new APIError({
      category: ErrorCategory.TIMEOUT_ERROR,
      code: 'timeout',
      message,
      retryable: true,
      retryDelay: 5,
      maxRetries: 3
    });
  }

  public static createNetworkError(message = 'Network error'): APIError {
    return new APIError({
      category: ErrorCategory.NETWORK_ERROR,
      code: 'network_error',
      message,
      retryable: true,
      retryDelay: 10,
      maxRetries: 3
    });
  }

  public static createSystemError(code: string, message: string): APIError {
    return new APIError({
      category: ErrorCategory.SYSTEM_ERROR,
      code,
      message,
      retryable: false
    });
  }

  public static fromHttpStatus(status: number, message?: string): APIError {
    const defaultMessage = message || `HTTP ${status} error`;
    
    if (status >= 400 && status < 500) {
      if (status === 401 || status === 403) {
        return this.createAuthError('unauthorized', defaultMessage);
      }
      if (status === 429) {
        return this.createRateLimitError(30);
      }
      return this.createClientError(`http_${status}`, defaultMessage);
    }
    
    if (status >= 500) {
      if (status === 504) {
        return this.createTimeoutError(defaultMessage);
      }
      return this.createServerError(`http_${status}`, defaultMessage);
    }
    
    return this.createSystemError(`http_${status}`, defaultMessage);
  }

  public static calculateRetryDelay(
    baseDelay: number,
    retryCount: number,
    maxDelay: number = 300000 // 5 minutes
  ): number {
    const exponentialDelay = baseDelay * Math.pow(2, retryCount);
    const jitter = Math.random() * 0.1 * exponentialDelay; // ±10% jitter
    return Math.min(exponentialDelay + jitter, maxDelay);
  }

  public static shouldRetry(error: APIError, retryCount: number): boolean {
    if (!error.retryable) {
      return false;
    }
    
    const maxRetries = error.maxRetries || 3;
    return retryCount < maxRetries;
  }

  public static createErrorResponse(error: APIError, requestId: string): any {
    const errorResponse = error.toResponse(requestId);
    
    return new (globalThis as any).Response(JSON.stringify(errorResponse), {
      status: error.httpStatus,
      headers: {
        'Content-Type': 'application/json',
        'X-Request-ID': requestId,
        ...(error.retryDelay && { 'Retry-After': error.retryDelay.toString() })
      }
    });
  }

  public static logError(error: APIError, requestId: string, context?: Record<string, any>): void {
    const logData = {
      timestamp: new Date().toISOString(),
      requestId,
      error: {
        category: error.category,
        code: error.code,
        message: error.message,
        httpStatus: error.httpStatus,
        retryable: error.retryable,
        stack: error.stack
      },
      context: { ...error.context, ...context }
    };

    (globalThis as any).console.error('API Error:', JSON.stringify(logData));
  }
}

// Circuit Breaker implementation
export class CircuitBreaker {
  private failures = 0;
  private lastFailureTime = 0;
  private state: 'closed' | 'open' | 'half-open' = 'closed';
  
  constructor(
    private readonly errorThreshold: number = 5,
    private readonly timeWindow: number = 60000, // 1 minute
    private readonly openTimeout: number = 30000 // 30 seconds
  ) {}

  public async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.state === 'open') {
      if (Date.now() - this.lastFailureTime > this.openTimeout) {
        this.state = 'half-open';
      } else {
        throw ErrorHandler.createServerError('circuit_breaker_open', 'Service temporarily unavailable');
      }
    }

    try {
      const result = await operation();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }

  private onSuccess(): void {
    this.failures = 0;
    this.state = 'closed';
  }

  private onFailure(): void {
    this.failures++;
    this.lastFailureTime = Date.now();
    
    if (this.failures >= this.errorThreshold) {
      this.state = 'open';
    }
  }

  public getState(): string {
    return this.state;
  }

  public getFailureCount(): number {
    return this.failures;
  }
}

// Retry utility with exponential backoff
export class RetryHandler {
  public static async withRetry<T>(
    operation: () => Promise<T>,
    options: {
      maxRetries?: number;
      baseDelay?: number;
      maxDelay?: number;
      shouldRetry?: (error: any) => boolean;
    } = {}
  ): Promise<T> {
    const {
      maxRetries = 3,
      baseDelay = 1000,
      maxDelay = 30000,
      shouldRetry = (error) => error instanceof APIError && error.retryable
    } = options;

    let lastError: any;
    
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        
        if (attempt === maxRetries || !shouldRetry(error)) {
          throw error;
        }
        
        const delay = ErrorHandler.calculateRetryDelay(baseDelay, attempt, maxDelay);
        await new Promise(resolve => (globalThis as any).setTimeout(resolve, delay));
      }
    }
    
    throw lastError;
  }
}