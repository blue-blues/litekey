# Quick Start Guide

Get the Cloudflare Workers OpenAI Queue system up and running in minutes.

## Overview

This guide will help you deploy and test the OpenAI Queue system quickly. For detailed configuration and production deployment, see the [Production Deployment Guide](PRODUCTION_DEPLOYMENT.md).

## Prerequisites

- **Cloudflare Account**: Workers Paid Plan ($5/month)
- **Node.js**: Version 18 or later
- **SamuraiAPI Key**: Get from [samurai.in](https://samurai.in)

## 1. Quick Setup

### Install Tools

```bash
# Install Node.js dependencies
npm install -g wrangler

# Verify installation
wrangler --version
node --version
```

### Clone and Install

```bash
# Clone the repository
git clone <your-repository-url>
cd cloudflare-openai-queue

# Install dependencies
npm install
```

## 2. Cloudflare Setup

### Authenticate with Cloudflare

```bash
# Login to Cloudflare
wrangler login

# Verify authentication
wrangler whoami
```

### Create Resources

```bash
# Create KV namespaces
wrangler kv:namespace create "API_KEYS" --env development
wrangler kv:namespace create "RESULTS" --env development  
wrangler kv:namespace create "RATE_LIMITS" --env development

# Create queues
wrangler queues create dev-openai-queue
wrangler queues create dev-openai-dlq
```

**Important**: Copy the namespace IDs from the output and update [`wrangler.toml`](../wrangler.toml) with your actual IDs.

## 3. Configuration

### Set Secrets

```bash
# Set your SamuraiAPI key
wrangler secret put SAMURAI_API_KEY --env development
# Enter your SamuraiAPI key when prompted

# Generate and set JWT secret
wrangler secret put JWT_SECRET --env development
# Enter a random 32+ character string

# Generate and set encryption key
wrangler secret put ENCRYPTION_KEY --env development
# Enter a random 32+ character string
```

### Update wrangler.toml

Replace the placeholder IDs in [`wrangler.toml`](../wrangler.toml) with your actual resource IDs:

```toml
[env.development]
kv_namespaces = [
  { binding = "API_KEYS", id = "your_actual_api_keys_id" },
  { binding = "RESULTS", id = "your_actual_results_id" },
  { binding = "RATE_LIMITS", id = "your_actual_rate_limits_id" }
]
```

## 4. Deploy

```bash
# Build and deploy
npm run build
npm run deploy:dev

# Verify deployment
curl https://openai-queue-api-dev.your-subdomain.workers.dev/health
```

Expected response:
```json
{
  "status": "healthy",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "service": "openai-queue-api"
}
```

## 5. Create API Key

Generate an API key for testing:

```bash
# Use the test script to create an API key
node scripts/generate-api-key.js --env development --name "Test Key"
```

Or manually add one to KV storage:

```bash
wrangler kv:key put "sk-test-key-123" '{"clientId":"test-client","name":"Test Key","rateLimit":{"requestsPerMinute":10,"requestsPerDay":1000,"concurrentRequests":3},"createdAt":"2024-01-15T10:30:00.000Z","status":"active"}' --binding API_KEYS --env development
```

## 6. Test the API

### Basic Test

```bash
# Test chat completion
curl -X POST https://openai-queue-api-dev.your-subdomain.workers.dev/v1/chat/completions \
  -H "Authorization: Bearer sk-test-key-123" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-3.5-turbo",
    "messages": [{"role": "user", "content": "Hello!"}]
  }'
```

Expected response:
```json
{
  "request_id": "req_abc123def456",
  "status": "queued",
  "queue_position": 1,
  "estimated_wait_time": 30,
  "status_url": "/v1/status/req_abc123def456",
  "result_url": "/v1/result/req_abc123def456"
}
```

### Check Status

```bash
# Check request status
curl -H "Authorization: Bearer sk-test-key-123" \
  https://openai-queue-api-dev.your-subdomain.workers.dev/v1/status/req_abc123def456
```

### Get Result

```bash
# Get completed result
curl -H "Authorization: Bearer sk-test-key-123" \
  https://openai-queue-api-dev.your-subdomain.workers.dev/v1/result/req_abc123def456
```

## 7. Using with OpenAI SDK

### Python

```python
import openai

client = openai.OpenAI(
    api_key="sk-test-key-123",
    base_url="https://openai-queue-api-dev.your-subdomain.workers.dev/v1"
)

response = client.chat.completions.create(
    model="gpt-3.5-turbo",
    messages=[{"role": "user", "content": "Hello!"}]
)

print(response.choices[0].message.content)
```

### JavaScript

```javascript
import OpenAI from 'openai';

const openai = new OpenAI({
  apiKey: 'sk-test-key-123',
  baseURL: 'https://openai-queue-api-dev.your-subdomain.workers.dev/v1'
});

const response = await openai.chat.completions.create({
  model: 'gpt-3.5-turbo',
  messages: [{ role: 'user', content: 'Hello!' }]
});

console.log(response.choices[0].message.content);
```

## 8. Monitor Your System

### Queue Status

```bash
curl -H "Authorization: Bearer sk-test-key-123" \
  https://openai-queue-api-dev.your-subdomain.workers.dev/v1/queue/status
```

### View Logs

```bash
# Stream live logs
wrangler tail --env development

# View recent logs
wrangler tail --env development --format pretty
```

## Common Issues

### 1. "Namespace not found" Error

**Problem**: KV namespace IDs in [`wrangler.toml`](../wrangler.toml) don't match created namespaces.

**Solution**: 
```bash
# List your namespaces
wrangler kv:namespace list

# Update wrangler.toml with correct IDs
```

### 2. "Queue not found" Error

**Problem**: Queue names don't match configuration.

**Solution**:
```bash
# List your queues
wrangler queues list

# Verify queue names in wrangler.toml
```

### 3. "Unauthorized" Error

**Problem**: API key not found or invalid.

**Solution**:
```bash
# Check if API key exists
wrangler kv:key get "your-api-key" --binding API_KEYS --env development

# Add API key if missing
wrangler kv:key put "sk-test-key-123" '{"clientId":"test","status":"active"}' --binding API_KEYS --env development
```

### 4. "Secret not found" Error

**Problem**: Required secrets not set.

**Solution**:
```bash
# Set missing secrets
wrangler secret put SAMURAI_API_KEY --env development
wrangler secret put JWT_SECRET --env development
wrangler secret put ENCRYPTION_KEY --env development
```

## Next Steps

1. **Production Setup**: Follow the [Production Deployment Guide](PRODUCTION_DEPLOYMENT.md)
2. **API Integration**: Read the [User Guide](USER_GUIDE.md) for detailed API usage
3. **Monitoring**: Set up monitoring using the [Operations Manual](OPERATIONS.md)
4. **Migration**: If migrating from direct OpenAI usage, see the [Migration Guide](MIGRATION_GUIDE.md)

## Testing Script

Use the included testing script for comprehensive validation:

```bash
# Run API tests
node scripts/test-api.js \
  --url https://openai-queue-api-dev.your-subdomain.workers.dev \
  --api-key sk-test-key-123 \
  --verbose
```

## Support

- **Documentation**: [API Documentation](API_DOCUMENTATION.md)
- **Environment Setup**: [Environment Setup Guide](ENVIRONMENT_SETUP.md)
- **Testing**: [Testing Guide](TESTING_GUIDE.md)

For issues, check the troubleshooting sections in each guide or review the system logs using [`wrangler tail`](https://developers.cloudflare.com/workers/wrangler/commands/#tail).