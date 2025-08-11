# Error Handling and Retry Mechanisms

## Error Classification System

### 1. Error Categories

```typescript
enum ErrorCategory {
  CLIENT_ERROR = 'client_error',      // 4xx - Client-side issues
  SERVER_ERROR = 'server_error',      // 5xx - Server-side issues
  NETWORK_ERROR = 'network_error',    // Network/connectivity issues
  TIMEOUT_ERROR = 'timeout_error',    // Request timeouts
  RATE_LIMIT_ERROR = 'rate_limit',    // 429 - Rate limiting
  AUTH_ERROR = 'auth_error',          // Authentication failures
  VALIDATION_ERROR = 'validation',    // Request validation failures
  SYSTEM_ERROR = 'system_error'       // Internal system errors
}

interface ErrorDetails {
  category: ErrorCategory;
  code: string;
  message: string;
  retryable: boolean;
  retryDelay?: number;
  maxRetries?: number;
  context?: Record<string, any>;
}
```

### 2. Error Response Mapping

| HTTP Status | Category | Retryable | Max Retries | Base Delay |
|-------------|----------|-----------|-------------|------------|
| 400 | CLIENT_ERROR | No | 0 | - |
| 401 | AUTH_ERROR | No | 0 | - |
| 403 | AUTH_ERROR | No | 0 | - |
| 404 | CLIENT_ERROR | No | 0 | - |
| 422 | VALIDATION_ERROR | No | 0 | - |
| 429 | RATE_LIMIT_ERROR | Yes | 5 | 30s |
| 500 | SERVER_ERROR | Yes | 3 | 5s |
| 502 | SERVER_ERROR | Yes | 3 | 10s |
| 503 | SERVER_ERROR | Yes | 3 | 15s |
| 504 | TIMEOUT_ERROR | Yes | 3 | 5s |
| Network | NETWORK_ERROR | Yes | 3 | 10s |
| Timeout | TIMEOUT_ERROR | Yes | 3 | 5s |

## Retry Strategy Implementation

### 1. Exponential Backoff Algorithm

```mermaid
flowchart TD
    A[Request Failed] --> B[Check Error Category]
    B --> C{Retryable?}
    C -->|No| D[Send to Dead Letter Queue]
    C -->|Yes| E[Check Retry Count]
    E --> F{Max Retries Reached?}
    F -->|Yes| D
    F -->|No| G[Calculate Retry Delay]
    G --> H[Apply Jitter]
    H --> I[Schedule Retry]
    I --> J[Increment Retry Count]
    J --> K[Update Message Metadata]
    K --> L[Requeue Message]
    L --> M[Wait for Retry Delay]
    M --> N[Process Retry]
    N --> O{Success?}
    O -->|Yes| P[Complete Successfully]
    O -->|No| A
```

**Retry Delay Calculation**:
```typescript
function calculateRetryDelay(
  baseDelay: number,
  retryCount: number,
  maxDelay: number = 300000 // 5 minutes
): number {
  const exponentialDelay = baseDelay * Math.pow(2, retryCount);
  const jitter = Math.random() * 0.1 * exponentialDelay; // ±10% jitter
  return Math.min(exponentialDelay + jitter, maxDelay);
}
```

### 2. Retry Configuration by Error Type

```yaml
retry_policies:
  rate_limit_error:
    max_retries: 5
    base_delay: 30s
    max_delay: 300s
    backoff_multiplier: 1.5
    jitter: true
    
  server_error:
    max_retries: 3
    base_delay: 5s
    max_delay: 60s
    backoff_multiplier: 2.0
    jitter: true
    
  network_error:
    max_retries: 3
    base_delay: 10s
    max_delay: 120s
    backoff_multiplier: 2.0
    jitter: true
    
  timeout_error:
    max_retries: 3
    base_delay: 5s
    max_delay: 60s
    backoff_multiplier: 2.0
    jitter: true
```

