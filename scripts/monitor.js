#!/usr/bin/env node

/**
 * Monitoring and Health Check Script for Cloudflare Workers OpenAI Queue System
 * 
 * This script provides comprehensive monitoring capabilities including:
 * - Health status monitoring
 * - Performance metrics collection
 * - Queue depth and processing rate monitoring
 * - Error rate tracking
 * - Alert generation
 * - Uptime monitoring
 * - Resource utilization tracking
 */

const https = require('https');
const fs = require('fs').promises;
const path = require('path');
const { performance } = require('perf_hooks');

class SystemMonitor {
  constructor(config) {
    this.baseURL = config.baseURL;
    this.apiKey = config.apiKey;
    this.interval = config.interval || 60; // seconds
    this.alertThresholds = {
      responseTime: config.responseTimeThreshold || 5000, // ms
      errorRate: config.errorRateThreshold || 5, // percentage
      queueDepth: config.queueDepthThreshold || 100,
      successRate: config.successRateThreshold || 95 // percentage
    };
    this.alertWebhook = config.alertWebhook;
    this.logFile = config.logFile || 'monitoring.log';
    this.metricsFile = config.metricsFile || 'metrics.json';
    this.verbose = config.verbose || false;
    
    this.metrics = {
      uptime: {
        startTime: Date.now(),
        totalChecks: 0,
        successfulChecks: 0,
        failedChecks: 0
      },
      performance: {
        responseTimes: [],
        errorRates: [],
        queueDepths: [],
        processingRates: []
      },
      alerts: [],
      lastCheck: null
    };
    
    this.isRunning = false;
  }

  /**
   * Make HTTP request with timeout and error handling
   */
  async makeRequest(path, options = {}) {
    const url = new URL(path, this.baseURL);
    const requestOptions = {
      method: options.method || 'GET',
      headers: {
        'User-Agent': 'System-Monitor/1.0',
        ...options.headers
      },
      timeout: options.timeout || 10000
    };

    if (options.body) {
      requestOptions.headers['Content-Type'] = 'application/json';
      requestOptions.headers['Content-Length'] = Buffer.byteLength(options.body);
    }

    return new Promise((resolve, reject) => {
      const startTime = performance.now();
      
      const req = https.request(url, requestOptions, (res) => {
        let data = '';
        
        res.on('data', (chunk) => {
          data += chunk;
        });
        
        res.on('end', () => {
          const endTime = performance.now();
          const responseTime = endTime - startTime;
          
          let parsedData;
          try {
            parsedData = data ? JSON.parse(data) : null;
          } catch (e) {
            parsedData = data;
          }
          
          resolve({
            status: res.statusCode,
            headers: res.headers,
            data: parsedData,
            responseTime,
            success: res.statusCode >= 200 && res.statusCode < 400
          });
        });
      });

      req.on('error', (error) => {
        const endTime = performance.now();
        const responseTime = endTime - startTime;
        
        reject({
          error: error.message,
          responseTime,
          success: false
        });
      });

      req.on('timeout', () => {
        req.destroy();
        const endTime = performance.now();
        const responseTime = endTime - startTime;
        
        reject({
          error: 'Request timeout',
          responseTime,
          success: false
        });
      });

      if (options.body) {
        req.write(options.body);
      }
      
      req.end();
    });
  }

