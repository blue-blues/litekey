import { AuthService, RateLimiter, authMiddleware, rateLimitMiddleware } from '../../src/auth';
import { testUtils } from '../setup';
import { ErrorCategory } from '../../src/types';

describe('AuthService', () => {
  let authService: AuthService;
  let mockEnv: any;

  beforeEach(() => {
    mockEnv = testUtils.createMockEnv();
    authService = new AuthService(mockEnv);
  });

  describe('generateAPIKey', () => {
    it('should generate valid API key with correct format', async () => {
      const clientData = {
        clientId: 'client-123',
        projectId: 'proj_abc123',
        environment: 'production' as const,
        name: 'Test Client',
        description: 'Test API key'
      };

      const result = await authService.generateAPIKey(clientData);

      expect(result.key).toMatch(/^sk-proj_[a-zA-Z0-9]{6}_prod_[a-zA-Z0-9]{32}$/);
      expect(result.keyData.clientId).toBe('client-123');
      expect(result.keyData.projectId).toBe('proj_abc123');
      expect(result.keyData.status).toBe('active');
      expect(result.keyData.metadata.name).toBe('Test Client');
    });

    it('should generate different keys for different environments', async () => {
      const environments: Array<'production' | 'staging' | 'development'> = ['production', 'staging', 'development'];
      const expectedPrefixes = ['prod', 'stag', 'dev'];

      for (let i = 0; i < environments.length; i++) {
        const clientData = {
          clientId: 'client-123',
          projectId: 'proj_abc123',
          environment: environments[i],
          name: 'Test Client'
        };

        const result = await authService.generateAPIKey(clientData);
        expect(result.key).toContain(`_${expectedPrefixes[i]}_`);
      }
    });

    it('should set default rate limits when not provided', async () => {
      const clientData = {
        clientId: 'client-123',
        projectId: 'proj_abc123',
        environment: 'production' as const,
        name: 'Test Client'
      };

      const result = await authService.generateAPIKey(clientData);

      expect(result.keyData.rateLimit).toEqual({
        requestsPerMinute: 10,
        requestsPerDay: 1000,
        concurrentRequests: 3
      });
    });
  });

  describe('authenticateRequest', () => {
    beforeEach(() => {
      // Mock crypto.subtle for hashing
      (globalThis as any).crypto = {
        ...((globalThis as any).crypto || {}),
        subtle: {
          digest: jest.fn().mockImplementation(async (algorithm: string, data: ArrayBuffer) => {
            // Simple mock hash - in real tests you'd want a proper hash
            const mockHash = new ArrayBuffer(32);
            const view = new Uint8Array(mockHash);
            for (let i = 0; i < 32; i++) {
              view[i] = i;
            }
            return mockHash;
          })
        }
      };

      // Mock TextEncoder
      (globalThis as any).TextEncoder = jest.fn().mockImplementation(() => ({
        encode: jest.fn().mockReturnValue(new Uint8Array([1, 2, 3, 4]))
      }));

      // Mock valid API key in KV storage
      const validKeyData = {
        keyId: 'key-123',
        keyHash: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
        clientId: 'client-123',
        projectId: 'proj-abc123',
        status: 'active',
        createdAt: '2024-01-15T10:00:00.000Z',
        permissions: ['chat.completions'],
        rateLimit: {
          requestsPerMinute: 10,
          requestsPerDay: 1000,
          concurrentRequests: 3
        },
        metadata: {
          name: 'Test Client',
          environment: 'production'
        }
      };

      mockEnv.API_KEYS.get.mockImplementation(async (key: string) => {
        if (key.startsWith('key:')) {
          return validKeyData;
        }
        return null;
      });
    });

    it('should authenticate valid request', async () => {
      const request = testUtils.createMockRequest('https://api.test.com', {
        headers: {
          'Authorization': 'Bearer sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678'
        }
      });

      const result = await authService.authenticateRequest(request);

      expect(result.success).toBe(true);
      expect(result.clientId).toBe('client-123');
      expect(result.projectId).toBe('proj-abc123');
      expect(result.rateLimit).toEqual({
        requestsPerMinute: 10,
        requestsPerDay: 1000,
        concurrentRequests: 3
      });
    });

    it('should reject request with missing Authorization header', async () => {
      const request = testUtils.createMockRequest('https://api.test.com');

      const result = await authService.authenticateRequest(request);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('missing_auth');
    });

    it('should reject request with invalid API key format', async () => {
      const request = testUtils.createMockRequest('https://api.test.com', {
        headers: {
          'Authorization': 'Bearer invalid-key'
        }
      });

      const result = await authService.authenticateRequest(request);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('invalid_format');
    });

    it('should reject request with unknown API key', async () => {
      mockEnv.API_KEYS.get.mockImplementation(async () => null);

      const request = testUtils.createMockRequest('https://api.test.com', {
        headers: {
          'Authorization': 'Bearer sk-proj_unknown_prod_def456ghi789jkl012mno345pqr678'
        }
      });

      const result = await authService.authenticateRequest(request);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('invalid_key');
    });

    it('should reject request with inactive API key', async () => {
      const inactiveKeyData = {
        keyId: 'key-456',
        keyHash: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
        clientId: 'client-456',
        projectId: 'proj-def456',
        status: 'inactive',
        createdAt: '2024-01-15T10:00:00.000Z',
        permissions: ['chat.completions'],
        rateLimit: {
          requestsPerMinute: 10,
          requestsPerDay: 1000,
          concurrentRequests: 3
        },
        metadata: {
          name: 'Inactive Client',
          environment: 'production'
        }
      };

      mockEnv.API_KEYS.get.mockImplementation(async () => inactiveKeyData);

      const request = testUtils.createMockRequest('https://api.test.com', {
        headers: {
          'Authorization': 'Bearer sk-proj_def456_prod_ghi789jkl012mno345pqr678stu901'
        }
      });

      const result = await authService.authenticateRequest(request);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('inactive_key');
    });
  });
});

