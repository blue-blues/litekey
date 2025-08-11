import { ChatCompletionRequest, ChatCompletionResponse, QueueResponse, StatusResponse, ResultResponse, Env } from './types';
import { ErrorHandler } from './error-handler';

// Simple UUID v4 generator
function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

export class OpenAIInterface {
  constructor(private env: Env) {}

  public validateChatCompletionRequest(body: any): { valid: boolean; error?: string; request?: ChatCompletionRequest } {
    try {
      // Check required fields
      if (!body.model) {
        return { valid: false, error: 'Missing required field: model' };
      }

      if (!body.messages || !Array.isArray(body.messages) || body.messages.length === 0) {
        return { valid: false, error: 'Missing or invalid messages array' };
      }

      // Validate messages format
      for (const message of body.messages) {
        if (!message.role || !['system', 'user', 'assistant'].includes(message.role)) {
          return { valid: false, error: 'Invalid message role' };
        }
        if (!message.content || typeof message.content !== 'string') {
          return { valid: false, error: 'Invalid message content' };
        }
      }

      // Validate optional numeric fields
      const numericFields = ['temperature', 'max_tokens', 'top_p', 'n', 'presence_penalty', 'frequency_penalty'];
      for (const field of numericFields) {
        if (body[field] !== undefined && (typeof body[field] !== 'number' || isNaN(body[field]))) {
          return { valid: false, error: `Invalid ${field}: must be a number` };
        }
      }

      // Validate temperature range
      if (body.temperature !== undefined && (body.temperature < 0 || body.temperature > 2)) {
        return { valid: false, error: 'Temperature must be between 0 and 2' };
      }

      // Validate max_tokens
      if (body.max_tokens !== undefined && body.max_tokens < 1) {
        return { valid: false, error: 'max_tokens must be positive' };
      }

      // Validate top_p range
      if (body.top_p !== undefined && (body.top_p < 0 || body.top_p > 1)) {
        return { valid: false, error: 'top_p must be between 0 and 1' };
      }

      const request: ChatCompletionRequest = {
        model: body.model,
        messages: body.messages,
        ...(body.temperature !== undefined && { temperature: body.temperature }),
        ...(body.max_tokens !== undefined && { max_tokens: body.max_tokens }),
        ...(body.top_p !== undefined && { top_p: body.top_p }),
        ...(body.n !== undefined && { n: body.n }),
        ...(body.stream !== undefined && { stream: body.stream }),
        ...(body.stop !== undefined && { stop: body.stop }),
        ...(body.presence_penalty !== undefined && { presence_penalty: body.presence_penalty }),
        ...(body.frequency_penalty !== undefined && { frequency_penalty: body.frequency_penalty }),
        ...(body.logit_bias !== undefined && { logit_bias: body.logit_bias }),
        ...(body.user !== undefined && { user: body.user })
      };

      return { valid: true, request };
    } catch (error) {
      return { valid: false, error: 'Invalid JSON format' };
    }
  }

  public createQueueResponse(
    requestId: string,
    queuePosition: number,
    estimatedWaitTime: number,
    baseUrl: string
  ): QueueResponse {
    return {
      request_id: requestId,
      status: 'queued',
      queue_position: queuePosition,
      estimated_wait_time: estimatedWaitTime,
      created_at: new Date().toISOString(),
      status_url: `${baseUrl}/v1/status/${requestId}`,
      result_url: `${baseUrl}/v1/result/${requestId}`,
      websocket_url: `wss://${baseUrl.replace(/^https?:\/\//, '')}/v1/stream/${requestId}`
    };
  }

  public createStatusResponse(
    requestId: string,
    status: 'queued' | 'processing' | 'completed' | 'failed' | 'retrying',
    queuePosition?: number,
    createdAt?: string,
    processingStartedAt?: string,
    estimatedCompletion?: string,
    retryCount = 0,
    error?: string
  ): StatusResponse {
    return {
      request_id: requestId,
      status,
      ...(queuePosition !== undefined && { queue_position: queuePosition }),
      created_at: createdAt || new Date().toISOString(),
      ...(processingStartedAt && { started_processing_at: processingStartedAt }),
      ...(estimatedCompletion && { estimated_completion: estimatedCompletion }),
      retry_count: retryCount,
      ...(error && { error })
    };
  }

  public createResultResponse(
    requestId: string,
    status: 'completed' | 'failed',
    result?: ChatCompletionResponse,
    queueTime?: number,
    processingTime?: number,
    retryCount = 0,
    error?: any
  ): ResultResponse {
    const response: ResultResponse = {
      request_id: requestId,
      status
    };

    if (result) {
      response.result = result;
    }

    if (queueTime !== undefined && processingTime !== undefined) {
      response.metadata = {
        queue_time: queueTime,
        processing_time: processingTime,
        total_time: queueTime + processingTime,
        retry_count: retryCount
      };
    }

    if (error) {
      response.error = error;
    }

    return response;
  }

