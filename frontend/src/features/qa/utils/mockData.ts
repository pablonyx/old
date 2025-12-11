import {
  BugReportRead,
  BugSeverityEnum,
  BugEvidenceTypeEnum,
  FlowWithMetrics,
  ScoutRunRead,
  ScoutRunStatus,
  SwarmJobRead,
  SwarmJobStatusEnum
} from '@/generated';
import { addDays, subDays, subHours } from 'date-fns';

// Helper to generate random IDs
const generateId = () => Math.random().toString(36).substring(2, 15);

// Helper to pick random item from array
const pickRandom = <T>(array: T[]): T => array[Math.floor(Math.random() * array.length)];

// Mock flow names and descriptions - Delphi-specific flows
const flowTemplates = [
  { name: 'Personalize Delphi Page', description: 'Use Personalize Page modal and verify Delphi page updates correctly' },
  { name: 'View Conversations and Notifications', description: 'Navigate to conversations, ensure messages and notifications load properly' },
  { name: 'Verify Chat Anonymization', description: 'Confirm anonymization is correctly applied to chat transcripts' },
  { name: 'Configure Website Integration', description: 'Set up and validate website integration functionality' },
  { name: 'Test Meeting Integration', description: 'Configure meeting integration and verify connection' },
  { name: 'Chat with Delphi AI', description: 'Interact with Delphi and verify responses match expected behavior' },
  { name: 'Configure Email Notifications', description: 'Set up and verify email notification delivery' },
  { name: 'Create and Trigger Delphi Action', description: 'Create an action, trigger it manually, verify results match intended behavior' },
  { name: 'Edit Actions via Composer', description: 'Use action composer to edit and save actions, then execute them' },
  { name: 'Set Up Alert Rules', description: 'Configure alert conditions and verify trigger behavior' },
  { name: 'Test Conversation Search', description: 'Search through conversations and verify results accuracy' },
  { name: 'Manage Delphi Settings', description: 'Navigate settings, update configurations, verify changes persist' },
  { name: 'Review Analytics Dashboard', description: 'Access analytics, verify metrics display correctly' },
  { name: 'Export Conversation History', description: 'Export conversations and verify data completeness' },
  { name: 'Configure Access Permissions', description: 'Set user permissions and verify access controls' },
  { name: 'Test Multi-language Support', description: 'Switch languages and verify UI updates correctly' },
  { name: 'Validate API Integration', description: 'Test API endpoints and verify response formats' },
  { name: 'Monitor System Performance', description: 'Check performance metrics and response times' },
  { name: 'Test Bulk Operations', description: 'Perform bulk actions on conversations or settings' },
  { name: 'Verify Data Retention Policies', description: 'Confirm data retention rules are applied correctly' }
];

// High-quality bug descriptions specific to Delphi flows
const bugDescriptions = {
  element_not_found: [
    'Option+S keyboard shortcut fails to save Actions in the composer',
    'Recent conversations list loads indefinitely when accessed from admin page until manual refresh',
    'Confusion: Clicking "My Delphi" unexpectedly redirects to Pricing page instead of dashboard',
  ],
  network_error: [
    'Option+S keyboard shortcut fails to save Actions in the composer',
    'Recent conversations list loads indefinitely when accessed from admin page until manual refresh',
    'Confusion: Clicking "My Delphi" unexpectedly redirects to Pricing page instead of dashboard',
  ],
  assertion_failed: [
    'Option+S keyboard shortcut fails to save Actions in the composer',
    'Recent conversations list loads indefinitely when accessed from admin page until manual refresh',
    'Confusion: Clicking "My Delphi" unexpectedly redirects to Pricing page instead of dashboard',
  ],
  timeout: [
    'Option+S keyboard shortcut fails to save Actions in the composer',
    'Recent conversations list loads indefinitely when accessed from admin page until manual refresh',
    'Confusion: Clicking "My Delphi" unexpectedly redirects to Pricing page instead of dashboard',
  ]
};

// Mock URLs - Delphi app URLs
const mockUrls = [
  'https://app.delphi.com/dashboard',
  'https://app.delphi.com/conversations',
  'https://app.delphi.com/conversations/123',
  'https://app.delphi.com/actions',
  'https://app.delphi.com/actions/composer',
  'https://app.delphi.com/settings/personalize',
  'https://app.delphi.com/settings/notifications',
  'https://app.delphi.com/analytics',
  'https://app.delphi.com/admin/users',
  'https://app.delphi.com/integrations/website'
];

// Generate mock flows
export function generateMockFlows(): FlowWithMetrics[] {
  const flows: FlowWithMetrics[] = [];

  for (const template of flowTemplates) {
    const createdAt = subDays(new Date(), Math.floor(Math.random() * 30));
    const hasRun = Math.random() > 0.3;

    flows.push({
      id: generateId(),
      title: template.name,
      description: template.description,
      created_at: createdAt,
      step_count: Math.floor(Math.random() * 15) + 3,
      source_test_ids: [Math.floor(Math.random() * 100) + 1],
      last_run_at: hasRun ? subHours(new Date(), Math.floor(Math.random() * 48)) : null,
      success_rate: hasRun ? 0.6 + Math.random() * 0.4 : null, // 0.6 to 1.0
      avg_duration_ms: hasRun ? Math.floor(Math.random() * 60000) + 10000 : null // 10-70 seconds
    });
  }

  return flows;
}