describe('RateLimiter', () => {
  let rateLimiter: RateLimiter;
  let mockEnv: any;

  beforeEach(() => {
    mockEnv = testUtils.createMockEnv();
    rateLimiter = new RateLimiter(mockEnv);
  });

  describe('checkRateLimit', () => {
    it('should allow request within rate limits', async () => {
      const config = {
        requestsPerMinute: 10,
        requestsPerDay: 1000,
        concurrentRequests: 3
      };

      const result = await rateLimiter.checkRateLimit('client-123', config);

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(9);
    });

    it('should reject request exceeding per-minute limit', async () => {
      const config = {
        requestsPerMinute: 1,
        requestsPerDay: 1000,
        concurrentRequests: 3
      };

      // Mock existing rate limit state
      mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
        if (key === 'rate_limit:client-123') {
          return {
            requestsThisMinute: 1,
            requestsToday: 1,
            concurrentRequests: 0,
            windowStart: Date.now(),
            dayStart: Date.now()
          };
        }
        return null;
      });

      const result = await rateLimiter.checkRateLimit('client-123', config);

      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('minute_limit_exceeded');
    });

    it('should reject request exceeding daily limit', async () => {
      const config = {
        requestsPerMinute: 10,
        requestsPerDay: 1,
        concurrentRequests: 3
      };

      // Mock existing rate limit state
      mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
        if (key === 'rate_limit:client-123') {
          return {
            requestsThisMinute: 0,
            requestsToday: 1,
            concurrentRequests: 0,
            windowStart: Date.now(),
            dayStart: Date.now()
          };
        }
        return null;
      });

      const result = await rateLimiter.checkRateLimit('client-123', config);

      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('daily_limit_exceeded');
    });

    it('should reject request exceeding concurrent limit', async () => {
      const config = {
        requestsPerMinute: 10,
        requestsPerDay: 1000,
        concurrentRequests: 1
      };

      // Mock existing rate limit state
      mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
        if (key === 'rate_limit:client-123') {
          return {
            requestsThisMinute: 0,
            requestsToday: 0,
            concurrentRequests: 1,
            windowStart: Date.now(),
            dayStart: Date.now()
          };
        }
        return null;
      });

      const result = await rateLimiter.checkRateLimit('client-123', config);

      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('concurrent_limit_exceeded');
    });

    it('should reset minute window when expired', async () => {
      const config = {
        requestsPerMinute: 10,
        requestsPerDay: 1000,
        concurrentRequests: 3
      };

      // Mock expired window
      mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
        if (key === 'rate_limit:client-123') {
          return {
            requestsThisMinute: 10,
            requestsToday: 10,
            concurrentRequests: 0,
            windowStart: Date.now() - 61000, // 61 seconds ago
            dayStart: Date.now()
          };
        }
        return null;
      });

      const result = await rateLimiter.checkRateLimit('client-123', config);

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(9);
    });

    it('should reset daily window when expired', async () => {
      const config = {
        requestsPerMinute: 10,
        requestsPerDay: 1000,
        concurrentRequests: 3
      };

      // Mock expired day window
      mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
        if (key === 'rate_limit:client-123') {
          return {
            requestsThisMinute: 0,
            requestsToday: 1000,
            concurrentRequests: 0,
            windowStart: Date.now(),
            dayStart: Date.now() - 86400001 // More than 24 hours ago
          };
        }
        return null;
      });

      const result = await rateLimiter.checkRateLimit('client-123', config);

      expect(result.allowed).toBe(true);
      expect(result.remaining).toBe(9);
    });
  });

  describe('decrementConcurrentRequests', () => {
    it('should decrement concurrent request count', async () => {
      // Mock existing state
      mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
        if (key === 'rate_limit:client-123') {
          return {
            requestsThisMinute: 1,
            requestsToday: 1,
            concurrentRequests: 2,
            windowStart: Date.now(),
            dayStart: Date.now()
          };
        }
        return null;
      });

      await rateLimiter.decrementConcurrentRequests('client-123');

      expect(mockEnv.RATE_LIMITS.put).toHaveBeenCalledWith(
        'rate_limit:client-123',
        expect.stringContaining('"concurrentRequests":1'),
        { expirationTtl: 86400 }
      );
    });

    it('should not go below zero for concurrent requests', async () => {
      // Mock existing state with zero concurrent requests
      mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
        if (key === 'rate_limit:client-123') {
          return {
            requestsThisMinute: 1,
            requestsToday: 1,
            concurrentRequests: 0,
            windowStart: Date.now(),
            dayStart: Date.now()
          };
        }
        return null;
      });

      await rateLimiter.decrementConcurrentRequests('client-123');

      expect(mockEnv.RATE_LIMITS.put).toHaveBeenCalledWith(
        'rate_limit:client-123',
        expect.stringContaining('"concurrentRequests":0'),
        { expirationTtl: 86400 }
      );
    });
  });
});

