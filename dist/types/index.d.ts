declare global {
    interface KVNamespace {
        get(key: string, options?: {
            type?: 'text' | 'json' | 'arrayBuffer' | 'stream';
        }): Promise<any>;
        put(key: string, value: string | ArrayBuffer | ArrayBufferView | any, options?: {
            expirationTtl?: number;
            expiration?: number;
            metadata?: any;
        }): Promise<void>;
        delete(key: string): Promise<void>;
        list(options?: {
            prefix?: string;
            limit?: number;
            cursor?: string;
        }): Promise<{
            keys: Array<{
                name: string;
                expiration?: number;
                metadata?: any;
            }>;
            list_complete: boolean;
            cursor?: string;
        }>;
    }
    interface Queue {
        send(message: any, options?: {
            delaySeconds?: number;
        }): Promise<void>;
        sendBatch(messages: Array<{
            body: any;
            delaySeconds?: number;
        }>): Promise<void>;
    }
    interface DurableObjectNamespace {
        get(id: DurableObjectId): DurableObjectStub;
        idFromName(name: string): DurableObjectId;
        idFromString(id: string): DurableObjectId;
        newUniqueId(): DurableObjectId;
    }
    interface DurableObjectId {
        toString(): string;
        equals(other: DurableObjectId): boolean;
    }
    interface DurableObjectStub {
        fetch(request: any): Promise<any>;
    }
    interface DurableObjectState {
        storage: DurableObjectStorage;
        waitUntil(promise: Promise<any>): void;
        id: DurableObjectId;
    }
    interface DurableObjectStorage {
        get<T = any>(key: string): Promise<T | undefined>;
        get<T = any>(keys: string[]): Promise<Map<string, T>>;
        put<T = any>(key: string, value: T): Promise<void>;
        put<T = any>(entries: Record<string, T>): Promise<void>;
        delete(key: string): Promise<boolean>;
        delete(keys: string[]): Promise<number>;
        list<T = any>(options?: {
            start?: string;
            end?: string;
            prefix?: string;
            reverse?: boolean;
            limit?: number;
        }): Promise<Map<string, T>>;
    }
    interface ExecutionContext {
        waitUntil(promise: Promise<any>): void;
        passThroughOnException(): void;
    }
}
export interface Env {
    ENVIRONMENT: 'development' | 'staging' | 'production';
    SAMURAI_API_URL: string;
    SAMURAI_API_KEY: string;
    LOG_LEVEL: 'debug' | 'info' | 'warn' | 'error';
    ENABLE_METRICS: string;
    OPENAI_DATA: KVNamespace;
    JWT_SECRET: string;
    ENCRYPTION_KEY: string;
}
export interface ChatCompletionRequest {
    model: string;
    messages: Array<{
        role: 'system' | 'user' | 'assistant';
        content: string;
        name?: string;
    }>;
    temperature?: number;
    max_tokens?: number;
    top_p?: number;
    n?: number;
    stream?: boolean;
    stop?: string | string[];
    presence_penalty?: number;
    frequency_penalty?: number;
    logit_bias?: Record<string, number>;
    user?: string;
}
export interface ChatCompletionResponse {
    id: string;
    object: 'chat.completion';
    created: number;
    model: string;
    choices: Array<{
        index: number;
        message: {
            role: 'assistant';
            content: string;
        };
        finish_reason: 'stop' | 'length' | 'content_filter' | null;
    }>;
    usage: {
        prompt_tokens: number;
        completion_tokens: number;
        total_tokens: number;
    };
    queue_metadata?: {
        request_id: string;
        queue_time: number;
        processing_time: number;
        total_time: number;
    };
}
export interface QueueMessage {
    requestId: string;
    clientId: string;
    timestamp: number;
    priority: number;
    request: {
        method: string;
        path: string;
        headers: Record<string, string>;
        body: string;
    };
    metadata: {
        retryCount: number;
        originalTimestamp: number;
        clientApiKey: string;
    };
}
export interface QueueItem {
    requestId: string;
    clientId: string;
    status: RequestStatus;
    queuedAt: number;
    processingStartedAt?: number;
    completedAt?: number;
    estimatedCompletionTime?: number;
    retryCount: number;
    priority: number;
    result?: any;
    error?: string;
}
export type RequestStatus = 'queued' | 'processing' | 'completed' | 'failed' | 'retrying';
export interface QueueState {
    activeRequests: Map<string, QueueItem>;
    queuePosition: Map<string, number>;
    processingStatus: {
        currentRequest: string | null;
        lastProcessedAt: number;
        totalProcessed: number;
        totalFailed: number;
    };
    metrics: {
        averageProcessingTime: number;
        queueDepth: number;
        throughputPerMinute: number;
    };
}
export interface APIKey {
    keyId: string;
    keyHash: string;
    clientId: string;
    projectId: string;
    status: 'active' | 'inactive' | 'suspended';
    createdAt: string;
    expiresAt?: string;
    permissions: string[];
    rateLimit: {
        requestsPerMinute: number;
        requestsPerDay: number;
        concurrentRequests: number;
    };
    metadata: {
        name: string;
        description?: string;
        environment: 'production' | 'staging' | 'development';
        ipWhitelist?: string[];
        referrerWhitelist?: string[];
    };
}
export interface AuthenticationResult {
    success: boolean;
    clientId?: string;
    projectId?: string;
    permissions?: string[];
    rateLimit?: RateLimitConfig;
    error?: {
        code: string;
        message: string;
    };
}
export interface RateLimitConfig {
    requestsPerMinute: number;
    requestsPerDay: number;
    concurrentRequests: number;
}
export interface RateLimitState {
    requestsThisMinute: number;
    requestsToday: number;
    concurrentRequests: number;
    windowStart: number;
    dayStart: number;
}
export interface RateLimitResult {
    allowed: boolean;
    reason?: string;
    resetTime?: number;
    remaining: number;
}
export declare enum ErrorCategory {
    CLIENT_ERROR = "client_error",
    SERVER_ERROR = "server_error",
    NETWORK_ERROR = "network_error",
    TIMEOUT_ERROR = "timeout_error",
    RATE_LIMIT_ERROR = "rate_limit",
    AUTH_ERROR = "auth_error",
    VALIDATION_ERROR = "validation",
    SYSTEM_ERROR = "system_error"
}
export interface ErrorDetails {
    category: ErrorCategory;
    code: string;
    message: string;
    retryable: boolean;
    retryDelay?: number;
    maxRetries?: number;
    context?: Record<string, any>;
}
export interface ErrorResponse {
    error: {
        type: string;
        code: string;
        message: string;
        param?: string;
        request_id: string;
        timestamp: string;
        retry_after?: number;
    };
}
export interface QueueResponse {
    request_id: string;
    status: RequestStatus;
    queue_position: number;
    estimated_wait_time: number;
    created_at: string;
    status_url: string;
    result_url: string;
    websocket_url: string;
}
export interface StatusResponse {
    request_id: string;
    status: RequestStatus;
    queue_position?: number;
    created_at: string;
    started_processing_at?: string;
    estimated_completion?: string;
    retry_count: number;
    error?: string;
}
export interface ResultResponse {
    request_id: string;
    status: RequestStatus;
    result?: ChatCompletionResponse;
    metadata?: {
        queue_time: number;
        processing_time: number;
        total_time: number;
        retry_count: number;
    };
    error?: ErrorResponse['error'];
}
export interface WebSocketMessage {
    type: 'status_update' | 'result' | 'error';
    request_id: string;
    data?: any;
    error?: ErrorResponse['error'];
}
export interface ProcessingMetrics {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    averageProcessingTime: number;
    currentQueueDepth: number;
    throughputPerMinute: number;
    errorRate: number;
    retryRate: number;
}
export interface PerformanceMetrics {
    apiGatewayLatency: number;
    authenticationLatency: number;
    queueLatency: number;
    processingLatency: number;
    requestsPerSecond: number;
    requestsPerMinute: number;
    completedRequestsPerMinute: number;
    queueDepth: number;
    averageWaitTime: number;
    queueThroughput: number;
    errorRate: number;
    timeoutRate: number;
    retryRate: number;
    cpuUtilization: number;
    memoryUtilization: number;
    kvOperationsPerSecond: number;
    durableObjectRequests: number;
}
export interface RetryConfig {
    maxRetries: number;
    baseDelay: number;
    maxDelay: number;
    backoffMultiplier: number;
    jitter: boolean;
}
export interface CircuitBreakerConfig {
    errorThreshold: number;
    requestThreshold: number;
    timeWindow: number;
    openTimeout: number;
    halfOpenMaxRequests: number;
}
export interface SecurityConfig {
    enableThreatDetection: boolean;
    maxFailedAuthAttempts: number;
    suspiciousPatterns: RegExp[];
    blockedIPs: string[];
    rateLimitThresholds: {
        requestsPerSecond: number;
        uniqueClientsPerMinute: number;
    };
}
//# sourceMappingURL=index.d.ts.map