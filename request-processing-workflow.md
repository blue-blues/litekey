# Request Processing Workflow and Sequencing Logic

## Complete Request Lifecycle

```mermaid
stateDiagram-v2
    [*] --> Received: Client Request
    Received --> Authenticated: Validate API Key
    Authenticated --> Queued: Add to Queue
    Queued --> Processing: Dequeue Message
    Processing --> Forwarding: Send to SamuraiAPI
    Forwarding --> Success: API Success
    Forwarding --> APIError: API Error
    APIError --> Retrying: Retry Available
    APIError --> Failed: Max Retries
    Retrying --> Queued: Requeue with Delay
    Success --> Completed: Store Result
    Failed --> DeadLetter: Move to DLQ
    Completed --> [*]: Client Retrieves
    DeadLetter --> [*]: Manual Review
    
    Authenticated --> Rejected: Auth Failed
    Rejected --> [*]: Return Error
```

## Detailed Processing Workflows

### 1. Request Ingestion Workflow

```mermaid
flowchart TD
    A[Client HTTP Request] --> B[API Gateway Worker]
    B --> C{Validate Request Format}
    C -->|Invalid| D[Return 400 Bad Request]
    C -->|Valid| E[Extract API Key]
    E --> F[Authenticate Client]
    F -->|Failed| G[Return 401 Unauthorized]
    F -->|Success| H[Check Rate Limits]
    H -->|Exceeded| I[Return 429 Rate Limited]
    H -->|OK| J[Generate Request ID]
    J --> K[Create Queue Message]
    K --> L[Send to Cloudflare Queue]
    L --> M[Update Durable Object]
    M --> N[Calculate Queue Position]
    N --> O[Return 202 Accepted + Request ID]
    
    L -->|Queue Full| P[Return 503 Service Unavailable]
```

**Detailed Steps**:

1. **Request Validation**
   - Verify HTTP method (POST)
   - Validate Content-Type (application/json)
   - Check request size limits (< 1MB)
   - Validate OpenAI API format

2. **Authentication**
   - Extract API key from Authorization header
   - Lookup key in Cloudflare KV
   - Validate key status and permissions
   - Load client configuration

3. **Rate Limiting**
   - Check per-client request limits
   - Verify global system limits
   - Update rate limiting counters
   - Calculate reset times

4. **Queue Preparation**
   - Generate unique request ID (UUID v4)
   - Create structured queue message
   - Set priority based on client tier
   - Add timestamp and metadata

### 2. Queue Processing Workflow

```mermaid
flowchart TD
    A[Processor Worker Starts] --> B[Connect to Cloudflare Queue]
    B --> C[Request Next Message]
    C --> D{Message Available?}
    D -->|No| E[Wait/Sleep 1s]
    E --> C
    D -->|Yes| F[Receive Message]
    F --> G[Parse Message Content]
    G --> H[Update DO: Processing Status]
    H --> I[Validate Message Integrity]
    I -->|Invalid| J[Send to DLQ]
    I -->|Valid| K[Extract Request Data]
    K --> L[Prepare SamuraiAPI Request]
    L --> M[Set Request Headers]
    M --> N[Forward to SamuraiAPI]
    N --> O{Response Status}
    O -->|2xx| P[Process Success Response]
    O -->|429| Q[Handle Rate Limit]
    O -->|4xx| R[Handle Client Error]
    O -->|5xx| S[Handle Server Error]
    O -->|Timeout| T[Handle Timeout]
    
    P --> U[Store Result in KV]
    U --> V[Update DO: Completed]
    V --> W[Acknowledge Message]
    W --> C
    
    Q --> X{Retry Available?}
    R --> X
    S --> X
    T --> X
    
    X -->|Yes| Y[Calculate Retry Delay]
    Y --> Z[Requeue Message]
    Z --> AA[Update DO: Retrying]
    AA --> C
    
    X -->|No| BB[Send to DLQ]
    BB --> CC[Update DO: Failed]
    CC --> C
    
    J --> DD[Update DO: Invalid]
    DD --> C
```

**Processing Logic**:

1. **Message Consumption**
   - Long-polling from Cloudflare Queue
   - Batch size: 1 (sequential processing)
   - Visibility timeout: 60 seconds
   - Automatic message acknowledgment

