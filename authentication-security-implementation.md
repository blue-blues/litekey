# Authentication and Security Implementation

## Authentication Architecture

### 1. API Key Management System

```mermaid
flowchart TD
    A[Client Request] --> B[Extract API Key]
    B --> C[Validate Key Format]
    C --> D{Valid Format?}
    D -->|No| E[Return 401 Invalid Key]
    D -->|Yes| F[Lookup in KV Store]
    F --> G{Key Exists?}
    G -->|No| H[Return 401 Unknown Key]
    G -->|Yes| I[Check Key Status]
    I --> J{Active?}
    J -->|No| K[Return 401 Inactive Key]
    J -->|Yes| L[Load Client Config]
    L --> M[Check Rate Limits]
    M --> N{Within Limits?}
    N -->|No| O[Return 429 Rate Limited]
    N -->|Yes| P[Allow Request]
    
    P --> Q[Update Usage Metrics]
    Q --> R[Proceed to Queue]
```

### 2. API Key Structure

```typescript
interface APIKey {
  keyId: string;              // Unique identifier
  keyHash: string;            // SHA-256 hash of the key
  clientId: string;           // Client identifier
  projectId: string;          // Project/application ID
  status: 'active' | 'inactive' | 'suspended';
  createdAt: string;
  expiresAt?: string;
  permissions: string[];      // Scoped permissions
  rateLimit: {
    requestsPerMinute: number;
    requestsPerDay: number;
    concurrentRequests: number;
  };
  metadata: {
    name: string;
    description?: string;
    environment: 'production' | 'staging' | 'development';
    ipWhitelist?: string[];
    referrerWhitelist?: string[];
  };
}
```

### 3. Key Format Specification

**Format**: `sk-{project_id}_{environment}_{32_char_random}`

**Examples**:
- Production: `sk-proj_abc123_prod_def456ghi789jkl012mno345pqr678`
- Staging: `sk-proj_abc123_stag_def456ghi789jkl012mno345pqr678`
- Development: `sk-proj_abc123_dev_def456ghi789jkl012mno345pqr678`

**Validation Regex**: `^sk-proj_[a-zA-Z0-9]{6}_(prod|stag|dev)_[a-zA-Z0-9]{32}$`

## Security Implementation

### 1. Request Authentication Flow

```typescript
interface AuthenticationResult {
  success: boolean;
  clientId?: string;
  projectId?: string;
  permissions?: string[];
  rateLimit?: RateLimitConfig;
  error?: {
    code: string;
    message: string;
  };
}

async function authenticateRequest(
  request: Request
): Promise<AuthenticationResult> {
  // Extract API key from Authorization header
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { success: false, error: { code: 'missing_auth', message: 'Missing Authorization header' } };
  }
  
  const apiKey = authHeader.substring(7);
  
  // Validate key format
  if (!validateKeyFormat(apiKey)) {
    return { success: false, error: { code: 'invalid_format', message: 'Invalid API key format' } };
  }
  
  // Lookup key in KV store
  const keyData = await lookupAPIKey(apiKey);
  if (!keyData) {
    return { success: false, error: { code: 'invalid_key', message: 'Invalid API key' } };
  }
  
  // Check key status and expiration
  if (keyData.status !== 'active' || isExpired(keyData)) {
    return { success: false, error: { code: 'inactive_key', message: 'API key is inactive or expired' } };
  }
  
  // Validate IP and referrer restrictions
  if (!validateIPRestrictions(request, keyData) || !validateReferrerRestrictions(request, keyData)) {
    return { success: false, error: { code: 'access_denied', message: 'Access denied from this location' } };
  }
  
  return {
    success: true,
    clientId: keyData.clientId,
    projectId: keyData.projectId,
    permissions: keyData.permissions,
    rateLimit: keyData.rateLimit
  };
}
```

### 2. Rate Limiting Implementation

