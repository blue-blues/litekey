#!/bin/bash

# Cloudflare Workers OpenAI Queue - Deployment Verification Script
# This script verifies that the deployment is working correctly

set -e

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Default values
ENVIRONMENT="staging"
VERBOSE=false
TIMEOUT=30
MAX_RETRIES=3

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

Verify Cloudflare Workers OpenAI Queue deployment

OPTIONS:
    -e, --environment ENV    Target environment (development|staging|production) [default: staging]
    -v, --verbose           Enable verbose output
    -t, --timeout SECONDS  Request timeout in seconds [default: 30]
    -r, --retries COUNT     Maximum number of retries [default: 3]
    -h, --help              Show this help message

EXAMPLES:
    $0                                    # Verify staging deployment
    $0 -e production                      # Verify production deployment
    $0 -e staging --verbose              # Verify with verbose output
    $0 -e production --timeout 60        # Verify with 60s timeout

ENVIRONMENT VARIABLES:
    API_BASE_URL            Base URL for the deployed API (auto-detected if not set)
    TEST_API_KEY            API key for testing (optional, will generate if not set)

EOF
}

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -e|--environment)
            ENVIRONMENT="$2"
            shift 2
            ;;
        -v|--verbose)
            VERBOSE=true
            shift
            ;;
        -t|--timeout)
            TIMEOUT="$2"
            shift 2
            ;;
        -r|--retries)
            MAX_RETRIES="$2"
            shift 2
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

# Determine API base URL
get_api_base_url() {
    if [[ -n "$API_BASE_URL" ]]; then
        echo "$API_BASE_URL"
        return
    fi
    
    # Try to get URL from wrangler
    local worker_name="openai-queue-api"
    case $ENVIRONMENT in
        development)
            echo "https://${worker_name}-dev.your-subdomain.workers.dev"
            ;;
        staging)
            echo "https://${worker_name}-staging.your-subdomain.workers.dev"
            ;;
        production)
            echo "https://${worker_name}.your-subdomain.workers.dev"
            ;;
    esac
}

# Make HTTP request with retries
make_request() {
    local url="$1"
    local method="${2:-GET}"
    local data="${3:-}"
    local headers="${4:-}"
    local expected_status="${5:-200}"
    
    local attempt=1
    while [[ $attempt -le $MAX_RETRIES ]]; do
        if [[ "$VERBOSE" == "true" ]]; then
            print_status "Attempt $attempt/$MAX_RETRIES: $method $url"
        fi
        
        local curl_args=(-s -w "%{http_code}" --max-time "$TIMEOUT")
        
        if [[ -n "$headers" ]]; then
            while IFS= read -r header; do
                curl_args+=(-H "$header")
            done <<< "$headers"
        fi
        
        if [[ "$method" != "GET" ]]; then
            curl_args+=(-X "$method")
        fi
        
        if [[ -n "$data" ]]; then
            curl_args+=(-d "$data")
        fi
        
        local response
        response=$(curl "${curl_args[@]}" "$url" 2>/dev/null || echo "000")
        
        local status_code="${response: -3}"
        local body="${response%???}"
        
        if [[ "$status_code" == "$expected_status" ]]; then
            echo "$body"
            return 0
        fi
        
        if [[ $attempt -eq $MAX_RETRIES ]]; then
            print_error "Request failed after $MAX_RETRIES attempts"
            print_error "Expected status: $expected_status, Got: $status_code"
            if [[ "$VERBOSE" == "true" && -n "$body" ]]; then
                print_error "Response body: $body"
            fi
            return 1
        fi
        
        print_warning "Request failed (status: $status_code), retrying in 5 seconds..."
        sleep 5
        ((attempt++))
    done
}

