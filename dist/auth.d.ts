import { Env, APIKey, AuthenticationResult, RateLimitConfig, RateLimitResult } from './types';
export declare class AuthService {
    private env;
    constructor(env: Env);
    authenticateRequest(request: any): Promise<AuthenticationResult>;
    private validateKeyFormat;
    private lookupAPIKey;
    private hashAPIKey;
    private isExpired;
    private validateIPRestrictions;
    private validateReferrerRestrictions;
    generateAPIKey(clientData: {
        clientId: string;
        projectId: string;
        environment: 'production' | 'staging' | 'development';
        name: string;
        description?: string;
        permissions?: string[];
        rateLimit?: RateLimitConfig;
    }): Promise<{
        key: string;
        keyData: APIKey;
    }>;
    private generateRandomString;
}
export declare class RateLimiter {
    private env;
    constructor(env: Env);
    checkRateLimit(clientId: string, limits: RateLimitConfig): Promise<RateLimitResult>;
    decrementConcurrentRequests(clientId: string): Promise<void>;
}
export declare function authMiddleware(request: any, env: Env): Promise<{
    success: boolean;
    clientId?: string;
    rateLimit?: RateLimitConfig;
    error?: any;
}>;
export declare function rateLimitMiddleware(clientId: string, rateLimit: RateLimitConfig, env: Env): Promise<{
    allowed: boolean;
    error?: any;
    headers?: Record<string, string>;
}>;
//# sourceMappingURL=auth.d.ts.map