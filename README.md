# Cloudflare Workers OpenAI Queue System

A production-ready Cloudflare Workers-based API queue system designed to handle rate-limited OpenAI API requests with sequential processing guarantees.

## Overview

This system solves the problem of API rate limiting by implementing a queue-based architecture that processes OpenAI API requests sequentially, preventing 429 rate limit errors while maintaining full OpenAI API compatibility.

## Key Features

- **Sequential Processing**: Guarantees one request at a time to avoid rate limits
- **OpenAI API Compatibility**: Drop-in replacement for OpenAI API clients
- **Real-time Status Updates**: Track request progress via polling endpoints
- **Comprehensive Error Handling**: Automatic retries with exponential backoff
- **Authentication & Rate Limiting**: API key-based authentication with per-client limits
- **Horizontal Scalability**: Leverages Cloudflare's global edge network

## Architecture

### Core Components

1. **API Gateway Worker** (`src/index.ts`)
   - Handles incoming requests
   - Authentication and rate limiting
   - Request validation and queuing

2. **Queue Coordinator** (`src/queue-coordinator.ts`)
   - Durable Object for queue state management
   - Sequential processing coordination
   - Real-time metrics and status tracking

3. **Processor Worker** (`src/processor.ts`)
   - Processes queued requests
   - Forwards requests to SamuraiAPI
   - Handles retries and error scenarios

4. **Supporting Services**
   - **Authentication Service** (`src/auth.ts`): API key management and rate limiting
   - **OpenAI Interface** (`src/openai-interface.ts`): Request/response formatting
   - **Error Handler** (`src/error-handler.ts`): Comprehensive error management

## API Endpoints

### Chat Completions
```http
POST /v1/chat/completions
Authorization: Bearer sk-proj_abc123_prod_def456...
Content-Type: application/json

{
  "model": "gpt-3.5-turbo",
  "messages": [
    {"role": "user", "content": "Hello!"}
  ]
}
```

**Response (202 Accepted)**:
```json
{
  "request_id": "req_abc123def456",
  "status": "queued",
  "queue_position": 3,
  "estimated_wait_time": 45,
  "status_url": "/v1/status/req_abc123def456",
  "result_url": "/v1/result/req_abc123def456"
}
```

### Request Status
```http
GET /v1/status/{request_id}
```

### Result Retrieval
```http
GET /v1/result/{request_id}
```

### Queue Status
```http
GET /v1/queue/status
```

### Cancel Request
```http
DELETE /v1/requests/{request_id}
Authorization: Bearer sk-proj_abc123_prod_def456...
```

## Configuration

### Environment Variables

Required secrets (set via `wrangler secret put`):
- `SAMURAI_API_KEY`: API key for SamuraiAPI.in
- `JWT_SECRET`: Secret for token generation
- `ENCRYPTION_KEY`: Key for data encryption

### Cloudflare Services

The system requires the following Cloudflare services:
- **Workers**: Serverless execution
- **KV Storage**: API keys, results, rate limits
- **Queues**: Message persistence
- **Durable Objects**: Queue coordination

## Deployment

### Prerequisites

1. Cloudflare Workers Paid Plan
2. Node.js 18+ and npm 8+
3. Wrangler CLI installed globally

### Setup

```bash
# Install dependencies
npm install

# Authenticate with Cloudflare
wrangler login

# Create KV namespaces
wrangler kv:namespace create "API_KEYS" --env development
wrangler kv:namespace create "RESULTS" --env development
wrangler kv:namespace create "RATE_LIMITS" --env development

# Create queues
wrangler queues create dev-openai-queue
wrangler queues create dev-openai-dlq

# Set secrets
wrangler secret put SAMURAI_API_KEY --env development
wrangler secret put JWT_SECRET --env development
wrangler secret put ENCRYPTION_KEY --env development

# Deploy
npm run deploy:dev
```

### Production Deployment

