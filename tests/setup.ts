// Global test setup
beforeAll(() => {
  // Mock console methods to reduce noise in tests
  const mockConsole = {
    ...console,
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };
  (globalThis as any).console = mockConsole;
});

// Mock fetch for external API calls
(globalThis as any).fetch = jest.fn();

// Mock crypto for UUID generation
Object.defineProperty(globalThis, 'crypto', {
  value: {
    randomUUID: () => 'test-uuid-' + Math.random().toString(36).substr(2, 9),
    getRandomValues: (arr: any) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = Math.floor(Math.random() * 256);
      }
      return arr;
    }
  },
  writable: true
});

// Mock Date for consistent timestamps in tests
const mockDate = new Date('2024-01-15T10:30:00.000Z');
jest.spyOn(Date, 'now').mockReturnValue(mockDate.getTime());

// Helper function to create mock environment
export function createMockEnv(): any {
  return {
    ENVIRONMENT: 'test',
    SAMURAI_API_URL: 'https://mock-samurai-api.test',
    SAMURAI_API_KEY: 'test-api-key',
    LOG_LEVEL: 'debug',
    ENABLE_METRICS: 'true',
    JWT_SECRET: 'test-jwt-secret',
    ENCRYPTION_KEY: 'test-encryption-key-32-chars-long',
    API_KEYS: createMockKV(),
    RESULTS: createMockKV(),
    RATE_LIMITS: createMockKV(),
    OPENAI_QUEUE: createMockQueue(),
    OPENAI_DLQ: createMockQueue(),
    QUEUE_COORDINATOR: createMockDurableObjectNamespace()
  };
}

// Mock KV namespace
export function createMockKV(): any {
  const storage = new Map<string, any>();
  
  return {
    get: jest.fn(async (key: string, options?: any) => {
      const value = storage.get(key);
      if (!value) return null;
      
      if (options?.type === 'json') {
        return JSON.parse(value);
      }
      return value;
    }),
    put: jest.fn(async (key: string, value: any, options?: any) => {
      storage.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }),
    delete: jest.fn(async (key: string) => {
      storage.delete(key);
    }),
    list: jest.fn(async (options?: any) => {
      const keys = Array.from(storage.keys());
      const filteredKeys = options?.prefix 
        ? keys.filter(k => k.startsWith(options.prefix))
        : keys;
      
      return {
        keys: filteredKeys.map(name => ({ name })),
        list_complete: true
      };
    })
  };
}

// Mock Queue
export function createMockQueue(): any {
  const messages: any[] = [];
  
  return {
    send: jest.fn(async (message: any, options?: any) => {
      messages.push({ body: message, options });
    }),
    sendBatch: jest.fn(async (batch: any[]) => {
      messages.push(...batch);
    }),
    // Helper to access messages for testing
    _getMessages: () => messages,
    _clearMessages: () => messages.splice(0, messages.length)
  };
}

// Mock Durable Object Namespace
export function createMockDurableObjectNamespace(): any {
  const instances = new Map<string, any>();
  
  return {
    get: jest.fn((id: any) => {
      const idString = typeof id === 'string' ? id : id.toString();
      if (!instances.has(idString)) {
        instances.set(idString, createMockDurableObjectStub());
      }
      return instances.get(idString);
    }),
    idFromName: jest.fn((name: string) => ({
      toString: () => `id-${name}`,
      equals: (other: any) => other.toString() === `id-${name}`
    })),
    idFromString: jest.fn((id: string) => ({
      toString: () => id,
      equals: (other: any) => other.toString() === id
    })),
    newUniqueId: jest.fn(() => ({
      toString: () => `id-${Math.random().toString(36).substr(2, 9)}`,
      equals: (other: any) => false
    }))
  };
}

// Mock Durable Object Stub
export function createMockDurableObjectStub(): any {
  const state = new Map<string, any>();
  
  return {
    fetch: jest.fn(async (request: any) => {
      const url = new URL(request.url);
      const action = url.pathname.split('/').pop();
      
      // Mock responses based on action
      switch (action) {
        case 'enqueue':
          const body = await request.json();
          return new Response(JSON.stringify({
            requestId: body.requestId,
            queuePosition: 1,
            estimatedWaitTime: 30,
            status: 'queued'
          }), { status: 200 });
          
        case 'status':
          const requestId = url.searchParams.get('requestId');
          return new Response(JSON.stringify({
            requestId,
            status: 'queued',
            queuePosition: 1,
            queuedAt: Date.now(),
            retryCount: 0
          }), { status: 200 });
          
        case 'metrics':
          return new Response(JSON.stringify({
            queueDepth: 0,
            averageProcessingTime: 5000,
            throughputPerMinute: 10,
            processingState: {
              currentRequest: null,
              totalProcessed: 0,
              totalFailed: 0
            }
          }), { status: 200 });
          
        default:
          return new Response('Not Found', { status: 404 });
      }
    })
  };
}

// Mock Request class for testing
export function createMockRequest(url: string, options: any = {}): any {
  const headers = new Map(Object.entries(options.headers || {}));
  
  return {
    url,
    method: options.method || 'GET',
    headers: {
      get: (name: string) => headers.get(name.toLowerCase()),
      set: (name: string, value: string) => headers.set(name.toLowerCase(), value),
      has: (name: string) => headers.has(name.toLowerCase()),
      entries: () => headers.entries()
    },
    json: async () => options.body ? JSON.parse(options.body) : {},
    text: async () => options.body || '',
    params: options.params || {},
    query: options.query || {}
  };
}

// Mock Response class for testing
export function createMockResponse(body: any, options: any = {}): any {
  return {
    status: options.status || 200,
    statusText: options.statusText || 'OK',
    ok: (options.status || 200) >= 200 && (options.status || 200) < 300,
    headers: new Map(Object.entries(options.headers || {})),
    json: async () => typeof body === 'string' ? JSON.parse(body) : body,
    text: async () => typeof body === 'string' ? body : JSON.stringify(body)
  };
}

// Test utilities
export const testUtils = {
  createMockEnv,
  createMockKV,
  createMockQueue,
  createMockDurableObjectNamespace,
  createMockDurableObjectStub,
  createMockRequest,
  createMockResponse
};