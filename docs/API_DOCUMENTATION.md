# API Documentation

This document provides comprehensive API documentation for the Cloudflare Workers OpenAI Queue system.

## Table of Contents

- [Overview](#overview)
- [Authentication](#authentication)
- [Base URLs](#base-urls)
- [Rate Limiting](#rate-limiting)
- [Endpoints](#endpoints)
- [Error Handling](#error-handling)
- [Examples](#examples)
- [SDKs and Libraries](#sdks-and-libraries)

## Overview

The OpenAI Queue API provides a scalable, queue-based interface for OpenAI chat completions. It handles request queuing, rate limiting, authentication, and result delivery through a RESTful API.

### Key Features

- **Queue-based Processing**: Requests are queued and processed sequentially
- **Rate Limiting**: Built-in rate limiting per API key
- **Authentication**: Secure API key-based authentication
- **Real-time Status**: Check request status and queue position
- **Result Retrieval**: Retrieve completed results with metadata
- **Error Handling**: Comprehensive error responses with retry information

## Authentication

All API requests require authentication using an API key in the Authorization header.

### Header Format

```
Authorization: Bearer YOUR_API_KEY
```

### Getting an API Key

API keys are managed through the system's authentication service. Contact your administrator to obtain an API key.

### API Key Permissions

Each API key has specific permissions and rate limits:
- `chat.completions` - Access to chat completion endpoints
- Rate limits (requests per minute/day)
- Concurrent request limits

## Base URLs

| Environment | Base URL |
|-------------|----------|
| Development | `https://openai-queue-api-dev.your-domain.workers.dev` |
| Staging | `https://openai-queue-api-staging.your-domain.workers.dev` |
| Production | `https://openai-queue-api.your-domain.workers.dev` |

## Rate Limiting

The API implements multiple levels of rate limiting:

### Per API Key Limits
- **Requests per minute**: Configurable per key (default: 60)
- **Requests per day**: Configurable per key (default: 1000)
- **Concurrent requests**: Configurable per key (default: 5)

### Rate Limit Headers

All responses include rate limit information:

```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 59
X-RateLimit-Reset: 1640995200
X-RateLimit-Retry-After: 30
```

### Rate Limit Exceeded

When rate limits are exceeded, the API returns a `429` status code:

```json
{
  "error": {
    "type": "rate_limit",
    "code": "rate_limit_exceeded",
    "message": "Rate limit exceeded. Please retry after 30 seconds.",
    "request_id": "req_abc123",
    "timestamp": "2023-01-01T12:00:00.000Z",
    "retry_after": 30
  }
}
```

## Endpoints

### Health Check

Check the API health status.

**Endpoint**: `GET /health`

**Response**:
```json
{
  "status": "healthy",
  "timestamp": "2023-01-01T12:00:00.000Z",
  "service": "openai-queue-api"
}
```

### Chat Completions

Submit a chat completion request to the queue.

**Endpoint**: `POST /v1/chat/completions`

**Headers**:
```
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
X-Queue-Priority: 5 (optional, 1-10, higher = more priority)
X-Client-ID: your-client-id (optional)
```

**Request Body**:
```json
{
  "model": "gpt-3.5-turbo",
  "messages": [
    {
      "role": "user",
      "content": "Hello, how are you?"
    }
  ],
  "temperature": 0.7,
  "max_tokens": 100,
  "top_p": 1.0,
  "n": 1,
  "stream": false,
  "stop": null,
  "presence_penalty": 0,
  "frequency_penalty": 0,
  "user": "user-123"
}
```

**Response** (202 Accepted):
```json
{
  "request_id": "req_abc123def456",
  "status": "queued",
  "queue_position": 3,
  "estimated_wait_time": 15,
  "created_at": "2023-01-01T12:00:00.000Z",
  "status_url": "https://api.example.com/v1/status/req_abc123def456",
  "result_url": "https://api.example.com/v1/result/req_abc123def456",
  "websocket_url": "wss://api.example.com/v1/stream/req_abc123def456"
}
```

### Request Status

Check the status of a queued request.

**Endpoint**: `GET /v1/status/{request_id}`

**Response**:
```json
{
  "request_id": "req_abc123def456",
  "status": "processing",
  "queue_position": 0,
  "created_at": "2023-01-01T12:00:00.000Z",
  "started_processing_at": "2023-01-01T12:00:15.000Z",
  "estimated_completion": "2023-01-01T12:00:30.000Z",
  "retry_count": 0
}
```

**Status Values**:
- `queued` - Request is waiting in queue
- `processing` - Request is being processed
- `completed` - Request completed successfully
- `failed` - Request failed permanently
- `retrying` - Request failed but will be retried

### Request Result

Retrieve the result of a completed request.

**Endpoint**: `GET /v1/result/{request_id}`

**Response** (Completed):
```json
{
  "request_id": "req_abc123def456",
  "status": "completed",
  "result": {
    "id": "chatcmpl-abc123",
    "object": "chat.completion",
    "created": 1677652288,
    "model": "gpt-3.5-turbo",
    "choices": [
      {
        "index": 0,
        "message": {
          "role": "assistant",
          "content": "Hello! I'm doing well, thank you for asking. How can I help you today?"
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
      "queue_time": 1500,
      "processing_time": 3000,
      "total_time": 4500
    }
  },
  "metadata": {
    "queue_time": 1500,
    "processing_time": 3000,
    "total_time": 4500,
    "retry_count": 0
  }
}
```

**Response** (Failed):
```json
{
  "request_id": "req_abc123def456",
  "status": "failed",
  "error": {
    "type": "server_error",
    "code": "processing_failed",
    "message": "Request processing failed",
    "request_id": "req_abc123def456",
    "timestamp": "2023-01-01T12:00:30.000Z"
  },
  "metadata": {
    "queue_time": 1500,
    "processing_time": 0,
    "total_time": 1500,
    "retry_count": 3
  }
}
```

### Queue Status

Get current queue metrics and status.

**Endpoint**: `GET /v1/queue/status`

**Response**:
```json
{
  "queue_depth": 15,
  "average_wait_time": 30,
  "processing_rate": "12/min",
  "current_request": "req_xyz789",
  "total_processed": 1250,
  "total_failed": 23
}
```

### Cancel Request

Cancel a queued or processing request.

**Endpoint**: `DELETE /v1/requests/{request_id}`

**Headers**:
```
Authorization: Bearer YOUR_API_KEY
```

**Response**:
```json
{
  "request_id": "req_abc123def456",
  "status": "cancelled",
  "cancelled_at": "2023-01-01T12:00:45.000Z"
}
```

## Error Handling

The API uses standard HTTP status codes and provides detailed error information.

### Error Response Format

```json
{
  "error": {
    "type": "error_category",
    "code": "specific_error_code",
    "message": "Human-readable error message",
    "param": "parameter_name",
    "request_id": "req_abc123def456",
    "timestamp": "2023-01-01T12:00:00.000Z",
    "retry_after": 30
  }
}
```

### Error Types

| Type | Description | HTTP Status |
|------|-------------|-------------|
| `client_error` | Client-side error | 400-499 |
| `auth_error` | Authentication error | 401, 403 |
| `validation` | Request validation error | 422 |
| `rate_limit` | Rate limit exceeded | 429 |
| `server_error` | Server-side error | 500-599 |
| `timeout_error` | Request timeout | 504 |
| `network_error` | Network connectivity issue | 502 |
| `system_error` | System-level error | 500 |

### Common Error Codes

| Code | Description | Retryable |
|------|-------------|-----------|
| `missing_auth_header` | No Authorization header | No |
| `invalid_api_key` | Invalid or expired API key | No |
| `insufficient_permissions` | API key lacks required permissions | No |
| `validation_failed` | Request validation failed | No |
| `rate_limit_exceeded` | Rate limit exceeded | Yes |
| `request_too_large` | Request size exceeds limit | No |
| `queue_full` | Queue is at capacity | Yes |
| `processing_failed` | Request processing failed | Yes |
| `timeout` | Request timed out | Yes |
| `network_error` | Network connectivity issue | Yes |

### Retry Logic

For retryable errors, implement exponential backoff:

```javascript
async function retryRequest(requestFn, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await requestFn();
    } catch (error) {
      if (attempt === maxRetries || !isRetryable(error)) {
        throw error;
      }
      
      const delay = Math.min(1000 * Math.pow(2, attempt), 30000);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}

function isRetryable(error) {
  const retryableCodes = [429, 500, 502, 503, 504];
  return retryableCodes.includes(error.status);
}
```

## Examples

### Basic Chat Completion

```javascript
const response = await fetch('https://api.example.com/v1/chat/completions', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer YOUR_API_KEY',
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    model: 'gpt-3.5-turbo',
    messages: [
      { role: 'user', content: 'Hello, world!' }
    ]
  })
});

const queueInfo = await response.json();
console.log('Request queued:', queueInfo.request_id);
```

### Polling for Results

```javascript
async function waitForResult(requestId) {
  while (true) {
    const statusResponse = await fetch(`https://api.example.com/v1/status/${requestId}`, {
      headers: { 'Authorization': 'Bearer YOUR_API_KEY' }
    });
    
    const status = await statusResponse.json();
    
    if (status.status === 'completed') {
      const resultResponse = await fetch(`https://api.example.com/v1/result/${requestId}`, {
        headers: { 'Authorization': 'Bearer YOUR_API_KEY' }
      });
      return await resultResponse.json();
    }
    
    if (status.status === 'failed') {
      throw new Error('Request failed');
    }
    
    // Wait before polling again
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}
```

### High Priority Request

```javascript
const response = await fetch('https://api.example.com/v1/chat/completions', {
  method: 'POST',
  headers: {
    'Authorization': 'Bearer YOUR_API_KEY',
    'Content-Type': 'application/json',
    'X-Queue-Priority': '9'  // High priority
  },
  body: JSON.stringify({
    model: 'gpt-3.5-turbo',
    messages: [
      { role: 'user', content: 'Urgent request' }
    ]
  })
});
```

### Error Handling

```javascript
try {
  const response = await fetch('https://api.example.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer YOUR_API_KEY',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(requestData)
  });
  
  if (!response.ok) {
    const error = await response.json();
    
    if (error.error.type === 'rate_limit') {
      console.log(`Rate limited. Retry after ${error.error.retry_after} seconds`);
      // Implement retry logic
    } else {
      console.error('API Error:', error.error.message);
    }
    
    throw new Error(error.error.message);
  }
  
  const result = await response.json();
  console.log('Success:', result);
  
} catch (error) {
  console.error('Request failed:', error.message);
}
```

## SDKs and Libraries

### JavaScript/TypeScript

```bash
npm install @your-org/openai-queue-client
```

```javascript
import { OpenAIQueueClient } from '@your-org/openai-queue-client';

const client = new OpenAIQueueClient({
  apiKey: 'YOUR_API_KEY',
  baseURL: 'https://api.example.com'
});

const result = await client.chat.completions.create({
  model: 'gpt-3.5-turbo',
  messages: [
    { role: 'user', content: 'Hello!' }
  ]
});
```

### Python

```bash
pip install openai-queue-client
```

```python
from openai_queue import OpenAIQueueClient

client = OpenAIQueueClient(
    api_key="YOUR_API_KEY",
    base_url="https://api.example.com"
)

result = client.chat.completions.create(
    model="gpt-3.5-turbo",
    messages=[
        {"role": "user", "content": "Hello!"}
    ]
)
```

### cURL Examples

```bash
# Submit request
curl -X POST https://api.example.com/v1/chat/completions \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-3.5-turbo",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'

# Check status
curl -X GET https://api.example.com/v1/status/req_abc123 \
  -H "Authorization: Bearer YOUR_API_KEY"

# Get result
curl -X GET https://api.example.com/v1/result/req_abc123 \
  -H "Authorization: Bearer YOUR_API_KEY"
```

## Rate Limiting Best Practices

1. **Implement Exponential Backoff**: Use exponential backoff for retries
2. **Monitor Rate Limit Headers**: Check remaining quota before making requests
3. **Batch Requests**: Group multiple requests when possible
4. **Use Appropriate Priorities**: Set priority based on request urgency
5. **Handle 429 Responses**: Always handle rate limit exceeded responses

## Security Considerations

1. **API Key Security**: Never expose API keys in client-side code
2. **HTTPS Only**: Always use HTTPS for API requests
3. **Request Validation**: Validate all input data
4. **Rate Limiting**: Implement client-side rate limiting
5. **Error Handling**: Don't expose sensitive information in error messages

## Support

For API support:
- Documentation: [docs.example.com](https://docs.example.com)
- Support Email: support@example.com
- Status Page: [status.example.com](https://status.example.com)