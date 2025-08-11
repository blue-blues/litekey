// Simple router implementation for Cloudflare Workers
export interface RouteHandler {
  (request: any, env: any, ctx?: any): Promise<any> | any;
}

export interface Route {
  method: string;
  path: string;
  handler: RouteHandler;
}

export class Router {
  private routes: Route[] = [];
  private middlewares: RouteHandler[] = [];

  // Add middleware
  all(path: string, handler: RouteHandler): void {
    if (path === '*') {
      this.middlewares.push(handler);
    } else {
      this.routes.push({ method: 'ALL', path, handler });
    }
  }

  get(path: string, handler: RouteHandler): void {
    this.routes.push({ method: 'GET', path, handler });
  }

  post(path: string, handler: RouteHandler): void {
    this.routes.push({ method: 'POST', path, handler });
  }

  put(path: string, handler: RouteHandler): void {
    this.routes.push({ method: 'PUT', path, handler });
  }

  delete(path: string, handler: RouteHandler): void {
    this.routes.push({ method: 'DELETE', path, handler });
  }

  patch(path: string, handler: RouteHandler): void {
    this.routes.push({ method: 'PATCH', path, handler });
  }

  options(path: string, handler: RouteHandler): void {
    this.routes.push({ method: 'OPTIONS', path, handler });
  }

  async handle(request: any, env: any, ctx?: any): Promise<any> {
    const url = new (globalThis as any).URL(request.url);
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
    return new (globalThis as any).Response('Not Found', { status: 404 });
  }

  private matchPath(routePath: string, requestPath: string): { params: Record<string, string> } | null {
    // Convert route path to regex
    const paramNames: string[] = [];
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
    const params: Record<string, string> = {};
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