# Deployment and Configuration Requirements

## Prerequisites and Setup

### 1. Cloudflare Account Requirements

**Account Type**: Cloudflare Workers Paid Plan (minimum)
- **Workers**: Unlimited requests, 50ms CPU time
- **KV Storage**: 10GB storage, unlimited reads
- **Queues**: 1M messages/month included
- **Durable Objects**: 1M requests/month included

**Required Services**:
- Cloudflare Workers
- Cloudflare KV
- Cloudflare Queues
- Cloudflare Durable Objects
- Cloudflare Analytics (optional)

### 2. Development Environment Setup

```bash
# Install Node.js (v18 or later)
curl -fsSL https://deb.nodesource.com/setup_18.x | sudo -E bash -
sudo apt-get install -y nodejs

# Install Wrangler CLI
npm install -g wrangler

# Authenticate with Cloudflare
wrangler login

# Clone and setup project
git clone <repository-url>
cd cloudflare-openai-queue
npm install
```

### 3. Required Tools and Dependencies

```json
{
  "engines": {
    "node": ">=18.0.0",
    "npm": ">=8.0.0"
  },
  "devDependencies": {
    "wrangler": "^3.0.0",
    "typescript": "^5.0.0",
    "@cloudflare/workers-types": "^4.0.0"
  }
}
```

## Cloudflare Service Configuration

### 1. KV Namespace Setup

```bash
# Create KV namespaces for each environment
wrangler kv:namespace create "API_KEYS" --env development
wrangler kv:namespace create "API_KEYS" --env staging  
wrangler kv:namespace create "API_KEYS" --env production

wrangler kv:namespace create "RESULTS" --env development
wrangler kv:namespace create "RESULTS" --env staging
wrangler kv:namespace create "RESULTS" --env production

wrangler kv:namespace create "RATE_LIMITS" --env development
wrangler kv:namespace create "RATE_LIMITS" --env staging
wrangler kv:namespace create "RATE_LIMITS" --env production
```

**KV Namespace Configuration**:
```toml
# wrangler.toml
[env.development]
kv_namespaces = [
  { binding = "API_KEYS", id = "dev_api_keys_namespace_id" },
  { binding = "RESULTS", id = "dev_results_namespace_id" },
  { binding = "RATE_LIMITS", id = "dev_rate_limits_namespace_id" }
]

[env.production]
kv_namespaces = [
  { binding = "API_KEYS", id = "prod_api_keys_namespace_id" },
  { binding = "RESULTS", id = "prod_results_namespace_id" },
  { binding = "RATE_LIMITS", id = "prod_rate_limits_namespace_id" }
]
```

### 2. Queue Configuration

```bash
# Create queues for each environment
wrangler queues create dev-openai-queue --env development
wrangler queues create staging-openai-queue --env staging
wrangler queues create prod-openai-queue --env production

# Create dead letter queues
wrangler queues create dev-openai-dlq --env development
wrangler queues create staging-openai-dlq --env staging
wrangler queues create prod-openai-dlq --env production
```

**Queue Configuration**:
```toml
# wrangler.toml
[env.development]
queues = [
  { binding = "OPENAI_QUEUE", queue_name = "dev-openai-queue" },
  { binding = "OPENAI_DLQ", queue_name = "dev-openai-dlq" }
]

[env.production]
queues = [
  { binding = "OPENAI_QUEUE", queue_name = "prod-openai-queue" },
  { binding = "OPENAI_DLQ", queue_name = "prod-openai-dlq" }
]

# Queue settings
[[queues.producers]]
queue = "dev-openai-queue"
max_batch_size = 1
max_batch_timeout = 1
max_retries = 3
dead_letter_queue = "dev-openai-dlq"
```

### 3. Durable Objects Setup

```toml
# wrangler.toml
[durable_objects]
bindings = [
  { name = "QUEUE_COORDINATOR", class_name = "QueueCoordinator" }
]

[[migrations]]
tag = "v1"
new_classes = ["QueueCoordinator"]
```

