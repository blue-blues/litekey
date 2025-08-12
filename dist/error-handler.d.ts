import { ErrorCategory, ErrorDetails, ErrorResponse } from './types';
export declare class APIError extends Error {
    readonly category: ErrorCategory;
    readonly code: string;
    readonly httpStatus: number;
    readonly retryable: boolean;
    readonly retryDelay: number | undefined;
    readonly maxRetries: number | undefined;
    readonly context: Record<string, any> | undefined;
    constructor(details: ErrorDetails & {
        httpStatus?: number;
    });
    private getDefaultHttpStatus;
    toResponse(requestId: string): ErrorResponse;
}
export declare class ErrorHandler {
    static createClientError(code: string, message: string, context?: Record<string, any>): APIError;
    static createAuthError(code: string, message: string): APIError;
    static createValidationError(message: string, field?: string): APIError;
    static createRateLimitError(retryAfter: number): APIError;
    static createServerError(code: string, message: string, retryable?: boolean): APIError;
    static createTimeoutError(message?: string): APIError;
    static createNetworkError(message?: string): APIError;
    static createSystemError(code: string, message: string): APIError;
    static fromHttpStatus(status: number, message?: string): APIError;
    static calculateRetryDelay(baseDelay: number, retryCount: number, maxDelay?: number): number;
    static shouldRetry(error: APIError, retryCount: number): boolean;
    static createErrorResponse(error: APIError, requestId: string): any;
    static logError(error: APIError, requestId: string, context?: Record<string, any>): void;
}
export declare class CircuitBreaker {
    private readonly errorThreshold;
    private readonly timeWindow;
    private readonly openTimeout;
    private failures;
    private lastFailureTime;
    private state;
    constructor(errorThreshold?: number, timeWindow?: number, // 1 minute
    openTimeout?: number);
    execute<T>(operation: () => Promise<T>): Promise<T>;
    private onSuccess;
    private onFailure;
    getState(): string;
    getFailureCount(): number;
}
export declare class RetryHandler {
    static withRetry<T>(operation: () => Promise<T>, options?: {
        maxRetries?: number;
        baseDelay?: number;
        maxDelay?: number;
        shouldRetry?: (error: any) => boolean;
    }): Promise<T>;
}
//# sourceMappingURL=error-handler.d.ts.map