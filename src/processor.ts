import { QueueMessage, Env } from './types';
import { ErrorHandler, RetryHandler } from './error-handler';
import { OpenAIInterface } from './openai-interface';

export default {
  async queue(batch: any, env: Env): Promise<void> {
    const processor = new QueueProcessor(env);
    
    for (const message of batch.messages) {
      try {
        await processor.processMessage(message.body, message);
        message.ack();
      } catch (error: any) {
        (globalThis as any).console.error('Processing failed:', error);
        
        // Determine if we should retry
        if (ErrorHandler.shouldRetry(error, message.body.metadata?.retryCount || 0)) {
          message.retry();
        } else {
          // Send to dead letter queue
          await processor.sendToDeadLetterQueue(message.body, error);
          message.ack();
        }
      }
    }
  }
};

class QueueProcessor {
  private openaiInterface: OpenAIInterface;
  
  constructor(private env: Env) {
    this.openaiInterface = new OpenAIInterface(env);
  }

  async processMessage(queueMessage: QueueMessage, message: any): Promise<void> {
    const startTime = Date.now();
    
    try {
      // Update status to processing
      await this.updateRequestStatus(queueMessage.requestId, 'processing');
      
      // Validate message integrity
      if (!this.validateMessage(queueMessage)) {
        throw ErrorHandler.createValidationError('Invalid queue message format');
      }

      // Extract request data
      const requestData = this.extractRequestData(queueMessage);
      
      // Sanitize the request
      const sanitizedRequest = this.openaiInterface.sanitizeRequest(requestData);
      
      // Forward to SamuraiAPI with retry logic
      const result = await RetryHandler.withRetry(
        () => this.openaiInterface.forwardToSamuraiAPI(sanitizedRequest),
        {
          maxRetries: 3,
          baseDelay: 5000,
          maxDelay: 30000,
          shouldRetry: (error: any) => {
            return error?.retryable === true &&
                   error?.category !== 'client_error';
          }
        }
      );

      // Calculate processing time
      const processingTime = Date.now() - startTime;
      
      // Add queue metadata to response
      const responseWithMetadata = this.openaiInterface.addQueueMetadata(result, {
        requestId: queueMessage.requestId,
        queueTime: startTime - queueMessage.timestamp,
        processingTime
      });

      // Store result
      await this.storeResult(queueMessage.requestId, responseWithMetadata, processingTime);
      
      // Update status to completed
      await this.updateRequestStatus(queueMessage.requestId, 'completed', {
        result: responseWithMetadata,
        processingTime
      });

      // Update metrics
      await this.updateMetrics(queueMessage.clientId, processingTime, true);
      
    } catch (error: any) {
      const processingTime = Date.now() - startTime;
      
      // Log error details
      ErrorHandler.logError(error, queueMessage.requestId, {
        clientId: queueMessage.clientId,
        processingTime,
        retryCount: queueMessage.metadata.retryCount
      });

      // Update metrics
      await this.updateMetrics(queueMessage.clientId, processingTime, false);
      
      // Determine if retryable
      const retryable = ErrorHandler.shouldRetry(error, queueMessage.metadata.retryCount);
      
      if (retryable) {
        // Update retry count
        queueMessage.metadata.retryCount++;
        
        // Update status to retrying
        await this.updateRequestStatus(queueMessage.requestId, 'retrying', {
          error: error.message,
          retryCount: queueMessage.metadata.retryCount
        });
        
        // Calculate retry delay
        const retryDelay = ErrorHandler.calculateRetryDelay(
          error.retryDelay || 5000,
          queueMessage.metadata.retryCount
        );
        
        // Requeue with delay
        await this.requeueMessage(queueMessage, retryDelay);
      } else {
        // Mark as permanently failed
        await this.updateRequestStatus(queueMessage.requestId, 'failed', {
          error: error.message,
          retryCount: queueMessage.metadata.retryCount
        });
        
        // Store error result
        await this.storeErrorResult(queueMessage.requestId, error);
      }
      
      throw error; // Re-throw for message handling
    }
  }

  private validateMessage(queueMessage: QueueMessage): boolean {
    return !!(
      queueMessage.requestId &&
      queueMessage.clientId &&
      queueMessage.request &&
      queueMessage.request.method &&
      queueMessage.request.path &&
      queueMessage.request.body
    );
  }

  private extractRequestData(queueMessage: QueueMessage): any {
    try {
      return JSON.parse(queueMessage.request.body);
    } catch (error) {
      throw ErrorHandler.createValidationError('Invalid request body JSON');
    }
  }