## Error Handling Workflows

### 1. API Gateway Error Handling

```mermaid
flowchart TD
    A[Client Request] --> B[Validate Request]
    B --> C{Validation Error?}
    C -->|Yes| D[Return 400 with Details]
    C -->|No| E[Authenticate]
    E --> F{Auth Error?}
    F -->|Yes| G[Return 401/403]
    F -->|No| H[Check Rate Limits]
    H --> I{Rate Limited?}
    I -->|Yes| J[Return 429 with Retry-After]
    I -->|No| K[Queue Request]
    K --> L{Queue Error?}
    L -->|Yes| M[Return 503 Service Unavailable]
    L -->|No| N[Return 202 Accepted]
    
    D --> O[Log Error Details]
    G --> O
    J --> O
    M --> O
    O --> P[Update Error Metrics]
```

### 2. Processing Error Handling

```mermaid
flowchart TD
    A[Process Request] --> B[Forward to SamuraiAPI]
    B --> C{Response Received?}
    C -->|No| D[Handle Timeout]
    C -->|Yes| E[Check Status Code]
    E --> F{Status Category}
    F -->|2xx| G[Process Success]
    F -->|429| H[Handle Rate Limit]
    F -->|4xx| I[Handle Client Error]
    F -->|5xx| J[Handle Server Error]
    
    D --> K[Create Timeout Error]
    H --> L[Create Rate Limit Error]
    I --> M[Create Client Error]
    J --> N[Create Server Error]
    
    K --> O[Determine Retry Strategy]
    L --> O
    M --> P{Retryable Client Error?}
    N --> O
    
    P -->|Yes| O
    P -->|No| Q[Send to DLQ]
    
    O --> R[Schedule Retry]
    R --> S[Update Request Status]
    S --> T[Requeue Message]
    
    G --> U[Store Result]
    Q --> V[Log Permanent Failure]
    U --> W[Update Success Metrics]
    V --> X[Update Error Metrics]
```

### 3. Dead Letter Queue Handling

```mermaid
flowchart TD
    A[Message Failed Permanently] --> B[Extract Error Details]
    B --> C[Create DLQ Entry]
    C --> D[Store in Dead Letter Queue]
    D --> E[Update Request Status]
    E --> F[Notify Monitoring System]
    F --> G[Log Detailed Error]
    G --> H[Update Client Status]
    H --> I{Manual Review Required?}
    I -->|Yes| J[Create Support Ticket]
    I -->|No| K[Archive Entry]
    
    J --> L[Notify Operations Team]
    L --> M[Manual Investigation]
    M --> N{Recoverable?}
    N -->|Yes| O[Requeue for Processing]
    N -->|No| P[Mark as Permanent Failure]
    
    O --> Q[Update Retry Count]
    Q --> R[Return to Main Queue]
    P --> S[Final Error Response]
```

## Error Response Formats

### 1. Standard Error Response

```typescript
interface ErrorResponse {
  error: {
    type: string;
    code: string;
    message: string;
    details?: Record<string, any>;
    request_id: string;
    timestamp: string;
    retry_after?: number; // seconds
  };
}
```

### 2. Error Response Examples

**Validation Error (400)**:
```json
{
  "error": {
    "type": "validation_error",
    "code": "invalid_request_format",
    "message": "Request body must be valid JSON",
    "details": {
      "field": "body",
      "expected": "application/json",
      "received": "text/plain"
    },
    "request_id": "req_123456789",
    "timestamp": "2024-01-15T10:30:00Z"
  }
}
```

**Rate Limit Error (429)**:
```json
{
  "error": {
    "type": "rate_limit_error",
    "code": "too_many_requests",
    "message": "Rate limit exceeded. Please retry after 30 seconds.",
    "request_id": "req_123456789",
    "timestamp": "2024-01-15T10:30:00Z",
    "retry_after": 30
  }
}
```