## Environment Configuration

### 1. Environment Variables

**Development Environment**:
```bash
# .env.development
ENVIRONMENT=development
SAMURAI_API_URL=https://api.samurai.in
LOG_LEVEL=debug
ENABLE_METRICS=true
ENABLE_TRACING=true
```

**Production Environment**:
```bash
# .env.production
ENVIRONMENT=production
SAMURAI_API_URL=https://api.samurai.in
LOG_LEVEL=info
ENABLE_METRICS=true
ENABLE_TRACING=false
```

### 2. Secrets Management

```bash
# Set secrets for each environment
wrangler secret put SAMURAI_API_KEY --env development
wrangler secret put SAMURAI_API_KEY --env staging
wrangler secret put SAMURAI_API_KEY --env production

wrangler secret put JWT_SECRET --env development
wrangler secret put JWT_SECRET --env staging
wrangler secret put JWT_SECRET --env production

wrangler secret put ENCRYPTION_KEY --env development
wrangler secret put ENCRYPTION_KEY --env staging
wrangler secret put ENCRYPTION_KEY --env production
```

### 3. Complete Wrangler Configuration

```toml
# wrangler.toml
name = "openai-queue-api"
compatibility_date = "2024-01-15"
compatibility_flags = ["nodejs_compat"]

# Main API Gateway Worker
main = "src/workers/api-gateway/index.ts"

[build]
command = "npm run build"

# Development Environment
[env.development]
name = "openai-queue-api-dev"
vars = { 
  ENVIRONMENT = "development",
  LOG_LEVEL = "debug",
  ENABLE_METRICS = "true"
}

kv_namespaces = [
  { binding = "API_KEYS", id = "dev_api_keys_id" },
  { binding = "RESULTS", id = "dev_results_id" },
  { binding = "RATE_LIMITS", id = "dev_rate_limits_id" }
]

queues = [
  { binding = "OPENAI_QUEUE", queue_name = "dev-openai-queue" },
  { binding = "OPENAI_DLQ", queue_name = "dev-openai-dlq" }
]

durable_objects.bindings = [
  { name = "QUEUE_COORDINATOR", class_name = "QueueCoordinator" }
]

# Production Environment
[env.production]
name = "openai-queue-api-prod"
vars = { 
  ENVIRONMENT = "production",
  LOG_LEVEL = "info",
  ENABLE_METRICS = "true"
}

kv_namespaces = [
  { binding = "API_KEYS", id = "prod_api_keys_id" },
  { binding = "RESULTS", id = "prod_results_id" },
  { binding = "RATE_LIMITS", id = "prod_rate_limits_id" }
]

queues = [
  { binding = "OPENAI_QUEUE", queue_name = "prod-openai-queue" },
  { binding = "OPENAI_DLQ", queue_name = "prod-openai-dlq" }
]

durable_objects.bindings = [
  { name = "QUEUE_COORDINATOR", class_name = "QueueCoordinator" }
]

# Processor Worker Configuration
[[workers]]
name = "openai-queue-processor"
main = "src/workers/processor/index.ts"
compatibility_date = "2024-01-15"

[workers.env.development]
name = "openai-queue-processor-dev"
vars = { ENVIRONMENT = "development" }

[workers.env.production]
name = "openai-queue-processor-prod"
vars = { ENVIRONMENT = "production" }

# Scheduled Workers
[[workers]]
name = "openai-queue-cleanup"
main = "src/workers/scheduled/cleanup.ts"
compatibility_date = "2024-01-15"

[workers.triggers]
crons = ["0 2 * * *"] # Daily at 2 AM UTC

# Durable Objects
[durable_objects]
bindings = [
  { name = "QUEUE_COORDINATOR", class_name = "QueueCoordinator" }
]

[[migrations]]
tag = "v1"
new_classes = ["QueueCoordinator"]
```

