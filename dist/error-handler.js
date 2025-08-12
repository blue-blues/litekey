import { ErrorCategory } from './types';
export class APIError extends Error {
    category;
    code;
    httpStatus;
    retryable;
    retryDelay;
    maxRetries;
    context;
    constructor(details) {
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
    getDefaultHttpStatus(category) {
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
    toResponse(requestId) {
        const errorResponse = {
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
    static createClientError(code, message, context) {
        const details = {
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
    static createAuthError(code, message) {
        return new APIError({
            category: ErrorCategory.AUTH_ERROR,
            code,
            message,
            retryable: false,
            httpStatus: code === 'access_denied' ? 403 : 401
        });
    }
    static createValidationError(message, field) {
        const details = {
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
    static createRateLimitError(retryAfter) {
        return new APIError({
            category: ErrorCategory.RATE_LIMIT_ERROR,
            code: 'rate_limit_exceeded',
            message: `Rate limit exceeded. Please retry after ${retryAfter} seconds.`,
            retryable: true,
            retryDelay: retryAfter,
            maxRetries: 5
        });
    }
    static createServerError(code, message, retryable = true) {
        const details = {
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
    static createTimeoutError(message = 'Request timeout') {
        return new APIError({
            category: ErrorCategory.TIMEOUT_ERROR,
            code: 'timeout',
            message,
            retryable: true,
            retryDelay: 5,
            maxRetries: 3
        });
    }
    static createNetworkError(message = 'Network error') {
        return new APIError({
            category: ErrorCategory.NETWORK_ERROR,
            code: 'network_error',
            message,
            retryable: true,
            retryDelay: 10,
            maxRetries: 3
        });
    }
    static createSystemError(code, message) {
        return new APIError({
            category: ErrorCategory.SYSTEM_ERROR,
            code,
            message,
            retryable: false
        });
    }
    static fromHttpStatus(status, message) {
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
    static calculateRetryDelay(baseDelay, retryCount, maxDelay = 300000 // 5 minutes
    ) {
        const exponentialDelay = baseDelay * Math.pow(2, retryCount);
        const jitter = Math.random() * 0.1 * exponentialDelay; // ±10% jitter
        return Math.min(exponentialDelay + jitter, maxDelay);
    }
    static shouldRetry(error, retryCount) {
        if (!error.retryable) {
            return false;
        }
        const maxRetries = error.maxRetries || 3;
        return retryCount < maxRetries;
    }
    static createErrorResponse(error, requestId) {
        const errorResponse = error.toResponse(requestId);
        return new globalThis.Response(JSON.stringify(errorResponse), {
            status: error.httpStatus,
            headers: {
                'Content-Type': 'application/json',
                'X-Request-ID': requestId,
                ...(error.retryDelay && { 'Retry-After': error.retryDelay.toString() })
            }
        });
    }
    static logError(error, requestId, context) {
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
        globalThis.console.error('API Error:', JSON.stringify(logData));
    }
}
// Circuit Breaker implementation
export class CircuitBreaker {
    errorThreshold;
    timeWindow;
    openTimeout;
    failures = 0;
    lastFailureTime = 0;
    state = 'closed';
    constructor(errorThreshold = 5, timeWindow = 60000, // 1 minute
    openTimeout = 30000 // 30 seconds
    ) {
        this.errorThreshold = errorThreshold;
        this.timeWindow = timeWindow;
        this.openTimeout = openTimeout;
    }
    async execute(operation) {
        if (this.state === 'open') {
            if (Date.now() - this.lastFailureTime > this.openTimeout) {
                this.state = 'half-open';
            }
            else {
                throw ErrorHandler.createServerError('circuit_breaker_open', 'Service temporarily unavailable');
            }
        }
        try {
            const result = await operation();
            this.onSuccess();
            return result;
        }
        catch (error) {
            this.onFailure();
            throw error;
        }
    }
    onSuccess() {
        this.failures = 0;
        this.state = 'closed';
    }
    onFailure() {
        this.failures++;
        this.lastFailureTime = Date.now();
        if (this.failures >= this.errorThreshold) {
            this.state = 'open';
        }
    }
    getState() {
        return this.state;
    }
    getFailureCount() {
        return this.failures;
    }
}
// Retry utility with exponential backoff
export class RetryHandler {
    static async withRetry(operation, options = {}) {
        const { maxRetries = 3, baseDelay = 1000, maxDelay = 30000, shouldRetry = (error) => error instanceof APIError && error.retryable } = options;
        let lastError;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                return await operation();
            }
            catch (error) {
                lastError = error;
                if (attempt === maxRetries || !shouldRetry(error)) {
                    throw error;
                }
                const delay = ErrorHandler.calculateRetryDelay(baseDelay, attempt, maxDelay);
                await new Promise(resolve => globalThis.setTimeout(resolve, delay));
            }
        }
        throw lastError;
    }
}
//# sourceMappingURL=error-handler.js.map