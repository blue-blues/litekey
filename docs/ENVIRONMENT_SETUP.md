# Environment Setup Guide

This guide provides comprehensive instructions for setting up the Cloudflare Workers OpenAI Queue system across different environments.

## Table of Contents

- [Prerequisites](#prerequisites)
- [Development Environment](#development-environment)
- [Staging Environment](#staging-environment)
- [Production Environment](#production-environment)
- [Environment Variables](#environment-variables)
- [Cloudflare Resources](#cloudflare-resources)
- [Testing Setup](#testing-setup)
- [Troubleshooting](#troubleshooting)

## Prerequisites

### Required Tools

1. **Node.js** (v18 or later)
   ```bash
   # Check version
   node --version
   npm --version
   ```

2. **Wrangler CLI** (Cloudflare Workers CLI)
   ```bash
   # Install globally
   npm install -g wrangler
   
   # Verify installation
   wrangler --version
   ```

3. **Git**
   ```bash
   # Check version
   git --version
   ```

4. **jq** (JSON processor)
   ```bash
   # macOS
   brew install jq
   
   # Ubuntu/Debian
   sudo apt-get install jq
   
   # Windows (using Chocolatey)
   choco install jq
   ```

### Cloudflare Account Setup

1. **Create Cloudflare Account**
   - Sign up at [cloudflare.com](https://cloudflare.com)
   - Verify your email address

2. **Get Account ID**
   - Go to Cloudflare Dashboard
   - Copy your Account ID from the right sidebar

3. **Create API Token**
   - Go to "My Profile" → "API Tokens"
   - Click "Create Token"
   - Use "Custom token" template with these permissions:
     - Account: Cloudflare Workers:Edit
     - Zone: Zone Settings:Read, Zone:Read
     - Account: Account Settings:Read
   - Add Account Resources: Include your account
   - Create token and save it securely

4. **Authenticate Wrangler**
   ```bash
   wrangler auth login
   # Or use API token
   wrangler auth api-token
   ```

### SamuraiAPI Setup

1. **Get SamuraiAPI Key**
   - Sign up at [samurai.in](https://samurai.in)
   - Generate API key for your environment
   - Keep separate keys for development, staging, and production

## Development Environment

### 1. Clone and Setup Project

```bash
# Clone repository
git clone <repository-url>
cd litekey

# Install dependencies
npm install

# Run setup script
chmod +x scripts/setup-deployment.sh
./scripts/setup-deployment.sh
```

### 2. Configure Environment Variables

Create a `.env.development` file:

```bash
# Cloudflare Configuration
CLOUDFLARE_API_TOKEN=your_api_token_here
CLOUDFLARE_ACCOUNT_ID=your_account_id_here

# SamuraiAPI Configuration
SAMURAI_API_KEY=your_development_samurai_api_key
SAMURAI_API_URL=https://api.samurai.in

# Security Keys (generate new ones for each environment)
JWT_SECRET=your_jwt_secret_here_min_32_chars
ENCRYPTION_KEY=your_encryption_key_here_min_32_chars

# Environment Settings
ENVIRONMENT=development
LOG_LEVEL=debug
ENABLE_METRICS=true
```

### 3. Create Cloudflare Resources

```bash
# Create KV namespaces
wrangler kv:namespace create "API_KEYS_DEV"
wrangler kv:namespace create "RESULTS_DEV"
wrangler kv:namespace create "RATE_LIMITS_DEV"

# Create Queues
wrangler queues create openai-queue-dev
wrangler queues create openai-dlq-dev
```

### 4. Update wrangler.toml

Update the development environment section with your actual resource IDs:

```toml
[env.development]
name = "openai-queue-api-dev"
vars = { ENVIRONMENT = "development", LOG_LEVEL = "debug" }

[[env.development.kv_namespaces]]
binding = "API_KEYS"
id = "your_actual_api_keys_kv_id"

[[env.development.kv_namespaces]]
binding = "RESULTS"
id = "your_actual_results_kv_id"

[[env.development.kv_namespaces]]
binding = "RATE_LIMITS"
id = "your_actual_rate_limits_kv_id"

[[env.development.queues.producers]]
binding = "OPENAI_QUEUE"
queue = "openai-queue-dev"

[[env.development.queues.producers]]
binding = "OPENAI_DLQ"
queue = "openai-dlq-dev"
```

### 5. Deploy and Test

```bash
# Build project
npm run build

# Deploy to development
npm run deploy:dev

# Verify deployment
npm run verify:dev

# Start local development
npm run dev
```

## Staging Environment

### 1. Environment Variables

Create a `.env.staging` file:

```bash
# Cloudflare Configuration
CLOUDFLARE_API_TOKEN=your_api_token_here
CLOUDFLARE_ACCOUNT_ID=your_account_id_here

# SamuraiAPI Configuration
SAMURAI_API_KEY=your_staging_samurai_api_key
SAMURAI_API_URL=https://api.samurai.in

# Security Keys (different from development)
JWT_SECRET=your_staging_jwt_secret_here_min_32_chars
ENCRYPTION_KEY=your_staging_encryption_key_here_min_32_chars

# Environment Settings
ENVIRONMENT=staging
LOG_LEVEL=info
ENABLE_METRICS=true
```

### 2. Create Staging Resources

```bash
# Create KV namespaces
wrangler kv:namespace create "API_KEYS_STAGING"
wrangler kv:namespace create "RESULTS_STAGING"
wrangler kv:namespace create "RATE_LIMITS_STAGING"

# Create Queues
wrangler queues create openai-queue-staging
wrangler queues create openai-dlq-staging
```

### 3. Update wrangler.toml

```toml
[env.staging]
name = "openai-queue-api-staging"
vars = { ENVIRONMENT = "staging", LOG_LEVEL = "info" }

[[env.staging.kv_namespaces]]
binding = "API_KEYS"
id = "your_staging_api_keys_kv_id"

[[env.staging.kv_namespaces]]
binding = "RESULTS"
id = "your_staging_results_kv_id"

[[env.staging.kv_namespaces]]
binding = "RATE_LIMITS"
id = "your_staging_rate_limits_kv_id"

[[env.staging.queues.producers]]
binding = "OPENAI_QUEUE"
queue = "openai-queue-staging"

[[env.staging.queues.producers]]
binding = "OPENAI_DLQ"
queue = "openai-dlq-staging"
```

### 4. Deploy and Test

```bash
# Run all tests first
npm run test:all

# Deploy to staging
npm run deploy:staging

# Verify deployment
npm run verify:staging

# Run integration tests against staging
npm run test:integration
```

## Production Environment

### 1. Environment Variables

Create a `.env.production` file:

```bash
# Cloudflare Configuration
CLOUDFLARE_API_TOKEN=your_api_token_here
CLOUDFLARE_ACCOUNT_ID=your_account_id_here

# SamuraiAPI Configuration
SAMURAI_API_KEY=your_production_samurai_api_key
SAMURAI_API_URL=https://api.samurai.in

# Security Keys (unique for production)
JWT_SECRET=your_production_jwt_secret_here_min_32_chars
ENCRYPTION_KEY=your_production_encryption_key_here_min_32_chars

# Environment Settings
ENVIRONMENT=production
LOG_LEVEL=warn
ENABLE_METRICS=true
```

### 2. Create Production Resources

```bash
# Create KV namespaces
wrangler kv:namespace create "API_KEYS"
wrangler kv:namespace create "RESULTS"
wrangler kv:namespace create "RATE_LIMITS"

# Create Queues
wrangler queues create openai-queue
wrangler queues create openai-dlq
```

### 3. Update wrangler.toml

```toml
[env.production]
name = "openai-queue-api"
vars = { ENVIRONMENT = "production", LOG_LEVEL = "warn" }

[[env.production.kv_namespaces]]
binding = "API_KEYS"
id = "your_production_api_keys_kv_id"

[[env.production.kv_namespaces]]
binding = "RESULTS"
id = "your_production_results_kv_id"

[[env.production.kv_namespaces]]
binding = "RATE_LIMITS"
id = "your_production_rate_limits_kv_id"

[[env.production.queues.producers]]
binding = "OPENAI_QUEUE"
queue = "openai-queue"

[[env.production.queues.producers]]
binding = "OPENAI_DLQ"
queue = "openai-dlq"
```

### 4. Production Deployment Checklist

Before deploying to production:

- [ ] All tests pass in staging
- [ ] Performance tests completed
- [ ] Security review completed
- [ ] Monitoring configured
- [ ] Backup plan ready
- [ ] Rollback plan tested

```bash
# Final verification
npm run test:all
npm run test:performance

# Deploy to production
npm run deploy:prod

# Verify deployment
npm run verify:prod

# Monitor for issues
# Check logs, metrics, and alerts
```

## Environment Variables

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token | `abc123...` |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID | `def456...` |
| `SAMURAI_API_KEY` | SamuraiAPI key | `sk-...` |
| `JWT_SECRET` | JWT signing secret | `your-secret-key` |
| `ENCRYPTION_KEY` | Data encryption key | `your-encryption-key` |

### Optional Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `SAMURAI_API_URL` | SamuraiAPI base URL | `https://api.samurai.in` |
| `LOG_LEVEL` | Logging level | `info` |
| `ENABLE_METRICS` | Enable metrics collection | `true` |

### Generating Secure Keys

```bash
# Generate JWT secret (32+ characters)
openssl rand -base64 32

# Generate encryption key (32+ characters)
openssl rand -base64 32

# Alternative using Node.js
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Cloudflare Resources

### KV Namespaces

Each environment needs three KV namespaces:

1. **API_KEYS** - Stores API key data
2. **RESULTS** - Stores request results
3. **RATE_LIMITS** - Stores rate limiting data

### Queues

Each environment needs two queues:

1. **OPENAI_QUEUE** - Main processing queue
2. **OPENAI_DLQ** - Dead letter queue for failed requests

### Durable Objects

The system uses one Durable Object class:

1. **QueueCoordinator** - Manages queue state and coordination

## Testing Setup

### Unit Tests

```bash
# Run unit tests
npm run test:unit

# Run with coverage
npm run test:coverage

# Watch mode for development
npm run test:watch
```

### Integration Tests

```bash
# Run integration tests
npm run test:integration

# Test against specific environment
API_BASE_URL=https://your-staging-url.workers.dev npm run test:integration
```

### Performance Tests

```bash
# Run performance tests
npm run test:performance

# Run with specific parameters
PERFORMANCE_REQUESTS=1000 npm run test:performance
```

## Troubleshooting

### Common Issues

#### 1. Authentication Errors

```bash
# Re-authenticate with Cloudflare
wrangler auth login

# Check account access
wrangler whoami
```

#### 2. KV Namespace Issues

```bash
# List KV namespaces
wrangler kv:namespace list

# Check KV namespace contents
wrangler kv:key list --binding API_KEYS --env development
```

#### 3. Queue Issues

```bash
# List queues
wrangler queues list

# Check queue status
wrangler queues consumer list openai-queue-dev
```

#### 4. Deployment Failures

```bash
# Check deployment logs
wrangler tail --env development

# Verify configuration
wrangler deploy --dry-run --env development
```

### Debug Commands

```bash
# Check worker logs
wrangler tail --env development --format pretty

# Test specific endpoints
curl -X GET https://your-worker.workers.dev/health

# Check KV data
wrangler kv:key get "key_name" --binding API_KEYS --env development
```

### Performance Issues

1. **High Response Times**
   - Check Cloudflare Analytics
   - Review worker CPU usage
   - Optimize database queries

2. **Rate Limiting Issues**
   - Check rate limit configuration
   - Monitor KV operations
   - Adjust limits if needed

3. **Queue Backlog**
   - Monitor queue depth
   - Check processing times
   - Scale if necessary

### Security Considerations

1. **API Keys**
   - Rotate keys regularly
   - Use different keys per environment
   - Monitor for unauthorized usage

2. **Secrets Management**
   - Never commit secrets to version control
   - Use Cloudflare Workers secrets
   - Rotate secrets periodically

3. **Access Control**
   - Limit API token permissions
   - Use IP restrictions where possible
   - Monitor access logs

## Support

For additional help:

1. Check the [Cloudflare Workers documentation](https://developers.cloudflare.com/workers/)
2. Review the [SamuraiAPI documentation](https://docs.samurai.in/)
3. Check project issues on GitHub
4. Contact the development team

## Next Steps

After completing environment setup:

1. Review the [API Documentation](API_DOCUMENTATION.md)
2. Set up monitoring and alerts
3. Configure CI/CD pipelines
4. Plan for scaling and optimization