2. **Request Forwarding**
   - Reconstruct original HTTP request
   - Add required headers for SamuraiAPI
   - Set appropriate timeouts (30 seconds)
   - Handle streaming responses if needed

3. **Response Processing**
   - Parse SamuraiAPI response
   - Validate response format
   - Extract relevant data
   - Store in appropriate format

### 3. Sequential Processing Logic

```mermaid
flowchart TD
    A[Durable Object Coordinator] --> B[Maintain Processing State]
    B --> C{Current Request Active?}
    C -->|Yes| D[Block New Processing]
    C -->|No| E[Allow Next Request]
    E --> F[Update Current Request ID]
    F --> G[Signal Processor Worker]
    G --> H[Monitor Processing Status]
    H --> I{Processing Complete?}
    I -->|No| J[Continue Monitoring]
    J --> H
    I -->|Yes| K[Clear Current Request]
    K --> L[Update Metrics]
    L --> C
    
    D --> M[Queue Additional Requests]
    M --> C
```

**Sequential Guarantees**:

1. **Single Active Request**
   - Durable Object maintains global state
   - Only one request processed at a time
   - Strict ordering enforcement

2. **Processing Coordination**
   - Processor Worker checks with DO before processing
   - DO tracks current active request
   - Automatic cleanup on completion/failure

3. **State Synchronization**
   - Real-time status updates
   - Consistent state across all components
   - Automatic recovery from failures

### 4. Result Delivery Workflow

```mermaid
flowchart TD
    A[Processing Complete] --> B[Store Result in KV]
    B --> C[Update Durable Object Status]
    C --> D[Generate Result URL]
    D --> E{Client Connection Type}
    E -->|WebSocket| F[Send Real-time Update]
    E -->|Polling| G[Wait for Client Poll]
    E -->|Webhook| H[Send Webhook Notification]
    
    F --> I[Client Receives Result]
    G --> J[Client Polls Status Endpoint]
    J --> K[Return Result Data]
    K --> I
    H --> L[POST to Client Webhook URL]
    L --> I
    
    I --> M[Client Acknowledges Receipt]
    M --> N[Mark Result as Delivered]
    N --> O[Schedule Cleanup]
    O --> P[Remove from Active Tracking]
```

**Delivery Methods**:

1. **WebSocket Streaming**
   - Real-time status updates
   - Immediate result delivery
   - Connection management

2. **HTTP Polling**
   - Status endpoint queries
   - Result retrieval endpoint
   - Timeout handling

3. **Webhook Callbacks**
   - Configurable callback URLs
   - Retry logic for failed deliveries
   - Signature verification

## Processing Performance Optimization

### 1. Request Batching Strategy
- Single request processing (no batching)
- Optimized for sequential execution
- Minimal latency between requests

### 2. Connection Pooling
- Persistent connections to SamuraiAPI
- Connection reuse across requests
- Automatic connection health checks

### 3. Caching Strategy
- Response caching for identical requests
- Cache key based on request hash
- TTL-based cache invalidation
- Cache size limits and LRU eviction

### 4. Processing Metrics

```typescript
interface ProcessingMetrics {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  averageProcessingTime: number;
  currentQueueDepth: number;
  throughputPerMinute: number;
  errorRate: number;
  retryRate: number;
  cacheHitRate: number;
}
```

## Error Handling Integration

### 1. Processing Errors
- Network timeouts
- SamuraiAPI errors
- Malformed responses
- System failures

### 2. Recovery Mechanisms
- Automatic retries with exponential backoff
- Dead letter queue for permanent failures
- Manual intervention capabilities
- State reconstruction from logs

### 3. Monitoring and Alerting
- Real-time processing metrics
- Error rate thresholds
- Queue depth monitoring
- Performance degradation alerts

## Configuration Parameters

```yaml
processing:
  timeout: 30s
  max_retries: 3
  retry_delays: [5s, 15s, 45s]
  batch_size: 1
  concurrent_workers: 1
  
samurai_api:
  base_url: "https://api.samurai.in"
  timeout: 25s
  max_connections: 5
  keep_alive: true
  
caching:
  enabled: true
  ttl: 300s
  max_size: 1000
  key_prefix: "openai_cache:"
  
monitoring:
  metrics_interval: 60s
  alert_thresholds:
    error_rate: 0.1
    queue_depth: 100
    processing_time: 30s