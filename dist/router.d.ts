export interface RouteHandler {
    (request: any, env: any, ctx?: any): Promise<any> | any;
}
export interface Route {
    method: string;
    path: string;
    handler: RouteHandler;
}
export declare class Router {
    private routes;
    private middlewares;
    all(path: string, handler: RouteHandler): void;
    get(path: string, handler: RouteHandler): void;
    post(path: string, handler: RouteHandler): void;
    put(path: string, handler: RouteHandler): void;
    delete(path: string, handler: RouteHandler): void;
    patch(path: string, handler: RouteHandler): void;
    options(path: string, handler: RouteHandler): void;
    handle(request: any, env: any, ctx?: any): Promise<any>;
    private matchPath;
}
//# sourceMappingURL=router.d.ts.map