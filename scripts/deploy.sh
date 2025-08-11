#!/bin/bash

# Cloudflare Workers OpenAI Queue - Deployment Script
# This script deploys the application to Cloudflare Workers

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Default values
ENVIRONMENT="staging"
DRY_RUN=false
VERBOSE=false
SKIP_TESTS=false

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

# Function to show usage
show_usage() {
    cat << EOF
Usage: $0 [OPTIONS]

Deploy Cloudflare Workers OpenAI Queue to specified environment

OPTIONS:
    -e, --environment ENV    Target environment (development|staging|production) [default: staging]
    -d, --dry-run           Show what would be deployed without actually deploying
    -v, --verbose           Enable verbose output
    -s, --skip-tests        Skip running tests before deployment
    -h, --help              Show this help message

EXAMPLES:
    $0                                    # Deploy to staging
    $0 -e production                      # Deploy to production
    $0 -e staging --dry-run              # Dry run for staging
    $0 -e production --skip-tests        # Deploy to production without tests

ENVIRONMENT VARIABLES:
    CLOUDFLARE_API_TOKEN    Required: Cloudflare API token
    CLOUDFLARE_ACCOUNT_ID   Required: Cloudflare account ID
    SAMURAI_API_KEY         Required: SamuraiAPI key for the target environment
    JWT_SECRET              Required: JWT secret for authentication
    ENCRYPTION_KEY          Required: Encryption key for sensitive data

EOF
}

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -e|--environment)
            ENVIRONMENT="$2"
            shift 2
            ;;
        -d|--dry-run)
            DRY_RUN=true
            shift
            ;;
        -v|--verbose)
            VERBOSE=true
            shift
            ;;
        -s|--skip-tests)
            SKIP_TESTS=true
            shift
            ;;
        -h|--help)
            show_usage
            exit 0
            ;;
        *)
            print_error "Unknown option: $1"
            show_usage
            exit 1
            ;;
    esac
done

# Validate environment
if [[ ! "$ENVIRONMENT" =~ ^(development|staging|production)$ ]]; then
    print_error "Invalid environment: $ENVIRONMENT"
    print_error "Must be one of: development, staging, production"
    exit 1
fi

