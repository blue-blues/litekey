import { Router } from './router';
import { Env, QueueMessage, QueueItem } from './types';
import { authMiddleware, rateLimitMiddleware, RateLimiter } from './auth';
import { ErrorHandler } from './error-handler';
import { OpenAIInterface, extractPriority, extractClientId, createSuccessResponse, createAcceptedResponse } from './openai-interface';

// Create router
const router = new Router();

// CORS middleware
const corsMiddleware = (request: any) => {
  // Handle preflight requests
  if (request.method === 'OPTIONS') {
    return new (globalThis as any).Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-ID, X-Queue-Priority',
        'Access-Control-Max-Age': '86400'
      }
    });
  }
};

// Apply CORS to all routes
router.all('*', corsMiddleware);

// Health check endpoint
router.get('/health', () => {
  return createSuccessResponse({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'openai-queue-api'
  });
});

// Main chat completions endpoint
router.post('/v1/chat/completions', async (request: any, env: Env) => {
  const requestId = new OpenAIInterface(env).generateRequestId();
  
  try {
    // Authentication
    const authResult = await authMiddleware(request, env);
    if (!authResult.success) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createAuthError(authResult.error?.code || 'auth_failed', authResult.error?.message || 'Authentication failed'),
        requestId
      );
    }

    const { clientId, rateLimit } = authResult;
    if (!clientId || !rateLimit) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createAuthError('auth_failed', 'Authentication failed'),
        requestId
      );
    }

    // Rate limiting
    const rateLimitResult = await rateLimitMiddleware(clientId, rateLimit, env);
    if (!rateLimitResult.allowed) {
      const response = ErrorHandler.createErrorResponse(rateLimitResult.error, requestId);
      // Add rate limit headers
      if (rateLimitResult.headers) {
        Object.entries(rateLimitResult.headers).forEach(([key, value]) => {
          response.headers.set(key, value);
        });
      }
      return response;
    }

    // Parse and validate request body
    const body = await request.json();
    const openaiInterface = new OpenAIInterface(env);
    const validation = openaiInterface.validateChatCompletionRequest(body);
    
    if (!validation.valid) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createValidationError(validation.error || 'Invalid request'),
        requestId
      );
    }

    // Check request size
    const bodyString = JSON.stringify(body);
    if (!openaiInterface.validateRequestSize(bodyString)) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createValidationError('Request size exceeds maximum allowed (1MB)'),
        requestId
      );
    }

    // Extract priority and client info
    const priority = extractPriority(request.headers);
    const customClientId = extractClientId(request.headers);

    // Create queue message
    const queueMessage: QueueMessage = {
      requestId,
      clientId: customClientId || clientId,
      timestamp: Date.now(),
      priority,
      request: {
        method: request.method,
        path: new (globalThis as any).URL(request.url).pathname,
        headers: Object.fromEntries(request.headers.entries()),
        body: bodyString
      },
      metadata: {
        retryCount: 0,
        originalTimestamp: Date.now(),
        clientApiKey: request.headers.get('Authorization')?.substring(7) || ''
      }
    };

    // Create queue item for Durable Object
    const queueItem: QueueItem = {
      requestId,
      clientId: customClientId || clientId,
      status: 'queued',
      queuedAt: Date.now(),
      retryCount: 0,
      priority
    };

    // Send to Cloudflare Queue
    await env.OPENAI_QUEUE.send(queueMessage);

    // Update Durable Object
    const coordinatorId = env.QUEUE_COORDINATOR.idFromName('global');
    const coordinator = env.QUEUE_COORDINATOR.get(coordinatorId);
    
    const coordinatorResponse = await coordinator.fetch(new (globalThis as any).Request(
      'https://queue-coordinator/enqueue',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(queueItem)
      }
    ));

    if (!coordinatorResponse.ok) {
      throw ErrorHandler.createSystemError('queue_error', 'Failed to enqueue request');
    }

    const queueInfo = await coordinatorResponse.json();
    
    // Create response
    const baseUrl = new (globalThis as any).URL(request.url).origin;
    const queueResponse = openaiInterface.createQueueResponse(
      requestId,
      queueInfo.queuePosition || 1,
      queueInfo.estimatedWaitTime || 30,
      baseUrl
    );

    // Add rate limit headers
    const headers = {
      ...openaiInterface.createCORSHeaders(),
      ...openaiInterface.createSecurityHeaders(),
      'X-Request-ID': requestId,
      ...(rateLimitResult.headers || {})
    };

    return createAcceptedResponse(queueResponse, headers);

  } catch (error: any) {
    ErrorHandler.logError(error, requestId);
    
    if (error.name === 'APIError') {
      return ErrorHandler.createErrorResponse(error, requestId);
    }
    
    return ErrorHandler.createErrorResponse(
      ErrorHandler.createSystemError('internal_error', 'Internal server error'),
      requestId
    );
  }
});

