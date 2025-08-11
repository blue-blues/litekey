import { QueueItem, QueueState, RequestStatus, Env } from './types';
import { ErrorHandler } from './error-handler';

export class QueueCoordinator {
  private state: DurableObjectState;
  private env: Env;
  private requestQueue: Map<string, QueueItem> = new Map();
  private processingState = {
    currentRequest: null as string | null,
    lastProcessedAt: 0,
    totalProcessed: 0,
    totalFailed: 0
  };
  private metrics = {
    averageProcessingTime: 5000, // 5 seconds default
    queueDepth: 0,
    throughputPerMinute: 0
  };

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    
    // Initialize from persistent storage
    this.initializeFromStorage();
  }

  private async initializeFromStorage(): Promise<void> {
    try {
      // Load queue state from storage
      const queueData = await this.state.storage.get('queue_state');
      if (queueData) {
        const savedState = queueData as any;
        this.processingState = savedState.processingState || this.processingState;
        this.metrics = savedState.metrics || this.metrics;
        
        // Reconstruct queue from storage
        const queueItems = await this.state.storage.get('queue_items');
        if (queueItems) {
          this.requestQueue = new Map(Object.entries(queueItems as Record<string, QueueItem>));
          this.metrics.queueDepth = this.requestQueue.size;
        }
      }
    } catch (error) {
      (globalThis as any).console.error('Failed to initialize from storage:', error);
    }
  }

  private async persistState(): Promise<void> {
    try {
      await this.state.storage.put('queue_state', {
        processingState: this.processingState,
        metrics: this.metrics,
        timestamp: Date.now()
      });

      // Convert Map to object for storage
      const queueItems = Object.fromEntries(this.requestQueue);
      await this.state.storage.put('queue_items', queueItems);
    } catch (error) {
      (globalThis as any).console.error('Failed to persist state:', error);
    }
  }

  async fetch(request: any): Promise<any> {
    const url = new (globalThis as any).URL(request.url);
    const action = url.pathname.split('/').pop();

    try {
      switch (action) {
        case 'enqueue':
          return await this.handleEnqueue(request);
        case 'status':
          return await this.handleStatus(request);
        case 'dequeue':
          return await this.handleDequeue(request);
        case 'complete':
          return await this.handleComplete(request);
        case 'fail':
          return await this.handleFail(request);
        case 'metrics':
          return await this.handleMetrics(request);
        default:
          return new (globalThis as any).Response('Not Found', { status: 404 });
      }
    } catch (error: any) {
      (globalThis as any).console.error('Queue coordinator error:', error);
      return new (globalThis as any).Response(
        JSON.stringify({ error: 'Internal server error' }), 
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }

  private async handleEnqueue(request: any): Promise<any> {
    const queueItem: QueueItem = await request.json();
    
    // Validate queue item
    if (!queueItem.requestId || !queueItem.clientId) {
      return new (globalThis as any).Response(
        JSON.stringify({ error: 'Invalid queue item' }), 
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Add to queue
    this.requestQueue.set(queueItem.requestId, {
      ...queueItem,
      status: 'queued',
      queuedAt: Date.now(),
      retryCount: 0
    });

    // Update metrics
    this.metrics.queueDepth = this.requestQueue.size;

    // Persist state
    await this.persistState();

    // Calculate queue position (considering priority)
    const queuePosition = this.calculateQueuePosition(queueItem.requestId);
    const estimatedWaitTime = this.calculateEstimatedWaitTime(queuePosition);

    return new (globalThis as any).Response(JSON.stringify({
      requestId: queueItem.requestId,
      queuePosition,
      estimatedWaitTime,
      status: 'queued'
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  private async handleStatus(request: any): Promise<any> {
    const url = new (globalThis as any).URL(request.url);
    const requestId = url.searchParams.get('requestId');
    
    if (!requestId) {
      return new (globalThis as any).Response(
        JSON.stringify({ error: 'Missing requestId' }), 
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const queueItem = this.requestQueue.get(requestId);
    if (!queueItem) {
      return new (globalThis as any).Response(
        JSON.stringify({ error: 'Request not found' }), 
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const queuePosition = queueItem.status === 'queued' ? this.calculateQueuePosition(requestId) : 0;
    const estimatedCompletion = this.calculateEstimatedCompletion(queueItem);

    return new (globalThis as any).Response(JSON.stringify({
      requestId,
      status: queueItem.status,
      queuePosition,
      queuedAt: queueItem.queuedAt,
      processingStartedAt: queueItem.processingStartedAt,
      completedAt: queueItem.completedAt,
      estimatedCompletion,
      retryCount: queueItem.retryCount,
      error: queueItem.error
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  private async handleDequeue(request: any): Promise<any> {
    // Sequential processing: only allow one request at a time
    if (this.processingState.currentRequest) {
      return new (globalThis as any).Response(JSON.stringify({
        message: 'Another request is currently being processed',
        currentRequest: this.processingState.currentRequest
      }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Find next request to process (highest priority first, then FIFO)
    const nextRequest = this.getNextRequestToProcess();
    if (!nextRequest) {
      return new (globalThis as any).Response(JSON.stringify({
        message: 'No requests in queue'
      }), {
        status: 204,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Mark as processing
    nextRequest.status = 'processing';
    nextRequest.processingStartedAt = Date.now();
    this.processingState.currentRequest = nextRequest.requestId;
    this.processingState.lastProcessedAt = Date.now();

    // Update queue
    this.requestQueue.set(nextRequest.requestId, nextRequest);
    this.metrics.queueDepth = this.requestQueue.size;

    // Persist state
    await this.persistState();

    return new (globalThis as any).Response(JSON.stringify({
      requestId: nextRequest.requestId,
      clientId: nextRequest.clientId,
      priority: nextRequest.priority,
      queuedAt: nextRequest.queuedAt,
      processingStartedAt: nextRequest.processingStartedAt
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  private async handleComplete(request: any): Promise<any> {
    const { requestId, result, processingTime } = await request.json();
    
    const queueItem = this.requestQueue.get(requestId);
    if (!queueItem) {
      return new (globalThis as any).Response(
        JSON.stringify({ error: 'Request not found' }), 
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Update item
    queueItem.status = 'completed';
    queueItem.completedAt = Date.now();
    queueItem.result = result;

    // Update processing state
    this.processingState.currentRequest = null;
    this.processingState.totalProcessed++;

    // Update metrics
    if (processingTime) {
      this.updateAverageProcessingTime(processingTime);
    }

    // Store result in KV for retrieval
    await this.env.RESULTS.put(`result:${requestId}`, JSON.stringify({
      requestId,
      status: 'completed',
      result,
      completedAt: queueItem.completedAt,
      queueTime: (queueItem.processingStartedAt || 0) - queueItem.queuedAt,
      processingTime: processingTime || 0
    }), {
      expirationTtl: 3600 // 1 hour
    });

    // Remove from active queue (keep for a short time for status queries)
    (globalThis as any).setTimeout(() => {
      this.requestQueue.delete(requestId);
      this.metrics.queueDepth = this.requestQueue.size;
    }, 300000); // 5 minutes

    // Persist state
    await this.persistState();

    return new (globalThis as any).Response(JSON.stringify({
      message: 'Request completed successfully'
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  private async handleFail(request: any): Promise<any> {
    const { requestId, error, retryable } = await request.json();
    
    const queueItem = this.requestQueue.get(requestId);
    if (!queueItem) {
      return new (globalThis as any).Response(
        JSON.stringify({ error: 'Request not found' }), 
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    }

    queueItem.retryCount++;
    queueItem.error = error;

    if (retryable && queueItem.retryCount < 3) {
      // Mark for retry
      queueItem.status = 'retrying';
      delete queueItem.processingStartedAt;
    } else {
      // Mark as permanently failed
      queueItem.status = 'failed';
      queueItem.completedAt = Date.now();
      this.processingState.totalFailed++;
    }

    // Clear current processing
    this.processingState.currentRequest = null;

    // Persist state
    await this.persistState();

    return new (globalThis as any).Response(JSON.stringify({
      message: queueItem.status === 'retrying' ? 'Request queued for retry' : 'Request failed permanently',
      status: queueItem.status,
      retryCount: queueItem.retryCount
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  private async handleMetrics(request: any): Promise<any> {
    const currentMetrics = {
      ...this.metrics,
      queueDepth: this.requestQueue.size,
      processingState: this.processingState,
      queueItems: Array.from(this.requestQueue.values()).map(item => ({
        requestId: item.requestId,
        status: item.status,
        priority: item.priority,
        queuedAt: item.queuedAt,
        retryCount: item.retryCount
      }))
    };

    return new (globalThis as any).Response(JSON.stringify(currentMetrics), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  private calculateQueuePosition(requestId: string): number {
    const item = this.requestQueue.get(requestId);
    if (!item || item.status !== 'queued') {
      return 0;
    }

    let position = 1;
    for (const [id, queueItem] of this.requestQueue) {
      if (id === requestId) break;
      
      if (queueItem.status === 'queued' && 
          (queueItem.priority > item.priority || 
           (queueItem.priority === item.priority && queueItem.queuedAt < item.queuedAt))) {
        position++;
      }
    }

    return position;
  }

  private calculateEstimatedWaitTime(queuePosition: number): number {
    return Math.ceil(queuePosition * this.metrics.averageProcessingTime / 1000);
  }

  private calculateEstimatedCompletion(queueItem: QueueItem): string | undefined {
    if (queueItem.status === 'processing') {
      const estimatedCompletion = Date.now() + this.metrics.averageProcessingTime;
      return new Date(estimatedCompletion).toISOString();
    }
    
    if (queueItem.status === 'queued') {
      const queuePosition = this.calculateQueuePosition(queueItem.requestId);
      const estimatedWait = this.calculateEstimatedWaitTime(queuePosition);
      const estimatedCompletion = Date.now() + (estimatedWait * 1000);
      return new Date(estimatedCompletion).toISOString();
    }

    return undefined;
  }

  private getNextRequestToProcess(): QueueItem | null {
    const queuedItems = Array.from(this.requestQueue.values())
      .filter(item => item.status === 'queued' || item.status === 'retrying')
      .sort((a, b) => {
        // Sort by priority (higher first), then by queued time (earlier first)
        if (a.priority !== b.priority) {
          return b.priority - a.priority;
        }
        return a.queuedAt - b.queuedAt;
      });

    return queuedItems[0] || null;
  }

  private updateAverageProcessingTime(newTime: number): void {
    // Simple moving average
    const alpha = 0.1; // Weight for new measurement
    this.metrics.averageProcessingTime = 
      (1 - alpha) * this.metrics.averageProcessingTime + alpha * newTime;
  }
}

// Export the Durable Object class
export { QueueCoordinator as default };