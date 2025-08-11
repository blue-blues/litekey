import { QueueCoordinator } from '../../src/queue-coordinator';
import { QueueItem, RequestStatus, Env } from '../../src/types';

// Mock global URL constructor
const mockURL = jest.fn();
(globalThis as any).URL = mockURL;

// Mock global Response constructor
const mockResponse = jest.fn();
(globalThis as any).Response = mockResponse;

// Mock global setTimeout
const mockSetTimeout = jest.fn();
(globalThis as any).setTimeout = mockSetTimeout;

// Mock console
const mockConsoleError = jest.fn();
(globalThis as any).console = { error: mockConsoleError };

// Mock DurableObjectState
const createMockState = () => ({
  storage: {
    get: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn()
  }
});

// Mock Environment
const createMockEnv = (): Env => ({
  // Environment variables
  ENVIRONMENT: 'development',
  SAMURAI_API_URL: 'https://api.samurai.test',
  SAMURAI_API_KEY: 'test-key',
  LOG_LEVEL: 'debug',
  ENABLE_METRICS: 'true',
  
  // KV Namespaces
  API_KEYS: {
    get: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn()
  },
  RESULTS: {
    get: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn()
  },
  RATE_LIMITS: {
    get: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
    list: jest.fn()
  },
  
  // Queues
  OPENAI_QUEUE: {
    send: jest.fn(),
    sendBatch: jest.fn()
  },
  OPENAI_DLQ: {
    send: jest.fn(),
    sendBatch: jest.fn()
  },
  
  // Durable Objects
  QUEUE_COORDINATOR: {
    get: jest.fn(),
    newUniqueId: jest.fn(),
    idFromName: jest.fn(),
    idFromString: jest.fn()
  },
  
  // Secrets
  JWT_SECRET: 'test-jwt-secret',
  ENCRYPTION_KEY: 'test-encryption-key'
});

// Mock request object
const createMockRequest = (url: string, method: string = 'GET', body?: any) => ({
  url,
  method,
  json: jest.fn().mockResolvedValue(body || {}),
  text: jest.fn().mockResolvedValue(JSON.stringify(body || {})),
  headers: new Map()
});

