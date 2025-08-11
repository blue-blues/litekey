#!/bin/bash

# Cloudflare Workers OpenAI Queue - Deployment Setup Script
# This script sets up the deployment environment and scripts

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

print_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Make scripts executable
setup_script_permissions() {
    print_status "Setting up script permissions..."
    
    local scripts=(
        "scripts/deploy.sh"
        "scripts/verify-deployment.sh"
        "scripts/rollback.sh"
        "scripts/setup-deployment.sh"
    )
    
    for script in "${scripts[@]}"; do
        if [[ -f "$script" ]]; then
            chmod +x "$script"
            print_status "Made $script executable"
        else
            print_warning "Script not found: $script"
        fi
    done
    
    print_success "Script permissions configured"
}

# Update package.json with deployment scripts
update_package_json() {
    print_status "Updating package.json with deployment scripts..."
    
    if [[ ! -f "package.json" ]]; then
        print_error "package.json not found"
        exit 1
    fi
    
    # Create a temporary file with the updated scripts
    local temp_file=$(mktemp)
    
    # Use jq to add deployment scripts
    jq '.scripts += {
        "deploy": "bash scripts/deploy.sh",
        "deploy:dev": "bash scripts/deploy.sh --environment development",
        "deploy:staging": "bash scripts/deploy.sh --environment staging",
        "deploy:prod": "bash scripts/deploy.sh --environment production",
        "deploy:dry-run": "bash scripts/deploy.sh --dry-run",
        "verify": "bash scripts/verify-deployment.sh",
        "verify:dev": "bash scripts/verify-deployment.sh --environment development",
        "verify:staging": "bash scripts/verify-deployment.sh --environment staging",
        "verify:prod": "bash scripts/verify-deployment.sh --environment production",
        "rollback": "bash scripts/rollback.sh",
        "rollback:dev": "bash scripts/rollback.sh --environment development",
        "rollback:staging": "bash scripts/rollback.sh --environment staging",
        "rollback:prod": "bash scripts/rollback.sh --environment production",
        "test:unit": "jest tests/unit",
        "test:integration": "jest tests/integration",
        "test:performance": "jest tests/performance",
        "test:all": "jest",
        "test:watch": "jest --watch",
        "test:coverage": "jest --coverage",
        "build": "tsc",
        "dev": "wrangler dev",
        "start": "wrangler dev"
    }' package.json > "$temp_file"
    
    if [[ $? -eq 0 ]]; then
        mv "$temp_file" package.json
        print_success "package.json updated with deployment scripts"
    else
        print_error "Failed to update package.json"
        rm -f "$temp_file"
        exit 1
    fi
}

# Create environment-specific wrangler configurations
setup_wrangler_environments() {
    print_status "Setting up wrangler environment configurations..."
    
    if [[ ! -f "wrangler.toml" ]]; then
        print_warning "wrangler.toml not found - creating basic configuration"
        create_basic_wrangler_config
    fi
    
    # Check if environments are already configured
    if grep -q "\[env.development\]" wrangler.toml; then
        print_status "Environment configurations already exist in wrangler.toml"
    else
        print_status "Adding environment configurations to wrangler.toml"
        add_environment_configs
    fi
    
    print_success "Wrangler environment configurations ready"
}

# Create basic wrangler configuration
create_basic_wrangler_config() {
    cat > wrangler.toml << 'EOF'
name = "openai-queue-api"
main = "src/index.ts"
compatibility_date = "2023-05-18"
compatibility_flags = ["nodejs_compat"]

[build]
command = "npm run build"

[[kv_namespaces]]
binding = "API_KEYS"
id = "your-api-keys-kv-id"
preview_id = "your-api-keys-preview-kv-id"

[[kv_namespaces]]
binding = "RESULTS"
id = "your-results-kv-id"
preview_id = "your-results-preview-kv-id"

[[kv_namespaces]]
binding = "RATE_LIMITS"
id = "your-rate-limits-kv-id"
preview_id = "your-rate-limits-preview-kv-id"

[[queues.producers]]
binding = "OPENAI_QUEUE"
queue = "openai-queue"

[[queues.producers]]
binding = "OPENAI_DLQ"
queue = "openai-dlq"

[durable_objects]
bindings = [
  { name = "QUEUE_COORDINATOR", class_name = "QueueCoordinator" }
]

[[migrations]]
tag = "v1"
new_classes = ["QueueCoordinator"]

[vars]
ENVIRONMENT = "development"
SAMURAI_API_URL = "https://api.samurai.in"
LOG_LEVEL = "info"
ENABLE_METRICS = "true"

EOF
}