# Check required environment variables
check_env_vars() {
    local missing_vars=()
    
    if [[ -z "$CLOUDFLARE_API_TOKEN" ]]; then
        missing_vars+=("CLOUDFLARE_API_TOKEN")
    fi
    
    if [[ -z "$CLOUDFLARE_ACCOUNT_ID" ]]; then
        missing_vars+=("CLOUDFLARE_ACCOUNT_ID")
    fi
    
    if [[ -z "$SAMURAI_API_KEY" ]]; then
        missing_vars+=("SAMURAI_API_KEY")
    fi
    
    if [[ -z "$JWT_SECRET" ]]; then
        missing_vars+=("JWT_SECRET")
    fi
    
    if [[ -z "$ENCRYPTION_KEY" ]]; then
        missing_vars+=("ENCRYPTION_KEY")
    fi
    
    if [[ ${#missing_vars[@]} -gt 0 ]]; then
        print_error "Missing required environment variables:"
        for var in "${missing_vars[@]}"; do
            print_error "  - $var"
        done
        exit 1
    fi
}

# Check if required tools are installed
check_dependencies() {
    print_status "Checking dependencies..."
    
    local missing_tools=()
    
    if ! command -v wrangler &> /dev/null; then
        missing_tools+=("wrangler")
    fi
    
    if ! command -v npm &> /dev/null; then
        missing_tools+=("npm")
    fi
    
    if ! command -v jq &> /dev/null; then
        missing_tools+=("jq")
    fi
    
    if [[ ${#missing_tools[@]} -gt 0 ]]; then
        print_error "Missing required tools:"
        for tool in "${missing_tools[@]}"; do
            print_error "  - $tool"
        done
        print_error "Please install missing tools and try again"
        exit 1
    fi
    
    print_success "All dependencies are available"
}

# Install npm dependencies
install_dependencies() {
    print_status "Installing dependencies..."
    
    if [[ "$VERBOSE" == "true" ]]; then
        npm ci
    else
        npm ci --silent
    fi
    
    print_success "Dependencies installed"
}

# Run tests
run_tests() {
    if [[ "$SKIP_TESTS" == "true" ]]; then
        print_warning "Skipping tests as requested"
        return 0
    fi
    
    print_status "Running tests..."
    
    # Run unit tests
    print_status "Running unit tests..."
    if [[ "$VERBOSE" == "true" ]]; then
        npm run test:unit
    else
        npm run test:unit --silent
    fi
    
    # Run integration tests
    print_status "Running integration tests..."
    if [[ "$VERBOSE" == "true" ]]; then
        npm run test:integration
    else
        npm run test:integration --silent
    fi
    
    print_success "All tests passed"
}

# Build the project
build_project() {
    print_status "Building project..."
    
    if [[ "$VERBOSE" == "true" ]]; then
        npm run build
    else
        npm run build --silent
    fi
    
    print_success "Project built successfully"
}

# Deploy to Cloudflare Workers
deploy_workers() {
    print_status "Deploying to Cloudflare Workers ($ENVIRONMENT)..."
    
    # Set environment-specific configuration
    local wrangler_env=""
    case $ENVIRONMENT in
        development)
            wrangler_env="--env development"
            ;;
        staging)
            wrangler_env="--env staging"
            ;;
        production)
            wrangler_env="--env production"
            ;;
    esac
    
    if [[ "$DRY_RUN" == "true" ]]; then
        print_status "DRY RUN: Would deploy with command:"
        echo "wrangler deploy $wrangler_env"
        return 0
    fi
    
    # Deploy the worker
    if [[ "$VERBOSE" == "true" ]]; then
        wrangler deploy $wrangler_env
    else
        wrangler deploy $wrangler_env --quiet
    fi
    
    print_success "Worker deployed successfully"
}

# Set up KV namespaces
setup_kv_namespaces() {
    print_status "Setting up KV namespaces..."
    
    local namespaces=("API_KEYS" "RESULTS" "RATE_LIMITS")
    
    for namespace in "${namespaces[@]}"; do
        local kv_name="${namespace}_${ENVIRONMENT^^}"
        
        if [[ "$DRY_RUN" == "true" ]]; then
            print_status "DRY RUN: Would create KV namespace: $kv_name"
            continue
        fi
        
        # Check if namespace exists
        if wrangler kv:namespace list | grep -q "$kv_name"; then
            print_status "KV namespace $kv_name already exists"
        else
            print_status "Creating KV namespace: $kv_name"
            wrangler kv:namespace create "$kv_name"
        fi
    done
    
    print_success "KV namespaces configured"
}

# Set up Queues
setup_queues() {
    print_status "Setting up Cloudflare Queues..."
    
    local queues=("OPENAI_QUEUE" "OPENAI_DLQ")
    
    for queue in "${queues[@]}"; do
        local queue_name="${queue}_${ENVIRONMENT}"
        
        if [[ "$DRY_RUN" == "true" ]]; then
            print_status "DRY RUN: Would create queue: $queue_name"
            continue
        fi
        
        # Check if queue exists
        if wrangler queues list | grep -q "$queue_name"; then
            print_status "Queue $queue_name already exists"
        else
            print_status "Creating queue: $queue_name"
            wrangler queues create "$queue_name"
        fi
    done
    
    print_success "Queues configured"
}

# Set up Durable Objects
setup_durable_objects() {
    print_status "Setting up Durable Objects..."
    
    if [[ "$DRY_RUN" == "true" ]]; then
        print_status "DRY RUN: Durable Objects would be configured via wrangler.toml"
        return 0
    fi
    
    # Durable Objects are configured in wrangler.toml and deployed with the worker
    print_success "Durable Objects configured"
}

# Set secrets
set_secrets() {
    print_status "Setting secrets..."
    
    local secrets=(
        "SAMURAI_API_KEY:$SAMURAI_API_KEY"
        "JWT_SECRET:$JWT_SECRET"
        "ENCRYPTION_KEY:$ENCRYPTION_KEY"
    )
    
    for secret in "${secrets[@]}"; do
        local key="${secret%%:*}"
        local value="${secret#*:}"
        
        if [[ "$DRY_RUN" == "true" ]]; then
            print_status "DRY RUN: Would set secret: $key"
            continue
        fi
        
        print_status "Setting secret: $key"
        echo "$value" | wrangler secret put "$key" --env "$ENVIRONMENT"
    done
    
    print_success "Secrets configured"
}

# Verify deployment
verify_deployment() {
    print_status "Verifying deployment..."
    
    if [[ "$DRY_RUN" == "true" ]]; then
        print_status "DRY RUN: Would run deployment verification"
        return 0
    fi
    
    # Run deployment verification script
    if [[ -f "scripts/verify-deployment.sh" ]]; then
        bash scripts/verify-deployment.sh --environment "$ENVIRONMENT"
    else
        print_warning "Deployment verification script not found"
    fi
    
    print_success "Deployment verification completed"
}

# Main deployment function
main() {
    print_status "Starting deployment to $ENVIRONMENT environment"
    
    if [[ "$DRY_RUN" == "true" ]]; then
        print_warning "DRY RUN MODE - No actual changes will be made"
    fi
    
    # Check prerequisites
    check_env_vars
    check_dependencies
    
    # Build and test
    install_dependencies
    run_tests
    build_project
    
    # Deploy infrastructure
    setup_kv_namespaces
    setup_queues
    setup_durable_objects
    
    # Deploy application
    deploy_workers
    set_secrets
    
    # Verify deployment
    verify_deployment
    
    print_success "Deployment to $ENVIRONMENT completed successfully!"
    
    if [[ "$ENVIRONMENT" == "production" ]]; then
        print_warning "Production deployment completed. Please monitor the application closely."
    fi
}

# Run main function
main "$@"