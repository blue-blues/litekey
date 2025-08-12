import { OpenAIInterface } from './openai-interface';
import { ErrorHandler, RetryHandler } from './error-handler';
export class SimpleQueueManager {
    queue = [];
    processing = false;
    env;
    openaiInterface;
    constructor(env) {
        this.env = env;
        this.openaiInterface = new OpenAIInterface(env);
    }
    async addToQueue(item) {
        this.queue.push(item);
        // Sort by priority (higher first), then by timestamp (earlier first)
        this.queue.sort((a, b) => {
            if (a.priority !== b.priority) {
                return b.priority - a.priority;
            }
            return a.timestamp - b.timestamp;
        });
        const queuePosition = this.queue.findIndex(q => q.requestId === item.requestId) + 1;
        const estimatedWaitTime = queuePosition * 30; // 30 seconds per request estimate
        // Store initial status in KV
        await this.updateRequestStatus(item.requestId, 'queued', {
            queuePosition,
            estimatedWaitTime,
            queuedAt: item.timestamp
        });
        // Start processing if not already processing
        if (!this.processing) {
            this.processQueue();
        }
        return { queuePosition, estimatedWaitTime };
    }
    async processQueue() {
        if (this.processing || this.queue.length === 0) {
            return;
        }
        this.processing = true;
        while (this.queue.length > 0) {
            const item = this.queue.shift();
            if (!item)
                break;
            try {
                await this.processRequest(item);
            }
            catch (error) {
                globalThis.console.error('Failed to process request:', error);
                await this.handleProcessingError(item, error);
            }
        }
        this.processing = false;
    }
    async processRequest(item) {
        const startTime = Date.now();
        try {
            // Update status to processing
            await this.updateRequestStatus(item.requestId, 'processing', {
                processingStartedAt: startTime
            });
            // Parse request body
            const requestData = JSON.parse(item.request.body);
            // Sanitize the request
            const sanitizedRequest = this.openaiInterface.sanitizeRequest(requestData);
            // Forward to SamuraiAPI with retry logic
            const result = await RetryHandler.withRetry(() => this.openaiInterface.forwardToSamuraiAPI(sanitizedRequest), {
                maxRetries: 3,
                baseDelay: 5000,
                maxDelay: 30000,
                shouldRetry: (error) => {
                    return error?.retryable === true &&
                        error?.category !== 'client_error';
                }
            });
            // Calculate processing time
            const processingTime = Date.now() - startTime;
            // Add queue metadata to response
            const responseWithMetadata = this.openaiInterface.addQueueMetadata(result, {
                requestId: item.requestId,
                queueTime: startTime - item.timestamp,
                processingTime
            });
            // Store result in KV
            await this.storeResult(item.requestId, responseWithMetadata, processingTime, startTime - item.timestamp);
            // Update status to completed
            await this.updateRequestStatus(item.requestId, 'completed', {
                completedAt: Date.now(),
                processingTime
            });
        }
        catch (error) {
            const processingTime = Date.now() - startTime;
            // Log error details
            ErrorHandler.logError(error, item.requestId, {
                clientId: item.clientId,
                processingTime,
                retryCount: item.retryCount
            });
            // Determine if retryable
            const retryable = ErrorHandler.shouldRetry(error, item.retryCount);
            if (retryable && item.retryCount < 3) {
                // Increment retry count and re-queue
                item.retryCount++;
                item.timestamp = Date.now() + ErrorHandler.calculateRetryDelay(5000, item.retryCount);
                // Update status to retrying
                await this.updateRequestStatus(item.requestId, 'retrying', {
                    error: error.message,
                    retryCount: item.retryCount
                });
                // Add back to queue with delay
                globalThis.setTimeout(() => {
                    this.queue.push(item);
                    this.queue.sort((a, b) => {
                        if (a.priority !== b.priority) {
                            return b.priority - a.priority;
                        }
                        return a.timestamp - b.timestamp;
                    });
                }, ErrorHandler.calculateRetryDelay(5000, item.retryCount));
            }
            else {
                // Mark as permanently failed
                await this.updateRequestStatus(item.requestId, 'failed', {
                    error: error.message,
                    retryCount: item.retryCount,
                    completedAt: Date.now()
                });
                // Store error result
                await this.storeErrorResult(item.requestId, error);
            }
        }
    }
    async handleProcessingError(item, error) {
        await this.updateRequestStatus(item.requestId, 'failed', {
            error: error.message || 'Processing failed',
            completedAt: Date.now()
        });
        await this.storeErrorResult(item.requestId, error);
    }
    async updateRequestStatus(requestId, status, additionalData) {
        try {
            // Get existing status data
            const existingData = await this.env.OPENAI_DATA.get(`status:${requestId}`, { type: 'json' }) || {};
            // Update with new data
            const updatedData = {
                ...existingData,
                requestId,
                status,
                updatedAt: Date.now(),
                ...additionalData
            };
            await this.env.OPENAI_DATA.put(`status:${requestId}`, JSON.stringify(updatedData), {
                expirationTtl: 3600 // 1 hour
            });
        }
        catch (error) {
            globalThis.console.error('Error updating request status:', error);
        }
    }
    async storeResult(requestId, result, processingTime, queueTime) {
        try {
            const resultData = {
                requestId,
                status: 'completed',
                result,
                completedAt: new Date().toISOString(),
                processingTime,
                queueTime,
                totalTime: processingTime + queueTime
            };
            await this.env.OPENAI_DATA.put(`result:${requestId}`, JSON.stringify(resultData), { expirationTtl: 3600 } // 1 hour
            );
        }
        catch (error) {
            globalThis.console.error('Failed to store result:', error);
        }
    }
    async storeErrorResult(requestId, error) {
        try {
            const errorData = {
                requestId,
                status: 'failed',
                error: {
                    type: error.category || 'unknown_error',
                    code: error.code || 'processing_failed',
                    message: error.message || 'Processing failed',
                    timestamp: new Date().toISOString()
                }
            };
            await this.env.OPENAI_DATA.put(`result:${requestId}`, JSON.stringify(errorData), { expirationTtl: 3600 } // 1 hour
            );
        }
        catch (storageError) {
            globalThis.console.error('Failed to store error result:', storageError);
        }
    }
    getQueueStatus() {
        return {
            queueDepth: this.queue.length,
            processing: this.processing
        };
    }
    async getRequestStatus(requestId) {
        try {
            const statusData = await this.env.OPENAI_DATA.get(`status:${requestId}`, { type: 'json' });
            return statusData;
        }
        catch (error) {
            globalThis.console.error('Error getting request status:', error);
            return null;
        }
    }
    cancelRequest(requestId) {
        const index = this.queue.findIndex(item => item.requestId === requestId);
        if (index !== -1) {
            this.queue.splice(index, 1);
            return true;
        }
        return false;
    }
}
//# sourceMappingURL=simple-queue-manager.js.map