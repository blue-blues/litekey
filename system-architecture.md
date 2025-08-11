# System Architecture Design

## Overall System Architecture

```mermaid
graph TB
    subgraph "Client Layer"
        C1[Client 1]
        C2[Client 2]
        C3[Client N]
    end
    
    subgraph "Cloudflare Workers Edge"
        API[API Gateway Worker]
        AUTH[Auth Middleware]
    end
    
    subgraph "Queue Management Layer"
        DO[Queue Coordinator<br/>Durable Object]
        CQ[Cloudflare Queue<br/>Persistent Storage]
    end
    
    subgraph "Processing Layer"
        PW[Processor Worker]
        RETRY[Retry Handler]
    end
    
    subgraph "External Services"
        SAMURAI[SamuraiAPI.in<br/>OpenAI Compatible API]
    end
    
    subgraph "Storage Layer"
        KV[Cloudflare KV<br/>Config & API Keys]
        LOGS[Request Logs]
    end
    
    C1 --> API
    C2 --> API
    C3 --> API
    
    API --> AUTH
    AUTH --> DO
    DO --> CQ
    CQ --> PW
    PW --> SAMURAI
    PW --> RETRY
    RETRY --> CQ
    
    AUTH --> KV
    PW --> KV
    PW --> LOGS
    
    DO -.->|Status Updates| API
    PW -.->|Results| API
```

## Data Flow Architecture

```mermaid
sequenceDiagram
    participant Client
    participant API as API Gateway
    participant Auth as Auth Service
    participant QC as Queue Coordinator
    participant CQ as Cloudflare Queue
    participant PW as Processor Worker
    participant SA as SamuraiAPI
    
    Client->>API: POST /v1/chat/completions
    API->>Auth: Validate API Key
    Auth->>API: Authentication Result
    
    alt Authentication Success
        API->>QC: Queue Request
        QC->>CQ: Enqueue Message
        CQ->>QC: Queue Position
        QC->>API: Request ID & Position
        API->>Client: 202 Accepted + Request ID
        
        Note over CQ,PW: Async Processing
        CQ->>PW: Dequeue Message
        PW->>SA: Forward Request
        SA->>PW: API Response
        PW->>API: Store Result
        API->>Client: Result Available (WebSocket/Polling)
    else Authentication Failed
        API->>Client: 401 Unauthorized
    end
```

## Component Architecture

### 1. API Gateway Worker
- **Purpose**: Entry point for all client requests
- **Responsibilities**:
  - Request validation and authentication
  - Rate limiting per client
  - Request queuing coordination
  - Response delivery
- **Endpoints**:
  - `POST /v1/chat/completions` - Queue OpenAI requests
  - `GET /v1/status/{requestId}` - Check request status
  - `GET /v1/result/{requestId}` - Retrieve results
  - `WebSocket /v1/stream/{requestId}` - Real-time updates

### 2. Queue Coordinator (Durable Object)
- **Purpose**: Centralized queue state management
- **Responsibilities**:
  - Maintain queue order and state
  - Coordinate with Cloudflare Queues
  - Track request status
  - Handle queue priorities
- **State Management**:
  - Active queue positions
  - Processing status
  - Client request mapping
  - Rate limiting state

### 3. Processor Worker
- **Purpose**: Sequential request processing
- **Responsibilities**:
  - Dequeue requests from Cloudflare Queue
  - Forward requests to SamuraiAPI
  - Handle responses and errors
  - Manage retry logic
  - Store results

### 4. Authentication Service
- **Purpose**: API key validation and client management
- **Responsibilities**:
  - Validate API keys against KV storage
  - Track client usage and limits
  - Generate request tokens

## Key Design Principles

### 1. Sequential Processing Guarantee
- Single Durable Object instance ensures one request at a time
- Cloudflare Queue provides FIFO ordering
- Processor Worker handles one message at a time

### 2. Fault Tolerance
- Persistent queue storage prevents message loss
- Automatic retry mechanisms for failed requests
- Dead letter queue for permanently failed requests
- Graceful degradation on service failures

### 3. Scalability
- Horizontal scaling through multiple API Gateway Workers
- Queue coordination through single Durable Object
- Stateless processor workers for easy scaling
- Global edge distribution via Cloudflare

### 4. Observability
- Request tracking through unique IDs
- Status updates via WebSocket or polling
- Comprehensive logging and metrics
- Queue depth and processing time monitoring

## Service Boundaries

### Internal Services
- API Gateway Worker
- Queue Coordinator Durable Object
- Processor Worker
- Authentication Service

### External Dependencies
- SamuraiAPI.in (rate-limited OpenAI API)
- Cloudflare Queues (message persistence)
- Cloudflare KV (configuration storage)
- Cloudflare Analytics (monitoring)

## Performance Characteristics

### Expected Throughput
- **Input**: 10-50 requests/minute from 5-10 clients
- **Processing**: 1 request at a time to SamuraiAPI
- **Queue Capacity**: Up to 1000 pending requests
- **Response Time**: 2-30 seconds depending on queue position

### Latency Breakdown
- API Gateway: <50ms
- Queue Coordination: <100ms
- SamuraiAPI Processing: 1-10 seconds
- Result Delivery: <100ms
- Total: 1.25-10.25 seconds + queue wait time