// Generate mock scout runs
export function generateMockScoutRuns(count: number = 10): ScoutRunRead[] {
  const runs: ScoutRunRead[] = [];
  const statuses = [
    ScoutRunStatus.Completed,
    ScoutRunStatus.Failed,
    ScoutRunStatus.Running
  ];

  for (let i = 0; i < count; i++) {
    const status = pickRandom(statuses);
    const createdAt = subHours(new Date(), Math.floor(Math.random() * 72));
    const isComplete = status === ScoutRunStatus.Completed || status === ScoutRunStatus.Failed;

    runs.push({
      id: generateId(),
      organization_id: 1,
      entry_url: pickRandom(mockUrls),
      status,
      pages_discovered: Math.floor(Math.random() * 50) + 5,
      events_captured: Math.floor(Math.random() * 1000) + 100,
      max_pages: 100,
      log_url: isComplete ? `https://s3.example.com/logs/scout-${generateId()}.log` : null,
      error_message: status === ScoutRunStatus.Failed ? 'Scout run failed due to navigation timeout' : null,
      started_at: createdAt,
      ended_at: isComplete ? addDays(createdAt, Math.floor(Math.random() * 2)) : null,
      created_at: createdAt,
      updated_at: createdAt
    });
  }

  return runs.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
}

// Generate mock swarm jobs
export function generateMockSwarmJobs(count: number = 10): SwarmJobRead[] {
  const jobs: SwarmJobRead[] = [];
  const statuses = [
    SwarmJobStatusEnum.Finished,
    SwarmJobStatusEnum.Failed,
    SwarmJobStatusEnum.Running
  ];

  for (let i = 0; i < count; i++) {
    const status = pickRandom(statuses);
    const createdAt = subHours(new Date(), Math.floor(Math.random() * 48));
    const isComplete = status === SwarmJobStatusEnum.Finished || status === SwarmJobStatusEnum.Failed;

    jobs.push({
      id: generateId(),
      organization_id: 1,
      suite_id: Math.floor(Math.random() * 3) + 1,
      base_url: pickRandom(mockUrls),
      agent_count: Math.floor(Math.random() * 5) + 3,
      status,
      flow_ids: isComplete ? Array.from({length: Math.floor(Math.random() * 10) + 5}, () => generateId()) : null,
      page_catalog: null,
      started_at: createdAt,
      finished_at: isComplete ? addDays(createdAt, Math.floor(Math.random() * 1)) : null,
      created_at: createdAt,
      updated_at: createdAt,
      bug_reports: []
    });
  }

  return jobs.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
}

// Generate high-quality, recent bugs tied to specific flows
export function generateMockBugs(count: number = 5): BugReportRead[] {
  const bugs: BugReportRead[] = [];
  const severities = [BugSeverityEnum.Medium, BugSeverityEnum.High, BugSeverityEnum.Critical];
  const errorTypes = Object.keys(bugDescriptions);
  const mockFlows = generateMockFlows();

  for (let i = 0; i < count; i++) {
    const errorType = pickRandom(errorTypes);
    const description = pickRandom(bugDescriptions[errorType as keyof typeof bugDescriptions]);
    const severity = pickRandom(severities);
    const firstSeen = subHours(new Date(), Math.floor(Math.random() * 48));
    const linkedFlow = mockFlows[i % mockFlows.length];

    bugs.push({
      id: generateId(),
      swarm_job_id: generateId(),
      suite_id: Math.floor(Math.random() * 3) + 1,
      flow_id: linkedFlow.id,
      agent_name: `qa-agent-${(i % 3) + 1}`,
      url: `https://app.withkeystone.com/qa`,
      description,
      severity,
      occurrence_count: Math.floor(Math.random() * 5) + 1,
      error_type: errorType,
      reproduction_steps: [
        `Open Keystone`,
        `Navigate to flow`,
        `Bug occurs: ${description}`
      ],
      first_seen_at: firstSeen,
      created_at: firstSeen,
      updated_at: firstSeen,
      bug_evidence: [{
        id: generateId(),
        bug_report_id: generateId(),
        type: BugEvidenceTypeEnum.Console,
        url: '',
        meta: {
          level: 'error',
          message: 'Error occurred',
          timestamp: firstSeen.toISOString()
        },
        created_at: firstSeen
      }]
    });
  }

  return bugs;
}

// Helper to check if mock data is enabled
export function isMockDataEnabled(): boolean {
  // Only show mock data in development, never in production
  return process.env.NODE_ENV !== 'production';
}
