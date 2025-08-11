# OpenAI API Interface Design

## API Compatibility Overview

The system provides full OpenAI API compatibility while adding queue management capabilities. All standard OpenAI endpoints are supported with additional queue-specific features.

## Endpoint Specifications

### 1. Chat Completions (Primary Endpoint)

**Endpoint**: `POST /v1/chat/completions`

**Request Format** (OpenAI Compatible):
```typescript
interface ChatCompletionRequest {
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
```

**Enhanced Request Headers**:
```http
Authorization: Bearer sk-your-api-key
Content-Type: application/json
X-Queue-Priority: 5                    # Optional: 1-10 priority
X-Client-ID: client-identifier         # Optional: Client tracking
X-Webhook-URL: https://callback.url    # Optional: Result webhook
X-Request-Timeout: 300                 # Optional: Custom timeout (seconds)
```

**Response Formats**:

**Immediate Response (202 Accepted)**:
```json
{
  "request_id": "req_abc123def456",
  "status": "queued",
  "queue_position": 3,
  "estimated_wait_time": 45,
  "created_at": "2024-01-15T10:30:00Z",
  "status_url": "/v1/status/req_abc123def456",
  "result_url": "/v1/result/req_abc123def456",
  "websocket_url": "wss://api.domain.com/v1/stream/req_abc123def456"
}
```

**Final Result (OpenAI Compatible)**:
```json
{
  "id": "chatcmpl-abc123",
  "object": "chat.completion",
  "created": 1642781234,
  "model": "gpt-3.5-turbo",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "Hello! How can I help you today?"
      },
      "finish_reason": "stop"
    }
  ],
  "usage": {
    "prompt_tokens": 10,
    "completion_tokens": 20,
    "total_tokens": 30
  },
  "queue_metadata": {
    "request_id": "req_abc123def456",
    "queue_time": 45,
    "processing_time": 2.5,
    "total_time": 47.5
  }
}
```

### 2. Request Status Endpoint

**Endpoint**: `GET /v1/status/{request_id}`

**Response**:
```json
{
  "request_id": "req_abc123def456",
  "status": "processing",
  "queue_position": 0,
  "created_at": "2024-01-15T10:30:00Z",
  "started_processing_at": "2024-01-15T10:30:45Z",
  "estimated_completion": "2024-01-15T10:31:00Z",
  "retry_count": 0,
  "error": null
}
```

**Status Values**:
- `queued`: Request is waiting in queue
- `processing`: Currently being processed
- `completed`: Processing finished successfully
- `failed`: Processing failed permanently
- `retrying`: Temporary failure, retrying

### 3. Result Retrieval Endpoint

**Endpoint**: `GET /v1/result/{request_id}`

**Success Response**:
```json
{
  "request_id": "req_abc123def456",
  "status": "completed",
  "result": {
    // Standard OpenAI response format
    "id": "chatcmpl-abc123",
    "object": "chat.completion",
    // ... rest of OpenAI response
  },
  "metadata": {
    "queue_time": 45,
    "processing_time": 2.5,
    "total_time": 47.5,
    "retry_count": 0
  }
}
```

**Error Response**:
```json
{
  "request_id": "req_abc123def456",
  "status": "failed",
  "error": {
    "type": "server_error",
    "code": "upstream_timeout",
    "message": "Request timed out after 3 retries",
    "retry_count": 3,
    "last_error_at": "2024-01-15T10:32:00Z"
  }
}
```

### 4. WebSocket Streaming Interface

**Endpoint**: `WebSocket /v1/stream/{request_id}`

**Connection Flow**:
```mermaid
sequenceDiagram
    participant Client
    participant WS as WebSocket Handler
    participant Queue as Queue System
    
    Client->>WS: Connect to /v1/stream/{request_id}
    WS->>Queue: Subscribe to request updates
    WS->>Client: Connection established
    
    loop Status Updates
        Queue->>WS: Status change event
        WS->>Client: Status update message
    end
    
    Queue->>WS: Result available
    WS->>Client: Final result
    WS->>Client: Connection close
```

**Message Formats**:

**Status Update**:
```json
{
  "type": "status_update",
  "request_id": "req_abc123def456",
  "status": "processing",
  "timestamp": "2024-01-15T10:30:45Z",
  "queue_position": 0
}
```

**Result Message**:
```json
{
  "type": "result",
  "request_id": "req_abc123def456",
  "data": {
    // Standard OpenAI response
  }
}
```

**Error Message**:
```json
{
  "type": "error",
  "request_id": "req_abc123def456",
  "error": {
    "code": "processing_failed",
    "message": "Request processing failed"
  }
}
```

### 5. Queue Management Endpoints

**Get Queue Status**: `GET /v1/queue/status`
```json
{
  "queue_depth": 15,
  "average_wait_time": 120,
  "processing_rate": "2.5/min",
  "current_request": "req_xyz789",
  "estimated_drain_time": 360
}
```

**Cancel Request**: `DELETE /v1/requests/{request_id}`
```json
{
  "request_id": "req_abc123def456",
  "status": "cancelled",
  "cancelled_at": "2024-01-15T10:31:00Z"
}
```