// Status endpoint
router.get('/v1/status/:requestId', async (request: any, env: Env) => {
  try {
    const requestId = request.params.requestId;
    
    if (!requestId) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createValidationError('Missing request ID'),
        'unknown'
      );
    }

    // Get status from Durable Object
    const coordinatorId = env.QUEUE_COORDINATOR.idFromName('global');
    const coordinator = env.QUEUE_COORDINATOR.get(coordinatorId);
    
    const response = await coordinator.fetch(new (globalThis as any).Request(
      `https://queue-coordinator/status?requestId=${requestId}`,
      { method: 'GET' }
    ));

    if (response.status === 404) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createClientError('request_not_found', 'Request not found or expired'),
        requestId
      );
    }

    if (!response.ok) {
      throw ErrorHandler.createSystemError('status_error', 'Failed to get request status');
    }

    const statusData = await response.json();
    const openaiInterface = new OpenAIInterface(env);
    
    const statusResponse = openaiInterface.createStatusResponse(
      requestId,
      statusData.status,
      statusData.queuePosition,
      statusData.queuedAt ? new Date(statusData.queuedAt).toISOString() : undefined,
      statusData.processingStartedAt ? new Date(statusData.processingStartedAt).toISOString() : undefined,
      statusData.estimatedCompletion,
      statusData.retryCount,
      statusData.error
    );

    return createSuccessResponse(statusResponse, {
      ...openaiInterface.createCORSHeaders(),
      ...openaiInterface.createSecurityHeaders(),
      'X-Request-ID': requestId
    });

  } catch (error: any) {
    const requestId = request.params?.requestId || 'unknown';
    ErrorHandler.logError(error, requestId);
    
    if (error.name === 'APIError') {
      return ErrorHandler.createErrorResponse(error, requestId);
    }
    
    return ErrorHandler.createErrorResponse(
      ErrorHandler.createSystemError('internal_error', 'Internal server error'),
      requestId
    );
  }
});

// Result endpoint
router.get('/v1/result/:requestId', async (request: any, env: Env) => {
  try {
    const requestId = request.params.requestId;
    
    if (!requestId) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createValidationError('Missing request ID'),
        'unknown'
      );
    }

    // Get result from KV storage
    const resultData = await env.RESULTS.get(`result:${requestId}`, { type: 'json' });
    
    if (!resultData) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createClientError('result_not_found', 'Result not found or expired'),
        requestId
      );
    }

    const openaiInterface = new OpenAIInterface(env);
    
    const resultResponse = openaiInterface.createResultResponse(
      requestId,
      resultData.status,
      resultData.result,
      resultData.queueTime,
      resultData.processingTime,
      resultData.retryCount || 0,
      resultData.error
    );

    return createSuccessResponse(resultResponse, {
      ...openaiInterface.createCORSHeaders(),
      ...openaiInterface.createSecurityHeaders(),
      'X-Request-ID': requestId
    });

  } catch (error: any) {
    const requestId = request.params?.requestId || 'unknown';
    ErrorHandler.logError(error, requestId);
    
    if (error.name === 'APIError') {
      return ErrorHandler.createErrorResponse(error, requestId);
    }
    
    return ErrorHandler.createErrorResponse(
      ErrorHandler.createSystemError('internal_error', 'Internal server error'),
      requestId
    );
  }
});