```typescript
interface RateLimitState {
  requestsThisMinute: number;
  requestsToday: number;
  concurrentRequests: number;
  windowStart: number;
  dayStart: number;
}

class RateLimiter {
  private kv: KVNamespace;
  
  async checkRateLimit(clientId: string, limits: RateLimitConfig): Promise<RateLimitResult> {
    const key = `rate_limit:${clientId}`;
    const now = Date.now();
    
    // Get current state
    const state = await this.kv.get<RateLimitState>(key, 'json') || {
      requestsThisMinute: 0,
      requestsToday: 0,
      concurrentRequests: 0,
      windowStart: now,
      dayStart: now
    };
    
    // Reset windows if needed
    if (now - state.windowStart >= 60000) {
      state.requestsThisMinute = 0;
      state.windowStart = now;
    }
    
    if (now - state.dayStart >= 86400000) {
      state.requestsToday = 0;
      state.dayStart = now;
    }
    
    // Check limits
    if (state.requestsThisMinute >= limits.requestsPerMinute) {
      return {
        allowed: false,
        reason: 'minute_limit_exceeded',
        resetTime: state.windowStart + 60000,
        remaining: 0
      };
    }
    
    if (state.requestsToday >= limits.requestsPerDay) {
      return {
        allowed: false,
        reason: 'daily_limit_exceeded',
        resetTime: state.dayStart + 86400000,
        remaining: 0
      };
    }
    
    if (state.concurrentRequests >= limits.concurrentRequests) {
      return {
        allowed: false,
        reason: 'concurrent_limit_exceeded',
        resetTime: now + 1000,
        remaining: 0
      };
    }
    
    // Update counters
    state.requestsThisMinute++;
    state.requestsToday++;
    state.concurrentRequests++;
    
    await this.kv.put(key, JSON.stringify(state), { expirationTtl: 86400 });
    
    return {
      allowed: true,
      remaining: limits.requestsPerMinute - state.requestsThisMinute,
      resetTime: state.windowStart + 60000
    };
  }
}
```

### 3. Security Headers and CORS

```typescript
const securityHeaders = {
  // CORS headers
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-ID, X-Queue-Priority',
  'Access-Control-Max-Age': '86400',
  
  // Security headers
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Content-Security-Policy': "default-src 'self'",
  
  // API-specific headers
  'X-RateLimit-Limit': '10',
  'X-RateLimit-Remaining': '9',
  'X-RateLimit-Reset': '1642781294',
  'X-API-Version': 'v1'
};
```

## Data Protection and Privacy

### 1. Data Encryption

```typescript
interface EncryptionConfig {
  algorithm: 'AES-256-GCM';
  keyDerivation: 'PBKDF2';
  iterations: 100000;
  saltLength: 32;
  ivLength: 12;
  tagLength: 16;
}

class DataEncryption {
  private key: CryptoKey;
  
  async encryptSensitiveData(data: string): Promise<string> {
    const encoder = new TextEncoder();
    const dataBuffer = encoder.encode(data);
    
    // Generate random IV
    const iv = crypto.getRandomValues(new Uint8Array(12));
    
    // Encrypt data
    const encrypted = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      this.key,
      dataBuffer
    );
    
    // Combine IV and encrypted data
    const combined = new Uint8Array(iv.length + encrypted.byteLength);
    combined.set(iv);
    combined.set(new Uint8Array(encrypted), iv.length);
    
    return btoa(String.fromCharCode(...combined));
  }
  
  async decryptSensitiveData(encryptedData: string): Promise<string> {
    const combined = new Uint8Array(
      atob(encryptedData).split('').map(char => char.charCodeAt(0))
    );
    
    // Extract IV and encrypted data
    const iv = combined.slice(0, 12);
    const encrypted = combined.slice(12);
    
    // Decrypt data
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      this.key,
      encrypted
    );
    
    return new TextDecoder().decode(decrypted);
  }
}
```

### 2. Request Data Sanitization

