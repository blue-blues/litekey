# User Guide

Complete guide for developers integrating with the Cloudflare Workers OpenAI Queue system.

## Table of Contents

- [Overview](#overview)
- [Getting Started](#getting-started)
- [Authentication](#authentication)
- [API Integration](#api-integration)
- [SDK Usage](#sdk-usage)
- [Request Management](#request-management)
- [Error Handling](#error-handling)
- [Rate Limiting](#rate-limiting)
- [Best Practices](#best-practices)
- [Troubleshooting](#troubleshooting)
- [Examples](#examples)

## Overview

The OpenAI Queue API provides a scalable, queue-based interface for OpenAI chat completions that eliminates rate limiting issues through sequential processing. It's designed as a drop-in replacement for the OpenAI API with additional queue management features.

### Key Benefits

- **No Rate Limiting**: Sequential processing prevents 429 errors
- **OpenAI Compatible**: Works with existing OpenAI SDKs
- **Real-time Status**: Track request progress and queue position
- **Automatic Retries**: Built-in error handling and retry logic
- **High Availability**: Distributed across Cloudflare's global network

### How It Works

1. **Submit Request**: Send OpenAI-compatible requests to the queue
2. **Get Queue Info**: Receive request ID and queue position
3. **Monitor Progress**: Check status via polling or webhooks
4. **Retrieve Results**: Get completed responses with metadata

## Getting Started

### Base URLs

| Environment | Base URL |
|-------------|----------|
| Development | `https://openai-queue-api-dev.your-domain.workers.dev` |
| Staging | `https://openai-queue-api-staging.your-domain.workers.dev` |
| Production | `https://openai-queue-api.your-domain.workers.dev` |

### API Key Format

API keys follow the format: `sk-{project}_{env}_{random}`

Example: `sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678`

### Quick Test

```bash
curl -X POST https://your-api-domain.workers.dev/v1/chat/completions \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-3.5-turbo",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'
```

## Authentication

### API Key Authentication

All requests require an API key in the Authorization header:

```http
Authorization: Bearer sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678
```

### Getting an API Key

Contact your system administrator to obtain an API key with appropriate permissions and rate limits.

### API Key Permissions

Each API key includes:
- **Endpoints**: Which API endpoints you can access
- **Rate Limits**: Requests per minute/day limits
- **Concurrent Requests**: Maximum simultaneous requests in queue
- **Priority Level**: Queue priority (1-10, higher = faster processing)

## API Integration

### Core Endpoints

#### 1. Submit Chat Completion

**Endpoint**: `POST /v1/chat/completions`

**Request**:
```json
{
  "model": "gpt-3.5-turbo",
  "messages": [
    {"role": "user", "content": "Hello, how are you?"}
  ],
  "temperature": 0.7,
  "max_tokens": 150
}
```

**Response** (202 Accepted):
```json
{
  "request_id": "req_abc123def456",
  "status": "queued",
  "queue_position": 3,
  "estimated_wait_time": 45,
  "created_at": "2024-01-15T10:30:00.000Z",
  "status_url": "/v1/status/req_abc123def456",
  "result_url": "/v1/result/req_abc123def456"
}
```

#### 2. Check Request Status

**Endpoint**: `GET /v1/status/{request_id}`

**Response**:
```json
{
  "request_id": "req_abc123def456",
  "status": "processing",
  "queue_position": 0,
  "created_at": "2024-01-15T10:30:00.000Z",
  "started_processing_at": "2024-01-15T10:30:45.000Z",
  "estimated_completion": "2024-01-15T10:31:00.000Z",
  "retry_count": 0
}
```

**Status Values**:
- `queued` - Waiting in queue
- `processing` - Currently being processed
- `completed` - Successfully completed
- `failed` - Failed permanently
- `retrying` - Failed but retrying

#### 3. Retrieve Results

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
          "content": "Hello! I'm doing well, thank you for asking."
        },
        "finish_reason": "stop"
      }
    ],
    "usage": {
      "prompt_tokens": 10,
      "completion_tokens": 15,
      "total_tokens": 25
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

#### 4. Queue Status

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

#### 5. Cancel Request

**Endpoint**: `DELETE /v1/requests/{request_id}`

**Response**:
```json
{
  "request_id": "req_abc123def456",
  "status": "cancelled",
  "cancelled_at": "2024-01-15T10:30:45.000Z"
}
```

## SDK Usage

### Python with OpenAI SDK

```python
import openai
import time

# Configure client
client = openai.OpenAI(
    api_key="sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678",
    base_url="https://your-api-domain.workers.dev/v1"
)

# Submit request
response = client.chat.completions.create(
    model="gpt-3.5-turbo",
    messages=[
        {"role": "user", "content": "Explain quantum computing"}
    ],
    temperature=0.7,
    max_tokens=200
)

print(response.choices[0].message.content)
```

### JavaScript/TypeScript

```typescript
import OpenAI from 'openai';

const openai = new OpenAI({
  apiKey: 'sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678',
  baseURL: 'https://your-api-domain.workers.dev/v1'
});

async function chatCompletion() {
  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-3.5-turbo',
      messages: [
        { role: 'user', content: 'Write a haiku about programming' }
      ],
      temperature: 0.8,
      max_tokens: 100
    });

    console.log(response.choices[0].message.content);
  } catch (error) {
    console.error('Error:', error);
  }
}

chatCompletion();
```

### Custom HTTP Client

```javascript
class OpenAIQueueClient {
  constructor(apiKey, baseURL) {
    this.apiKey = apiKey;
    this.baseURL = baseURL;
  }

  async chatCompletion(request) {
    const response = await fetch(`${this.baseURL}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(request)
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    return response.json();
  }

  async getStatus(requestId) {
    const response = await fetch(`${this.baseURL}/v1/status/${requestId}`, {
      headers: { 'Authorization': `Bearer ${this.apiKey}` }
    });

    return response.json();
  }

  async getResult(requestId) {
    const response = await fetch(`${this.baseURL}/v1/result/${requestId}`, {
      headers: { 'Authorization': `Bearer ${this.apiKey}` }
    });

    return response.json();
  }
}

// Usage
const client = new OpenAIQueueClient(
  'sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678',
  'https://your-api-domain.workers.dev'
);

const queueInfo = await client.chatCompletion({
  model: 'gpt-3.5-turbo',
  messages: [{ role: 'user', content: 'Hello!' }]
});

console.log('Request queued:', queueInfo.request_id);
```

## Request Management

### Polling for Results

```javascript
async function waitForResult(client, requestId, maxWaitTime = 300000) {
  const startTime = Date.now();
  
  while (Date.now() - startTime < maxWaitTime) {
    const status = await client.getStatus(requestId);
    
    if (status.status === 'completed') {
      return await client.getResult(requestId);
    }
    
    if (status.status === 'failed') {
      throw new Error(`Request failed: ${status.error}`);
    }
    
    // Wait before next poll (adaptive polling)
    const waitTime = status.queue_position > 5 ? 10000 : 2000;
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }
  
  throw new Error('Request timed out');
}

// Usage
const queueInfo = await client.chatCompletion(request);
const result = await waitForResult(client, queueInfo.request_id);
```

### Batch Processing

```javascript
async function processBatch(client, requests) {
  // Submit all requests
  const submissions = await Promise.all(
    requests.map(request => client.chatCompletion(request))
  );
  
  // Wait for all results
  const results = await Promise.all(
    submissions.map(submission => 
      waitForResult(client, submission.request_id)
    )
  );
  
  return results;
}

// Usage
const requests = [
  { model: 'gpt-3.5-turbo', messages: [{ role: 'user', content: 'Question 1' }] },
  { model: 'gpt-3.5-turbo', messages: [{ role: 'user', content: 'Question 2' }] },
  { model: 'gpt-3.5-turbo', messages: [{ role: 'user', content: 'Question 3' }] }
];

const results = await processBatch(client, requests);
```

### Priority Requests

```javascript
// High priority request
const response = await fetch(`${baseURL}/v1/chat/completions`, {
  method: 'POST',
  headers: {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    'X-Queue-Priority': '9'  // High priority (1-10)
  },
  body: JSON.stringify(request)
});
```

### Request Cancellation

```javascript
async function cancelRequest(client, requestId) {
  const response = await fetch(`${client.baseURL}/v1/requests/${requestId}`, {
    method: 'DELETE',
    headers: { 'Authorization': `Bearer ${client.apiKey}` }
  });
  
  return response.json();
}

// Usage
const queueInfo = await client.chatCompletion(request);

// Cancel if needed
setTimeout(async () => {
  await cancelRequest(client, queueInfo.request_id);
}, 30000); // Cancel after 30 seconds
```

## Error Handling

### Error Types and Responses

#### Authentication Errors (401)

```json
{
  "error": {
    "type": "auth_error",
    "code": "invalid_api_key",
    "message": "Invalid API key provided",
    "request_id": "req_abc123",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

#### Rate Limit Errors (429)

```json
{
  "error": {
    "type": "rate_limit",
    "code": "rate_limit_exceeded",
    "message": "Rate limit exceeded. Please retry after 30 seconds.",
    "request_id": "req_abc123",
    "timestamp": "2024-01-15T10:30:00.000Z",
    "retry_after": 30
  }
}
```

#### Validation Errors (422)

```json
{
  "error": {
    "type": "validation",
    "code": "invalid_request",
    "message": "Missing required field: messages",
    "param": "messages",
    "request_id": "req_abc123",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

#### Server Errors (500)

```json
{
  "error": {
    "type": "server_error",
    "code": "processing_failed",
    "message": "Request processing failed",
    "request_id": "req_abc123",
    "timestamp": "2024-01-15T10:30:00.000Z"
  }
}
```

### Error Handling Implementation

```javascript
class APIError extends Error {
  constructor(response, data) {
    super(data.error.message);
    this.name = 'APIError';
    this.status = response.status;
    this.type = data.error.type;
    this.code = data.error.code;
    this.requestId = data.error.request_id;
    this.retryAfter = data.error.retry_after;
  }
}

async function makeRequest(url, options) {
  const response = await fetch(url, options);
  
  if (!response.ok) {
    const data = await response.json();
    throw new APIError(response, data);
  }
  
  return response.json();
}

// Usage with retry logic
async function chatCompletionWithRetry(client, request, maxRetries = 3) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await client.chatCompletion(request);
    } catch (error) {
      if (error instanceof APIError) {
        // Don't retry client errors
        if (error.status >= 400 && error.status < 500 && error.status !== 429) {
          throw error;
        }
        
        // Retry with exponential backoff
        if (attempt < maxRetries) {
          const delay = error.retryAfter ? 
            error.retryAfter * 1000 : 
            Math.min(1000 * Math.pow(2, attempt), 30000);
          
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
      }
      
      throw error;
    }
  }
}
```

## Rate Limiting

### Understanding Rate Limits

Each API key has configured limits:

- **Requests per minute**: Default 60, configurable per key
- **Requests per day**: Default 1000, configurable per key  
- **Concurrent requests**: Default 5, configurable per key

### Rate Limit Headers

All responses include rate limit information:

```http
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 59
X-RateLimit-Reset: 1640995200
X-RateLimit-Retry-After: 30
```

### Rate Limit Management

```javascript
class RateLimitManager {
  constructor() {
    this.limits = {};
  }
  
  updateLimits(headers) {
    this.limits = {
      limit: parseInt(headers['x-ratelimit-limit']),
      remaining: parseInt(headers['x-ratelimit-remaining']),
      reset: parseInt(headers['x-ratelimit-reset']),
      retryAfter: parseInt(headers['x-ratelimit-retry-after'] || 0)
    };
  }
  
  canMakeRequest() {
    return this.limits.remaining > 0;
  }
  
  getWaitTime() {
    if (this.limits.remaining > 0) return 0;
    
    const now = Math.floor(Date.now() / 1000);
    return Math.max(0, this.limits.reset - now);
  }
}

// Usage
const rateLimiter = new RateLimitManager();

async function makeRequestWithRateLimit(client, request) {
  if (!rateLimiter.canMakeRequest()) {
    const waitTime = rateLimiter.getWaitTime();
    await new Promise(resolve => setTimeout(resolve, waitTime * 1000));
  }
  
  const response = await client.chatCompletion(request);
  rateLimiter.updateLimits(response.headers);
  
  return response;
}
```

## Best Practices

### 1. Request Optimization

#### Efficient Message Structure

```javascript
// Good: Concise and clear
const request = {
  model: 'gpt-3.5-turbo',
  messages: [
    { role: 'system', content: 'You are a helpful assistant.' },
    { role: 'user', content: 'Explain quantum computing in simple terms.' }
  ],
  max_tokens: 200,
  temperature: 0.7
};

// Avoid: Overly verbose or unclear prompts
const badRequest = {
  model: 'gpt-3.5-turbo',
  messages: [
    { role: 'user', content: 'Can you please explain to me what quantum computing is and how it works and why it\'s important and what are the applications...' }
  ],
  max_tokens: 4000  // Unnecessarily high
};
```

#### Token Management

```javascript
function estimateTokens(text) {
  // Rough estimation: 1 token ≈ 4 characters
  return Math.ceil(text.length / 4);
}

function optimizeRequest(request) {
  const totalTokens = request.messages.reduce((sum, msg) => 
    sum + estimateTokens(msg.content), 0
  );
  
  // Adjust max_tokens based on input length
  const maxTokens = Math.min(
    request.max_tokens || 150,
    4096 - totalTokens - 50  // Leave buffer
  );
  
  return { ...request, max_tokens: maxTokens };
}
```

### 2. Error Recovery

#### Graceful Degradation

```javascript
async function robustChatCompletion(client, request, fallbackResponse = null) {
  try {
    const queueInfo = await client.chatCompletion(request);
    return await waitForResult(client, queueInfo.request_id);
  } catch (error) {
    console.error('Chat completion failed:', error);
    
    // Return fallback response if available
    if (fallbackResponse) {
      return {
        choices: [{ message: { content: fallbackResponse } }],
        usage: { total_tokens: 0 },
        metadata: { fallback: true }
      };
    }
    
    throw error;
  }
}
```

#### Circuit Breaker Pattern

```javascript
class CircuitBreaker {
  constructor(threshold = 5, timeout = 60000) {
    this.threshold = threshold;
    this.timeout = timeout;
    this.failures = 0;
    this.lastFailure = null;
    this.state = 'CLOSED'; // CLOSED, OPEN, HALF_OPEN
  }
  
  async execute(fn) {
    if (this.state === 'OPEN') {
      if (Date.now() - this.lastFailure > this.timeout) {
        this.state = 'HALF_OPEN';
      } else {
        throw new Error('Circuit breaker is OPEN');
      }
    }
    
    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure();
      throw error;
    }
  }
  
  onSuccess() {
    this.failures = 0;
    this.state = 'CLOSED';
  }
  
  onFailure() {
    this.failures++;
    this.lastFailure = Date.now();
    
    if (this.failures >= this.threshold) {
      this.state = 'OPEN';
    }
  }
}
```

### 3. Performance Optimization

#### Connection Pooling

```javascript
class ConnectionPool {
  constructor(maxConnections = 10) {
    this.maxConnections = maxConnections;
    this.activeConnections = 0;
    this.queue = [];
  }
  
  async acquire() {
    if (this.activeConnections < this.maxConnections) {
      this.activeConnections++;
      return Promise.resolve();
    }
    
    return new Promise(resolve => {
      this.queue.push(resolve);
    });
  }
  
  release() {
    this.activeConnections--;
    
    if (this.queue.length > 0) {
      const next = this.queue.shift();
      this.activeConnections++;
      next();
    }
  }
}
```

#### Request Batching

```javascript
class RequestBatcher {
  constructor(batchSize = 10, flushInterval = 1000) {
    this.batchSize = batchSize;
    this.flushInterval = flushInterval;
    this.batch = [];
    this.timer = null;
  }
  
  add(request) {
    return new Promise((resolve, reject) => {
      this.batch.push({ request, resolve, reject });
      
      if (this.batch.length >= this.batchSize) {
        this.flush();
      } else if (!this.timer) {
        this.timer = setTimeout(() => this.flush(), this.flushInterval);
      }
    });
  }
  
  async flush() {
    if (this.batch.length === 0) return;
    
    const currentBatch = this.batch.splice(0);
    
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    
    try {
      const results = await this.processBatch(currentBatch.map(item => item.request));
      
      currentBatch.forEach((item, index) => {
        item.resolve(results[index]);
      });
    } catch (error) {
      currentBatch.forEach(item => {
        item.reject(error);
      });
    }
  }
  
  async processBatch(requests) {
    // Process requests concurrently
    return Promise.all(requests.map(request => 
      this.client.chatCompletion(request)
    ));
  }
}
```

### 4. Monitoring and Logging

#### Request Tracking

```javascript
class RequestTracker {
  constructor() {
    this.requests = new Map();
  }
  
  track(requestId, metadata = {}) {
    this.requests.set(requestId, {
      ...metadata,
      startTime: Date.now(),
      status: 'submitted'
    });
  }
  
  update(requestId, status, additionalData = {}) {
    const request = this.requests.get(requestId);
    if (request) {
      this.requests.set(requestId, {
        ...request,
        ...additionalData,
        status,
        lastUpdate: Date.now()
      });
    }
  }
  
  complete(requestId, result) {
    const request = this.requests.get(requestId);
    if (request) {
      const duration = Date.now() - request.startTime;
      
      console.log(`Request ${requestId} completed in ${duration}ms`, {
        duration,
        status: 'completed',
        tokens: result.usage?.total_tokens
      });
      
      this.requests.delete(requestId);
    }
  }
  
  getMetrics() {
    const active = Array.from(this.requests.values());
    
    return {
      activeRequests: active.length,
      averageWaitTime: this.calculateAverageWaitTime(active),
      statusBreakdown: this.getStatusBreakdown(active)
    };
  }
  
  calculateAverageWaitTime(requests) {
    if (requests.length === 0) return 0;
    
    const totalWaitTime = requests.reduce((sum, req) => 
      sum + (Date.now() - req.startTime), 0
    );
    
    return totalWaitTime / requests.length;
  }
  
  getStatusBreakdown(requests) {
    return requests.reduce((breakdown, req) => {
      breakdown[req.status] = (breakdown[req.status] || 0) + 1;
      return breakdown;
    }, {});
  }
}
```

## Troubleshooting

### Common Issues

#### 1. Request Stuck in Queue

**Symptoms**: Request status remains "queued" for extended time

**Causes**:
- High queue depth
- Processing bottleneck
- System maintenance

**Solutions**:
```javascript
// Check queue status
const queueStatus = await client.getQueueStatus();
console.log('Queue depth:', queueStatus.queue_depth);

// If queue is backed up, consider:
// 1. Reducing request frequency
// 2. Using higher priority for urgent requests
// 3. Implementing request cancellation for non-critical requests
```

#### 2. Authentication Failures

**Symptoms**: 401 Unauthorized responses

**Causes**:
- Invalid API key
- Expired API key
- Incorrect header format

**Solutions**:
```javascript
// Verify API key format
function validateApiKey(apiKey) {
  const pattern = /^sk-[a-zA-Z0-9_-]+$/;
  return pattern.test(apiKey);
}

// Check header format
const headers = {
  'Authorization': `Bearer ${apiKey}`,  // Ensure "Bearer " prefix
  'Content-Type': 'application/json'
};
```

#### 3. Rate Limit Issues

**Symptoms**: 429 Too Many Requests

**Causes**:
- Exceeding per-minute limits
- Too many concurrent requests
- Burst traffic

**Solutions**:
```javascript
// Implement exponential backoff
async function handleRateLimit(error) {
  if (error.status === 429) {
    const retryAfter = error.retryAfter || 60;
    console.log(`Rate limited. Waiting ${retryAfter} seconds...`);
    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
    return true; // Indicate retry should be attempted
  }
  return false;
}
```

#### 4. Timeout Issues

**Symptoms**: Requests timing out

**Causes**:
- Network connectivity issues
- Server overload
- Long processing times

**Solutions**:
```javascript
// Implement adaptive timeouts
function calculateTimeout(queuePosition) {
  const baseTimeout = 30000; // 30 seconds
  const queueTimeout = queuePosition * 5000; // 5 seconds per position
  return Math.min(baseTimeout + queueTimeout, 300000); // Max 5 minutes
}

// Use with fetch timeout
const controller = new AbortController();
const timeout = calculateTimeout(queueInfo.queue_position);

setTimeout(() => controller.abort(), timeout);

const response = await fetch(url, {
  ...options,
  signal: controller.signal
});
```

### Debugging Tools

#### Request Logging

```javascript
function logRequest(method, url, headers, body) {
  console.log(`[${new Date().toISOString()}] ${method} ${url}`);
  console.log('Headers:', headers);
  if (body) console.log('Body:', body);
}

function logResponse(response, data) {
  console.log(`[${new Date().toISOString()}] Response: ${response.status}`);
  console.log('Data:', data);
}
```

#### Health Checks

```javascript
async function healthCheck(baseURL, apiKey) {
  try {
    // Check API health
    const healthResponse = await fetch(`${baseURL}/health`);
