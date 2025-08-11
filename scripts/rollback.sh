#!/bin/bash

# Cloudflare Workers OpenAI Queue - Rollback Script
# This script rolls back to a previous deployment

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
FORCE=false
DEPLOYMENT_ID=""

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

Rollback Cloudflare Workers OpenAI Queue to a previous deployment

OPTIONS:
    -e, --environment ENV    Target environment (development|staging|production) [default: staging]
    -d, --deployment-id ID   Specific deployment ID to rollback to
    -n, --dry-run           Show what would be rolled back without actually doing it
    -v, --verbose           Enable verbose output
    -f, --force             Force rollback without confirmation prompts
    -h, --help              Show this help message

EXAMPLES:
    $0                                    # Rollback staging to previous deployment
    $0 -e production                      # Rollback production to previous deployment
    $0 -e staging --dry-run              # Dry run rollback for staging
    $0 -d abc123def --force              # Force rollback to specific deployment

ENVIRONMENT VARIABLES:
    CLOUDFLARE_API_TOKEN    Required: Cloudflare API token
    CLOUDFLARE_ACCOUNT_ID   Required: Cloudflare account ID

EOF
}

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -e|--environment)
            ENVIRONMENT="$2"
            shift 2
            ;;
        -d|--deployment-id)
            DEPLOYMENT_ID="$2"
            shift 2
            ;;
        -n|--dry-run)
            DRY_RUN=true
            shift
            ;;
        -v|--verbose)
            VERBOSE=true
            shift
            ;;
        -f|--force)
            FORCE=true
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

# Get deployment history
get_deployment_history() {
    print_status "Fetching deployment history..."
    
    local deployments
    if [[ "$VERBOSE" == "true" ]]; then
        deployments=$(wrangler deployments list --env "$ENVIRONMENT" --format json)
    else
        deployments=$(wrangler deployments list --env "$ENVIRONMENT" --format json 2>/dev/null)
    fi
    
    if [[ $? -ne 0 || -z "$deployments" ]]; then
        print_error "Failed to fetch deployment history"
        exit 1
    fi
    
    echo "$deployments"
}

# Display deployment options
display_deployment_options() {
    local deployments="$1"
    
    print_status "Available deployments for rollback:"
    echo
    
    echo "$deployments" | jq -r '.[] | select(.created_on != null) | "\(.id) | \(.created_on) | \(.source.type // "unknown")"' | head -10 | while IFS='|' read -r id created_on source_type; do
        # Format the date
        local formatted_date
        if command -v date &> /dev/null; then
            formatted_date=$(date -d "$created_on" "+%Y-%m-%d %H:%M:%S" 2>/dev/null || echo "$created_on")
        else
            formatted_date="$created_on"
        fi
        
        printf "  %-12s | %-20s | %s\n" "$id" "$formatted_date" "$source_type"
    done
    
    echo
}

# Select deployment for rollback
select_deployment() {
    local deployments="$1"
    
    if [[ -n "$DEPLOYMENT_ID" ]]; then
        # Verify the specified deployment ID exists
        if echo "$deployments" | jq -e --arg id "$DEPLOYMENT_ID" '.[] | select(.id == $id)' >/dev/null; then
            print_status "Using specified deployment ID: $DEPLOYMENT_ID"
            echo "$DEPLOYMENT_ID"
            return 0
        else
            print_error "Deployment ID $DEPLOYMENT_ID not found in deployment history"
            exit 1
        fi
    fi
    
    # Get the previous deployment (second in the list, first is current)
    local previous_deployment
    previous_deployment=$(echo "$deployments" | jq -r '.[1].id // empty')
    
    if [[ -z "$previous_deployment" ]]; then
        print_error "No previous deployment found for rollback"
        exit 1
    fi
    
    print_status "Selected previous deployment: $previous_deployment"
    echo "$previous_deployment"
}