## Streaming Support

### 1. Server-Sent Events (SSE)

**Endpoint**: `GET /v1/stream/{request_id}`

**Headers**:
```http
Accept: text/event-stream
Cache-Control: no-cache
```

**Event Stream**:
```
event: status
data: {"status": "queued", "position": 3}

event: status
data: {"status": "processing", "position": 0}

event: chunk
data: {"choices": [{"delta": {"content": "Hello"}}]}

event: chunk
data: {"choices": [{"delta": {"content": " there!"}}]}

event: done
data: {"choices": [{"finish_reason": "stop"}]}
```

### 2. OpenAI Streaming Compatibility

For streaming requests (`stream: true`), the system:
1. Queues the request normally
2. Begins streaming once processing starts
3. Maintains OpenAI streaming format
4. Adds queue metadata to final message

## Authentication Integration

### 1. API Key Format

**Standard Format**: `sk-{project_id}_{32_char_key}`
**Example**: `sk-proj_abc123_def456ghi789jkl012mno345pqr678`

### 2. Authentication Headers

```http
Authorization: Bearer sk-proj_abc123_def456ghi789jkl012mno345pqr678
```

### 3. Client Identification

```http
X-Client-ID: my-application-v1.0
X-Client-Version: 1.0.0
```

## Rate Limiting Headers

**Response Headers**:
```http
X-RateLimit-Limit: 10
X-RateLimit-Remaining: 7
X-RateLimit-Reset: 1642781294
X-RateLimit-Reset-After: 60
X-Queue-Position: 3
X-Queue-Estimated-Wait: 45
```

## Error Response Standards

### 1. Standard Error Format

```typescript
interface APIError {
  error: {
    type: string;
    code: string;
    message: string;
    param?: string;
    request_id: string;
    timestamp: string;
  };
}
```

### 2. Queue-Specific Errors

**Queue Full (503)**:
```json
{
  "error": {
    "type": "service_unavailable",
    "code": "queue_full",
    "message": "Request queue is at capacity. Please try again later.",
    "request_id": "req_abc123def456",
    "timestamp": "2024-01-15T10:30:00Z"
  }
}
```

**Request Not Found (404)**:
```json
{
  "error": {
    "type": "not_found",
    "code": "request_not_found",
    "message": "Request with ID 'req_abc123def456' not found or expired.",
    "request_id": "req_abc123def456",
    "timestamp": "2024-01-15T10:30:00Z"
  }
}
```

## OpenAI SDK Compatibility

### 1. Drop-in Replacement

The API is designed to work with existing OpenAI SDKs by:
- Maintaining identical request/response formats
- Supporting all OpenAI parameters
- Providing backward-compatible error codes
- Offering optional queue-specific features

### 2. SDK Configuration

**Python Example**:
```python
import openai

# Standard OpenAI client configuration
client = openai.OpenAI(
    api_key="sk-proj_abc123_def456ghi789jkl012mno345pqr678",
    base_url="https://your-queue-api.domain.com/v1"
)

# Works exactly like OpenAI API
response = client.chat.completions.create(
    model="gpt-3.5-turbo",
    messages=[{"role": "user", "content": "Hello!"}]
)
```

**JavaScript Example**:
```javascript
import OpenAI from 'openai';

const openai = new OpenAI({
  apiKey: 'sk-proj_abc123_def456ghi789jkl012mno345pqr678',
  baseURL: 'https://your-queue-api.domain.com/v1'
});

const response = await openai.chat.completions.create({
  model: 'gpt-3.5-turbo',
  messages: [{ role: 'user', content: 'Hello!' }]
});
```

## API Versioning

### 1. Version Strategy

- **Current Version**: `v1`
- **Version Header**: `X-API-Version: v1`
- **URL Versioning**: `/v1/chat/completions`
- **Backward Compatibility**: Maintained for 12 months

### 2. Feature Flags

```http
X-Feature-Flags: queue-priority,webhooks,streaming
```

## Documentation and OpenAPI Spec

### 1. OpenAPI 3.0 Specification

The API includes a complete OpenAPI specification that:
- Documents all endpoints and parameters
- Provides request/response examples
- Includes queue-specific extensions
- Maintains OpenAI compatibility annotations

### 2. Interactive Documentation

- Swagger UI for API exploration
- Code examples in multiple languages
- Real-time API testing interface
- Queue status monitoring dashboard

## Performance Considerations

### 1. Response Times

- **Queue Acceptance**: < 100ms
- **Status Queries**: < 50ms
- **Result Retrieval**: < 100ms
- **WebSocket Updates**: < 10ms

### 2. Caching Strategy

- **Status Responses**: 5-second cache
- **Queue Metrics**: 30-second cache
- **Completed Results**: 1-hour cache
- **Error Responses**: No cache

### 3. Connection Limits

- **Concurrent Connections**: 1000 per client
- **WebSocket Connections**: 100 per client
- **Request Rate**: 10 requests/minute per API key
- **Burst Allowance**: 20 requests in 10 seconds