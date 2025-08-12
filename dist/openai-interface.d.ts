import { ChatCompletionRequest, ChatCompletionResponse, QueueResponse, StatusResponse, ResultResponse, Env } from './types';
export declare class OpenAIInterface {
    private env;
    constructor(env: Env);
    validateChatCompletionRequest(body: any): {
        valid: boolean;
        error?: string;
        request?: ChatCompletionRequest;
    };
    createQueueResponse(requestId: string, queuePosition: number, estimatedWaitTime: number, baseUrl: string): QueueResponse;
    createStatusResponse(requestId: string, status: 'queued' | 'processing' | 'completed' | 'failed' | 'retrying', queuePosition?: number, createdAt?: string, processingStartedAt?: string, estimatedCompletion?: string, retryCount?: number, error?: string): StatusResponse;
    createResultResponse(requestId: string, status: 'completed' | 'failed', result?: ChatCompletionResponse, queueTime?: number, processingTime?: number, retryCount?: number, error?: any): ResultResponse;
    forwardToSamuraiAPI(request: ChatCompletionRequest): Promise<ChatCompletionResponse>;
    generateRequestId(): string;
    calculateEstimatedWaitTime(queuePosition: number, averageProcessingTime?: number): number;
    addQueueMetadata(response: ChatCompletionResponse, metadata: {
        requestId: string;
        queueTime: number;
        processingTime: number;
    }): ChatCompletionResponse;
    createStreamingResponse(requestId: string): any;
    validateRequestSize(body: string, maxSize?: number): boolean;
    sanitizeRequest(request: ChatCompletionRequest): ChatCompletionRequest;
    private sanitizeString;
    createCORSHeaders(): Record<string, string>;
    createSecurityHeaders(): Record<string, string>;
}
export declare function isStreamingRequest(request: ChatCompletionRequest): boolean;
export declare function extractPriority(headers: any): number;
export declare function extractClientId(headers: any): string | undefined;
export declare function createSuccessResponse(data: any, headers?: Record<string, string>): any;
export declare function createAcceptedResponse(data: any, headers?: Record<string, string>): any;
//# sourceMappingURL=openai-interface.d.ts.map