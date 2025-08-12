# OpenAI Queue API - Free Tier Edition

A Cloudflare Workers-based OpenAI-compatible API with built-in queuing, rate limiting, and authentication - optimized for the free tier.

## 🚀 Features

- **OpenAI API Compatibility** - Drop-in replacement for OpenAI chat completions API
- **Sequential Processing** - Automatic queuing to avoid rate limits
- **Authentication & Rate Limiting** - API key-based auth with configurable limits
- **Request Status Tracking** - Monitor request progress and retrieve results
- **Error Handling & Retries** - Robust error handling with automatic retries
- **CORS Support** - Cross-origin request handling
- **Free Tier Optimized** - Uses only free Cloudflare Workers features

## 🏗️ Architecture

### Free Tier Design
- **Single KV Namespace** - All data stored with prefixed keys (`api_keys:`, `rate_limits:`, `status:`, `result:`)
- **In-Memory Queue** - Sequential processing without paid queue services
- **Direct API Forwarding** - Simplified request processing pipeline
- **Single Worker** - Consolidated functionality in one worker

### Key Components
- [`src/index.ts`](src/index.ts) - Main worker with API endpoints
- [`src/simple-queue-manager.ts`](src/simple-queue-manager.ts) - In-memory queue with direct processing
- [`src/auth.ts`](src/auth.ts) - Authentication and rate limiting
- [`src/types/index.ts`](src/types/index.ts) - TypeScript definitions

## 📡 API Endpoints

### Chat Completions
```http
POST /v1/chat/completions
Authorization: Bearer sk-proj_xxxxxx_dev_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
Content-Type: application/json

{
  "model": "gpt-3.5-turbo",
  "messages": [
    {"role": "user", "content": "Hello!"}
  ]
}
```

### Request Status
```http
GET /v1/status/{requestId}
```

### Get Results
```http
GET /v1/result/{requestId}
```

### Queue Status
```http
GET /v1/queue/status
```

### Cancel Request
```http
DELETE /v1/requests/{requestId}
Authorization: Bearer sk-proj_xxxxxx_dev_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

### Health Check
```http
GET /health
```

## 🛠️ Setup & Deployment

### Prerequisites
- Node.js 18+
- Cloudflare account
- Wrangler CLI

### Installation
```bash
# Clone the repository
git clone <repository-url>
cd litekey

# Install dependencies
npm install

# Configure environment variables
cp .env.example .env
# Edit .env with your configuration
```

### Environment Variables
```bash
ENVIRONMENT=development
SAMURAI_API_URL=https://your-samurai-api-url
SAMURAI_API_KEY=your-samurai-api-key
LOG_LEVEL=info
ENABLE_METRICS=true
JWT_SECRET=your-jwt-secret
ENCRYPTION_KEY=your-encryption-key
```

### KV Namespace Setup
1. Create KV namespace in Cloudflare dashboard:
   - Go to Workers & Pages → KV
   - Create namespace: `openai-data-dev`
   - Note the namespace ID

2. Update `wrangler.toml` with your namespace ID:
   ```toml
   [[kv_namespaces]]
   binding = "OPENAI_DATA"
   id = "your-namespace-id"
   ```

### Deployment
```bash
# Deploy to Cloudflare Workers
npx wrangler deploy

# Or run locally for development
npx wrangler dev
```

## 🔑 API Key Management

### API Key Format
```
sk-proj_{6_chars}_{env}_{32_chars}
```
Example: `sk-proj_abc123_dev_1234567890abcdef1234567890abcdef`

### Creating API Keys
API keys must be created manually and stored in KV with the format:
```json
{
  "keyId": "unique-key-id",
  "keyHash": "sha256-hash-of-key",
  "clientId": "client-identifier",
  "projectId": "project-identifier",
  "status": "active",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "permissions": ["chat:completions"],
  "rateLimit": {
    "requestsPerMinute": 10,
    "requestsPerDay": 1000,
    "concurrentRequests": 3
  },
  "metadata": {
    "name": "Development Key",
    "environment": "development"
  }
}
```

Store in KV with key: `api_keys:{sha256-hash-of-api-key}`

## 📊 Monitoring & Debugging

### Queue Metrics
```http
GET /v1/queue/status
```
Returns:
```json
{
  "queue_depth": 0,
  "average_wait_time": 0,
  "processing_rate": "0/min",
  "current_request": null,
  "total_processed": 0,
  "total_failed": 0
}
```

### Request Status
```http
GET /v1/status/{requestId}
```
Returns:
```json
{
  "request_id": "req_123",
  "status": "completed",
  "queue_position": 0,
  "created_at": "2024-01-01T00:00:00.000Z",
  "started_processing_at": "2024-01-01T00:00:05.000Z",
  "retry_count": 0
}
```

### Debugging
- Check Cloudflare Workers logs for errors
- Monitor KV storage usage in dashboard
- Use `/health` endpoint for worker status
- Check rate limiting headers in responses

## 🔄 Migration from Paid Tier

This is a free tier optimized version. See [`MIGRATION_TO_FREE_TIER.md`](MIGRATION_TO_FREE_TIER.md) for detailed migration information from the paid tier version.

### Key Differences from Paid Version
- **No Cloudflare Queues** - Uses in-memory processing
- **No Durable Objects** - Simplified state management
- **Single KV Namespace** - Prefixed keys instead of multiple namespaces
- **No Persistence** - Queue state lost on worker restart
- **Single Environment** - Development only configuration

## ⚡ Performance & Limitations

### Free Tier Limitations
- **Memory Constraints** - Queue size limited by worker memory (128MB)
- **No Persistence** - In-memory queue state lost on restarts
- **Single Worker** - No distributed processing
- **Request Limits** - 100,000 requests/day on free tier

### Optimization Tips
1. Monitor queue depth to prevent memory issues
2. Use appropriate TTL values for KV data
3. Implement proper error handling for transient failures
4. Consider request batching for high-volume scenarios

## 🛡️ Security

- **API Key Authentication** - SHA-256 hashed keys
- **Rate Limiting** - Per-client request limits
- **CORS Protection** - Configurable origin restrictions
- **Input Validation** - Request size and format validation
- **Error Sanitization** - Safe error message exposure

## 📝 License

[Add your license information here]

## 🤝 Contributing

[Add contribution guidelines here]

## 📞 Support

For issues and questions:
1. Check the troubleshooting section in [`MIGRATION_TO_FREE_TIER.md`](MIGRATION_TO_FREE_TIER.md)
2. Review Cloudflare Workers logs
3. Open an issue in the repository

---

**Note**: This free tier version is optimized for development and small-scale production use. For high-scale production deployments requiring persistence and distributed processing, consider upgrading to Cloudflare Workers paid tier.