```typescript
interface SanitizationRules {
  maxRequestSize: number;      // 1MB
  allowedContentTypes: string[];
  blockedPatterns: RegExp[];
  requiredFields: string[];
}

class RequestSanitizer {
  private rules: SanitizationRules;
  
  sanitizeRequest(request: any): SanitizationResult {
    const errors: string[] = [];
    
    // Check request size
    if (JSON.stringify(request).length > this.rules.maxRequestSize) {
      errors.push('Request size exceeds maximum allowed');
    }
    
    // Validate required fields
    for (const field of this.rules.requiredFields) {
      if (!request[field]) {
        errors.push(`Missing required field: ${field}`);
      }
    }
    
    // Check for blocked patterns
    const requestStr = JSON.stringify(request);
    for (const pattern of this.rules.blockedPatterns) {
      if (pattern.test(requestStr)) {
        errors.push('Request contains blocked content');
        break;
      }
    }
    
    // Sanitize string fields
    const sanitized = this.sanitizeObject(request);
    
    return {
      valid: errors.length === 0,
      errors,
      sanitizedRequest: sanitized
    };
  }
  
  private sanitizeObject(obj: any): any {
    if (typeof obj === 'string') {
      return this.sanitizeString(obj);
    }
    
    if (Array.isArray(obj)) {
      return obj.map(item => this.sanitizeObject(item));
    }
    
    if (obj && typeof obj === 'object') {
      const sanitized: any = {};
      for (const [key, value] of Object.entries(obj)) {
        sanitized[key] = this.sanitizeObject(value);
      }
      return sanitized;
    }
    
    return obj;
  }
  
  private sanitizeString(str: string): string {
    return str
      .replace(/[<>]/g, '') // Remove potential HTML tags
      .replace(/javascript:/gi, '') // Remove javascript: URLs
      .replace(/on\w+=/gi, '') // Remove event handlers
      .trim();
  }
}
```

### 3. Audit Logging

```typescript
interface AuditLog {
  timestamp: string;
  requestId: string;
  clientId: string;
  action: string;
  resource: string;
  sourceIP: string;
  userAgent: string;
  success: boolean;
  errorCode?: string;
  metadata?: Record<string, any>;
}

class AuditLogger {
  private kv: KVNamespace;
  
  async logEvent(event: Omit<AuditLog, 'timestamp'>): Promise<void> {
    const auditLog: AuditLog = {
      ...event,
      timestamp: new Date().toISOString()
    };
    
    // Store in KV with TTL
    const key = `audit:${event.requestId}:${Date.now()}`;
    await this.kv.put(key, JSON.stringify(auditLog), {
      expirationTtl: 2592000 // 30 days
    });
    
    // Also send to external logging service if configured
    if (this.shouldSendToExternalLogger(event)) {
      await this.sendToExternalLogger(auditLog);
    }
  }
  
  private shouldSendToExternalLogger(event: AuditLog): boolean {
    // Send security-relevant events to external logger
    return !event.success || 
           event.action === 'authentication' ||
           event.errorCode === 'rate_limit_exceeded';
  }
}
```

## Security Monitoring and Alerting

### 1. Threat Detection

```typescript
interface ThreatDetectionRules {
  maxFailedAuthAttempts: number;
  timeWindow: number;
  suspiciousPatterns: RegExp[];
  blockedIPs: string[];
  rateLimitThresholds: {
    requestsPerSecond: number;
    uniqueClientsPerMinute: number;
  };
}

class ThreatDetector {
  private rules: ThreatDetectionRules;
  private kv: KVNamespace;
  
  async analyzeRequest(request: Request, clientId?: string): Promise<ThreatAnalysis> {
    const sourceIP = request.headers.get('CF-Connecting-IP') || 'unknown';
    const userAgent = request.headers.get('User-Agent') || '';
    
    const threats: string[] = [];
    
    // Check blocked IPs
    if (this.rules.blockedIPs.includes(sourceIP)) {
      threats.push('blocked_ip');
    }
    
    // Check for suspicious patterns
    const requestBody = await request.text();
    for (const pattern of this.rules.suspiciousPatterns) {
      if (pattern.test(requestBody) || pattern.test(userAgent)) {
        threats.push('suspicious_pattern');
        break;
      }
    }
    
    // Check failed authentication attempts
    if (clientId) {
      const failedAttempts = await this.getFailedAttempts(sourceIP);
      if (failedAttempts >= this.rules.maxFailedAuthAttempts) {
        threats.push('brute_force_attempt');
      }
    }
    
    // Check rate limiting anomalies
    const requestRate = await this.getRequestRate(sourceIP);
    if (requestRate > this.rules.rateLimitThresholds.requestsPerSecond) {
      threats.push('high_request_rate');
    }
    
    return {
      threats,
      riskLevel: this.calculateRiskLevel(threats),
      action: this.determineAction(threats)
    };
  }
  
  private calculateRiskLevel(threats: string[]): 'low' | 'medium' | 'high' {
    if (threats.length === 0) return 'low';
    if (threats.includes('brute_force_attempt') || threats.includes('blocked_ip')) return 'high';
    return 'medium';
  }
  
  private determineAction(threats: string[]): 'allow' | 'challenge' | 'block' {
    if (threats.includes('blocked_ip') || threats.includes('brute_force_attempt')) return 'block';
    if (threats.length > 1) return 'challenge';
    return 'allow';
  }
}
```