# Add environment-specific configurations
add_environment_configs() {
    cat >> wrangler.toml << 'EOF'

# Development Environment
[env.development]
name = "openai-queue-api-dev"
vars = { ENVIRONMENT = "development", LOG_LEVEL = "debug" }

[[env.development.kv_namespaces]]
binding = "API_KEYS"
id = "your-dev-api-keys-kv-id"

[[env.development.kv_namespaces]]
binding = "RESULTS"
id = "your-dev-results-kv-id"

[[env.development.kv_namespaces]]
binding = "RATE_LIMITS"
id = "your-dev-rate-limits-kv-id"

[[env.development.queues.producers]]
binding = "OPENAI_QUEUE"
queue = "openai-queue-dev"

[[env.development.queues.producers]]
binding = "OPENAI_DLQ"
queue = "openai-dlq-dev"

# Staging Environment
[env.staging]
name = "openai-queue-api-staging"
vars = { ENVIRONMENT = "staging", LOG_LEVEL = "info" }

[[env.staging.kv_namespaces]]
binding = "API_KEYS"
id = "your-staging-api-keys-kv-id"

[[env.staging.kv_namespaces]]
binding = "RESULTS"
id = "your-staging-results-kv-id"

[[env.staging.kv_namespaces]]
binding = "RATE_LIMITS"
id = "your-staging-rate-limits-kv-id"

[[env.staging.queues.producers]]
binding = "OPENAI_QUEUE"
queue = "openai-queue-staging"

[[env.staging.queues.producers]]
binding = "OPENAI_DLQ"
queue = "openai-dlq-staging"

# Production Environment
[env.production]
name = "openai-queue-api"
vars = { ENVIRONMENT = "production", LOG_LEVEL = "warn" }

[[env.production.kv_namespaces]]
binding = "API_KEYS"
id = "your-prod-api-keys-kv-id"

[[env.production.kv_namespaces]]
binding = "RESULTS"
id = "your-prod-results-kv-id"

[[env.production.kv_namespaces]]
binding = "RATE_LIMITS"
id = "your-prod-rate-limits-kv-id"

[[env.production.queues.producers]]
binding = "OPENAI_QUEUE"
queue = "openai-queue"

[[env.production.queues.producers]]
binding = "OPENAI_DLQ"
queue = "openai-dlq"

EOF
}

# Create deployment checklist
create_deployment_checklist() {
    print_status "Creating deployment checklist..."
    
    cat > DEPLOYMENT_CHECKLIST.md << 'EOF'
# Deployment Checklist

## Pre-Deployment

### Environment Setup
- [ ] Cloudflare account configured
- [ ] Wrangler CLI installed and authenticated
- [ ] Environment variables set:
  - [ ] `CLOUDFLARE_API_TOKEN`
  - [ ] `CLOUDFLARE_ACCOUNT_ID`
  - [ ] `SAMURAI_API_KEY`
  - [ ] `JWT_SECRET`
  - [ ] `ENCRYPTION_KEY`

### Code Quality
- [ ] All tests passing (`npm run test:all`)
- [ ] Code linted and formatted
- [ ] TypeScript compilation successful (`npm run build`)
- [ ] No security vulnerabilities (`npm audit`)

### Configuration
- [ ] `wrangler.toml` configured for target environment
- [ ] KV namespace IDs updated
- [ ] Queue names configured
- [ ] Durable Object bindings set

## Deployment Process

### Development Environment
- [ ] Deploy: `npm run deploy:dev`
- [ ] Verify: `npm run verify:dev`
- [ ] Test basic functionality

### Staging Environment
- [ ] Deploy: `npm run deploy:staging`
- [ ] Verify: `npm run verify:staging`
- [ ] Run integration tests
- [ ] Performance testing
- [ ] Security testing

### Production Environment
- [ ] Final code review
- [ ] Backup current deployment info
- [ ] Deploy: `npm run deploy:prod`
- [ ] Verify: `npm run verify:prod`
- [ ] Monitor for 15 minutes
- [ ] Update documentation

## Post-Deployment

### Verification
- [ ] Health endpoint responding
- [ ] Authentication working
- [ ] Queue processing functional
- [ ] Rate limiting active
- [ ] Error handling working
- [ ] Monitoring alerts configured

### Documentation
- [ ] Update API documentation
- [ ] Update deployment notes
- [ ] Notify stakeholders
- [ ] Update changelog

## Rollback Plan

If issues are detected:
1. Immediate rollback: `npm run rollback:prod`
2. Verify rollback: `npm run verify:prod`
3. Investigate issues
4. Fix and redeploy when ready

## Emergency Contacts

- DevOps Team: [contact info]
- Platform Team: [contact info]
- On-call Engineer: [contact info]

EOF

    print_success "Deployment checklist created: DEPLOYMENT_CHECKLIST.md"
}

