// Demo data for Autonomous QA feature

// Pre-defined flows for different discovery types - Keystone specific
export const DEMO_FLOWS = {
  'end-to-end': [
    {
      id: 'flow-1',
      title: 'Create and Run Test',
      description: 'Create a new test flow and execute it immediately',
      confidence_score: 0.92,
      steps_json: [
        { action: 'navigate', hint: 'Go to tests page' },
        { action: 'click', hint: 'Click on Create Test button' },
        { action: 'type', hint: 'Enter test name' },
        { action: 'add_step', hint: 'Add test steps' },
        { action: 'click', hint: 'Save and run test' },
        { action: 'assert', hint: 'Verify test execution started' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-2',
      title: 'Run Test with Scenario Table',
      description: 'Execute test with multiple variable sets from scenario table',
      confidence_score: 0.88,
      steps_json: [
        { action: 'navigate', hint: 'Go to test editor' },
        { action: 'click', hint: 'Open scenario table' },
        { action: 'type', hint: 'Add scenario variables' },
        { action: 'click', hint: 'Run all scenarios' },
        { action: 'assert', hint: 'Verify all scenarios executed' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-3',
      title: 'Scout Run Discovery',
      description: 'Launch Scout to discover new test flows automatically',
      confidence_score: 0.85,
      steps_json: [
        { action: 'navigate', hint: 'Go to QA page' },
        { action: 'click', hint: 'Click Scout Run' },
        { action: 'configure', hint: 'Set discovery parameters' },
        { action: 'click', hint: 'Start discovery' },
        { action: 'assert', hint: 'Verify Scout run started' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-9',
      title: 'QA Swarm Execution',
      description: 'Run parallel test swarm and monitor bug detection',
      confidence_score: 0.95,
      steps_json: [
        { action: 'navigate', hint: 'Go to QA page' },
        { action: 'click', hint: 'Select flows for swarm' },
        { action: 'click', hint: 'Configure swarm settings' },
        { action: 'click', hint: 'Start QA swarm' },
        { action: 'assert', hint: 'Verify swarm agents running' },
        { action: 'assert', hint: 'Monitor bug detection in real-time' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-10',
      title: 'View Test Results',
      description: 'Navigate to test results and analyze pass/fail status',
      confidence_score: 0.82,
      steps_json: [
        { action: 'navigate', hint: 'Go to test runs page' },
        { action: 'click', hint: 'Select completed test' },
        { action: 'click', hint: 'View step details' },
        { action: 'click', hint: 'Play recording' },
        { action: 'assert', hint: 'Verify recording playback works' },
        { action: 'click', hint: 'Download artifacts' },
        { action: 'assert', hint: 'Verify artifacts downloaded' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-11',
      title: 'Debug Failed Test',
      description: 'Open failed test, view recording, and identify root cause',
      confidence_score: 0.90,
      steps_json: [
        { action: 'navigate', hint: 'Go to test results' },
        { action: 'filter', hint: 'Filter by failed tests' },
        { action: 'click', hint: 'Open failed test details' },
        { action: 'click', hint: 'View error stack trace' },
        { action: 'click', hint: 'Play recording at failure point' },
        { action: 'assert', hint: 'Identify failure cause' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-12',
      title: 'Manage Test Suite',
      description: 'Create test suite, add tests, and configure settings',
      confidence_score: 0.87,
      steps_json: [
        { action: 'navigate', hint: 'Go to suites page' },
        { action: 'click', hint: 'Create new suite' },
        { action: 'type', hint: 'Enter suite name and description' },
        { action: 'click', hint: 'Add tests to suite' },
        { action: 'configure', hint: 'Set suite schedule' },
        { action: 'click', hint: 'Save suite configuration' },
        { action: 'assert', hint: 'Verify suite created successfully' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-13',
      title: 'Export Test Report',
      description: 'Generate and download test execution report',
      confidence_score: 0.89,
      steps_json: [
        { action: 'navigate', hint: 'Go to reports page' },
        { action: 'select', hint: 'Select date range' },
        { action: 'select', hint: 'Choose report format' },
        { action: 'click', hint: 'Generate report' },
        { action: 'wait', hint: 'Wait for report generation' },
        { action: 'assert', hint: 'Verify report preview' },
        { action: 'click', hint: 'Download report' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-14',
      title: 'Configure Auth Context',
      description: 'Set up authentication context for protected test flows',
      confidence_score: 0.91,
      steps_json: [
        { action: 'navigate', hint: 'Go to auth settings' },
        { action: 'click', hint: 'Add auth context' },
        { action: 'type', hint: 'Enter login credentials' },
        { action: 'click', hint: 'Test authentication' },
        { action: 'assert', hint: 'Verify auth successful' },
        { action: 'click', hint: 'Save auth context' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-15',
      title: 'Monitor Live Test Run',
      description: 'Watch real-time test execution with live browser preview',
      confidence_score: 0.84,
      steps_json: [
        { action: 'navigate', hint: 'Go to running tests' },
        { action: 'click', hint: 'Select active test run' },
        { action: 'click', hint: 'Open live preview' },
        { action: 'assert', hint: 'Verify browser stream active' },
        { action: 'click', hint: 'View test logs' },
        { action: 'click', hint: 'Pause test execution' },
        { action: 'click', hint: 'Resume test' },
        { action: 'assert', hint: 'Verify test completes' }
      ],
      scout_run_id: 'demo-scout-1',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    }
  ],
  'features': [
    {
      id: 'flow-4',
      title: 'Add Step to Test',
      description: 'Add new step to existing test flow',
      confidence_score: 0.94,
      steps_json: [
        { action: 'navigate', hint: 'Navigate to test editor' },
        { action: 'click', hint: 'Add step button' },
        { action: 'select', hint: 'Choose step type' },
        { action: 'configure', hint: 'Configure step parameters' },
        { action: 'save', hint: 'Save test changes' }
      ],
      scout_run_id: 'demo-scout-2',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-5',
      title: 'Clone Test Flow',
      description: 'Duplicate existing test for modification',
      confidence_score: 0.91,
      steps_json: [
        { action: 'navigate', hint: 'Go to tests list' },
        { action: 'click', hint: 'Select test to clone' },
        { action: 'click', hint: 'Clone test option' },
        { action: 'type', hint: 'Enter new test name' },
        { action: 'save', hint: 'Save cloned test' }
      ],
      scout_run_id: 'demo-scout-2',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-6',
      title: 'Schedule Test Run',
      description: 'Set up recurring test execution schedule',
      confidence_score: 0.87,
      steps_json: [
        { action: 'navigate', hint: 'Test scheduling page' },
        { action: 'select', hint: 'Choose test or suite' },
        { action: 'configure', hint: 'Set schedule parameters' },
        { action: 'save', hint: 'Save schedule' }
      ],
      scout_run_id: 'demo-scout-2',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    }
  ],
  'integration': [
    {
      id: 'flow-7',
      title: 'GitHub Integration Test',
      description: 'Test GitHub webhook integration for CI/CD',
      confidence_score: 0.83,
      steps_json: [
        { action: 'navigate', hint: 'Go to integrations' },
        { action: 'click', hint: 'Configure GitHub' },
        { action: 'type', hint: 'Enter webhook URL' },
        { action: 'click', hint: 'Test webhook' },
        { action: 'assert', hint: 'Verify webhook received' }
      ],
      scout_run_id: 'demo-scout-3',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    },
    {
      id: 'flow-8',
      title: 'API Key Management',
      description: 'Create and test API key for external access',
      confidence_score: 0.86,
      steps_json: [
        { action: 'navigate', hint: 'Open API settings' },
        { action: 'click', hint: 'Generate new key' },
        { action: 'copy', hint: 'Copy API key' },
        { action: 'test', hint: 'Test key with API call' },
        { action: 'verify', hint: 'Check response status' }
      ],
      scout_run_id: 'demo-scout-3',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : undefined
    }
  ]
};

// Pre-defined bugs for swarm execution - Keystone specific
export const DEMO_BUGS = [
  {
    id: 'bug-1',
    flow_id: 'flow-1',
    severity: 'critical',
    title: 'Test execution stuck in Running state',
    description: 'Test remains in "Running" state indefinitely after WebSocket connection drops',
    persona: 'impatient_tester',
    screenshot_url: '/demo/bug-1.png',
    created_at: new Date(Date.now() - 1000 * 60 * 5).toISOString() // 5 min ago
  },
  {
    id: 'bug-2',
    flow_id: 'flow-2',
    severity: 'high',
    title: 'Scenario table variables not applied',
    description: 'Variables defined in scenario table are not substituted in test steps during execution',
    persona: 'data_driven_tester',
    screenshot_url: '/demo/bug-2.png',
    created_at: new Date(Date.now() - 1000 * 60 * 3).toISOString() // 3 min ago
  },
  {
    id: 'bug-3',
    flow_id: 'flow-7',
    severity: 'medium',
    title: 'GitHub webhook fails silently',
    description: 'GitHub webhook configuration shows success but tests are not triggered on push events',
    persona: 'ci_cd_engineer',
    screenshot_url: '/demo/bug-3.png',
    created_at: new Date(Date.now() - 1000 * 60 * 2).toISOString() // 2 min ago
  },
  {
    id: 'bug-4',
    flow_id: 'flow-3',
    severity: 'high',
    title: 'Scout discovery timeout after 5 minutes',
    description: 'Scout run times out exactly at 5 minutes regardless of max_pages setting',
    persona: 'thorough_qa',
    screenshot_url: '/demo/bug-4.png',
    created_at: new Date(Date.now() - 1000 * 60 * 4).toISOString() // 4 min ago
  },
  {
    id: 'bug-5',
    flow_id: 'flow-9',
    severity: 'critical',
    title: 'QA Swarm agents not deduplicating bugs',
    description: 'Multiple swarm agents report the same bug as separate entries',
    persona: 'swarm_coordinator',
    screenshot_url: '/demo/bug-5.png',
    created_at: new Date(Date.now() - 1000 * 60 * 1).toISOString() // 1 min ago
  }
];

// Pre-defined test for flow-to-test conversion
export const DEMO_TESTS = {
  'flow-1': {
    test_name: 'Create and Run Test - E2E',
    description: 'Automated test for creating and running a new test flow',
    steps: [
      { type: 'NAVIGATE', url: '{{BASE_URL}}/tests' },
      { type: 'WAIT_FOR_ELEMENT', targetDescription: 'Create Test button', timeout: 5000 },
      { type: 'CLICK', targetDescription: 'Create Test button' },
      { type: 'TYPE', targetDescription: 'Test name input', value: 'E2E Test {{TIMESTAMP}}' },
      { type: 'TYPE', targetDescription: 'Test description textarea', value: 'Automated test flow created by Keystone' },
      { type: 'CLICK', targetDescription: 'Add step button' },
      { type: 'SELECT', targetDescription: 'Step type dropdown', value: 'NAVIGATE' },
      { type: 'TYPE', targetDescription: 'URL input', value: '{{TARGET_URL}}' },
      { type: 'CLICK', targetDescription: 'Save and run button' },
      { type: 'AI_ASSERTION', assertion: 'Test was created and execution started successfully' }
    ]
  },
  'flow-2': {
    test_name: 'Run Test with Scenario Table',
    description: 'Execute test with multiple variable sets',
    steps: [
      { type: 'NAVIGATE', url: '{{BASE_URL}}/tests/{{TEST_ID}}/edit' },
      { type: 'CLICK', targetDescription: 'Scenario table tab' },
      { type: 'CLICK', targetDescription: 'Add scenario button' },
      { type: 'TYPE', targetDescription: 'Variable name input', value: 'username' },
      { type: 'TYPE', targetDescription: 'Variable value input', value: '{{SCENARIO_USERNAME}}' },
      { type: 'CLICK', targetDescription: 'Add another variable' },
      { type: 'TYPE', targetDescription: 'Variable name input 2', value: 'password' },
      { type: 'TYPE', targetDescription: 'Variable value input 2', value: '{{SCENARIO_PASSWORD}}' },
      { type: 'CLICK', targetDescription: 'Run all scenarios button' },
      { type: 'AI_ASSERTION', assertion: 'All scenario variations executed successfully' }
    ]
  },
  'flow-4': {
    test_name: 'Add Step to Test',
    description: 'Test for adding new steps to existing test flow',
    steps: [
      { type: 'NAVIGATE', url: '{{BASE_URL}}/tests/{{TEST_ID}}/edit' },
      { type: 'CLICK', targetDescription: 'Add step button' },
      { type: 'SELECT', targetDescription: 'Step type selector', value: 'CLICK' },
      { type: 'TYPE', targetDescription: 'Target description input', value: 'Submit button' },
      { type: 'CLICK', targetDescription: 'Save step' },
      { type: 'CLICK', targetDescription: 'Save test button' },
      { type: 'WAIT_FOR_ELEMENT', targetDescription: 'Test saved successfully message' },
      { type: 'AI_ASSERTION', assertion: 'Step added successfully to test flow' }
    ]
  },
  'default': {
    test_name: 'Generated Test',
    description: 'Test generated from discovered flow',
    steps: [
      { type: 'NAVIGATE', url: '{{BASE_URL}}' },
      { type: 'AI_ASSERTION', assertion: 'Application loaded successfully' }
    ]
  }
};

// Helper to simulate delays
export const simulateDelay = (): Promise<void> => {
  // const delay = Math.random() * (max - min) + min;
  return Promise.resolve();
  // return new Promise(resolve => setTimeout(resolve, delay));
};

// Helper to get random subset of items
export const getRandomSubset = <T>(items: T[], count: number): T[] => {
  const shuffled = [...items].sort(() => 0.5 - Math.random());
  return shuffled.slice(0, Math.min(count, items.length));
};
