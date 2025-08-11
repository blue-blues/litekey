# Queue Management Strategy

## Hybrid Queue Architecture

The system uses a two-tier queue approach combining Cloudflare Queues for persistence with Durable Objects for coordination.

### Tier 1: Cloudflare Queues (Persistent Layer)
- **Purpose**: Durable message storage and delivery guarantees
- **Configuration**:
  - Queue Name: `openai-request-queue`
  - Message Retention: 4 days
  - Delivery Delay: 0 seconds
  - Max Retries: 3
  - Dead Letter Queue: `openai-dlq`

### Tier 2: Durable Object (Coordination Layer)
- **Purpose**: Real-time state management and ordering
- **Namespace**: `QueueCoordinator`
- **Instance**: Single global instance for sequential processing

## Queue Message Structure

```typescript
interface QueueMessage {
  requestId: string;
  clientId: string;
  timestamp: number;
  priority: number; // 1-10, higher = more priority
  request: {
    method: string;
    path: string;
    headers: Record<string, string>;
    body: string;
  };
  metadata: {
    retryCount: number;
    originalTimestamp: number;
    clientApiKey: string;
  };
}
```

## Queue Operations

### 1. Enqueue Process

```mermaid
flowchart TD
    A[Client Request] --> B[Validate Request]
    B --> C[Generate Request ID]
    C --> D[Create Queue Message]
    D --> E[Send to Cloudflare Queue]
    E --> F[Update Durable Object State]
    F --> G[Return Request ID to Client]
    
    B -->|Invalid| H[Return 400 Error]
    E -->|Queue Full| I[Return 503 Error]
```

**Steps**:
1. Validate incoming request format and authentication
2. Generate unique request ID (UUID v4)
3. Create structured queue message
4. Send message to Cloudflare Queue
5. Update Durable Object with queue position
6. Return request ID and estimated wait time to client

### 2. Dequeue Process

```mermaid
flowchart TD
    A[Processor Worker Starts] --> B[Request Message from Queue]
    B --> C[Receive Message]
    C --> D[Update DO: Processing Status]
    D --> E[Forward to SamuraiAPI]
    E --> F{API Response}
    F -->|Success| G[Store Result]
    F -->|Error| H[Check Retry Count]
    H -->|Can Retry| I[Requeue with Delay]
    H -->|Max Retries| J[Send to DLQ]
    G --> K[Update DO: Completed]
    I --> L[Update DO: Retry Status]
    J --> M[Update DO: Failed]
```

**Steps**:
1. Processor Worker requests next message from queue
2. Update Durable Object with processing status
3. Forward request to SamuraiAPI
4. Handle response or error
5. Update final status in Durable Object

### 3. Queue State Management

The Durable Object maintains real-time queue state:

```typescript
interface QueueState {
  activeRequests: Map<string, RequestStatus>;
  queuePosition: Map<string, number>;
  processingStatus: {
    currentRequest: string | null;
    lastProcessedAt: number;
    totalProcessed: number;
    totalFailed: number;
  };
  metrics: {
    averageProcessingTime: number;
    queueDepth: number;
    throughputPerMinute: number;
  };
}

interface RequestStatus {
  requestId: string;
  clientId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed' | 'retrying';
  queuedAt: number;
  processingStartedAt?: number;
  completedAt?: number;
  estimatedCompletionTime?: number;
  retryCount: number;
  result?: any;
  error?: string;
}
```

## Priority and Ordering

### Priority Levels
1. **Priority 10**: Emergency/Admin requests
2. **Priority 5**: Standard client requests (default)
3. **Priority 1**: Background/batch requests

### Ordering Rules
1. Higher priority messages processed first
2. Within same priority: FIFO ordering
3. Retry messages get original priority + timestamp adjustment
4. No priority inversion - lower priority never blocks higher

### Fair Queuing
- Each client limited to 3 concurrent requests in queue
- Round-robin scheduling within priority levels
- Client rate limiting: 10 requests per minute per API key

## Queue Monitoring and Metrics

### Real-time Metrics
- Current queue depth
- Average processing time
- Requests per minute throughput
- Error rate and retry statistics
- Client-specific usage patterns

### Alerting Thresholds
- Queue depth > 100 messages
- Processing time > 30 seconds average
- Error rate > 10% over 5 minutes
- Dead letter queue messages > 5

## Queue Scaling Strategy

### Horizontal Scaling
- Multiple Processor Workers can consume from same queue
- Durable Object coordinates to ensure sequential processing
- Auto-scaling based on queue depth

### Vertical Scaling
- Increase message batch size during high load
- Adjust retry delays based on SamuraiAPI response times
- Dynamic priority adjustment for queue management

## Queue Persistence and Recovery

### Data Durability
- Cloudflare Queues provide automatic persistence
- Durable Object state automatically backed up
- Message retention for 4 days minimum

### Disaster Recovery
- Queue state reconstruction from Cloudflare Queues
- Durable Object automatic failover
- Client request replay capability

### Graceful Degradation
- Continue processing with basic FIFO if Durable Object unavailable
- Fallback to simple queue without real-time status updates
- Emergency bypass mode for critical requests

## Configuration Management

### Queue Configuration
```yaml
queue:
  name: "openai-request-queue"
  retention_period: "4d"
  max_retries: 3
  retry_delay: "30s"
  dead_letter_queue: "openai-dlq"
  batch_size: 1
  visibility_timeout: "60s"

rate_limits:
  per_client_queue_limit: 3
  per_client_rate_limit: "10/min"
  global_rate_limit: "50/min"

priorities:
  emergency: 10
  standard: 5
  background: 1
```

### Environment Variables
- `QUEUE_NAME`: Cloudflare Queue name
- `DLQ_NAME`: Dead letter queue name
- `MAX_QUEUE_DEPTH`: Maximum allowed queue size
- `PROCESSING_TIMEOUT`: Maximum processing time per request
- `RETRY_DELAYS`: Comma-separated retry delay intervals