# Confirm rollback
confirm_rollback() {
    local target_deployment="$1"
    local deployments="$2"
    
    if [[ "$FORCE" == "true" ]]; then
        return 0
    fi
    
    print_warning "You are about to rollback $ENVIRONMENT environment to deployment: $target_deployment"
    
    # Show deployment details
    local deployment_info
    deployment_info=$(echo "$deployments" | jq --arg id "$target_deployment" '.[] | select(.id == $id)')
    
    if [[ -n "$deployment_info" ]]; then
        local created_on
        created_on=$(echo "$deployment_info" | jq -r '.created_on // "unknown"')
        print_status "Target deployment created: $created_on"
    fi
    
    echo
    read -p "Are you sure you want to proceed? (yes/no): " -r
    echo
    
    if [[ ! $REPLY =~ ^[Yy][Ee][Ss]$ ]]; then
        print_status "Rollback cancelled by user"
        exit 0
    fi
}

# Perform rollback
perform_rollback() {
    local target_deployment="$1"
    
    print_status "Rolling back to deployment: $target_deployment"
    
    if [[ "$DRY_RUN" == "true" ]]; then
        print_status "DRY RUN: Would rollback with command:"
        echo "wrangler rollback $target_deployment --env $ENVIRONMENT"
        return 0
    fi
    
    # Perform the rollback
    if [[ "$VERBOSE" == "true" ]]; then
        wrangler rollback "$target_deployment" --env "$ENVIRONMENT"
    else
        wrangler rollback "$target_deployment" --env "$ENVIRONMENT" --quiet
    fi
    
    if [[ $? -eq 0 ]]; then
        print_success "Rollback completed successfully"
    else
        print_error "Rollback failed"
        exit 1
    fi
}

# Verify rollback
verify_rollback() {
    local target_deployment="$1"
    
    if [[ "$DRY_RUN" == "true" ]]; then
        print_status "DRY RUN: Would verify rollback"
        return 0
    fi
    
    print_status "Verifying rollback..."
    
    # Wait a moment for the rollback to propagate
    sleep 5
    
    # Check current deployment
    local current_deployments
    current_deployments=$(wrangler deployments list --env "$ENVIRONMENT" --format json 2>/dev/null)
    
    if [[ $? -eq 0 ]]; then
        local current_deployment
        current_deployment=$(echo "$current_deployments" | jq -r '.[0].id // empty')
        
        if [[ "$current_deployment" == "$target_deployment" ]]; then
            print_success "Rollback verified - current deployment is $target_deployment"
        else
            print_warning "Rollback verification inconclusive - current deployment: $current_deployment"
        fi
    else
        print_warning "Could not verify rollback - please check manually"
    fi
    
    # Run deployment verification if script exists
    if [[ -f "scripts/verify-deployment.sh" ]]; then
        print_status "Running deployment verification..."
        if bash scripts/verify-deployment.sh --environment "$ENVIRONMENT"; then
            print_success "Deployment verification passed"
        else
            print_error "Deployment verification failed - please investigate"
        fi
    fi
}

# Create rollback log entry
log_rollback() {
    local target_deployment="$1"
    local log_file="rollback-${ENVIRONMENT}.log"
    
    if [[ "$DRY_RUN" == "true" ]]; then
        return 0
    fi
    
    local timestamp=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
    local log_entry="$timestamp | Rollback to $target_deployment | Environment: $ENVIRONMENT | User: ${USER:-unknown}"
    
    echo "$log_entry" >> "$log_file"
    print_status "Rollback logged to $log_file"
}

# Main rollback function
main() {
    print_status "Starting rollback process for $ENVIRONMENT environment"
    
    if [[ "$DRY_RUN" == "true" ]]; then
        print_warning "DRY RUN MODE - No actual changes will be made"
    fi
    
    # Check prerequisites
    check_env_vars
    check_dependencies
    
    # Get deployment history
    local deployments
    deployments=$(get_deployment_history)
    
    # Display available deployments
    display_deployment_options "$deployments"
    
    # Select target deployment
    local target_deployment
    target_deployment=$(select_deployment "$deployments")
    
    # Confirm rollback
    confirm_rollback "$target_deployment" "$deployments"
    
    # Perform rollback
    perform_rollback "$target_deployment"
    
    # Verify rollback
    verify_rollback "$target_deployment"
    
    # Log rollback
    log_rollback "$target_deployment"
    
    print_success "Rollback process completed!"
    
    if [[ "$ENVIRONMENT" == "production" ]]; then
        print_warning "Production rollback completed. Please monitor the application closely."
        print_warning "Consider investigating the issue that required the rollback."
    fi
}

# Run main function
main "$@"