**Service Unavailable (503)**:
```json
{
  "error": {
    "type": "service_error",
    "code": "queue_full",
    "message": "Service temporarily unavailable. Queue is at capacity.",
    "details": {
      "queue_depth": 1000,
      "estimated_wait": "5 minutes"
    },
    "request_id": "req_123456789",
    "timestamp": "2024-01-15T10:30:00Z",
    "retry_after": 300
  }
}
```

## Circuit Breaker Implementation

### 1. Circuit Breaker States

```mermaid
stateDiagram-v2
    [*] --> Closed: Normal Operation
    Closed --> Open: Error Threshold Exceeded
    Open --> HalfOpen: Timeout Elapsed
    HalfOpen --> Closed: Success
    HalfOpen --> Open: Failure
    
    note right of Closed
        Allow all requests
        Monitor error rate
    end note
    
    note right of Open
        Reject all requests
        Return cached responses
    end note
    
    note right of HalfOpen
        Allow limited requests
        Test service health
    end note
```

### 2. Circuit Breaker Configuration

```typescript
interface CircuitBreakerConfig {
  errorThreshold: number;        // 50% error rate
  requestThreshold: number;      // Minimum 10 requests
  timeWindow: number;           // 60 seconds
  openTimeout: number;          // 30 seconds
  halfOpenMaxRequests: number;  // 3 test requests
}
```

## Monitoring and Alerting

### 1. Error Metrics

```typescript
interface ErrorMetrics {
  totalErrors: number;
  errorsByCategory: Record<ErrorCategory, number>;
  errorRate: number;
  retryRate: number;
  deadLetterQueueSize: number;
  circuitBreakerState: string;
  averageRetryDelay: number;
  permanentFailureRate: number;
}
```

### 2. Alert Conditions

| Metric | Threshold | Severity | Action |
|--------|-----------|----------|---------|
| Error Rate | > 10% | Warning | Investigate |
| Error Rate | > 25% | Critical | Page on-call |
| DLQ Size | > 10 | Warning | Review failures |
| DLQ Size | > 50 | Critical | Manual intervention |
| Circuit Breaker | Open | Critical | Check SamuraiAPI |
| Retry Rate | > 50% | Warning | Check API health |

### 3. Error Logging

```typescript
interface ErrorLog {
  timestamp: string;
  requestId: string;
  clientId: string;
  errorCategory: ErrorCategory;
  errorCode: string;
  errorMessage: string;
  httpStatus?: number;
  retryCount: number;
  processingTime: number;
  stackTrace?: string;
  context: Record<string, any>;
}
```

## Recovery Mechanisms

### 1. Automatic Recovery

- **Service Health Checks**: Periodic health checks to SamuraiAPI
- **Circuit Breaker Recovery**: Automatic state transitions
- **Queue Drain**: Gradual processing of backlogged requests
- **Rate Limit Recovery**: Automatic retry after rate limit reset

### 2. Manual Recovery

- **DLQ Replay**: Manual reprocessing of failed messages
- **Configuration Updates**: Runtime configuration changes
- **Emergency Bypass**: Direct API access for critical requests
- **Queue Purge**: Emergency queue clearing if needed

### 3. Graceful Degradation

- **Cached Responses**: Return cached results when possible
- **Simplified Responses**: Basic error messages during outages
- **Queue Prioritization**: Process high-priority requests first
- **Client Notification**: Proactive status updates to clients

## Configuration Management

```yaml
error_handling:
  default_timeout: 30s
  max_retries: 3
  circuit_breaker:
    enabled: true
    error_threshold: 0.5
    request_threshold: 10
    time_window: 60s
    open_timeout: 30s
  
  dead_letter_queue:
    enabled: true
    max_size: 1000
    retention: 7d
    
  monitoring:
    error_rate_alert: 0.1
    dlq_size_alert: 10
    metrics_interval: 60s
    
  logging:
    level: "info"
    include_stack_trace: true
    max_log_size: "10MB"