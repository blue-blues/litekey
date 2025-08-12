import { ErrorHandler } from './error-handler';
export class AuthService {
    env;
    constructor(env) {
        this.env = env;
    }
    async authenticateRequest(request) {
        try {
            // Extract API key from Authorization header
            const authHeader = request.headers.get('Authorization');
            if (!authHeader?.startsWith('Bearer ')) {
                return {
                    success: false,
                    error: { code: 'missing_auth', message: 'Missing Authorization header' }
                };
            }
            const apiKey = authHeader.substring(7);
            // Validate key format
            if (!this.validateKeyFormat(apiKey)) {
                return {
                    success: false,
                    error: { code: 'invalid_format', message: 'Invalid API key format' }
                };
            }
            // Lookup key in KV store
            const keyData = await this.lookupAPIKey(apiKey);
            if (!keyData) {
                return {
                    success: false,
                    error: { code: 'invalid_key', message: 'Invalid API key' }
                };
            }
            // Check key status and expiration
            if (keyData.status !== 'active' || this.isExpired(keyData)) {
                return {
                    success: false,
                    error: { code: 'inactive_key', message: 'API key is inactive or expired' }
                };
            }
            // Validate IP and referrer restrictions
            if (!this.validateIPRestrictions(request, keyData) ||
                !this.validateReferrerRestrictions(request, keyData)) {
                return {
                    success: false,
                    error: { code: 'access_denied', message: 'Access denied from this location' }
                };
            }
            return {
                success: true,
                clientId: keyData.clientId,
                projectId: keyData.projectId,
                permissions: keyData.permissions,
                rateLimit: keyData.rateLimit
            };
        }
        catch (error) {
            return {
                success: false,
                error: { code: 'auth_error', message: 'Authentication failed' }
            };
        }
    }
    validateKeyFormat(apiKey) {
        // Format: sk-proj_{6_chars}_{env}_{32_chars}
        const keyRegex = /^sk-proj_[a-zA-Z0-9]{6}_(prod|stag|dev)_[a-zA-Z0-9]{32}$/;
        return keyRegex.test(apiKey);
    }
    async lookupAPIKey(apiKey) {
        try {
            // Hash the API key for lookup
            const keyHash = await this.hashAPIKey(apiKey);
            const keyData = await this.env.OPENAI_DATA.get(`api_keys:${keyHash}`, { type: 'json' });
            return keyData;
        }
        catch (error) {
            return null;
        }
    }
    async hashAPIKey(apiKey) {
        const encoder = new globalThis.TextEncoder();
        const data = encoder.encode(apiKey);
        const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }
    isExpired(keyData) {
        if (!keyData.expiresAt) {
            return false;
        }
        return new Date(keyData.expiresAt) < new Date();
    }
    validateIPRestrictions(request, keyData) {
        const ipWhitelist = keyData.metadata.ipWhitelist;
        if (!ipWhitelist || ipWhitelist.length === 0) {
            return true; // No restrictions
        }
        const clientIP = request.headers.get('CF-Connecting-IP') ||
            request.headers.get('X-Forwarded-For') ||
            'unknown';
        return ipWhitelist.includes(clientIP);
    }
    validateReferrerRestrictions(request, keyData) {
        const referrerWhitelist = keyData.metadata.referrerWhitelist;
        if (!referrerWhitelist || referrerWhitelist.length === 0) {
            return true; // No restrictions
        }
        const referrer = request.headers.get('Referer') || '';
        return referrerWhitelist.some(allowed => referrer.includes(allowed));
    }
    async generateAPIKey(clientData) {
        // Generate random components
        const projectPrefix = clientData.projectId.substring(0, 6);
        const envPrefix = clientData.environment === 'production' ? 'prod' :
            clientData.environment === 'staging' ? 'stag' : 'dev';
        const randomSuffix = this.generateRandomString(32);
        const apiKey = `sk-proj_${projectPrefix}_${envPrefix}_${randomSuffix}`;
        const keyHash = await this.hashAPIKey(apiKey);
        const keyData = {
            keyId: this.generateRandomString(16),
            keyHash,
            clientId: clientData.clientId,
            projectId: clientData.projectId,
            status: 'active',
            createdAt: new Date().toISOString(),
            permissions: clientData.permissions || ['chat:completions'],
            rateLimit: clientData.rateLimit || {
                requestsPerMinute: 10,
                requestsPerDay: 1000,
                concurrentRequests: 3
            },
            metadata: {
                name: clientData.name,
                environment: clientData.environment,
                ...(clientData.description !== undefined && { description: clientData.description })
            }
        };
        // Store in KV with prefixed key
        await this.env.OPENAI_DATA.put(`api_keys:${keyHash}`, JSON.stringify(keyData));
        return { key: apiKey, keyData };
    }
    generateRandomString(length) {
        const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        let result = '';
        for (let i = 0; i < length; i++) {
            result += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return result;
    }
}
export class RateLimiter {
    env;
    constructor(env) {
        this.env = env;
    }
    async checkRateLimit(clientId, limits) {
        const key = `rate_limits:${clientId}`;
        const now = Date.now();
        // Get current state
        const stateData = await this.env.OPENAI_DATA.get(key, { type: 'json' });
        const state = stateData || {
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
        await this.env.OPENAI_DATA.put(key, JSON.stringify(state), { expirationTtl: 86400 });
        return {
            allowed: true,
            remaining: limits.requestsPerMinute - state.requestsThisMinute,
            resetTime: state.windowStart + 60000
        };
    }
    async decrementConcurrentRequests(clientId) {
        const key = `rate_limits:${clientId}`;
        const stateData = await this.env.OPENAI_DATA.get(key, { type: 'json' });
        if (stateData) {
            const state = stateData;
            state.concurrentRequests = Math.max(0, state.concurrentRequests - 1);
            await this.env.OPENAI_DATA.put(key, JSON.stringify(state), { expirationTtl: 86400 });
        }
    }
}
// Middleware function for authentication
export async function authMiddleware(request, env) {
    const authService = new AuthService(env);
    const result = await authService.authenticateRequest(request);
    if (!result.success) {
        return { success: false, error: result.error };
    }
    if (result.clientId && result.rateLimit) {
        return {
            success: true,
            clientId: result.clientId,
            rateLimit: result.rateLimit
        };
    }
    return { success: false, error: { code: 'auth_failed', message: 'Authentication failed' } };
}
// Middleware function for rate limiting
export async function rateLimitMiddleware(clientId, rateLimit, env) {
    const rateLimiter = new RateLimiter(env);
    const result = await rateLimiter.checkRateLimit(clientId, rateLimit);
    if (!result.allowed) {
        const retryAfter = result.resetTime ? Math.ceil((result.resetTime - Date.now()) / 1000) : 60;
        return {
            allowed: false,
            error: ErrorHandler.createRateLimitError(retryAfter),
            headers: {
                'X-RateLimit-Limit': rateLimit.requestsPerMinute.toString(),
                'X-RateLimit-Remaining': result.remaining.toString(),
                'X-RateLimit-Reset': result.resetTime?.toString() || '',
                'Retry-After': retryAfter.toString()
            }
        };
    }
    return {
        allowed: true,
        headers: {
            'X-RateLimit-Limit': rateLimit.requestsPerMinute.toString(),
            'X-RateLimit-Remaining': result.remaining.toString(),
            'X-RateLimit-Reset': result.resetTime?.toString() || ''
        }
    };
}
//# sourceMappingURL=auth.js.map