  public async forwardToSamuraiAPI(request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    const samuraiUrl = this.env.SAMURAI_API_URL || 'https://api.samurai.in';
    const apiKey = this.env.SAMURAI_API_KEY;

    if (!apiKey) {
      throw ErrorHandler.createSystemError('missing_api_key', 'SamuraiAPI key not configured');
    }

    try {
      const response = await (globalThis as any).fetch(`${samuraiUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
          'User-Agent': 'CloudflareWorkers-OpenAI-Queue/1.0'
        },
        body: JSON.stringify(request)
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = `SamuraiAPI error: ${response.status}`;
        
        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.error?.message || errorMessage;
        } catch {
          // Use default error message if JSON parsing fails
        }

        if (response.status === 429) {
          throw ErrorHandler.createRateLimitError(30);
        } else if (response.status >= 500) {
          throw ErrorHandler.createServerError(`samurai_${response.status}`, errorMessage);
        } else if (response.status === 408 || response.status === 504) {
          throw ErrorHandler.createTimeoutError(errorMessage);
        } else {
          throw ErrorHandler.createClientError(`samurai_${response.status}`, errorMessage);
        }
      }

      const result = await response.json() as ChatCompletionResponse;
      
      // Validate response format
      if (!result.id || !result.choices || !Array.isArray(result.choices)) {
        throw ErrorHandler.createServerError('invalid_response', 'Invalid response format from SamuraiAPI');
      }

      return result;
    } catch (error: any) {
      if (error instanceof TypeError && error.message?.includes('fetch')) {
        throw ErrorHandler.createNetworkError('Failed to connect to SamuraiAPI');
      }
      
      // Re-throw APIError instances
      if (error?.name === 'APIError') {
        throw error;
      }
      
      throw ErrorHandler.createServerError('samurai_error', `SamuraiAPI request failed: ${error?.message || 'Unknown error'}`);
    }
  }

  public generateRequestId(): string {
    return `req_${generateUUID().replace(/-/g, '')}`;
  }

  public calculateEstimatedWaitTime(queuePosition: number, averageProcessingTime = 5000): number {
    // Estimate based on queue position and average processing time
    return Math.ceil((queuePosition * averageProcessingTime) / 1000); // Return in seconds
  }

  public addQueueMetadata(response: ChatCompletionResponse, metadata: {
    requestId: string;
    queueTime: number;
    processingTime: number;
  }): ChatCompletionResponse {
    return {
      ...response,
      queue_metadata: {
        request_id: metadata.requestId,
        queue_time: metadata.queueTime,
        processing_time: metadata.processingTime,
        total_time: metadata.queueTime + metadata.processingTime
      }
    };
  }

  public createStreamingResponse(requestId: string): any {
    // For streaming responses, we'll implement Server-Sent Events
    const encoder = new (globalThis as any).TextEncoder();
    
    const stream = new (globalThis as any).ReadableStream({
      start(controller: any) {
        // Send initial status
        const statusEvent = `event: status\ndata: ${JSON.stringify({
          request_id: requestId,
          status: 'queued',
          timestamp: new Date().toISOString()
        })}\n\n`;
        
        controller.enqueue(encoder.encode(statusEvent));
      }
    });

    return new (globalThis as any).Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Cache-Control'
      }
    });
  }

  public validateRequestSize(body: string, maxSize = 1048576): boolean { // 1MB default
    return body.length <= maxSize;
  }

  public sanitizeRequest(request: ChatCompletionRequest): ChatCompletionRequest {
    // Remove any potentially harmful content
    const sanitized = { ...request };
    
    // Sanitize messages
    sanitized.messages = request.messages.map(message => ({
      ...message,
      content: this.sanitizeString(message.content),
      ...(message.name && { name: this.sanitizeString(message.name) })
    }));

    // Sanitize user field if present
    if (sanitized.user) {
      sanitized.user = this.sanitizeString(sanitized.user);
    }

    return sanitized;
  }

  private sanitizeString(str: string): string {
    return str
      .replace(/[<>]/g, '') // Remove potential HTML tags
      .replace(/javascript:/gi, '') // Remove javascript: URLs
      .replace(/on\w+=/gi, '') // Remove event handlers
      .trim()
      .substring(0, 10000); // Limit length
  }

  public createCORSHeaders(): Record<string, string> {
    return {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-ID, X-Queue-Priority',
      'Access-Control-Max-Age': '86400'
    };
  }

  public createSecurityHeaders(): Record<string, string> {
    return {
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'X-XSS-Protection': '1; mode=block',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-API-Version': 'v1'
    };
  }
}

// Utility functions for OpenAI compatibility
export function isStreamingRequest(request: ChatCompletionRequest): boolean {
  return request.stream === true;
}

export function extractPriority(headers: any): number {
  const priority = headers.get('X-Queue-Priority');
  if (priority) {
    const parsed = parseInt(priority, 10);
    return isNaN(parsed) ? 5 : Math.max(1, Math.min(10, parsed)); // Clamp between 1-10
  }
  return 5; // Default priority
}

export function extractClientId(headers: any): string | undefined {
  return headers.get('X-Client-ID') || undefined;
}

export function createSuccessResponse(data: any, headers: Record<string, string> = {}): any {
  return new (globalThis as any).Response(JSON.stringify(data), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      ...headers
    }
  });
}

export function createAcceptedResponse(data: any, headers: Record<string, string> = {}): any {
  return new (globalThis as any).Response(JSON.stringify(data), {
    status: 202,
    headers: {
      'Content-Type': 'application/json',
      ...headers
    }
  });
}