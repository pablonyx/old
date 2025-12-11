export const createMockStep = (overrides: any = {}) => ({
  stepId: `step-${Math.random().toString(36).substr(2, 9)}`,
  stepType: 'action',
  status: 'passed',
  duration: 1500,
  startTime: new Date().toISOString(),
  endTime: new Date(Date.now() + 1500).toISOString(),
  action: {
    type: 'click',
    selector: '#submit-button',
    target: 'Submit Button',
  },
  screenshots: {
    before: null,
    after: null,
  },
  error: null,
  ...overrides,
});

export const createMockManifest = () => ({
  runId: 'test-run-123',
  hasFrames: true,
  framesUrl: '/frames',
  stepsCount: 5,
  steps: [
    createMockStep({
      action: {
        type: 'navigate',
        url: 'https://example.com',
        description: 'Navigate to example.com',
      },
    }),
    createMockStep({
      action: {
        type: 'type',
        selector: 'input[name="email"]',
        text: 'user@example.com',
        target: 'Email field',
      },
    }),
    createMockStep({
      action: {
        type: 'type',
        selector: 'input[name="password"]',
        text: '********',
        target: 'Password field',
      },
    }),
    createMockStep({
      action: {
        type: 'click',
        selector: 'button[type="submit"]',
        target: 'Login button',
      },
    }),
    createMockStep({
      status: 'failed',
      action: {
        type: 'assert',
        assertion: 'text contains "Welcome"',
        condition: 'Element with text "Welcome" should be visible',
      },
      error: {
        message: 'Assertion failed: Expected text "Welcome" not found on page',
        type: 'AssertionError',
      },
    }),
  ],
});

export const createMockConsoleLogs = () => [
  {
    timestamp: new Date().toISOString(),
    level: 'info' as const,
    message: 'Page loaded successfully',
  },
  {
    timestamp: new Date(Date.now() + 1000).toISOString(),
    level: 'debug' as const,
    message: 'Form validation initialized',
  },
  {
    timestamp: new Date(Date.now() + 2000).toISOString(),
    level: 'warn' as const,
    message: 'Deprecated API usage detected',
    details: {
      api: 'localStorage.getItem',
      suggestion: 'Use secure storage instead',
    },
  },
  {
    timestamp: new Date(Date.now() + 3000).toISOString(),
    level: 'error' as const,
    message: 'Failed to fetch user profile',
    details: 'NetworkError: Unable to reach server at api.example.com',
  },
];

export const createMockNetworkData = () => ({
  log: {
    version: '1.2',
    creator: {
      name: 'Playwright',
      version: '1.0',
    },
    entries: [
      {
        startedDateTime: new Date().toISOString(),
        time: 234,
        request: {
          method: 'GET',
          url: 'https://api.example.com/user',
          httpVersion: 'HTTP/1.1',
          headers: [],
          queryString: [],
          cookies: [],
          headersSize: -1,
          bodySize: -1,
        },
        response: {
          status: 200,
          statusText: 'OK',
          httpVersion: 'HTTP/1.1',
          headers: [],
          cookies: [],
          content: {
            size: 1024,
            mimeType: 'application/json',
          },
          redirectURL: '',
          headersSize: -1,
          bodySize: 1024,
        },
        cache: {},
        timings: {
          blocked: 0,
          dns: -1,
          connect: -1,
          send: 0,
          wait: 230,
          receive: 4,
          ssl: -1,
        },
      },
    ],
  },
});
