export class Router {
    routes = [];
    middlewares = [];
    // Add middleware
    all(path, handler) {
        if (path === '*') {
            this.middlewares.push(handler);
        }
        else {
            this.routes.push({ method: 'ALL', path, handler });
        }
    }
    get(path, handler) {
        this.routes.push({ method: 'GET', path, handler });
    }
    post(path, handler) {
        this.routes.push({ method: 'POST', path, handler });
    }
    put(path, handler) {
        this.routes.push({ method: 'PUT', path, handler });
    }
    delete(path, handler) {
        this.routes.push({ method: 'DELETE', path, handler });
    }
    patch(path, handler) {
        this.routes.push({ method: 'PATCH', path, handler });
    }
    options(path, handler) {
        this.routes.push({ method: 'OPTIONS', path, handler });
    }
    async handle(request, env, ctx) {
        const url = new globalThis.URL(request.url);
        const method = request.method;
        const pathname = url.pathname;
        // Run middlewares first
        for (const middleware of this.middlewares) {
            const result = await middleware(request, env, ctx);
            if (result) {
                return result; // Middleware returned a response
            }
        }
        // Find matching route
        for (const route of this.routes) {
            if (route.method !== 'ALL' && route.method !== method) {
                continue;
            }
            const match = this.matchPath(route.path, pathname);
            if (match) {
                // Add params to request
                request.params = match.params;
                return await route.handler(request, env, ctx);
            }
        }
        // No route found
        return new globalThis.Response('Not Found', { status: 404 });
    }
    matchPath(routePath, requestPath) {
        // Convert route path to regex
        const paramNames = [];
        const regexPath = routePath
            .replace(/:[^/]+/g, (match) => {
            paramNames.push(match.substring(1)); // Remove the ':'
            return '([^/]+)';
        })
            .replace(/\*/g, '.*');
        const regex = new RegExp(`^${regexPath}$`);
        const match = requestPath.match(regex);
        if (!match) {
            return null;
        }
        // Extract parameters
        const params = {};
        for (let i = 0; i < paramNames.length; i++) {
            const paramValue = match[i + 1];
            const paramName = paramNames[i];
            if (paramValue !== undefined && paramName !== undefined) {
                params[paramName] = paramValue;
            }
        }
        return { params };
    }
}
//# sourceMappingURL=router.js.map