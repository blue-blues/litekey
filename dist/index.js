import { Router } from './router';
import { authMiddleware, rateLimitMiddleware } from './auth';
import { ErrorHandler } from './error-handler';
import { OpenAIInterface, extractPriority, extractClientId, createSuccessResponse, createAcceptedResponse } from './openai-interface';
import { SimpleQueueManager } from './simple-queue-manager';
// Create router
const router = new Router();
// Global queue manager instance
let globalQueueManager = null;
function getQueueManager(env) {
    if (!globalQueueManager) {
        globalQueueManager = new SimpleQueueManager(env);
    }
    return globalQueueManager;
}
// CORS middleware
const corsMiddleware = (request) => {
    // Handle preflight requests
    if (request.method === 'OPTIONS') {
        return new globalThis.Response(null, {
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
router.post('/v1/chat/completions', async (request, env) => {
    const requestId = new OpenAIInterface(env).generateRequestId();
    try {
        // Authentication
        const authResult = await authMiddleware(request, env);
        if (!authResult.success) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createAuthError(authResult.error?.code || 'auth_failed', authResult.error?.message || 'Authentication failed'), requestId);
        }
        const { clientId, rateLimit } = authResult;
        if (!clientId || !rateLimit) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createAuthError('auth_failed', 'Authentication failed'), requestId);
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
            return ErrorHandler.createErrorResponse(ErrorHandler.createValidationError(validation.error || 'Invalid request'), requestId);
        }
        // Check request size
        const bodyString = JSON.stringify(body);
        if (!openaiInterface.validateRequestSize(bodyString)) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createValidationError('Request size exceeds maximum allowed (1MB)'), requestId);
        }
        // Extract priority and client info
        const priority = extractPriority(request.headers);
        const customClientId = extractClientId(request.headers);
        // Add to queue manager
        const queueManager = getQueueManager(env);
        const queueInfo = await queueManager.addToQueue({
            requestId,
            clientId: customClientId || clientId,
            request: {
                method: request.method,
                path: new globalThis.URL(request.url).pathname,
                headers: Object.fromEntries(request.headers.entries()),
                body: bodyString
            },
            timestamp: Date.now(),
            priority,
            retryCount: 0
        });
        // Create response
        const baseUrl = new globalThis.URL(request.url).origin;
        const queueResponse = openaiInterface.createQueueResponse(requestId, queueInfo.queuePosition, queueInfo.estimatedWaitTime, baseUrl);
        // Add rate limit headers
        const headers = {
            ...openaiInterface.createCORSHeaders(),
            ...openaiInterface.createSecurityHeaders(),
            'X-Request-ID': requestId,
            ...(rateLimitResult.headers || {})
        };
        return createAcceptedResponse(queueResponse, headers);
    }
    catch (error) {
        ErrorHandler.logError(error, requestId);
        if (error.name === 'APIError') {
            return ErrorHandler.createErrorResponse(error, requestId);
        }
        return ErrorHandler.createErrorResponse(ErrorHandler.createSystemError('internal_error', 'Internal server error'), requestId);
    }
});
// Status endpoint
router.get('/v1/status/:requestId', async (request, env) => {
    try {
        const requestId = request.params.requestId;
        if (!requestId) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createValidationError('Missing request ID'), 'unknown');
        }
        // Get status from KV storage with prefixed key
        const statusData = await env.OPENAI_DATA.get(`status:${requestId}`, { type: 'json' });
        if (!statusData) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createClientError('request_not_found', 'Request not found or expired'), requestId);
        }
        const openaiInterface = new OpenAIInterface(env);
        const statusResponse = openaiInterface.createStatusResponse(requestId, statusData.status, statusData.queuePosition, statusData.queuedAt ? new Date(statusData.queuedAt).toISOString() : undefined, statusData.processingStartedAt ? new Date(statusData.processingStartedAt).toISOString() : undefined, statusData.estimatedCompletion, statusData.retryCount, statusData.error);
        return createSuccessResponse(statusResponse, {
            ...openaiInterface.createCORSHeaders(),
            ...openaiInterface.createSecurityHeaders(),
            'X-Request-ID': requestId
        });
    }
    catch (error) {
        const requestId = request.params?.requestId || 'unknown';
        ErrorHandler.logError(error, requestId);
        if (error.name === 'APIError') {
            return ErrorHandler.createErrorResponse(error, requestId);
        }
        return ErrorHandler.createErrorResponse(ErrorHandler.createSystemError('internal_error', 'Internal server error'), requestId);
    }
});
// Result endpoint
router.get('/v1/result/:requestId', async (request, env) => {
    try {
        const requestId = request.params.requestId;
        if (!requestId) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createValidationError('Missing request ID'), 'unknown');
        }
        // Get result from KV storage with prefixed key
        const resultData = await env.OPENAI_DATA.get(`result:${requestId}`, { type: 'json' });
        if (!resultData) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createClientError('result_not_found', 'Result not found or expired'), requestId);
        }
        const openaiInterface = new OpenAIInterface(env);
        const resultResponse = openaiInterface.createResultResponse(requestId, resultData.status, resultData.result, resultData.queueTime, resultData.processingTime, resultData.retryCount || 0, resultData.error);
        return createSuccessResponse(resultResponse, {
            ...openaiInterface.createCORSHeaders(),
            ...openaiInterface.createSecurityHeaders(),
            'X-Request-ID': requestId
        });
    }
    catch (error) {
        const requestId = request.params?.requestId || 'unknown';
        ErrorHandler.logError(error, requestId);
        if (error.name === 'APIError') {
            return ErrorHandler.createErrorResponse(error, requestId);
        }
        return ErrorHandler.createErrorResponse(ErrorHandler.createSystemError('internal_error', 'Internal server error'), requestId);
    }
});
// Queue metrics endpoint
router.get('/v1/queue/status', async (request, env) => {
    try {
        const queueManager = getQueueManager(env);
        const queueStatus = queueManager.getQueueStatus();
        const openaiInterface = new OpenAIInterface(env);
        return createSuccessResponse({
            queue_depth: queueStatus.queueDepth,
            average_wait_time: queueStatus.queueDepth * 30, // 30 seconds per request estimate
            processing_rate: queueStatus.processing ? '1/min' : '0/min',
            current_request: queueStatus.processing ? 'processing' : null,
            total_processed: 0, // Would need to track this
            total_failed: 0 // Would need to track this
        }, {
            ...openaiInterface.createCORSHeaders(),
            ...openaiInterface.createSecurityHeaders()
        });
    }
    catch (error) {
        ErrorHandler.logError(error, 'queue-metrics');
        if (error.name === 'APIError') {
            return ErrorHandler.createErrorResponse(error, 'queue-metrics');
        }
        return ErrorHandler.createErrorResponse(ErrorHandler.createSystemError('internal_error', 'Internal server error'), 'queue-metrics');
    }
});
// Cancel request endpoint
router.delete('/v1/requests/:requestId', async (request, env) => {
    try {
        const requestId = request.params.requestId;
        if (!requestId) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createValidationError('Missing request ID'), 'unknown');
        }
        // Authentication required for cancellation
        const authResult = await authMiddleware(request, env);
        if (!authResult.success) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createAuthError(authResult.error?.code || 'auth_failed', authResult.error?.message || 'Authentication failed'), requestId);
        }
        // Update request status to cancelled in KV
        const statusData = await env.OPENAI_DATA.get(`status:${requestId}`, { type: 'json' });
        if (!statusData) {
            return ErrorHandler.createErrorResponse(ErrorHandler.createClientError('request_not_found', 'Request not found or already completed'), requestId);
        }
        // Update status to cancelled
        await env.OPENAI_DATA.put(`status:${requestId}`, JSON.stringify({
            ...statusData,
            status: 'cancelled',
            cancelledAt: Date.now(),
            error: 'Request cancelled by client'
        }), {
            expirationTtl: 3600 // 1 hour
        });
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
    }
    catch (error) {
        const requestId = request.params?.requestId || 'unknown';
        ErrorHandler.logError(error, requestId);
        if (error.name === 'APIError') {
            return ErrorHandler.createErrorResponse(error, requestId);
        }
        return ErrorHandler.createErrorResponse(ErrorHandler.createSystemError('internal_error', 'Internal server error'), requestId);
    }
});
// 404 handler
router.all('*', () => {
    return ErrorHandler.createErrorResponse(ErrorHandler.createClientError('not_found', 'Endpoint not found'), 'unknown');
});
// Main worker export
export default {
    async fetch(request, env, ctx) {
        try {
            return await router.handle(request, env, ctx);
        }
        catch (error) {
            ErrorHandler.logError(error, 'worker-error');
            return ErrorHandler.createErrorResponse(ErrorHandler.createSystemError('worker_error', 'Worker error'), 'worker-error');
        }
    }
};
//# sourceMappingURL=index.js.map