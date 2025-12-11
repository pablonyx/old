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
    release: process.env.RELEASE_VERSION || process.env.npm_package_version,

    // Environment
    environment: process.env.NODE_ENV || 'development',

    // Server name
    serverName: 'keystone-cli',

    // Configure error filtering
    beforeSend(event, hint) {
      // Filter out specific errors
      const error = hint.originalException;

      // Ignore user cancellation errors
      if (error?.message?.includes('User cancelled') ||
          error?.message?.includes('User force closed')) {
        return null;
      }

      // Ignore authentication errors (these are expected)
      if (error?.message?.includes('Authentication failed') ||
          error?.message?.includes('Invalid token')) {
        return null;
      }

      return event;
    },
  });

  console.log('Sentry initialized for keystone-cli');
}

export function captureCliError(error: Error, context: Record<string, any>) {
  Sentry.withScope((scope) => {
    scope.setContext('cli', context);
    Sentry.captureException(error);
  });
}

export function captureCliMessage(message: string, level: Sentry.SeverityLevel = 'info', context?: Record<string, any>) {
  Sentry.withScope((scope) => {
    if (context) {
      scope.setContext('cli', context);
    }
    Sentry.captureMessage(message, level);
  });
}
