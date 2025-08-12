// Error Handling Types
export var ErrorCategory;
(function (ErrorCategory) {
    ErrorCategory["CLIENT_ERROR"] = "client_error";
    ErrorCategory["SERVER_ERROR"] = "server_error";
    ErrorCategory["NETWORK_ERROR"] = "network_error";
    ErrorCategory["TIMEOUT_ERROR"] = "timeout_error";
    ErrorCategory["RATE_LIMIT_ERROR"] = "rate_limit";
    ErrorCategory["AUTH_ERROR"] = "auth_error";
    ErrorCategory["VALIDATION_ERROR"] = "validation";
    ErrorCategory["SYSTEM_ERROR"] = "system_error";
})(ErrorCategory || (ErrorCategory = {}));
//# sourceMappingURL=index.js.map