# Create CI/CD workflow template
create_cicd_template() {
    print_status "Creating CI/CD workflow template..."
    
    mkdir -p .github/workflows
    
    cat > .github/workflows/deploy.yml << 'EOF'
name: Deploy to Cloudflare Workers

on:
  push:
    branches:
      - main
      - develop
  pull_request:
    branches:
      - main

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'
          cache: 'npm'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Run tests
        run: npm run test:all
      
      - name: Build project
        run: npm run build

  deploy-staging:
    needs: test
    runs-on: ubuntu-latest
    if: github.ref == 'refs/heads/develop'
    environment: staging
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'
          cache: 'npm'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Deploy to staging
        run: npm run deploy:staging
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          SAMURAI_API_KEY: ${{ secrets.SAMURAI_API_KEY_STAGING }}
          JWT_SECRET: ${{ secrets.JWT_SECRET_STAGING }}
          ENCRYPTION_KEY: ${{ secrets.ENCRYPTION_KEY_STAGING }}
      
      - name: Verify deployment
        run: npm run verify:staging

  deploy-production:
    needs: test
    runs-on: ubuntu-latest
    if: github.ref == 'refs/heads/main'
    environment: production
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'
          cache: 'npm'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Deploy to production
        run: npm run deploy:prod
        env:
          CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
          SAMURAI_API_KEY: ${{ secrets.SAMURAI_API_KEY_PROD }}
          JWT_SECRET: ${{ secrets.JWT_SECRET_PROD }}
          ENCRYPTION_KEY: ${{ secrets.ENCRYPTION_KEY_PROD }}
      
      - name: Verify deployment
        run: npm run verify:prod

EOF

    print_success "CI/CD workflow template created: .github/workflows/deploy.yml"
}

# Main setup function
main() {
    print_status "Setting up deployment environment..."
    
    # Check if we're in the right directory
    if [[ ! -f "package.json" ]]; then
        print_error "package.json not found. Please run this script from the project root."
        exit 1
    fi
    
    # Check dependencies
    if ! command -v jq &> /dev/null; then
        print_error "jq is required but not installed. Please install jq and try again."
        exit 1
    fi
    
    # Run setup tasks
    setup_script_permissions
    update_package_json
    setup_wrangler_environments
    create_deployment_checklist
    create_cicd_template
    
    print_success "Deployment environment setup completed!"
    
    echo
    print_status "Next steps:"
    echo "1. Update wrangler.toml with your actual KV namespace IDs"
    echo "2. Set up your environment variables"
    echo "3. Test deployment with: npm run deploy:dev"
    echo "4. Review DEPLOYMENT_CHECKLIST.md before production deployment"
    echo
    print_status "Available commands:"
    echo "  npm run deploy:dev      - Deploy to development"
    echo "  npm run deploy:staging  - Deploy to staging"
    echo "  npm run deploy:prod     - Deploy to production"
    echo "  npm run verify:staging  - Verify staging deployment"
    echo "  npm run rollback:prod   - Rollback production"
    echo
}

# Run main function
main "$@"