import * as Sentry from '@sentry/node';

export function initSentry() {
  const dsn = process.env.SENTRY_DSN;

  if (!dsn) {
    console.log('Sentry DSN not configured, skipping Sentry initialization');
    return;
  }

  Sentry.init({
    dsn,

    // Performance Monitoring
    tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,

    // Release tracking
    release: process.env.RELEASE_VERSION,

    // Environment
    environment: process.env.NODE_ENV || 'development',

    // Server name
    serverName: process.env.RUNNER_ID || 'runner-v1',

    // Configure error filtering
    beforeSend(event, hint) {
      // Filter out specific errors
      const error = hint.originalException;

      // Ignore timeout errors that are expected
      if (error?.message?.includes('Timeout') && error?.message?.includes('waiting for selector')) {
        return null;
      }

      // Ignore navigation errors to localhost/dev URLs
      if (error?.message?.includes('localhost') || error?.message?.includes('127.0.0.1')) {
        return null;
      }

      // Ignore expected page close errors
      if (error?.message?.includes('Protocol error') && error?.message?.includes('Target closed')) {
        return null;
      }

      return event;
    },
  });

  console.log('Sentry initialized for runner v1');
}

export function captureRunnerError(error, context) {
  Sentry.withScope((scope) => {
    scope.setContext('runner', context);
    Sentry.captureException(error);
  });
}

export function captureRunnerMessage(message, level = 'info', context) {
  Sentry.withScope((scope) => {
    if (context) {
      scope.setContext('runner', context);
    }
    Sentry.captureMessage(message, level);
  });
}
