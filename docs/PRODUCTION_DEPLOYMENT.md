# Production Deployment Guide

Complete guide for deploying the Cloudflare Workers OpenAI Queue system to production with security, monitoring, and scalability considerations.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Pre-Deployment Checklist](#pre-deployment-checklist)
- [Production Environment Setup](#production-environment-setup)
- [Security Configuration](#security-configuration)
- [Deployment Process](#deployment-process)
- [Post-Deployment Verification](#post-deployment-verification)
- [Monitoring and Alerting](#monitoring-and-alerting)
- [Backup and Recovery](#backup-and-recovery)
- [Performance Optimization](#performance-optimization)
- [Scaling Considerations](#scaling-considerations)
- [Maintenance Procedures](#maintenance-procedures)

## Prerequisites

### Cloudflare Account Requirements

- **Cloudflare Workers Paid Plan** ($5/month minimum)
  - Unlimited requests with 50ms CPU time
  - 10GB KV storage included
  - 1M queue messages/month included
  - 1M Durable Object requests/month included

### Required Services

- ✅ Cloudflare Workers
- ✅ Cloudflare KV Storage (3 namespaces)
- ✅ Cloudflare Queues (2 queues)
- ✅ Cloudflare Durable Objects
- ✅ Cloudflare Analytics (recommended)

### External Dependencies

- **SamuraiAPI Account**: Production API key from [samurai.in](https://samurai.in)
- **Domain** (optional): Custom domain for production API
- **Monitoring Service** (optional): External monitoring integration

## Pre-Deployment Checklist

### Code Quality

- [ ] All tests pass (`npm test`)
- [ ] Code coverage ≥ 90% (`npm run test:coverage`)
- [ ] TypeScript compilation successful (`npm run build`)
- [ ] Linting passes (`npm run lint`)
- [ ] Security audit clean (`npm audit`)

### Environment Validation

- [ ] Staging environment fully tested
- [ ] Performance tests completed
- [ ] Load testing passed
- [ ] Integration tests verified
- [ ] API compatibility confirmed

### Security Review

- [ ] Secrets properly configured
- [ ] API keys rotated for production
- [ ] Rate limiting configured
- [ ] CORS policies reviewed
- [ ] Input validation verified

### Documentation

- [ ] API documentation updated
- [ ] Deployment procedures documented
- [ ] Monitoring runbooks prepared
- [ ] Incident response plan ready

## Production Environment Setup

### 1. Cloudflare Resources

#### Create Production KV Namespaces

```bash
# Create KV namespaces for production
wrangler kv:namespace create "API_KEYS" --env production
wrangler kv:namespace create "RESULTS" --env production
wrangler kv:namespace create "RATE_LIMITS" --env production
```

**Save the namespace IDs** - you'll need them for configuration.

#### Create Production Queues

```bash
# Create production queues
wrangler queues create prod-openai-queue
wrangler queues create prod-openai-dlq
```

#### Verify Resource Creation

```bash
# List all resources
wrangler kv:namespace list
wrangler queues list
```

### 2. Configuration Management

#### Update wrangler.toml

Replace placeholder IDs with your actual production resource IDs:

```toml
[env.production]
name = "openai-queue-api-prod"
vars = { 
  ENVIRONMENT = "production",
  LOG_LEVEL = "warn",
  ENABLE_METRICS = "true"
}

kv_namespaces = [
  { binding = "API_KEYS", id = "your_prod_api_keys_id" },
  { binding = "RESULTS", id = "your_prod_results_id" },
  { binding = "RATE_LIMITS", id = "your_prod_rate_limits_id" }
]

queues = [
  { binding = "OPENAI_QUEUE", queue_name = "prod-openai-queue" },
  { binding = "OPENAI_DLQ", queue_name = "prod-openai-dlq" }
]

durable_objects.bindings = [
  { name = "QUEUE_COORDINATOR", class_name = "QueueCoordinator" }
]
```

#### Environment Variables

Create `.env.production` (never commit this file):

```bash
# Cloudflare Configuration
CLOUDFLARE_API_TOKEN=your_production_api_token
CLOUDFLARE_ACCOUNT_ID=your_account_id

# SamuraiAPI Configuration
SAMURAI_API_KEY=your_production_samurai_api_key
SAMURAI_API_URL=https://api.samurai.in

# Security Keys (generate unique keys for production)
JWT_SECRET=your_production_jwt_secret_min_32_chars
ENCRYPTION_KEY=your_production_encryption_key_min_32_chars

# Environment Settings
ENVIRONMENT=production
LOG_LEVEL=warn
ENABLE_METRICS=true
```

## Security Configuration

### 1. Generate Secure Keys

```bash
# Generate cryptographically secure keys
openssl rand -base64 32  # For JWT_SECRET
openssl rand -base64 32  # For ENCRYPTION_KEY

# Alternative using Node.js
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 2. Set Production Secrets

```bash
# Set secrets in Cloudflare Workers
wrangler secret put SAMURAI_API_KEY --env production
wrangler secret put JWT_SECRET --env production
wrangler secret put ENCRYPTION_KEY --env production

# Verify secrets are set
wrangler secret list --env production
```

### 3. API Key Management

#### Generate Production API Keys

```bash
# Use the API key generation script
node scripts/generate-api-key.js \
  --env production \
  --name "Production Client 1" \
  --rate-limit-rpm 60 \
  --rate-limit-rpd 10000 \
  --concurrent-limit 5
```

#### Secure API Key Storage

```bash
# Store API key with proper metadata
wrangler kv:key put "sk-prod-client1-abc123def456" '{
  "clientId": "prod-client-1",
  "name": "Production Client 1",
  "environment": "production",
  "rateLimit": {
    "requestsPerMinute": 60,
    "requestsPerDay": 10000,
    "concurrentRequests": 5
  },
  "permissions": ["chat.completions"],
  "createdAt": "2024-01-15T10:30:00.000Z",
  "lastUsed": null,
  "status": "active",
  "ipRestrictions": [],
  "referrerRestrictions": []
}' --binding API_KEYS --env production
```

### 4. Network Security

#### Configure CORS (if needed)

```typescript
// In your worker configuration
const corsConfig = {
  allowedOrigins: [
    'https://yourdomain.com',
    'https://app.yourdomain.com'
  ],
  allowedMethods: ['GET', 'POST', 'DELETE'],
  allowedHeaders: ['Authorization', 'Content-Type'],
  maxAge: 86400
};
```

#### Rate Limiting Configuration

```yaml
# Production rate limits
global_limits:
  requests_per_minute: 1000
  requests_per_hour: 50000
  concurrent_requests: 100

per_client_limits:
  default_rpm: 60
  default_rpd: 10000
  default_concurrent: 5
  
burst_allowance:
  multiplier: 1.5
  duration: 60  # seconds
```

## Deployment Process

### 1. Pre-Deployment Testing

```bash
# Run comprehensive test suite
npm run test:all

# Run performance tests
npm run test:performance

# Validate configuration
wrangler deploy --dry-run --env production
```

### 2. Staging Validation

```bash
# Deploy to staging first
npm run deploy:staging

# Run integration tests against staging
npm run test:integration:staging

# Validate API compatibility
node scripts/test-api.js --url https://openai-queue-api-staging.workers.dev
```

### 3. Production Deployment

#### Blue-Green Deployment Strategy

```bash
# Step 1: Deploy new version
wrangler deploy --env production

# Step 2: Verify health
curl -f https://openai-queue-api-prod.workers.dev/health

# Step 3: Run smoke tests
node scripts/test-api.js \
  --url https://openai-queue-api-prod.workers.dev \
  --api-key your-test-key \
  --smoke-test

# Step 4: Monitor for 10 minutes
# Check logs, metrics, and error rates

# Step 5: If issues, rollback immediately
# wrangler rollback <previous-deployment-id> --env production
```

#### Deployment Script

```bash
#!/bin/bash
# scripts/deploy-production.sh

set -e

echo "🚀 Starting production deployment..."

# Confirmation
read -p "Deploy to production? This will affect live traffic. (y/N): " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "Deployment cancelled"
    exit 1
fi

# Pre-deployment checks
echo "🔍 Running pre-deployment checks..."
npm run test:all
npm run build

# Deploy
echo "📦 Deploying to production..."
wrangler deploy --env production

# Health check
echo "🏥 Running health checks..."
sleep 5
curl -f https://openai-queue-api-prod.workers.dev/health

# Smoke tests
echo "🧪 Running smoke tests..."
node scripts/test-api.js \
  --url https://openai-queue-api-prod.workers.dev \
  --api-key $PROD_TEST_API_KEY \
  --timeout 30

echo "✅ Production deployment completed successfully!"
echo "🔍 Monitor logs: wrangler tail --env production"
echo "📊 Check metrics: https://dash.cloudflare.com"
```

## Post-Deployment Verification

### 1. Health Checks

```bash
# Basic health check
curl -f https://openai-queue-api-prod.workers.dev/health

# Expected response
{
  "status": "healthy",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "service": "openai-queue-api"
}
```

### 2. API Functionality Tests

```bash
# Test chat completion endpoint
curl -X POST https://openai-queue-api-prod.workers.dev/v1/chat/completions \
  -H "Authorization: Bearer your-prod-api-key" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gpt-3.5-turbo",
    "messages": [{"role": "user", "content": "Test message"}]
  }'

# Test queue status
curl -H "Authorization: Bearer your-prod-api-key" \
  https://openai-queue-api-prod.workers.dev/v1/queue/status
```

### 3. Performance Validation

```bash
# Run load test
node scripts/load-test.js \
  --url https://openai-queue-api-prod.workers.dev \
  --api-key your-prod-api-key \
  --concurrency 10 \
  --duration 60 \
  --test-type load
```

### 4. Monitoring Verification

```bash
# Check logs
wrangler tail --env production --format pretty

# Verify metrics collection
node scripts/monitor.js status --env production
```

## Monitoring and Alerting

### 1. Cloudflare Analytics

Enable and configure Cloudflare Analytics:

```bash
# Enable analytics
wrangler analytics enable --env production

# Configure custom metrics
wrangler analytics configure --env production \
  --metrics request_count,error_rate,response_time,queue_depth
```

### 2. Custom Monitoring

#### Health Check Monitoring

```bash
# Create monitoring script
cat > scripts/health-monitor.sh << 'EOF'
#!/bin/bash
URL="https://openai-queue-api-prod.workers.dev/health"
WEBHOOK_URL="your-slack-webhook-url"

response=$(curl -s -o /dev/null -w "%{http_code}" $URL)

if [ $response -ne 200 ]; then
    curl -X POST $WEBHOOK_URL \
        -H 'Content-type: application/json' \
        --data '{"text":"🚨 Production API health check failed: HTTP '$response'"}'
fi
EOF

chmod +x scripts/health-monitor.sh

# Add to crontab for every 5 minutes
# */5 * * * * /path/to/scripts/health-monitor.sh
```

#### Queue Depth Monitoring

```javascript
// scripts/queue-monitor.js
const ALERT_THRESHOLD = 100;
const API_KEY = process.env.PROD_API_KEY;
const WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;

async function checkQueueDepth() {
  try {
    const response = await fetch('https://openai-queue-api-prod.workers.dev/v1/queue/status', {
      headers: { 'Authorization': `Bearer ${API_KEY}` }
    });
    
    const data = await response.json();
    
    if (data.queue_depth > ALERT_THRESHOLD) {
      await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `🚨 Queue depth alert: ${data.queue_depth} requests (threshold: ${ALERT_THRESHOLD})`
        })
      });
    }
  } catch (error) {
    console.error('Queue monitoring failed:', error);
  }
}

checkQueueDepth();
```

### 3. Error Rate Monitoring

```bash
# Monitor error rates using Cloudflare Analytics API
curl -X GET "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/analytics_engine/sql" \
  -H "Authorization: Bearer $CF_API_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{
    "query": "SELECT status, COUNT(*) as count FROM httpRequests WHERE datetime > now() - INTERVAL 1 HOUR GROUP BY status"
  }'
```

## Backup and Recovery

### 1. Configuration Backup

```bash
# Backup wrangler.toml and secrets list
cp wrangler.toml backups/wrangler.toml.$(date +%Y%m%d)
wrangler secret list --env production > backups/secrets.$(date +%Y%m%d).txt
```

### 2. KV Data Backup

```bash
# Backup API keys
wrangler kv:key list --binding API_KEYS --env production > backups/api-keys.$(date +%Y%m%d).json

# Backup critical configuration
wrangler kv:key get "config:production" --binding API_KEYS --env production > backups/config.$(date +%Y%m%d).json
```

### 3. Disaster Recovery Plan

#### Service Outage Response

1. **Immediate Response** (0-5 minutes)
   - Check Cloudflare status page
   - Verify worker deployment status
   - Check queue health and depth

2. **Investigation** (5-15 minutes)
   - Review error logs: `wrangler tail --env production`
   - Check metrics and analytics
   - Verify external dependencies (SamuraiAPI)

3. **Recovery Actions** (15-30 minutes)
   - Rollback to previous version if needed
   - Scale resources if capacity issue
   - Contact Cloudflare support if platform issue

#### Rollback Procedure

```bash
# List recent deployments
wrangler deployments list --env production

# Rollback to previous version
wrangler rollback <deployment-id> --env production

# Verify rollback
curl -f https://openai-queue-api-prod.workers.dev/health
```

## Performance Optimization

### 1. Resource Optimization

#### CPU Time Optimization

```typescript
// Optimize worker execution time
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    // Use execution context for background tasks
    ctx.waitUntil(updateMetrics(request));
    
    // Early return for OPTIONS requests
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    
    // Route efficiently
    const handler = getRouteHandler(new URL(request.url).pathname);
    return handler(request, env, ctx);
  }
};
```

#### Memory Optimization

```typescript
// Use object pooling for frequent allocations
class RequestPool {
  private pool: Request[] = [];
  private maxSize = 100;
  
  get(): Request | null {
    return this.pool.pop() || null;
  }
  
  release(request: Request): void {
    if (this.pool.length < this.maxSize) {
      this.pool.push(request);
    }
  }
}
```

### 2. Caching Strategy

```typescript
// Implement intelligent caching
class CacheManager {
  private cache = new Map<string, CacheEntry>();
  
  async get<T>(key: string, fetcher: () => Promise<T>, ttl = 300): Promise<T> {
    const cached = this.cache.get(key);
    
    if (cached && Date.now() < cached.expires) {
      return cached.value;
    }
    
    const value = await fetcher();
    this.cache.set(key, { value, expires: Date.now() + ttl * 1000 });
    
    return value;
  }
}
```

### 3. Database Optimization

```typescript
// Batch KV operations
class KVBatcher {
  private pendingWrites = new Map<string, any>();
  private batchSize = 100;
  
  async batchPut(key: string, value: any): Promise<void> {
    this.pendingWrites.set(key, value);
    
    if (this.pendingWrites.size >= this.batchSize) {
      await this.flush();
    }
  }
  
  private async flush(): Promise<void> {
    const writes = Array.from(this.pendingWrites.entries());
    this.pendingWrites.clear();
    
    await Promise.all(
      writes.map(([key, value]) => this.kv.put(key, JSON.stringify(value)))
    );
  }
}
```

## Scaling Considerations

### 1. Traffic Scaling

#### Current Capacity

- **Requests**: 10-50 requests/minute
- **Queue Depth**: Up to 1000 requests
- **Processing**: Sequential (1 request at a time)
- **Clients**: 5-10 concurrent clients

#### Scaling Triggers

```yaml
scaling_triggers:
  queue_depth: 100      # Scale when queue > 100 items
  response_time: 5000   # Scale when response > 5s
  error_rate: 0.05      # Scale when errors > 5%
  cpu_usage: 0.8        # Scale when CPU > 80%
```

#### Horizontal Scaling

```bash
# Deploy additional processor workers
wrangler deploy --env production src/processor.ts --name openai-queue-processor-2

# Configure load balancing
# (Cloudflare automatically load balances across regions)
```

### 2. Cost Optimization

#### Resource Usage Monitoring

```javascript
// Monitor resource usage
const costTracker = {
  workers: { requests: 0, cpuTime: 0 },
  kv: { reads: 0, writes: 0, storage: 0 },
  queues: { messages: 0 },
  durableObjects: { requests: 0 }
};

// Track usage in your workers
function trackUsage(type, operation, amount = 1) {
  costTracker[type][operation] += amount;
}
```

#### Cost Alerts

```bash
# Set up cost monitoring
# Alert when monthly costs exceed $50
curl -X POST $WEBHOOK_URL \
  -H 'Content-type: application/json' \
  --data '{"text":"💰 Monthly costs exceeded $50 threshold"}'
```

## Maintenance Procedures

### 1. Regular Maintenance Tasks

#### Daily

- [ ] Check system health and metrics
- [ ] Review error logs
- [ ] Monitor queue depth and processing times
- [ ] Verify SamuraiAPI connectivity

#### Weekly

- [ ] Review performance trends
- [ ] Analyze cost and usage patterns
- [ ] Update documentation
- [ ] Security review

#### Monthly

- [ ] Rotate API keys
- [ ] Update dependencies
- [ ] Capacity planning review
- [ ] Disaster recovery testing

### 2. Update Procedures

#### Code Updates

```bash
# Update procedure
git pull origin main
npm install
npm run test:all
npm run deploy:staging
# Test staging thoroughly
npm run deploy:prod
```

#### Dependency Updates

```bash
# Update dependencies safely
npm audit
npm update
npm run test:all
# Deploy to staging first
```

### 3. Security Maintenance

#### API Key Rotation

```bash
# Generate new API key
node scripts/generate-api-key.js --env production --name "Client 1 - Rotated"

# Update client configuration
# Deactivate old key after transition period
wrangler kv:key put "old-api-key" '{"status":"inactive"}' --binding API_KEYS --env production
```

#### Secret Rotation

```bash
# Rotate JWT secret
openssl rand -base64 32 | wrangler secret put JWT_SECRET --env production

# Rotate encryption key (requires data migration)
# This is more complex and should be planned carefully
```

## Troubleshooting

### Common Production Issues

#### High Response Times

1. Check Cloudflare Analytics for bottlenecks
2. Review worker CPU usage
3. Optimize database queries
4. Check SamuraiAPI response times

#### Queue Backlog

1. Monitor queue depth: `curl .../v1/queue/status`
2. Check processor worker health
3. Verify SamuraiAPI availability
4. Consider temporary rate limit increases

#### Authentication Failures

1. Verify API key validity
2. Check rate limiting configuration
3. Review CORS settings
4. Validate request format

### Emergency Procedures

#### Service Degradation

```bash
# Quick health check
curl -f https://openai-queue-api-prod.workers.dev/health

# Check recent deployments
wrangler deployments list --env production

# Rollback if needed
wrangler rollback <previous-deployment-id> --env production
```

#### Complete Outage

1. Check Cloudflare status page
2. Verify all external dependencies
3. Review recent changes
4. Contact Cloudflare support if needed
5. Implement emergency bypass if available

## Support and Escalation

### Internal Support

1. **Level 1**: Check logs and basic troubleshooting
2. **Level 2**: Review metrics and perform advanced diagnostics
3. **Level 3**: Code-level investigation and fixes

### External Support

- **Cloudflare Support**: For platform-related issues
- **SamuraiAPI Support**: For API integration issues
- **Community**: GitHub issues and discussions

### Contact Information

- **On-call Engineer**: [Your contact info]
- **Cloudflare Support**: [Support portal]
- **Emergency Escalation**: [Emergency contact]

---

## Conclusion

This production deployment guide provides comprehensive procedures for deploying, monitoring, and maintaining the Cloudflare Workers OpenAI Queue system in production. Follow these procedures carefully to ensure a reliable, secure, and scalable deployment.

For additional support, refer to the [Operations Manual](OPERATIONS.md) and [API Documentation](API_DOCUMENTATION.md).