describe('authMiddleware', () => {
  let mockEnv: any;

  beforeEach(() => {
    mockEnv = testUtils.createMockEnv();
    
    // Mock crypto for hashing
    (globalThis as any).crypto = {
      ...((globalThis as any).crypto || {}),
      subtle: {
        digest: jest.fn().mockImplementation(async () => {
          const mockHash = new ArrayBuffer(32);
          const view = new Uint8Array(mockHash);
          for (let i = 0; i < 32; i++) {
            view[i] = i;
          }
          return mockHash;
        })
      }
    };

    (globalThis as any).TextEncoder = jest.fn().mockImplementation(() => ({
      encode: jest.fn().mockReturnValue(new Uint8Array([1, 2, 3, 4]))
    }));
    
    // Mock valid API key
    const validKeyData = {
      keyId: 'key-123',
      keyHash: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
      clientId: 'client-123',
      projectId: 'proj-abc123',
      status: 'active',
      createdAt: '2024-01-15T10:00:00.000Z',
      permissions: ['chat.completions'],
      rateLimit: {
        requestsPerMinute: 10,
        requestsPerDay: 1000,
        concurrentRequests: 3
      },
      metadata: {
        name: 'Test Client',
        environment: 'production'
      }
    };

    mockEnv.API_KEYS.get.mockImplementation(async (key: string) => {
      if (key.startsWith('key:')) {
        return validKeyData;
      }
      return null;
    });
  });

  it('should return success for valid authentication', async () => {
    const request = testUtils.createMockRequest('https://api.test.com', {
      headers: {
        'Authorization': 'Bearer sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678'
      }
    });

    const result = await authMiddleware(request, mockEnv);

    expect(result.success).toBe(true);
    expect(result.clientId).toBe('client-123');
    expect(result.rateLimit).toBeDefined();
  });

  it('should return error for invalid authentication', async () => {
    const request = testUtils.createMockRequest('https://api.test.com', {
      headers: {
        'Authorization': 'Bearer invalid-key'
      }
    });

    const result = await authMiddleware(request, mockEnv);

    expect(result.success).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('should return error for missing authorization', async () => {
    const request = testUtils.createMockRequest('https://api.test.com');

    const result = await authMiddleware(request, mockEnv);

    expect(result.success).toBe(false);
    expect(result.error?.code).toBe('missing_auth');
  });
});

describe('rateLimitMiddleware', () => {
  let mockEnv: any;

  beforeEach(() => {
    mockEnv = testUtils.createMockEnv();
  });

  it('should allow request within rate limits', async () => {
    const config = {
      requestsPerMinute: 10,
      requestsPerDay: 1000,
      concurrentRequests: 3
    };

    const result = await rateLimitMiddleware('client-123', config, mockEnv);

    expect(result.allowed).toBe(true);
    expect(result.headers).toBeDefined();
    expect(result.headers!['X-RateLimit-Limit']).toBe('10');
    expect(result.headers!['X-RateLimit-Remaining']).toBe('9');
  });

  it('should reject request exceeding rate limits', async () => {
    const config = {
      requestsPerMinute: 1,
      requestsPerDay: 1000,
      concurrentRequests: 3
    };

    // Mock rate limit exceeded
    mockEnv.RATE_LIMITS.get.mockImplementation(async (key: string) => {
      if (key === 'rate_limit:client-123') {
        return {
          requestsThisMinute: 1,
          requestsToday: 1,
          concurrentRequests: 0,
          windowStart: Date.now(),
          dayStart: Date.now()
        };
      }
      return null;
    });

    const result = await rateLimitMiddleware('client-123', config, mockEnv);

    expect(result.allowed).toBe(false);
    expect(result.error).toBeDefined();
    expect(result.headers).toBeDefined();
    expect(result.headers!['Retry-After']).toBeDefined();
  });

  it('should include proper rate limit headers', async () => {
    const config = {
      requestsPerMinute: 10,
      requestsPerDay: 1000,
      concurrentRequests: 3
    };

    const result = await rateLimitMiddleware('client-123', config, mockEnv);

    expect(result.headers).toEqual({
      'X-RateLimit-Limit': '10',
      'X-RateLimit-Remaining': '9',
      'X-RateLimit-Reset': expect.any(String)
    });
  });
});