## Deployment Process

### 1. Pre-deployment Checklist

```bash
#!/bin/bash
# scripts/pre-deploy-check.sh

echo "🔍 Running pre-deployment checks..."

# Check Node.js version
node_version=$(node --version)
echo "Node.js version: $node_version"

# Check Wrangler authentication
if ! wrangler whoami > /dev/null 2>&1; then
    echo "❌ Wrangler not authenticated. Run 'wrangler login'"
    exit 1
fi

# Run tests
echo "🧪 Running tests..."
npm test

# Type checking
echo "🔍 Type checking..."
npm run type-check

# Linting
echo "🔍 Linting..."
npm run lint

# Build check
echo "🏗️ Building..."
npm run build

echo "✅ Pre-deployment checks passed!"
```

### 2. Deployment Scripts

**Development Deployment**:
```bash
#!/bin/bash
# scripts/deploy-dev.sh

echo "🚀 Deploying to development environment..."

# Deploy main API gateway
wrangler deploy --env development

# Deploy processor worker
wrangler deploy --env development src/workers/processor/index.ts

# Deploy scheduled workers
wrangler deploy --env development src/workers/scheduled/cleanup.ts

# Verify deployment
echo "🔍 Verifying deployment..."
curl -f https://openai-queue-api-dev.your-subdomain.workers.dev/health || exit 1

echo "✅ Development deployment completed!"
```

**Production Deployment**:
```bash
#!/bin/bash
# scripts/deploy-prod.sh

echo "🚀 Deploying to production environment..."

# Confirm production deployment
read -p "Are you sure you want to deploy to production? (y/N) " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "Deployment cancelled"
    exit 1
fi

# Run full test suite
npm run test:full

# Deploy with zero-downtime strategy
wrangler deploy --env production --compatibility-date 2024-01-15

# Deploy processor worker
wrangler deploy --env production src/workers/processor/index.ts

# Deploy scheduled workers
wrangler deploy --env production src/workers/scheduled/cleanup.ts

# Health check
echo "🔍 Running health checks..."
curl -f https://openai-queue-api-prod.your-domain.com/health || exit 1

# Smoke tests
npm run test:smoke:production

echo "✅ Production deployment completed!"
```

### 3. Rollback Strategy

```bash
#!/bin/bash
# scripts/rollback.sh

ENVIRONMENT=${1:-production}
VERSION=${2:-previous}

echo "🔄 Rolling back $ENVIRONMENT to $VERSION..."

# Get previous deployment
PREVIOUS_DEPLOYMENT=$(wrangler deployments list --env $ENVIRONMENT --format json | jq -r '.[1].id')

# Rollback to previous version
wrangler rollback $PREVIOUS_DEPLOYMENT --env $ENVIRONMENT

# Verify rollback
curl -f https://openai-queue-api-$ENVIRONMENT.your-domain.com/health

echo "✅ Rollback completed!"
```

## Initial Data Setup

### 1. API Key Generation

```typescript
// scripts/generate-api-keys.ts
import { generateAPIKey, storeAPIKey } from '../src/lib/auth/api-key-generator';

async function setupInitialAPIKeys() {
  const clients = [
    {
      name: 'Development Client',
      environment: 'development',
      rateLimit: { requestsPerMinute: 10, requestsPerDay: 1000 }
    },
    {
      name: 'Production Client',
      environment: 'production', 
      rateLimit: { requestsPerMinute: 50, requestsPerDay: 5000 }
    }
  ];

  for (const client of clients) {
    const apiKey = generateAPIKey(client);
    await storeAPIKey(apiKey);
    console.log(`Generated API key for ${client.name}: ${apiKey.key}`);
  }
}

setupInitialAPIKeys();
```

### 2. Configuration Data