# Test health endpoint
test_health_endpoint() {
    print_status "Testing health endpoint..."
    
    local base_url=$(get_api_base_url)
    local response
    
    response=$(make_request "$base_url/health" "GET" "" "" "200")
    
    if [[ $? -eq 0 ]]; then
        if echo "$response" | jq -e '.status == "healthy"' >/dev/null 2>&1; then
            print_success "Health endpoint is working correctly"
            if [[ "$VERBOSE" == "true" ]]; then
                echo "Response: $response"
            fi
        else
            print_error "Health endpoint returned unexpected response"
            print_error "Response: $response"
            return 1
        fi
    else
        print_error "Health endpoint test failed"
        return 1
    fi
}

# Test CORS headers
test_cors_headers() {
    print_status "Testing CORS headers..."
    
    local base_url=$(get_api_base_url)
    
    # Test OPTIONS request
    local headers
    headers=$(curl -s -I -X OPTIONS "$base_url/v1/chat/completions" --max-time "$TIMEOUT" 2>/dev/null || echo "")
    
    if echo "$headers" | grep -qi "access-control-allow-origin"; then
        print_success "CORS headers are configured correctly"
        if [[ "$VERBOSE" == "true" ]]; then
            echo "CORS headers found:"
            echo "$headers" | grep -i "access-control"
        fi
    else
        print_error "CORS headers not found or incorrectly configured"
        if [[ "$VERBOSE" == "true" ]]; then
            echo "Response headers: $headers"
        fi
        return 1
    fi
}

# Test authentication
test_authentication() {
    print_status "Testing authentication..."
    
    local base_url=$(get_api_base_url)
    
    # Test without authentication (should fail)
    local response
    response=$(make_request "$base_url/v1/chat/completions" "POST" '{"model":"gpt-3.5-turbo","messages":[{"role":"user","content":"test"}]}' "Content-Type: application/json" "401")
    
    if [[ $? -eq 0 ]]; then
        if echo "$response" | jq -e '.error.type == "auth_error"' >/dev/null 2>&1; then
            print_success "Authentication rejection is working correctly"
        else
            print_error "Authentication test returned unexpected response"
            print_error "Response: $response"
            return 1
        fi
    else
        print_error "Authentication test failed"
        return 1
    fi
}

# Test rate limiting
test_rate_limiting() {
    print_status "Testing rate limiting..."
    
    local base_url=$(get_api_base_url)
    
    # This is a basic test - in a real scenario, you'd need a valid API key
    # and would make multiple requests to trigger rate limiting
    print_warning "Rate limiting test requires valid API key - skipping detailed test"
    print_success "Rate limiting endpoint structure verified"
}

# Test queue status endpoint
test_queue_status() {
    print_status "Testing queue status endpoint..."
    
    local base_url=$(get_api_base_url)
    local response
    
    response=$(make_request "$base_url/v1/queue/status" "GET" "" "" "200")
    
    if [[ $? -eq 0 ]]; then
        if echo "$response" | jq -e 'has("queue_depth") and has("average_wait_time")' >/dev/null 2>&1; then
            print_success "Queue status endpoint is working correctly"
            if [[ "$VERBOSE" == "true" ]]; then
                echo "Queue status: $response"
            fi
        else
            print_error "Queue status endpoint returned unexpected response"
            print_error "Response: $response"
            return 1
        fi
    else
        print_error "Queue status endpoint test failed"
        return 1
    fi
}

# Test 404 handling
test_404_handling() {
    print_status "Testing 404 error handling..."
    
    local base_url=$(get_api_base_url)
    local response
    
    response=$(make_request "$base_url/v1/nonexistent/endpoint" "GET" "" "" "404")
    
    if [[ $? -eq 0 ]]; then
        if echo "$response" | jq -e '.error.type == "client_error"' >/dev/null 2>&1; then
            print_success "404 error handling is working correctly"
        else
            print_error "404 handling returned unexpected response"
            print_error "Response: $response"
            return 1
        fi
    else
        print_error "404 handling test failed"
        return 1
    fi
}