describe('QueueCoordinator', () => {
  let mockState: any;
  let mockEnv: Env;
  let coordinator: QueueCoordinator;

  beforeEach(() => {
    jest.clearAllMocks();
    mockState = createMockState();
    mockEnv = createMockEnv();
    
    // Mock URL constructor behavior
    mockURL.mockImplementation((url: string) => {
      const urlObj = new URL(url);
      return {
        pathname: urlObj.pathname,
        searchParams: urlObj.searchParams
      };
    });

    // Mock Response constructor
    mockResponse.mockImplementation((body: string, init?: any) => ({
      body,
      status: init?.status || 200,
      headers: init?.headers || {}
    }));

    coordinator = new QueueCoordinator(mockState, mockEnv);
  });

  describe('constructor and initialization', () => {
    it('should initialize with empty state when no storage data exists', async () => {
      mockState.storage.get.mockResolvedValue(null);
      
      const newCoordinator = new QueueCoordinator(mockState, mockEnv);
      
      // Allow initialization to complete
      await new Promise(resolve => setTimeout(resolve, 0));
      
      expect(mockState.storage.get).toHaveBeenCalledWith('queue_state');
      expect(mockState.storage.get).toHaveBeenCalledWith('queue_items');
    });

    it('should restore state from storage when data exists', async () => {
      const savedState = {
        processingState: {
          currentRequest: 'req-123',
          lastProcessedAt: 1000,
          totalProcessed: 5,
          totalFailed: 1
        },
        metrics: {
          averageProcessingTime: 3000,
          queueDepth: 2,
          throughputPerMinute: 10
        }
      };

      const queueItems = {
        'req-1': {
          requestId: 'req-1',
          clientId: 'client-1',
          status: 'queued',
          priority: 1,
          queuedAt: 1000
        }
      };

      mockState.storage.get
        .mockResolvedValueOnce(savedState)
        .mockResolvedValueOnce(queueItems);

      const newCoordinator = new QueueCoordinator(mockState, mockEnv);
      
      // Allow initialization to complete
      await new Promise(resolve => setTimeout(resolve, 0));
      
      expect(mockState.storage.get).toHaveBeenCalledWith('queue_state');
      expect(mockState.storage.get).toHaveBeenCalledWith('queue_items');
    });

    it('should handle storage initialization errors gracefully', async () => {
      mockState.storage.get.mockRejectedValue(new Error('Storage error'));
      
      const newCoordinator = new QueueCoordinator(mockState, mockEnv);
      
      // Allow initialization to complete
      await new Promise(resolve => setTimeout(resolve, 0));
      
      expect(mockConsoleError).toHaveBeenCalledWith('Failed to initialize from storage:', expect.any(Error));
    });
  });

  describe('fetch method routing', () => {
    it('should route to handleEnqueue for /enqueue path', async () => {
      const request = createMockRequest('https://example.com/enqueue');
      mockURL.mockReturnValue({ pathname: '/enqueue', searchParams: new URLSearchParams() });
      
      const handleEnqueueSpy = jest.spyOn(coordinator as any, 'handleEnqueue').mockResolvedValue('enqueue response');
      
      const result = await coordinator.fetch(request);
      
      expect(handleEnqueueSpy).toHaveBeenCalledWith(request);
      expect(result).toBe('enqueue response');
    });

    it('should route to handleStatus for /status path', async () => {
      const request = createMockRequest('https://example.com/status');
      mockURL.mockReturnValue({ pathname: '/status', searchParams: new URLSearchParams() });
      
      const handleStatusSpy = jest.spyOn(coordinator as any, 'handleStatus').mockResolvedValue('status response');
      
      const result = await coordinator.fetch(request);
      
      expect(handleStatusSpy).toHaveBeenCalledWith(request);
      expect(result).toBe('status response');
    });

    it('should route to handleDequeue for /dequeue path', async () => {
      const request = createMockRequest('https://example.com/dequeue');
      mockURL.mockReturnValue({ pathname: '/dequeue', searchParams: new URLSearchParams() });
      
      const handleDequeueSpy = jest.spyOn(coordinator as any, 'handleDequeue').mockResolvedValue('dequeue response');
      
      const result = await coordinator.fetch(request);
      
      expect(handleDequeueSpy).toHaveBeenCalledWith(request);
      expect(result).toBe('dequeue response');
    });

    it('should route to handleComplete for /complete path', async () => {
      const request = createMockRequest('https://example.com/complete');
      mockURL.mockReturnValue({ pathname: '/complete', searchParams: new URLSearchParams() });
      
      const handleCompleteSpy = jest.spyOn(coordinator as any, 'handleComplete').mockResolvedValue('complete response');
      
      const result = await coordinator.fetch(request);
      
      expect(handleCompleteSpy).toHaveBeenCalledWith(request);
      expect(result).toBe('complete response');
    });

    it('should route to handleFail for /fail path', async () => {
      const request = createMockRequest('https://example.com/fail');
      mockURL.mockReturnValue({ pathname: '/fail', searchParams: new URLSearchParams() });
      
      const handleFailSpy = jest.spyOn(coordinator as any, 'handleFail').mockResolvedValue('fail response');
      
      const result = await coordinator.fetch(request);
      
      expect(handleFailSpy).toHaveBeenCalledWith(request);
      expect(result).toBe('fail response');
    });

    it('should route to handleMetrics for /metrics path', async () => {
      const request = createMockRequest('https://example.com/metrics');
      mockURL.mockReturnValue({ pathname: '/metrics', searchParams: new URLSearchParams() });
      
      const handleMetricsSpy = jest.spyOn(coordinator as any, 'handleMetrics').mockResolvedValue('metrics response');
      
      const result = await coordinator.fetch(request);
      
      expect(handleMetricsSpy).toHaveBeenCalledWith(request);
      expect(result).toBe('metrics response');
    });

    it('should return 404 for unknown paths', async () => {
      const request = createMockRequest('https://example.com/unknown');
      mockURL.mockReturnValue({ pathname: '/unknown', searchParams: new URLSearchParams() });
      
      await coordinator.fetch(request);
      
      expect(mockResponse).toHaveBeenCalledWith('Not Found', { status: 404 });
    });

    it('should handle errors and return 500 response', async () => {
      const request = createMockRequest('https://example.com/enqueue');
      mockURL.mockReturnValue({ pathname: '/enqueue', searchParams: new URLSearchParams() });
      
      jest.spyOn(coordinator as any, 'handleEnqueue').mockRejectedValue(new Error('Test error'));
      
      await coordinator.fetch(request);
      
      expect(mockConsoleError).toHaveBeenCalledWith('Queue coordinator error:', expect.any(Error));
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ error: 'Internal server error' }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    });
  });

  describe('handleEnqueue', () => {
    it('should successfully enqueue a valid request', async () => {
      const queueItem: QueueItem = {
        requestId: 'req-123',
        clientId: 'client-456',
        priority: 1,
        queuedAt: 0,
        status: 'queued',
        retryCount: 0
      };

      const request = createMockRequest('https://example.com/enqueue', 'POST', queueItem);
      
      const calculateQueuePositionSpy = jest.spyOn(coordinator as any, 'calculateQueuePosition').mockReturnValue(1);
      const calculateEstimatedWaitTimeSpy = jest.spyOn(coordinator as any, 'calculateEstimatedWaitTime').mockReturnValue(30);
      const persistStateSpy = jest.spyOn(coordinator as any, 'persistState').mockResolvedValue(undefined);
      
      await coordinator['handleEnqueue'](request);
      
      expect(persistStateSpy).toHaveBeenCalled();
      expect(calculateQueuePositionSpy).toHaveBeenCalledWith('req-123');
      expect(calculateEstimatedWaitTimeSpy).toHaveBeenCalledWith(1);
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({
          requestId: 'req-123',
          queuePosition: 1,
          estimatedWaitTime: 30,
          status: 'queued'
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    it('should reject invalid queue item without requestId', async () => {
      const invalidItem = { clientId: 'client-456' };
      const request = createMockRequest('https://example.com/enqueue', 'POST', invalidItem);
      
      await coordinator['handleEnqueue'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ error: 'Invalid queue item' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    });

    it('should reject invalid queue item without clientId', async () => {
      const invalidItem = { requestId: 'req-123' };
      const request = createMockRequest('https://example.com/enqueue', 'POST', invalidItem);
      
      await coordinator['handleEnqueue'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ error: 'Invalid queue item' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    });
  });

  describe('handleStatus', () => {
    beforeEach(() => {
      // Add a test item to the queue
      const testItem: QueueItem = {
        requestId: 'req-123',
        clientId: 'client-456',
        priority: 1,
        queuedAt: 1000,
        status: 'queued',
        retryCount: 0
      };
      coordinator['requestQueue'].set('req-123', testItem);
    });

    it('should return status for existing request', async () => {
      const searchParams = new URLSearchParams();
      searchParams.set('requestId', 'req-123');
      mockURL.mockReturnValue({ pathname: '/status', searchParams });
      
      const request = createMockRequest('https://example.com/status?requestId=req-123');
      
      const calculateQueuePositionSpy = jest.spyOn(coordinator as any, 'calculateQueuePosition').mockReturnValue(2);
      const calculateEstimatedCompletionSpy = jest.spyOn(coordinator as any, 'calculateEstimatedCompletion').mockReturnValue('2023-01-01T12:00:00.000Z');
      
      await coordinator['handleStatus'](request);
      
      expect(calculateQueuePositionSpy).toHaveBeenCalledWith('req-123');
      expect(calculateEstimatedCompletionSpy).toHaveBeenCalled();
      expect(mockResponse).toHaveBeenCalledWith(
        expect.stringContaining('"requestId":"req-123"'),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    it('should return 400 when requestId is missing', async () => {
      const searchParams = new URLSearchParams();
      mockURL.mockReturnValue({ pathname: '/status', searchParams });
      
      const request = createMockRequest('https://example.com/status');
      
      await coordinator['handleStatus'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ error: 'Missing requestId' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    });

    it('should return 404 when request is not found', async () => {
      const searchParams = new URLSearchParams();
      searchParams.set('requestId', 'nonexistent');
      mockURL.mockReturnValue({ pathname: '/status', searchParams });
      
      const request = createMockRequest('https://example.com/status?requestId=nonexistent');
      
      await coordinator['handleStatus'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ error: 'Request not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    });
  });

  describe('handleDequeue', () => {
    it('should return 202 when another request is currently processing', async () => {
      coordinator['processingState'].currentRequest = 'req-456';
      
      const request = createMockRequest('https://example.com/dequeue');
      
      await coordinator['handleDequeue'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({
          message: 'Another request is currently being processed',
          currentRequest: 'req-456'
        }),
        {
          status: 202,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    it('should return 204 when queue is empty', async () => {
      coordinator['processingState'].currentRequest = null;
      coordinator['requestQueue'].clear();
      
      const request = createMockRequest('https://example.com/dequeue');
      
      await coordinator['handleDequeue'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ message: 'No requests in queue' }),
        {
          status: 204,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    it('should successfully dequeue next request', async () => {
      coordinator['processingState'].currentRequest = null;
      
      const queueItem: QueueItem = {
        requestId: 'req-123',
        clientId: 'client-456',
        priority: 1,
        queuedAt: 1000,
        status: 'queued',
        retryCount: 0
      };
      
      coordinator['requestQueue'].set('req-123', queueItem);
      
      const getNextRequestToProcessSpy = jest.spyOn(coordinator as any, 'getNextRequestToProcess').mockReturnValue(queueItem);
      const persistStateSpy = jest.spyOn(coordinator as any, 'persistState').mockResolvedValue(undefined);
      
      const request = createMockRequest('https://example.com/dequeue');
      
      await coordinator['handleDequeue'](request);
      
      expect(getNextRequestToProcessSpy).toHaveBeenCalled();
      expect(persistStateSpy).toHaveBeenCalled();
      expect(coordinator['processingState'].currentRequest).toBe('req-123');
      expect(mockResponse).toHaveBeenCalledWith(
        expect.stringContaining('"requestId":"req-123"'),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });
  });

  describe('handleComplete', () => {
    beforeEach(() => {
      const testItem: QueueItem = {
        requestId: 'req-123',
        clientId: 'client-456',
        priority: 1,
        queuedAt: 1000,
        status: 'processing',
        retryCount: 0,
        processingStartedAt: 2000
      };
      coordinator['requestQueue'].set('req-123', testItem);
      coordinator['processingState'].currentRequest = 'req-123';
    });

    it('should successfully complete a request', async () => {
      const completionData = {
        requestId: 'req-123',
        result: { data: 'test result' },
        processingTime: 5000
      };
      
      const request = createMockRequest('https://example.com/complete', 'POST', completionData);
      
      const updateAverageProcessingTimeSpy = jest.spyOn(coordinator as any, 'updateAverageProcessingTime');
      const persistStateSpy = jest.spyOn(coordinator as any, 'persistState').mockResolvedValue(undefined);
      
      await coordinator['handleComplete'](request);
      
      expect(mockEnv.RESULTS.put).toHaveBeenCalledWith(
        'result:req-123',
        expect.stringContaining('"status":"completed"'),
        { expirationTtl: 3600 }
      );
      expect(updateAverageProcessingTimeSpy).toHaveBeenCalledWith(5000);
      expect(persistStateSpy).toHaveBeenCalled();
      expect(coordinator['processingState'].currentRequest).toBeNull();
      expect(coordinator['processingState'].totalProcessed).toBe(1);
      expect(mockSetTimeout).toHaveBeenCalled();
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ message: 'Request completed successfully' }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    it('should return 404 when request is not found', async () => {
      const completionData = {
        requestId: 'nonexistent',
        result: { data: 'test result' }
      };
      
      const request = createMockRequest('https://example.com/complete', 'POST', completionData);
      
      await coordinator['handleComplete'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ error: 'Request not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    });
  });

  describe('handleFail', () => {
    beforeEach(() => {
      const testItem: QueueItem = {
        requestId: 'req-123',
        clientId: 'client-456',
        priority: 1,
        queuedAt: 1000,
        status: 'processing',
        retryCount: 0,
        processingStartedAt: 2000
      };
      coordinator['requestQueue'].set('req-123', testItem);
      coordinator['processingState'].currentRequest = 'req-123';
    });

    it('should mark request for retry when retryable and under retry limit', async () => {
      const failureData = {
        requestId: 'req-123',
        error: 'Temporary failure',
        retryable: true
      };
      
      const request = createMockRequest('https://example.com/fail', 'POST', failureData);
      
      const persistStateSpy = jest.spyOn(coordinator as any, 'persistState').mockResolvedValue(undefined);
      
      await coordinator['handleFail'](request);
      
      const queueItem = coordinator['requestQueue'].get('req-123');
      expect(queueItem?.status).toBe('retrying');
      expect(queueItem?.retryCount).toBe(1);
      expect(queueItem?.error).toBe('Temporary failure');
      expect(queueItem?.processingStartedAt).toBeUndefined();
      expect(coordinator['processingState'].currentRequest).toBeNull();
      expect(persistStateSpy).toHaveBeenCalled();
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({
          message: 'Request queued for retry',
          status: 'retrying',
          retryCount: 1
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    it('should mark request as permanently failed when retry limit exceeded', async () => {
      // Set retry count to 2 (will become 3 after increment)
      const testItem = coordinator['requestQueue'].get('req-123')!;
      testItem.retryCount = 2;
      coordinator['requestQueue'].set('req-123', testItem);
      
      const failureData = {
        requestId: 'req-123',
        error: 'Persistent failure',
        retryable: true
      };
      
      const request = createMockRequest('https://example.com/fail', 'POST', failureData);
      
      const persistStateSpy = jest.spyOn(coordinator as any, 'persistState').mockResolvedValue(undefined);
      
      await coordinator['handleFail'](request);
      
      const queueItem = coordinator['requestQueue'].get('req-123');
      expect(queueItem?.status).toBe('failed');
      expect(queueItem?.retryCount).toBe(3);
      expect(queueItem?.completedAt).toBeDefined();
      expect(coordinator['processingState'].totalFailed).toBe(1);
      expect(persistStateSpy).toHaveBeenCalled();
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({
          message: 'Request failed permanently',
          status: 'failed',
          retryCount: 3
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });

    it('should mark request as permanently failed when not retryable', async () => {
      const failureData = {
        requestId: 'req-123',
        error: 'Non-retryable failure',
        retryable: false
      };
      
      const request = createMockRequest('https://example.com/fail', 'POST', failureData);
      
      await coordinator['handleFail'](request);
      
      const queueItem = coordinator['requestQueue'].get('req-123');
      expect(queueItem?.status).toBe('failed');
      expect(queueItem?.retryCount).toBe(1);
      expect(coordinator['processingState'].totalFailed).toBe(1);
    });

    it('should return 404 when request is not found', async () => {
      const failureData = {
        requestId: 'nonexistent',
        error: 'Some error',
        retryable: true
      };
      
      const request = createMockRequest('https://example.com/fail', 'POST', failureData);
      
      await coordinator['handleFail'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        JSON.stringify({ error: 'Request not found' }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      );
    });
  });

  describe('handleMetrics', () => {
    it('should return current metrics and queue state', async () => {
      // Add some test items to the queue
      const testItem1: QueueItem = {
        requestId: 'req-1',
        clientId: 'client-1',
        priority: 1,
        queuedAt: 1000,
        status: 'queued',
        retryCount: 0
      };
      
      const testItem2: QueueItem = {
        requestId: 'req-2',
        clientId: 'client-2',
        priority: 2,
        queuedAt: 2000,
        status: 'processing',
        retryCount: 1
      };
      
      coordinator['requestQueue'].set('req-1', testItem1);
      coordinator['requestQueue'].set('req-2', testItem2);
      
      const request = createMockRequest('https://example.com/metrics');
      
      await coordinator['handleMetrics'](request);
      
      expect(mockResponse).toHaveBeenCalledWith(
        expect.stringContaining('"queueDepth":2'),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    });
  });

  describe('utility methods', () => {
    describe('calculateQueuePosition', () => {
      beforeEach(() => {
        // Add test items with different priorities and queue times
        const items: QueueItem[] = [
          {
            requestId: 'req-1',
            clientId: 'client-1',
            priority: 1,
            queuedAt: 1000,
            status: 'queued',
            retryCount: 0
          },
          {
            requestId: 'req-2',
            clientId: 'client-2',
            priority: 2,
            queuedAt: 2000,
            status: 'queued',
            retryCount: 0
          },
          {
            requestId: 'req-3',
            clientId: 'client-3',
            priority: 1,
            queuedAt: 1500,
            status: 'queued',
            retryCount: 0
          }
        ];
        
        items.forEach(item => coordinator['requestQueue'].set(item.requestId, item));
      });

      it('should calculate correct position based on priority and queue time', () => {
        // req-2 has highest priority (2), should be position 1
        expect(coordinator['calculateQueuePosition']('req-2')).toBe(1);
        
        // req-1 has priority 1 but earlier queue time than req-3
        expect(coordinator['calculateQueuePosition']('req-1')).toBe(2);
        
        // req-3 has priority 1 but later queue time than req-1
        expect(coordinator['calculateQueuePosition']('req-3')).toBe(3);
      });

      it('should return 0 for non-queued items', () => {
        const processingItem: QueueItem = {
          requestId: 'req-processing',
          clientId: 'client-processing',
          priority: 1,
          queuedAt: 1000,
          status: 'processing',
          retryCount: 0
        };
        
        coordinator['requestQueue'].set('req-processing', processingItem);
        
        expect(coordinator['calculateQueuePosition']('req-processing')).toBe(0);
      });

      it('should return 0 for non-existent items', () => {
        expect(coordinator['calculateQueuePosition']('nonexistent')).toBe(0);
      });
    });

    describe('calculateEstimatedWaitTime', () => {
      it('should calculate wait time based on queue position and average processing time', () => {
        coordinator['metrics'].averageProcessingTime = 5000; // 5 seconds
        
        expect(coordinator['calculateEstimatedWaitTime'](1)).toBe(5); // 5 seconds
        expect(coordinator['calculateEstimatedWaitTime'](3)).toBe(15); // 15 seconds
      });
    });

    describe('calculateEstimatedCompletion', () => {
      it('should return estimated completion for processing items', () => {
        const processingItem: QueueItem = {
          requestId: 'req-processing',
          clientId: 'client-processing',
          priority: 1,
          queuedAt: 1000,
          status: 'processing',
          retryCount: 0
        };
        
        coordinator['metrics'].averageProcessingTime = 5000;
        
        const result = coordinator['calculateEstimatedCompletion'](processingItem);
        expect(result).toBeDefined();
        expect(result).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      });

      it('should return estimated completion for queued items', () => {
        const queuedItem: QueueItem = {
          requestId: 'req-queued',
          clientId: 'client-queued',
          priority: 1,
          queuedAt: 1000,
          status: 'queued',
          retryCount: 0
        };
        
        coordinator['requestQueue'].set('req-queued', queuedItem);
        
        const calculateQueuePositionSpy = jest.spyOn(coordinator as any, 'calculateQueuePosition').mockReturnValue(2);
        const calculateEstimatedWaitTimeSpy = jest.spyOn(coordinator as any, 'calculateEstimatedWaitTime').mockReturnValue(10);
        
        const result = coordinator['calculateEstimatedCompletion'](queuedItem);
        expect(result).toBeDefined();
        expect(calculateQueuePositionSpy).toHaveBeenCalledWith('req-queued');
        expect(calculateEstimatedWaitTimeSpy).toHaveBeenCalledWith(2);
      });

      it('should return undefined for completed items', () => {
        const completedItem: QueueItem = {
          requestId: 'req-completed',
          clientId: 'client-completed',
          priority: 1,
          queuedAt: 1000,
          status: 'completed',
          retryCount: 0
        };
        
        const result = coordinator['calculateEstimatedCompletion'](completedItem);
        expect(result).toBeUndefined();
      });
    });

    describe('getNextRequestToProcess', () => {
      it('should return highest priority request first', () => {
        const items: QueueItem[] = [
          {
            requestId: 'req-low',
            clientId: 'client-1',
            priority: 1,
            queuedAt: 1000,
            status: 'queued',
            retryCount: 0
          },
          {
            requestId: 'req-high',
            clientId: 'client-2',
            priority: 3,
            queuedAt: 2000,
            status: 'queued',
            retryCount: 0
          },
          {
            requestId: 'req-medium',
            clientId: 'client-3',
            priority: 2,
            queuedAt: 1500,
            status: 'queued',
            retryCount: 0
          }
        ];
        
        items.forEach(item => coordinator['requestQueue'].set(item.requestId, item));
        
        const nextRequest = coordinator['getNextRequestToProcess']();
        expect(nextRequest?.requestId).toBe('req-high');
      });

      it('should return earliest queued request when priorities are equal', () => {
        const items: QueueItem[] = [
          {
            requestId: 'req-later',
            clientId: 'client-1',
            priority: 1,
            queuedAt: 2000,
            status: 'queued',
            retryCount: 0
          },
          {
            requestId: 'req-earlier',
            clientId: 'client-2',
            priority: 1,
            queuedAt: 1000,
            status: 'queued',
            retryCount: 0
          }
        ];
        
        items.forEach(item => coordinator['requestQueue'].set(item.requestId, item));
        
        const nextRequest = coordinator['getNextRequestToProcess']();
        expect(nextRequest?.requestId).toBe('req-earlier');
      });

      it('should include retrying requests', () => {
        const retryingItem: QueueItem = {
          requestId: 'req-retry',
          clientId: 'client-retry',
          priority: 1,
          queuedAt: 1000,
          status: 'retrying',
          retryCount: 1
        };
        
        coordinator['requestQueue'].set('req-retry', retryingItem);
        
        const nextRequest = coordinator['getNextRequestToProcess']();
        expect(nextRequest?.requestId).toBe('req-retry');
      });

      it('should return null when no processable requests exist', () => {
        const processingItem: QueueItem = {
          requestId: 'req-processing',
          clientId: 'client-processing',
          priority: 1,
          queuedAt: 1000,
          status: 'processing',
          retryCount: 0
        };
        
        coordinator['requestQueue'].set('req-processing', processingItem);
        
        const nextRequest = coordinator['getNextRequestToProcess']();
        expect(nextRequest).toBeNull();
      });
    });

    describe('updateAverageProcessingTime', () => {
      it('should update average processing time using exponential moving average', () => {
        coordinator['metrics'].averageProcessingTime = 5000;
        
        coordinator['updateAverageProcessingTime'](3000);
        
        // Expected: (1 - 0.1) * 5000 + 0.1 * 3000 = 4500 + 300 = 4800
        expect(coordinator['metrics'].averageProcessingTime).toBe(4800);
      });
    });

    describe('persistState', () => {
      it('should persist state and queue items to storage', async () => {
        const testItem: QueueItem = {
          requestId: 'req-test',
          clientId: 'client-test',
          priority: 1,
          queuedAt: 1000,
          status: 'queued',
          retryCount: 0
        };
        
        coordinator['requestQueue'].set('req-test', testItem);
        coordinator['processingState'].totalProcessed = 5;
        
        await coordinator['persistState']();
        
        expect(mockState.storage.put).toHaveBeenCalledWith('queue_state', {
          processingState: coordinator['processingState'],
          metrics: coordinator['metrics'],
          timestamp: expect.any(Number)
        });
        
        expect(mockState.storage.put).toHaveBeenCalledWith('queue_items', {
          'req-test': testItem
        });
      });

      it('should handle storage errors gracefully', async () => {
        mockState.storage.put.mockRejectedValue(new Error('Storage error'));
        
        await coordinator['persistState']();
        
        expect(mockConsoleError).toHaveBeenCalledWith('Failed to persist state:', expect.any(Error));
      });
    });
  });
});