```bash
# scripts/setup-initial-data.sh

echo "📝 Setting up initial configuration data..."

# Upload default configuration
wrangler kv:key put "config:default" --path config/default.json --env production

# Upload rate limiting rules
wrangler kv:key put "config:rate_limits" --path config/rate-limits.json --env production

# Upload API key templates
wrangler kv:key put "config:api_key_template" --path config/api-key-template.json --env production

echo "✅ Initial data setup completed!"
```

## Monitoring and Observability Setup

### 1. Cloudflare Analytics Configuration

```bash
# Enable analytics for all workers
wrangler analytics enable --env production

# Configure custom metrics
wrangler analytics configure --env production \
  --metrics request_count,error_rate,response_time,queue_depth
```

### 2. External Monitoring Integration

```yaml
# monitoring/grafana-config.yaml
apiVersion: 1
datasources:
  - name: Cloudflare Analytics
    type: cloudflare
    url: https://api.cloudflare.com/client/v4
    access: proxy
    jsonData:
      accountId: your-account-id
      zoneId: your-zone-id
    secureJsonData:
      apiToken: your-api-token

dashboards:
  - name: OpenAI Queue System
    path: dashboards/openai-queue-dashboard.json
```

### 3. Alerting Configuration

```yaml
# monitoring/alerts.yaml
alerts:
  - name: High Error Rate
    condition: error_rate > 0.05
    duration: 5m
    severity: critical
    
  - name: Queue Depth Alert
    condition: queue_depth > 100
    duration: 2m
    severity: warning
    
  - name: Response Time Alert
    condition: avg_response_time > 5000
    duration: 3m
    severity: warning
```

## Security Configuration

### 1. Domain and SSL Setup

```bash
# Configure custom domain (optional)
wrangler custom-domains add openai-queue.your-domain.com --env production

# Configure SSL settings
wrangler ssl configure --env production \
  --min-tls-version 1.2 \
  --ssl-mode strict
```

### 2. Security Headers Configuration

```typescript
// src/config/security.ts
export const securityHeaders = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'"
};
```

## Backup and Recovery

### 1. Data Backup Strategy

```bash
#!/bin/bash
# scripts/backup-data.sh

ENVIRONMENT=${1:-production}
BACKUP_DATE=$(date +%Y%m%d_%H%M%S)

echo "💾 Creating backup for $ENVIRONMENT environment..."

# Backup KV data
mkdir -p backups/$BACKUP_DATE
wrangler kv:key list --env $ENVIRONMENT --binding API_KEYS > backups/$BACKUP_DATE/api_keys.json
wrangler kv:key list --env $ENVIRONMENT --binding RESULTS > backups/$BACKUP_DATE/results.json

# Backup configuration
cp wrangler.toml backups/$BACKUP_DATE/
cp -r config/ backups/$BACKUP_DATE/

echo "✅ Backup completed: backups/$BACKUP_DATE/"
```

### 2. Disaster Recovery Plan

```markdown
## Disaster Recovery Procedures

### Service Outage Response
1. Check Cloudflare status page
2. Verify worker deployment status
3. Check queue health and depth
4. Review error logs and metrics

### Data Recovery
1. Restore from latest backup
2. Verify data integrity
3. Test API functionality
4. Gradually restore traffic

### Communication Plan
1. Update status page
2. Notify stakeholders
3. Provide regular updates
4. Post-incident review
```

## Performance Optimization

### 1. Caching Configuration

```typescript
// src/config/cache.ts
export const cacheConfig = {
  apiResponses: {
    ttl: 300, // 5 minutes
    maxSize: 1000
  },
  authTokens: {
    ttl: 3600, // 1 hour
    maxSize: 10000
  },
  rateLimits: {
    ttl: 60, // 1 minute
    maxSize: 5000
  }
};
```

### 2. Resource Limits

```toml
# wrangler.toml resource limits
[limits]
cpu_ms = 50
memory_mb = 128
```

This comprehensive deployment and configuration guide provides everything needed to successfully deploy and operate the Cloudflare Workers-based OpenAI queue system in production.