### 2. Security Metrics and Alerting

```typescript
interface SecurityMetrics {
  authenticationFailures: number;
  rateLimitViolations: number;
  suspiciousRequests: number;
  blockedRequests: number;
  uniqueThreats: number;
  averageRiskScore: number;
}

class SecurityMonitor {
  private metrics: SecurityMetrics = {
    authenticationFailures: 0,
    rateLimitViolations: 0,
    suspiciousRequests: 0,
    blockedRequests: 0,
    uniqueThreats: 0,
    averageRiskScore: 0
  };
  
  updateMetrics(event: SecurityEvent): void {
    switch (event.type) {
      case 'auth_failure':
        this.metrics.authenticationFailures++;
        break;
      case 'rate_limit_exceeded':
        this.metrics.rateLimitViolations++;
        break;
      case 'suspicious_request':
        this.metrics.suspiciousRequests++;
        break;
      case 'blocked_request':
        this.metrics.blockedRequests++;
        break;
    }
    
    // Check alert thresholds
    this.checkAlertThresholds();
  }
  
  private checkAlertThresholds(): void {
    const alerts: string[] = [];
    
    if (this.metrics.authenticationFailures > 50) {
      alerts.push('High authentication failure rate detected');
    }
    
    if (this.metrics.rateLimitViolations > 100) {
      alerts.push('Excessive rate limit violations detected');
    }
    
    if (this.metrics.blockedRequests > 20) {
      alerts.push('High number of blocked requests');
    }
    
    // Send alerts if any thresholds exceeded
    if (alerts.length > 0) {
      this.sendSecurityAlert(alerts);
    }
  }
  
  private async sendSecurityAlert(alerts: string[]): Promise<void> {
    // Send to monitoring system, email, Slack, etc.
    console.warn('Security Alert:', alerts);
  }
}
```

## Configuration and Environment Management

### 1. Security Configuration

```yaml
security:
  authentication:
    key_format_validation: true
    require_bearer_token: true
    case_sensitive_keys: true
    
  rate_limiting:
    default_requests_per_minute: 10
    default_requests_per_day: 1000
    default_concurrent_requests: 3
    burst_allowance: 20
    
  encryption:
    algorithm: "AES-256-GCM"
    key_rotation_days: 90
    encrypt_sensitive_data: true
    
  monitoring:
    audit_logging: true
    threat_detection: true
    failed_auth_threshold: 5
    alert_email: "security@company.com"
    
  cors:
    allowed_origins: ["*"]
    allowed_methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"]
    allowed_headers: ["Content-Type", "Authorization", "X-Client-ID"]
    max_age: 86400
    
  headers:
    x_content_type_options: "nosniff"
    x_frame_options: "DENY"
    x_xss_protection: "1; mode=block"
    referrer_policy: "strict-origin-when-cross-origin"
```

### 2. Environment Variables

```bash
# Authentication
AUTH_ENCRYPTION_KEY=base64-encoded-key
API_KEY_SALT=random-salt-value

# Rate Limiting
DEFAULT_RATE_LIMIT_PER_MINUTE=10
DEFAULT_RATE_LIMIT_PER_DAY=1000

# Security
ENABLE_THREAT_DETECTION=true
SECURITY_ALERT_WEBHOOK=https://alerts.company.com/webhook

# Monitoring
AUDIT_LOG_RETENTION_DAYS=30
SECURITY_METRICS_INTERVAL=300

# CORS
CORS_ALLOWED_ORIGINS=*
CORS_MAX_AGE=86400
```

This comprehensive security implementation provides multiple layers of protection while maintaining the simplicity required for the low-volume use case. The system includes authentication, authorization, rate limiting, threat detection, audit logging, and monitoring capabilities.