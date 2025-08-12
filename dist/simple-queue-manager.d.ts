import { Env } from './types';
export interface QueueItem {
    requestId: string;
    clientId: string;
    request: {
        method: string;
        path: string;
        headers: Record<string, string>;
        body: string;
    };
    timestamp: number;
    priority: number;
    retryCount: number;
}
export declare class SimpleQueueManager {
    private queue;
    private processing;
    private env;
    private openaiInterface;
    constructor(env: Env);
    addToQueue(item: QueueItem): Promise<{
        queuePosition: number;
        estimatedWaitTime: number;
    }>;
    private processQueue;
    private processRequest;
    private handleProcessingError;
    private updateRequestStatus;
    private storeResult;
    private storeErrorResult;
    getQueueStatus(): {
        queueDepth: number;
        processing: boolean;
    };
    getRequestStatus(requestId: string): Promise<any>;
    cancelRequest(requestId: string): boolean;
}
//# sourceMappingURL=simple-queue-manager.d.ts.map