// Queue metrics endpoint
router.get('/v1/queue/status', async (request: any, env: Env) => {
  try {
    // Get metrics from Durable Object
    const coordinatorId = env.QUEUE_COORDINATOR.idFromName('global');
    const coordinator = env.QUEUE_COORDINATOR.get(coordinatorId);
    
    const response = await coordinator.fetch(new (globalThis as any).Request(
      'https://queue-coordinator/metrics',
      { method: 'GET' }
    ));

    if (!response.ok) {
      throw ErrorHandler.createSystemError('metrics_error', 'Failed to get queue metrics');
    }

    const metrics = await response.json();
    const openaiInterface = new OpenAIInterface(env);

    return createSuccessResponse({
      queue_depth: metrics.queueDepth || 0,
      average_wait_time: metrics.averageProcessingTime ? Math.ceil(metrics.averageProcessingTime / 1000) : 30,
      processing_rate: `${metrics.throughputPerMinute || 0}/min`,
      current_request: metrics.processingState?.currentRequest || null,
      total_processed: metrics.processingState?.totalProcessed || 0,
      total_failed: metrics.processingState?.totalFailed || 0
    }, {
      ...openaiInterface.createCORSHeaders(),
      ...openaiInterface.createSecurityHeaders()
    });

  } catch (error: any) {
    ErrorHandler.logError(error, 'queue-metrics');
    
    if (error.name === 'APIError') {
      return ErrorHandler.createErrorResponse(error, 'queue-metrics');
    }
    
    return ErrorHandler.createErrorResponse(
      ErrorHandler.createSystemError('internal_error', 'Internal server error'),
      'queue-metrics'
    );
  }
});

// Cancel request endpoint
router.delete('/v1/requests/:requestId', async (request: any, env: Env) => {
  try {
    const requestId = request.params.requestId;
    
    if (!requestId) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createValidationError('Missing request ID'),
        'unknown'
      );
    }

    // Authentication required for cancellation
    const authResult = await authMiddleware(request, env);
    if (!authResult.success) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createAuthError(authResult.error?.code || 'auth_failed', authResult.error?.message || 'Authentication failed'),
        requestId
      );
    }

    // Update request status to cancelled (implementation would depend on current status)
    const coordinatorId = env.QUEUE_COORDINATOR.idFromName('global');
    const coordinator = env.QUEUE_COORDINATOR.get(coordinatorId);
    
    const response = await coordinator.fetch(new (globalThis as any).Request(
      'https://queue-coordinator/fail',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          error: 'Request cancelled by client',
          retryable: false
        })
      }
    ));

    if (response.status === 404) {
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createClientError('request_not_found', 'Request not found or already completed'),
        requestId
      );
    }

    const openaiInterface = new OpenAIInterface(env);

    return createSuccessResponse({
      request_id: requestId,
      status: 'cancelled',
      cancelled_at: new Date().toISOString()
    }, {
      ...openaiInterface.createCORSHeaders(),
      ...openaiInterface.createSecurityHeaders(),
      'X-Request-ID': requestId
    });

  } catch (error: any) {
    const requestId = request.params?.requestId || 'unknown';
    ErrorHandler.logError(error, requestId);
    
    if (error.name === 'APIError') {
      return ErrorHandler.createErrorResponse(error, requestId);
    }
    
    return ErrorHandler.createErrorResponse(
      ErrorHandler.createSystemError('internal_error', 'Internal server error'),
      requestId
    );
  }
});

// 404 handler
router.all('*', () => {
  return ErrorHandler.createErrorResponse(
    ErrorHandler.createClientError('not_found', 'Endpoint not found'),
    'unknown'
  );
});

// Main worker export
export default {
  async fetch(request: any, env: Env, ctx: any): Promise<any> {
    try {
      return await router.handle(request, env, ctx);
    } catch (error: any) {
      ErrorHandler.logError(error, 'worker-error');
      return ErrorHandler.createErrorResponse(
        ErrorHandler.createSystemError('worker_error', 'Worker error'),
        'worker-error'
      );
    }
  }
};

// Export Durable Object
export { QueueCoordinator } from './queue-coordinator';