  private async updateRequestStatus(
    requestId: string, 
    status: string, 
    additionalData?: any
  ): Promise<void> {
    try {
      // Get Durable Object instance
      const id = this.env.QUEUE_COORDINATOR.idFromName('global');
      const coordinator = this.env.QUEUE_COORDINATOR.get(id);
      
      // Update status
      const response = await coordinator.fetch(new (globalThis as any).Request(
        'https://queue-coordinator/complete',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            requestId,
            status,
            ...additionalData
          })
        }
      ));
      
      if (!response.ok) {
        (globalThis as any).console.warn('Failed to update request status:', await response.text());
      }
    } catch (error) {
      (globalThis as any).console.error('Error updating request status:', error);
    }
  }

  private async storeResult(
    requestId: string, 
    result: any, 
    processingTime: number
  ): Promise<void> {
    try {
      const resultData = {
        requestId,
        status: 'completed',
        result,
        completedAt: new Date().toISOString(),
        processingTime
      };

      await this.env.RESULTS.put(
        `result:${requestId}`,
        JSON.stringify(resultData),
        { expirationTtl: 3600 } // 1 hour
      );
    } catch (error) {
      (globalThis as any).console.error('Failed to store result:', error);
    }
  }

  private async storeErrorResult(requestId: string, error: any): Promise<void> {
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

      await this.env.RESULTS.put(
        `result:${requestId}`,
        JSON.stringify(errorData),
        { expirationTtl: 3600 } // 1 hour
      );
    } catch (storageError) {
      (globalThis as any).console.error('Failed to store error result:', storageError);
    }
  }

  private async updateMetrics(
    clientId: string, 
    processingTime: number, 
    success: boolean
  ): Promise<void> {
    try {
      const metricsKey = `metrics:${clientId}:${new Date().toISOString().split('T')[0]}`;
      
      // Get existing metrics
      const existingMetrics = await this.env.RESULTS.get(metricsKey, { type: 'json' }) || {
        totalRequests: 0,
        successfulRequests: 0,
        failedRequests: 0,
        totalProcessingTime: 0,
        averageProcessingTime: 0
      };

      // Update metrics
      existingMetrics.totalRequests++;
      if (success) {
        existingMetrics.successfulRequests++;
      } else {
        existingMetrics.failedRequests++;
      }
      existingMetrics.totalProcessingTime += processingTime;
      existingMetrics.averageProcessingTime = 
        existingMetrics.totalProcessingTime / existingMetrics.totalRequests;

      // Store updated metrics
      await this.env.RESULTS.put(
        metricsKey,
        JSON.stringify(existingMetrics),
        { expirationTtl: 86400 * 7 } // 7 days
      );
    } catch (error) {
      (globalThis as any).console.error('Failed to update metrics:', error);
    }
  }

  private async requeueMessage(queueMessage: QueueMessage, delayMs: number): Promise<void> {
    try {
      // Send back to queue with delay
      await this.env.OPENAI_QUEUE.send(queueMessage, {
        delaySeconds: Math.ceil(delayMs / 1000)
      });
    } catch (error) {
      (globalThis as any).console.error('Failed to requeue message:', error);
      throw error;
    }
  }

  public async sendToDeadLetterQueue(queueMessage: QueueMessage, error: any): Promise<void> {
    try {
      const dlqMessage = {
        ...queueMessage,
        failedAt: new Date().toISOString(),
        finalError: {
          message: error.message,
          category: error.category,
          code: error.code,
          retryCount: queueMessage.metadata.retryCount
        }
      };

      await this.env.OPENAI_DLQ.send(dlqMessage);
      
      // Also update the request status
      await this.updateRequestStatus(queueMessage.requestId, 'failed', {
        error: error.message,
        retryCount: queueMessage.metadata.retryCount,
        sentToDLQ: true
      });
      
    } catch (dlqError) {
      (globalThis as any).console.error('Failed to send to dead letter queue:', dlqError);
    }
  }
}

// Health check endpoint for the processor
export async function handleHealthCheck(): Promise<any> {
  return new (globalThis as any).Response(JSON.stringify({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'openai-queue-processor'
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

// Metrics endpoint for the processor
export async function handleMetrics(env: Env): Promise<any> {
  try {
    // Get Durable Object metrics
    const id = env.QUEUE_COORDINATOR.idFromName('global');
    const coordinator = env.QUEUE_COORDINATOR.get(id);
    
    const response = await coordinator.fetch(new (globalThis as any).Request(
      'https://queue-coordinator/metrics',
      { method: 'GET' }
    ));
    
    if (response.ok) {
      const metrics = await response.json();
      return new (globalThis as any).Response(JSON.stringify(metrics), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    } else {
      throw new Error('Failed to fetch metrics from coordinator');
    }
  } catch (error) {
    return new (globalThis as any).Response(JSON.stringify({
      error: 'Failed to fetch metrics',
      timestamp: new Date().toISOString()
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}