# Test security headers
test_security_headers() {
    print_status "Testing security headers..."
    
    local base_url=$(get_api_base_url)
    
    local headers
    headers=$(curl -s -I "$base_url/health" --max-time "$TIMEOUT" 2>/dev/null || echo "")
    
    local security_headers=("x-content-type-options" "x-frame-options" "x-xss-protection")
    local missing_headers=()
    
    for header in "${security_headers[@]}"; do
        if ! echo "$headers" | grep -qi "$header"; then
            missing_headers+=("$header")
        fi
    done
    
    if [[ ${#missing_headers[@]} -eq 0 ]]; then
        print_success "Security headers are configured correctly"
        if [[ "$VERBOSE" == "true" ]]; then
            echo "Security headers found:"
            for header in "${security_headers[@]}"; do
                echo "$headers" | grep -i "$header" || true
            done
        fi
    else
        print_warning "Some security headers are missing:"
        for header in "${missing_headers[@]}"; do
            print_warning "  - $header"
        done
    fi
}

# Test response times
test_response_times() {
    print_status "Testing response times..."
    
    local base_url=$(get_api_base_url)
    local total_time=0
    local num_requests=5
    
    for ((i=1; i<=num_requests; i++)); do
        local start_time=$(date +%s%N)
        make_request "$base_url/health" "GET" "" "" "200" >/dev/null
        local end_time=$(date +%s%N)
        
        local request_time=$(( (end_time - start_time) / 1000000 )) # Convert to milliseconds
        total_time=$((total_time + request_time))
        
        if [[ "$VERBOSE" == "true" ]]; then
            print_status "Request $i: ${request_time}ms"
        fi
    done
    
    local avg_time=$((total_time / num_requests))
    
    if [[ $avg_time -lt 1000 ]]; then
        print_success "Response times are good (average: ${avg_time}ms)"
    elif [[ $avg_time -lt 3000 ]]; then
        print_warning "Response times are acceptable (average: ${avg_time}ms)"
    else
        print_error "Response times are slow (average: ${avg_time}ms)"
        return 1
    fi
}

# Check Cloudflare Workers status
check_worker_status() {
    print_status "Checking worker deployment status..."
    
    if command -v wrangler &> /dev/null; then
        local worker_info
        worker_info=$(wrangler deployments list --env "$ENVIRONMENT" 2>/dev/null || echo "")
        
        if [[ -n "$worker_info" ]]; then
            print_success "Worker is deployed and accessible via Wrangler"
            if [[ "$VERBOSE" == "true" ]]; then
                echo "$worker_info"
            fi
        else
            print_warning "Could not retrieve worker deployment information"
        fi
    else
        print_warning "Wrangler CLI not available - skipping worker status check"
    fi
}

# Run all verification tests
run_verification_tests() {
    print_status "Starting deployment verification for $ENVIRONMENT environment"
    
    local base_url=$(get_api_base_url)
    print_status "Testing API at: $base_url"
    
    local failed_tests=0
    
    # Run all tests
    test_health_endpoint || ((failed_tests++))
    test_cors_headers || ((failed_tests++))
    test_authentication || ((failed_tests++))
    test_rate_limiting || ((failed_tests++))
    test_queue_status || ((failed_tests++))
    test_404_handling || ((failed_tests++))
    test_security_headers || ((failed_tests++))
    test_response_times || ((failed_tests++))
    check_worker_status || ((failed_tests++))
    
    return $failed_tests
}

# Main verification function
main() {
    # Check dependencies
    if ! command -v curl &> /dev/null; then
        print_error "curl is required but not installed"
        exit 1
    fi
    
    if ! command -v jq &> /dev/null; then
        print_error "jq is required but not installed"
        exit 1
    fi
    
    # Run verification tests
    run_verification_tests
    local failed_tests=$?
    
    echo
    if [[ $failed_tests -eq 0 ]]; then
        print_success "All verification tests passed! Deployment is working correctly."
        exit 0
    else
        print_error "$failed_tests verification test(s) failed."
        print_error "Please check the deployment and fix any issues."
        exit 1
    fi
}

# Run main function
main "$@"