```bash
# Create production resources
wrangler kv:namespace create "API_KEYS" --env production
wrangler kv:namespace create "RESULTS" --env production
wrangler kv:namespace create "RATE_LIMITS" --env production

wrangler queues create prod-openai-queue
wrangler queues create prod-openai-dlq

# Set production secrets
wrangler secret put SAMURAI_API_KEY --env production
wrangler secret put JWT_SECRET --env production
wrangler secret put ENCRYPTION_KEY --env production

# Deploy to production
npm run deploy:prod
```

## Usage

### With OpenAI SDK

The system is designed as a drop-in replacement for the OpenAI API:

```python
import openai

client = openai.OpenAI(
    api_key="sk-proj_abc123_prod_def456...",
    base_url="https://your-worker.your-subdomain.workers.dev/v1"
)

response = client.chat.completions.create(
    model="gpt-3.5-turbo",
    messages=[{"role": "user", "content": "Hello!"}]
)
```

### Direct HTTP

```bash
curl -X POST https://your-worker.your-subdomain.workers.dev/v1/chat/completions \
  -H "Authorization: Bearer sk-proj_abc123_prod_def456..." \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-3.5-turbo",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'
```

## API Key Management

### Generate API Key

```typescript
import { AuthService } from './src/auth';

const authService = new AuthService(env);
const { key, keyData } = await authService.generateAPIKey({
  clientId: 'client-123',
  projectId: 'proj-abc',
  environment: 'production',
  name: 'My Application',
  rateLimit: {
    requestsPerMinute: 10,
    requestsPerDay: 1000,
    concurrentRequests: 3
  }
});

console.log('API Key:', key);
```

## Monitoring

### Health Check
```http
GET /health
```

### Queue Metrics
```http
GET /v1/queue/status
```

**Response**:
```json
{
  "queue_depth": 15,
  "average_wait_time": 120,
  "processing_rate": "2.5/min",
  "current_request": "req_xyz789",
  "total_processed": 1250,
  "total_failed": 23
}
```

## Error Handling

The system implements comprehensive error handling with automatic retries:

- **Rate Limit Errors (429)**: 5 retries with 30s base delay
- **Server Errors (5xx)**: 3 retries with 5s base delay
- **Network Errors**: 3 retries with 10s base delay
- **Client Errors (4xx)**: No retries (immediate failure)

## Performance

### Expected Throughput
- **Input Rate**: 10-50 requests/minute
- **Processing**: Sequential (one at a time)
- **Queue Capacity**: Up to 1000 pending requests
- **Response Time**: 2-30 seconds depending on queue position

### Latency Breakdown
- API Gateway: <50ms
- Queue Coordination: <100ms
- SamuraiAPI Processing: 1-10 seconds
- Result Delivery: <100ms

## Security

- **API Key Authentication**: SHA-256 hashed keys
- **Rate Limiting**: Per-client and global limits
- **Input Validation**: Request sanitization
- **CORS Support**: Configurable origins
- **Security Headers**: XSS protection, content type validation

## Cost Estimation

**Monthly costs for low volume usage**:
- Workers: $5 base + minimal CPU overage
- KV: $0.50 per million reads
- Queues: $0.40 per million messages
- Durable Objects: $0.15 per million requests

**Total**: ~$10-15/month for typical usage

## Development

### Project Structure
```
src/
├── index.ts              # Main API Gateway Worker
├── queue-coordinator.ts  # Durable Object for queue management
├── processor.ts          # Queue processor worker
├── auth.ts              # Authentication service
├── openai-interface.ts  # OpenAI API compatibility
├── error-handler.ts     # Error handling utilities
├── router.ts            # Simple HTTP router
└── types/
    └── index.ts         # TypeScript type definitions
```

### Scripts
- `npm run dev`: Start development server
- `npm run build`: Build TypeScript
- `npm run deploy:dev`: Deploy to development
- `npm run deploy:prod`: Deploy to production
- `npm test`: Run tests

## License

MIT License - see LICENSE file for details.