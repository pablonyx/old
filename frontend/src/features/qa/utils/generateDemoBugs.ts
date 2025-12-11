import { BugSummary, BugDetail, BUG_DEMO_TEMPLATES } from '../types/video-bugs';

// Simple utility functions to replace random
const randomInt = (min: number, max: number) => Math.floor(Math.random() * (max - min + 1)) + min;
const randomFloat = (min: number, max: number) => Math.random() * (max - min) + min;
const randomElement = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
const randomUUID = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
  const r = Math.random() * 16 | 0;
  const v = c === 'x' ? r : (r & 0x3 | 0x8);
  return v.toString(16);
});
const randomEmail = () => `user${randomInt(1000, 9999)}@example.com`;
const randomDate = (daysAgo: number) => {
  const date = new Date();
  date.setDate(date.getDate() - Math.random() * daysAgo);
  return date;
};

// Generate base64 placeholder images
function generatePlaceholderImage(text: string, color: string): string {
  // This would normally use canvas or actual screenshots
  // For demo purposes, we'll return a data URL placeholder
  const svg = `
    <svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="${color}"/>
      <text x="50%" y="50%" font-family="Arial" font-size="24" fill="white" text-anchor="middle" dominant-baseline="middle">
        ${text}
      </text>
    </svg>
  `;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

// Generate mock rrweb events
function generateMockRrwebEvents(stepCount: number, errorAtStep: number): any[] {
  const events: any[] = [];
  const startTime = Date.now() - 60000; // Start 1 minute ago

  // Initial full snapshot
  events.push({
    type: 2, // FullSnapshot
    data: {
      node: {
        type: 0,
        childNodes: [],
        id: 1
      },
      initialOffset: { top: 0, left: 0 }
    },
    timestamp: startTime
  });

  // Generate incremental snapshots for each step
  for (let i = 0; i < stepCount; i++) {
    const stepTime = startTime + (i * 3000); // 3 seconds per step

    // Mouse move
    events.push({
      type: 3, // IncrementalSnapshot
      data: {
        source: 2, // MouseMove
        positions: [{
          x: randomInt(100, 1000),
          y: randomInt(100, 600),
          timeOffset: 0
        }]
      },
      timestamp: stepTime
    });

    // Click or type event
    if (i === errorAtStep) {
      // Error event
      events.push({
        type: 3,
        data: {
          source: 6, // Log
          level: 'error',
          payload: ['Element not found', 'Cannot read property of undefined']
        },
        timestamp: stepTime + 1000
      });
    } else {
      // Normal interaction
      events.push({
        type: 3,
        data: {
          source: 2, // MouseInteraction
          type: 2, // Click
          x: randomInt(100, 1000),
          y: randomInt(100, 600)
        },
        timestamp: stepTime + 1000
      });
    }
  }

  return events;
}

// Generate network requests
function generateNetworkRequests(errorType: string, failedStep: number): BugDetail['network_requests'] {
  const requests: BugDetail['network_requests'] = [];
  const baseTime = Date.now() - 50000;

  // Normal requests
  for (let i = 0; i < 5; i++) {
    requests.push({
      timestamp: baseTime + (i * 5000),
      method: randomElement(['GET', 'POST', 'PUT']),
      url: randomElement([
        '/api/users',
        '/api/products',
        '/api/auth/session',
        '/api/cart',
        '/api/checkout'
      ]),
      status: 200,
      duration_ms: randomInt(50, 300)
    });
  }

  // Add error requests based on type
  if (errorType === 'network_error') {
    requests.push({
      timestamp: baseTime + (failedStep * 3000),
      method: 'POST',
      url: '/api/cart',
      status: 0,
      duration_ms: 0,
      error: 'CORS Error: No Access-Control-Allow-Origin header'
    });
  } else if (errorType === 'rate_limit') {
    requests.push({
      timestamp: baseTime + (failedStep * 3000),
      method: 'POST',
      url: '/api/auth/login',
      status: 429,
      duration_ms: 15,
      error: 'Too Many Requests',
      response_headers: {
        'X-RateLimit-Limit': '5',
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': '1640995200'
      }
    });
  } else if (errorType === 'element_not_found') {
    requests.push({
      timestamp: baseTime + (failedStep * 3000),
      method: 'GET',
      url: '/api/states?country=US',
      status: 500,
      duration_ms: 523,
      error: 'Internal Server Error'
    });
  }

  return requests;
}

// Generate console logs
function generateConsoleLogs(errorType: string, failedStep: number): BugDetail['console_logs'] {
  const logs: BugDetail['console_logs'] = [];
  const baseTime = Date.now() - 50000;

  // Normal logs
  logs.push({
    timestamp: baseTime,
    level: 'info',
    message: 'Application initialized'
  });

  logs.push({
    timestamp: baseTime + 5000,
    level: 'log',
    message: 'User interaction detected'
  });

  // Error logs based on type
  if (errorType === 'element_not_found') {
    logs.push({
      timestamp: baseTime + (failedStep * 3000),
      level: 'error',
      message: 'Cannot find element with selector #state-dropdown',
      stack: `Error: Cannot find element with selector #state-dropdown
    at waitForElement (utils.js:45:11)
    at async selectState (form.js:123:5)
    at async handleCountryChange (form.js:98:3)`
    });
    logs.push({
      timestamp: baseTime + (failedStep * 3000) + 100,
      level: 'error',
      message: 'Uncaught TypeError: Cannot read property \'value\' of null'
    });
    logs.push({
      timestamp: baseTime + (failedStep * 3000) + 200,
      level: 'warn',
      message: 'Form submission failed due to missing required fields'
    });
  } else if (errorType === 'network_error') {
    for (let i = 0; i < 5; i++) {
      logs.push({
        timestamp: baseTime + (failedStep * 3000) + (i * 100),
        level: 'error',
        message: `Access to fetch at 'https://api.example.com/cart' from origin 'http://localhost:3000' has been blocked by CORS policy`
      });
    }
  } else if (errorType === 'rate_limit') {
    logs.push({
      timestamp: baseTime + (failedStep * 3000),
      level: 'error',
      message: 'API Error: Rate limit exceeded. Please try again later.'
    });
  }

  return logs;
}

// Generate DOM snapshots
function generateDomSnapshots(steps: number, failedStep: number): BugDetail['dom_snapshots'] {
  const snapshots: BugDetail['dom_snapshots'] = [];
  const baseTime = Date.now() - 50000;

  for (let i = 0; i <= failedStep; i++) {
    const isError = i === failedStep;
    snapshots.push({
      timestamp: baseTime + (i * 3000),
      description: isError ? 'At error state' : `After step ${i + 1}`,
      html: isError ?
        '<div class="form-container"><select id="country">...</select><!-- Missing #state-dropdown --></div>' :
        '<div class="form-container"><select id="country">...</select><select id="state-dropdown">...</select></div>'
    });
  }

  return snapshots;
}

// Generate test steps
function generateTestSteps(template: any, stepCount: number, failedStep: number): BugDetail['steps'] {
  const steps: BugDetail['steps'] = [];
  const actions = ['CLICK', 'TYPE', 'SELECT', 'WAIT', 'ASSERT'];

  for (let i = 0; i < stepCount; i++) {
    const isFailedStep = i === failedStep;
    steps.push({
      index: i,
      type: randomElement(actions),
      selector: randomElement(['#button', '.submit', '[data-testid="login"]', 'text=Continue']),
      value: i % 2 === 0 ? randomEmail() : undefined,
      timestamp: Date.now() - 50000 + (i * 3000),
      duration_ms: isFailedStep ? randomInt(5000, 10000) : randomInt(100, 500),
      reasoning: isFailedStep ?
        `Waiting for element that should appear after ${template.action_sequence.split(' → ')[0]}` :
        `Performing action to ${randomElement(['navigate', 'fill form', 'submit', 'verify state'])}`,
      success: !isFailedStep
    });
  }

  return steps;
}

// Generate visual changes
function generateVisualChanges(errorType: string): BugDetail['visual_changes'] {
  const changes: BugDetail['visual_changes'] = [];

  if (errorType === 'ui_state_error') {
    changes.push({
      timestamp: Date.now() - 30000,
      description: 'Tooltip remained visible after mouse leave',
      before_image: generatePlaceholderImage('Tooltip Hidden', '#1f2937'),
      after_image: generatePlaceholderImage('Tooltip Still Visible', '#ef4444')
    });
  } else if (errorType === 'rate_limit') {
    changes.push({
      timestamp: Date.now() - 20000,
      description: 'Login button changed from enabled to disabled',
      before_image: generatePlaceholderImage('Login Button Enabled', '#10b981'),
      after_image: generatePlaceholderImage('Login Button Disabled', '#6b7280')
    });
  }

  return changes;
}

// Generate a single bug summary
export function generateBugSummary(template: typeof BUG_DEMO_TEMPLATES[keyof typeof BUG_DEMO_TEMPLATES]): BugSummary {
  const id = randomUUID();
  const stepCount = randomInt(5, 15);
  const failedStep = randomInt(3, stepCount - 1);

  return {
    id,
    flow_id: randomUUID(),
    flow_title: randomElement([
      'User Registration Flow',
      'Checkout Process',
      'Product Search',
      'Account Settings Update',
      'Password Reset Flow'
    ]),
    timestamp: randomDate(7).toISOString(),

    // Visual data
    thumbnail_frame: generatePlaceholderImage(`Error: ${template.error_type}`, '#ef4444'),
    preview_frames: [
      generatePlaceholderImage('Step 1: Initial State', '#1f2937'),
      generatePlaceholderImage('Step 2: User Action', '#3b82f6'),
      generatePlaceholderImage('Step 3: Loading', '#f59e0b'),
      generatePlaceholderImage(`Step 4: ${template.error_type}`, '#ef4444')
    ],
    rrweb_session_url: `/api/v1/rrweb/session/${id}`,

    // Action context
    action_sequence: template.action_sequence,
    failed_step_index: failedStep,
    total_steps: stepCount,

    // Error details
    error_type: template.error_type,
    error_message: randomElement([
      `Failed to ${template.action_sequence.split(' → ')[1]}`,
      `Error: ${'network_error_summary' in template ? template.network_error_summary : 'Operation failed'}`,
      `Timeout waiting for ${template.action_sequence.split(' → ')[0]}`
    ]),
    severity: template.severity,

    // Network/console context
    network_error_summary: 'network_error_summary' in template ? template.network_error_summary : undefined,
    console_error_count: template.console_error_count,

    // Metadata
    occurrence_count: randomInt(1, 50),
    first_seen_at: randomDate(14).toISOString(),
    last_seen_at: randomDate(1).toISOString(),
    agent_name: randomElement(['Explorer-1', 'Navigator-2', 'Scout-3', 'Pathfinder-4']),
    swarm_job_id: randomUUID()
  };
}

// Generate a detailed bug
export function generateBugDetail(summary: BugSummary): BugDetail {
  const template = BUG_DEMO_TEMPLATES[summary.error_type as keyof typeof BUG_DEMO_TEMPLATES];

  return {
    ...summary,

    // Full rrweb data
    rrweb_events: generateMockRrwebEvents(summary.total_steps, summary.failed_step_index),

    // Complete action history
    steps: generateTestSteps(template, summary.total_steps, summary.failed_step_index),

    // Full network/console logs
    network_requests: generateNetworkRequests(summary.error_type, summary.failed_step_index),
    console_logs: generateConsoleLogs(summary.error_type, summary.failed_step_index),

    // DOM snapshots
    dom_snapshots: generateDomSnapshots(summary.total_steps, summary.failed_step_index),

    // Analysis
    natural_language_summary: `The test failed at step ${summary.failed_step_index + 1} of ${summary.total_steps}. ${
      summary.error_type === 'rate_limit' ?
        'The user attempted to login multiple times in quick succession, triggering the rate limiter. The API returned a 429 status code indicating that the request limit has been exceeded.' :
      summary.error_type === 'element_not_found' ?
        'After selecting a country, the test expected a state dropdown to appear but it was not found in the DOM. This appears to be caused by a failed API call to load the states.' :
      summary.error_type === 'network_error' ?
        'A CORS error prevented the application from making a cross-origin request to the API. The browser blocked the request due to missing Access-Control-Allow-Origin headers.' :
      'The UI element did not behave as expected, remaining in an incorrect state after user interaction.'
    }`,

    expected_behavior: template.error_type === 'element_not_found' ?
      'State dropdown should appear after country selection' :
      template.error_type === 'rate_limit' ?
      'User should be able to attempt login within reasonable limits' :
      template.error_type === 'network_error' ?
      'API requests should complete successfully with proper CORS headers' :
      'UI elements should respond correctly to user interactions',

    actual_behavior: summary.action_sequence.split(' → ')[1],

    reproduction_yaml: `name: Reproduce ${summary.error_type}
steps:
  - type: NAVIGATE
    url: "{{BASE_URL}}"
  - type: CLICK
    targetDescription: "${summary.action_sequence.split(' → ')[0].split(' ')[1]}"
  - type: WAIT
    seconds: 2
  - type: ASSERT
    assertion: "Element should be ${summary.error_type === 'element_not_found' ? 'present' : 'in correct state'}"`,

    similar_bugs: [
      {
        id: randomUUID(),
        similarity_score: randomFloat(0.7, 0.95),
        description: randomElement([
          'Similar error in different flow',
          'Same element not found in another test',
          'Related API failure pattern'
        ])
      }
    ],

    visual_changes: generateVisualChanges(summary.error_type)
  };
}

// Generate demo bug dataset
export function generateDemoBugs(count: number = 20): BugSummary[] {
  const bugs: BugSummary[] = [];
  const templates = Object.values(BUG_DEMO_TEMPLATES);

  for (let i = 0; i < count; i++) {
    const template = templates[i % templates.length];
    const bug = generateBugSummary(template);

    // Vary occurrence patterns
    if (i % 3 === 0) {
      bug.occurrence_count = randomInt(10, 100);
      bug.severity = 'critical';
    }

    // Add some recent bugs
    if (i < 5) {
      bug.last_seen_at = randomDate(0.1).toISOString();
    }

    bugs.push(bug);
  }

  // Sort by last seen (most recent first)
  return bugs.sort((a, b) =>
    new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime()
  );
}

// Helper to get detailed bug
export function getDemoBugDetail(bugId: string, summaries: BugSummary[]): BugDetail | null {
  const summary = summaries.find(b => b.id === bugId);
  if (!summary) return null;

  return generateBugDetail(summary);
}