  /**
   * Check system health
   */
  async checkHealth() {
    try {
      const response = await this.makeRequest('/health');
      
      return {
        healthy: response.success && response.data?.status === 'healthy',
        responseTime: response.responseTime,
        status: response.status,
        data: response.data,
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      return {
        healthy: false,
        responseTime: error.responseTime || 0,
        error: error.error || error.message,
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Check queue status and metrics
   */
  async checkQueueMetrics() {
    if (!this.apiKey) {
      return null;
    }
    
    try {
      const response = await this.makeRequest('/v1/queue/status', {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        }
      });
      
      if (response.success && response.data) {
        return {
          queueDepth: response.data.queue_depth || 0,
          averageWaitTime: response.data.average_wait_time || 0,
          processingRate: response.data.processing_rate || '0/min',
          totalProcessed: response.data.total_processed || 0,
          totalFailed: response.data.total_failed || 0,
          responseTime: response.responseTime,
          timestamp: new Date().toISOString()
        };
      }
      
      return null;
      
    } catch (error) {
      this.log(`Queue metrics check failed: ${error.error || error.message}`, 'error');
      return null;
    }
  }

  /**
   * Perform end-to-end functionality test
   */
  async checkEndToEnd() {
    if (!this.apiKey) {
      return null;
    }
    
    try {
      const testPayload = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Health check test - respond with "OK"' }
        ],
        max_tokens: 5
      };
      
      const response = await this.makeRequest('/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'X-Monitor-Test': 'true'
        },
        body: JSON.stringify(testPayload)
      });
      
      return {
        success: response.success,
        responseTime: response.responseTime,
        status: response.status,
        requestId: response.data?.request_id,
        queuePosition: response.data?.queue_position,
        timestamp: new Date().toISOString()
      };
      
    } catch (error) {
      return {
        success: false,
        responseTime: error.responseTime || 0,
        error: error.error || error.message,
        timestamp: new Date().toISOString()
      };
    }
  }

  /**
   * Calculate error rate from recent metrics
   */
  calculateErrorRate(recentChecks = 10) {
    const recentMetrics = this.metrics.performance.responseTimes.slice(-recentChecks);
    if (recentMetrics.length === 0) return 0;
    
    const errors = recentMetrics.filter(metric => !metric.success).length;
    return (errors / recentMetrics.length) * 100;
  }

  /**
   * Calculate average response time
   */
  calculateAverageResponseTime(recentChecks = 10) {
    const recentMetrics = this.metrics.performance.responseTimes.slice(-recentChecks);
    if (recentMetrics.length === 0) return 0;
    
    const times = recentMetrics.map(metric => metric.responseTime);
    return times.reduce((sum, time) => sum + time, 0) / times.length;
  }

  /**
   * Check alert conditions
   */
  checkAlertConditions(healthCheck, queueMetrics, endToEndCheck) {
    const alerts = [];
    const now = new Date().toISOString();
    
    // Health check alerts
    if (!healthCheck.healthy) {
      alerts.push({
        type: 'health_check_failed',
        severity: 'critical',
        message: `Health check failed: ${healthCheck.error || 'Unknown error'}`,
        timestamp: now,
        data: healthCheck
      });
    }
    
    // Response time alerts
    if (healthCheck.responseTime > this.alertThresholds.responseTime) {
      alerts.push({
        type: 'high_response_time',
        severity: 'warning',
        message: `High response time: ${healthCheck.responseTime.toFixed(2)}ms (threshold: ${this.alertThresholds.responseTime}ms)`,
        timestamp: now,
        data: { responseTime: healthCheck.responseTime }
      });
    }
    
    // Queue depth alerts
    if (queueMetrics && queueMetrics.queueDepth > this.alertThresholds.queueDepth) {
      alerts.push({
        type: 'high_queue_depth',
        severity: 'warning',
        message: `High queue depth: ${queueMetrics.queueDepth} (threshold: ${this.alertThresholds.queueDepth})`,
        timestamp: now,
        data: queueMetrics
      });
    }
    
    // Error rate alerts
    const errorRate = this.calculateErrorRate();
    if (errorRate > this.alertThresholds.errorRate) {
      alerts.push({
        type: 'high_error_rate',
        severity: 'critical',
        message: `High error rate: ${errorRate.toFixed(2)}% (threshold: ${this.alertThresholds.errorRate}%)`,
        timestamp: now,
        data: { errorRate }
      });
    }
    
    // End-to-end functionality alerts
    if (endToEndCheck && !endToEndCheck.success) {
      alerts.push({
        type: 'end_to_end_failed',
        severity: 'critical',
        message: `End-to-end test failed: ${endToEndCheck.error || 'Unknown error'}`,
        timestamp: now,
        data: endToEndCheck
      });
    }
    
    return alerts;
  }

  /**
   * Send alert notification
   */
  async sendAlert(alert) {
    this.log(`ALERT [${alert.severity.toUpperCase()}]: ${alert.message}`, 'error');
    
    if (this.alertWebhook) {
      try {
        const payload = {
          text: `🚨 ${alert.severity.toUpperCase()} Alert`,
          attachments: [
            {
              color: alert.severity === 'critical' ? 'danger' : 'warning',
              fields: [
                {
                  title: 'Alert Type',
                  value: alert.type,
                  short: true
                },
                {
                  title: 'Message',
                  value: alert.message,
                  short: false
                },
                {
                  title: 'Timestamp',
                  value: alert.timestamp,
                  short: true
                },
                {
                  title: 'Service',
                  value: this.baseURL,
                  short: true
                }
              ]
            }
          ]
        };
        
        await this.makeRequest(this.alertWebhook, {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        
      } catch (error) {
        this.log(`Failed to send alert webhook: ${error.message}`, 'error');
      }
    }
  }

  /**
   * Log message with timestamp
   */
  log(message, level = 'info') {
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] [${level.toUpperCase()}] ${message}`;
    
    if (this.verbose || level !== 'info') {
      console.log(logEntry);
    }
    
    // Write to log file
    this.writeToLogFile(logEntry);
  }

  /**
   * Write to log file
   */
  async writeToLogFile(entry) {
    try {
      await fs.appendFile(this.logFile, entry + '\n');
    } catch (error) {
      console.error('Failed to write to log file:', error.message);
    }
  }

  /**
   * Save metrics to file
   */
  async saveMetrics() {
    try {
      const metricsData = {
        ...this.metrics,
        lastUpdated: new Date().toISOString(),
        uptime: {
          ...this.metrics.uptime,
          uptimeSeconds: Math.floor((Date.now() - this.metrics.uptime.startTime) / 1000),
          uptimePercentage: this.metrics.uptime.totalChecks > 0 
            ? (this.metrics.uptime.successfulChecks / this.metrics.uptime.totalChecks * 100).toFixed(2)
            : 0
        }
      };
      
      await fs.writeFile(this.metricsFile, JSON.stringify(metricsData, null, 2));
    } catch (error) {
      this.log(`Failed to save metrics: ${error.message}`, 'error');
    }
  }

  /**
   * Load existing metrics
   */
  async loadMetrics() {
    try {
      const data = await fs.readFile(this.metricsFile, 'utf8');
      const savedMetrics = JSON.parse(data);
      
      // Merge with current metrics, keeping runtime state
      this.metrics = {
        ...savedMetrics,
        uptime: {
          ...savedMetrics.uptime,
          startTime: this.metrics.uptime.startTime // Keep current session start time
        }
      };
      
      this.log('Loaded existing metrics', 'info');
    } catch (error) {
      this.log('No existing metrics found, starting fresh', 'info');
    }
  }

  /**
   * Perform single monitoring check
   */
  async performCheck() {
    this.log('Performing monitoring check...', 'info');
    
    const checkResults = {
      timestamp: new Date().toISOString(),
      health: null,
      queue: null,
      endToEnd: null,
      alerts: []
    };
    
    // Health check
    checkResults.health = await this.checkHealth();
    this.metrics.uptime.totalChecks++;
    
    if (checkResults.health.healthy) {
      this.metrics.uptime.successfulChecks++;
    } else {
      this.metrics.uptime.failedChecks++;
    }
    
    // Queue metrics
    checkResults.queue = await this.checkQueueMetrics();
    
    // End-to-end test (less frequent)
    if (this.metrics.uptime.totalChecks % 5 === 0) {
      checkResults.endToEnd = await this.checkEndToEnd();
    }
    
    // Store metrics
    this.metrics.performance.responseTimes.push({
      responseTime: checkResults.health.responseTime,
      success: checkResults.health.healthy,
      timestamp: checkResults.timestamp
    });
    
    if (checkResults.queue) {
      this.metrics.performance.queueDepths.push({
        queueDepth: checkResults.queue.queueDepth,
        timestamp: checkResults.timestamp
      });
    }
    
    // Limit stored metrics to last 1000 entries
    if (this.metrics.performance.responseTimes.length > 1000) {
      this.metrics.performance.responseTimes = this.metrics.performance.responseTimes.slice(-1000);
    }
    if (this.metrics.performance.queueDepths.length > 1000) {
      this.metrics.performance.queueDepths = this.metrics.performance.queueDepths.slice(-1000);
    }
    
    // Check for alerts
    const alerts = this.checkAlertConditions(
      checkResults.health,
      checkResults.queue,
      checkResults.endToEnd
    );
    
    // Send alerts
    for (const alert of alerts) {
      await this.sendAlert(alert);
      this.metrics.alerts.push(alert);
    }
    
    // Limit stored alerts to last 100
    if (this.metrics.alerts.length > 100) {
      this.metrics.alerts = this.metrics.alerts.slice(-100);
    }
    
    this.metrics.lastCheck = checkResults.timestamp;
    
    // Save metrics
    await this.saveMetrics();
    
    // Log summary
    this.logCheckSummary(checkResults);
    
    return checkResults;
  }

  /**
   * Log check summary
   */
  logCheckSummary(results) {
    const health = results.health.healthy ? '✓' : '✗';
    const responseTime = results.health.responseTime.toFixed(2);
    const queueDepth = results.queue ? results.queue.queueDepth : 'N/A';
    const errorRate = this.calculateErrorRate().toFixed(2);
    
    this.log(
      `Check complete: Health ${health} | Response ${responseTime}ms | Queue ${queueDepth} | Error Rate ${errorRate}%`,
      'info'
    );
  }

  /**
   * Generate status report
   */
  generateStatusReport() {
    const uptime = Math.floor((Date.now() - this.metrics.uptime.startTime) / 1000);
    const uptimeHours = Math.floor(uptime / 3600);
    const uptimeMinutes = Math.floor((uptime % 3600) / 60);
    const uptimeSeconds = uptime % 60;
    
    const avgResponseTime = this.calculateAverageResponseTime();
    const errorRate = this.calculateErrorRate();
    const recentAlerts = this.metrics.alerts.filter(
      alert => Date.now() - new Date(alert.timestamp).getTime() < 24 * 60 * 60 * 1000
    );
    
    return {
      service: this.baseURL,
      timestamp: new Date().toISOString(),
      uptime: {
        duration: `${uptimeHours}h ${uptimeMinutes}m ${uptimeSeconds}s`,
        totalChecks: this.metrics.uptime.totalChecks,
        successfulChecks: this.metrics.uptime.successfulChecks,
        failedChecks: this.metrics.uptime.failedChecks,
        uptimePercentage: this.metrics.uptime.totalChecks > 0 
          ? (this.metrics.uptime.successfulChecks / this.metrics.uptime.totalChecks * 100).toFixed(2)
          : 0
      },
      performance: {
        averageResponseTime: avgResponseTime.toFixed(2),
        errorRate: errorRate.toFixed(2),
        currentQueueDepth: this.metrics.performance.queueDepths.length > 0 
          ? this.metrics.performance.queueDepths[this.metrics.performance.queueDepths.length - 1].queueDepth
          : 'N/A'
      },
      alerts: {
        last24Hours: recentAlerts.length,
        recent: recentAlerts.slice(-5)
      }
    };
  }

  /**
   * Start monitoring
   */
  async start() {
    if (this.isRunning) {
      this.log('Monitor is already running', 'warning');
      return;
    }
    
    this.log(`Starting system monitor for ${this.baseURL}`, 'info');
    this.log(`Check interval: ${this.interval}s`, 'info');
    this.log(`Log file: ${this.logFile}`, 'info');
    this.log(`Metrics file: ${this.metricsFile}`, 'info');
    
    // Load existing metrics
    await this.loadMetrics();
    
    this.isRunning = true;
    
    // Perform initial check
    await this.performCheck();
    
    // Set up interval
    this.intervalId = setInterval(async () => {
      if (this.isRunning) {
        try {
          await this.performCheck();
        } catch (error) {
          this.log(`Monitor check failed: ${error.message}`, 'error');
        }
      }
    }, this.interval * 1000);
    
    // Handle graceful shutdown
    process.on('SIGINT', () => this.stop());
    process.on('SIGTERM', () => this.stop());
  }

  /**
   * Stop monitoring
   */
  async stop() {
    if (!this.isRunning) {
      return;
    }
    
    this.log('Stopping system monitor...', 'info');
    this.isRunning = false;
    
    if (this.intervalId) {
      clearInterval(this.intervalId);
    }
    
    // Save final metrics
    await this.saveMetrics();
    
    this.log('System monitor stopped', 'info');
    process.exit(0);
  }

  /**
   * Get current status
   */
  async getStatus() {
    return this.generateStatusReport();
  }
}

// CLI interface
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {
    baseURL: null,
    apiKey: null,
    interval: 60,
    responseTimeThreshold: 5000,
    errorRateThreshold: 5,
    queueDepthThreshold: 100,
    successRateThreshold: 95,
    alertWebhook: null,
    logFile: 'monitoring.log',
    metricsFile: 'metrics.json',
    verbose: false,
    command: 'start'
  };
  
  for (let i = 0; i < args.length; i++) {
    switch (args[i]) {
      case '--url':
      case '-u':
        config.baseURL = args[++i];
        break;
      case '--api-key':
      case '-k':
        config.apiKey = args[++i];
        break;
      case '--interval':
      case '-i':
        config.interval = parseInt(args[++i]);
        break;
      case '--response-time-threshold':
        config.responseTimeThreshold = parseInt(args[++i]);
        break;
      case '--error-rate-threshold':
        config.errorRateThreshold = parseFloat(args[++i]);
        break;
      case '--queue-depth-threshold':
        config.queueDepthThreshold = parseInt(args[++i]);
        break;
      case '--alert-webhook':
        config.alertWebhook = args[++i];
        break;
      case '--log-file':
        config.logFile = args[++i];
        break;
      case '--metrics-file':
        config.metricsFile = args[++i];
        break;
      case '--verbose':
      case '-v':
        config.verbose = true;
        break;
      case 'status':
        config.command = 'status';
        break;
      case 'check':
        config.command = 'check';
        break;
      case '--help':
      case '-h':
        console.log(`
System Monitor for Cloudflare Workers OpenAI Queue

Usage: node monitor.js [command] [options]

Commands:
  start     Start continuous monitoring (default)
  check     Perform single check and exit
  status    Show current status report

Options:
  -u, --url <url>                    Base URL of the API (required)
  -k, --api-key <key>                API key for authentication (optional)
  -i, --interval <sec>               Check interval in seconds (default: 60)
  --response-time-threshold <ms>     Response time alert threshold (default: 5000)
  --error-rate-threshold <percent>   Error rate alert threshold (default: 5)
  --queue-depth-threshold <num>      Queue depth alert threshold (default: 100)
  --alert-webhook <url>              Webhook URL for alerts (optional)
  --log-file <path>                  Log file path (default: monitoring.log)
  --metrics-file <path>              Metrics file path (default: metrics.json)
  -v, --verbose                      Enable verbose logging
  -h, --help                         Show this help message

Examples:
  node monitor.js --url https://api.example.com
  node monitor.js --url https://api.example.com --api-key your-key --interval 30
  node monitor.js check --url https://api.example.com
  node monitor.js status --metrics-file metrics.json
`);
        process.exit(0);
        break;
    }
  }
  
  // Check environment variables
  config.baseURL = config.baseURL || process.env.API_BASE_URL;
  config.apiKey = config.apiKey || process.env.API_KEY;
  config.alertWebhook = config.alertWebhook || process.env.ALERT_WEBHOOK;
  
  if (!config.baseURL) {
    console.error('Error: Base URL is required. Use --url or set API_BASE_URL environment variable.');
    process.exit(1);
  }
  
  return config;
}

// Main execution
async function main() {
  try {
    const config = parseArgs();
    const monitor = new SystemMonitor(config);
    
    switch (config.command) {
      case 'check':
        console.log('Performing single monitoring check...');
        const result = await monitor.performCheck();
        console.log('\nCheck completed successfully');
        process.exit(0);
        break;
        
      case 'status':
        await monitor.loadMetrics();
        const status = await monitor.getStatus();
        console.log('\nCurrent Status Report:');
        console.log(JSON.stringify(status, null, 2));
        process.exit(0);
        break;
        
      case 'start':
      default:
        await monitor.start();
        break;
    }
    
  } catch (error) {
    console.error('Monitor execution failed:', error.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { SystemMonitor };