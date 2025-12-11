import * as Sentry from '@sentry/node';
import { nodeProfilingIntegration } from '@sentry/profiling-node';

// Note: Using console.log here intentionally because this runs before
// the application logger is initialized. Sentry init must happen first.

export function initSentry() {
  const dsn = process.env['SENTRY_DSN'];

  if (!dsn) {
    // Intentional: logger not yet available at init time
    return;
  }

  const sentryConfig: Sentry.NodeOptions = {
    dsn,

    // Performance Monitoring
    tracesSampleRate: process.env['NODE_ENV'] === 'production' ? 0.1 : 1.0,

    // Profiling
    profilesSampleRate: process.env['NODE_ENV'] === 'production' ? 0.1 : 1.0,
    integrations: [
      nodeProfilingIntegration(),
    ],

    // Environment
    environment: process.env['NODE_ENV'] || 'development',

    // Server name
    serverName: process.env['RUNNER_ID'] || 'runner-v2',

    // Configure error filtering
    beforeSend(event, hint) {
      // Filter out specific errors
      const error = hint.originalException as Error | undefined;

      // Ignore timeout errors that are expected
      if (error?.message?.includes('Timeout') && error?.message?.includes('waiting for selector')) {
        return null;
      }

      // Ignore navigation errors to localhost/dev URLs
      if (error?.message?.includes('localhost') || error?.message?.includes('127.0.0.1')) {
        return null;
      }

      return event;
    },

    // Configure transaction filtering
    beforeSendTransaction(event) {
      // Skip health check transactions
      if (event.transaction === '/health') {
        return null;
      }

      return event;
    },
  };

  // Only add release if it's defined
  const releaseVersion = process.env['RELEASE_VERSION'];
  if (releaseVersion) {
    sentryConfig.release = releaseVersion;
  }

  Sentry.init(sentryConfig);
  // Sentry initialized successfully - logged by application logger after startup
}

export function captureRunnerError(error: Error, context: Record<string, any>) {
  Sentry.withScope((scope) => {
    scope.setContext('runner', context);
    Sentry.captureException(error);
  });
}

export function captureRunnerMessage(message: string, level: Sentry.SeverityLevel = 'info', context?: Record<string, any>) {
  Sentry.withScope((scope) => {
    if (context) {
      scope.setContext('runner', context);
    }
    Sentry.captureMessage(message, level);
  });
}
