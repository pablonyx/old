import { BugReport } from '../hooks/useBugReports';
import { BugSummary } from '../types/video-bugs';

// Generate realistic demo bugs for the bug board
export function generateDemoBugReports(): BugReport[] {
  const now = new Date();

  return [
    {
      id: 'bug-1',
      url: 'https://demo.keystone.com/checkout',
      description: 'Submit button becomes unresponsive after rapid clicking',
      severity: 'critical',
      agent_name: 'speed-demon-01',
      reproduction_steps: [
        'Navigate to /checkout',
        'Fill in all required fields',
        'Click submit button rapidly 5 times',
        'Button becomes disabled but form never submits'
      ],
      first_seen_at: new Date(now.getTime() - 2 * 60 * 60 * 1000), // 2 hours ago
      occurrence_count: 47,
      swarm_job_id: 'swarm-123',
      created_at: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 1 * 60 * 60 * 1000)
    },
    {
      id: 'bug-2',
      url: 'https://demo.keystone.com/products?category=electronics',
      description: 'Infinite loading spinner when filtering by out-of-stock items',
      severity: 'high',
      agent_name: 'careful-reader-03',
      reproduction_steps: [
        'Go to products page',
        'Select "Electronics" category',
        'Toggle "Show out of stock" filter',
        'Page shows loading spinner indefinitely'
      ],
      first_seen_at: new Date(now.getTime() - 24 * 60 * 60 * 1000), // 1 day ago
      occurrence_count: 23,
      swarm_job_id: 'swarm-122',
      created_at: new Date(now.getTime() - 24 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 12 * 60 * 60 * 1000)
    },
    {
      id: 'bug-3',
      url: 'https://demo.keystone.com/api/cart',
      description: 'CORS error when adding items to cart from mobile Safari',
      severity: 'critical',
      agent_name: 'mobile-thumb-02',
      reproduction_steps: [
        'Open site on mobile Safari',
        'Navigate to any product',
        'Click "Add to Cart"',
        'Console shows CORS policy error'
      ],
      first_seen_at: new Date(now.getTime() - 3 * 60 * 60 * 1000), // 3 hours ago
      occurrence_count: 156,
      swarm_job_id: 'swarm-124',
      created_at: new Date(now.getTime() - 3 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 2 * 60 * 60 * 1000)
    },
    {
      id: 'bug-4',
      url: 'https://demo.keystone.com/profile/settings',
      description: 'Form validation fails silently when updating email',
      severity: 'medium',
      agent_name: 'chaos-user-04',
      reproduction_steps: [
        'Navigate to profile settings',
        'Change email to invalid format',
        'Click save',
        'No error message shown, form appears to save but doesn\'t'
      ],
      first_seen_at: new Date(now.getTime() - 48 * 60 * 60 * 1000), // 2 days ago
      occurrence_count: 8,
      swarm_job_id: 'swarm-121',
      created_at: new Date(now.getTime() - 48 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 36 * 60 * 60 * 1000)
    },
    {
      id: 'bug-5',
      url: 'https://demo.keystone.com/search',
      description: 'Search results disappear when scrolling past page 3',
      severity: 'high',
      agent_name: 'explorer-05',
      reproduction_steps: [
        'Search for "laptop"',
        'Scroll to bottom of results',
        'Click "Load more" 3 times',
        'All results vanish, empty state shown'
      ],
      first_seen_at: new Date(now.getTime() - 6 * 60 * 60 * 1000), // 6 hours ago
      occurrence_count: 34,
      swarm_job_id: 'swarm-123',
      created_at: new Date(now.getTime() - 48 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 24 * 60 * 60 * 1000)
    },
    {
      id: 'bug-6',
      url: 'https://demo.keystone.com/auth/login',
      description: 'Rate limiting triggers after only 2 login attempts',
      severity: 'high',
      agent_name: 'speed-demon-02',
      reproduction_steps: [
        'Go to login page',
        'Enter incorrect password',
        'Try again with correct password',
        'Get "Too many attempts" error'
      ],
      first_seen_at: new Date(now.getTime() - 1 * 60 * 60 * 1000), // 1 hour ago
      occurrence_count: 89,
      swarm_job_id: 'swarm-124',
      created_at: new Date(now.getTime() - 1 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 30 * 60 * 1000)
    },
    {
      id: 'bug-7',
      url: 'https://demo.keystone.com/dashboard/analytics',
      description: 'Memory leak causing browser tab crash after 5 minutes',
      severity: 'critical',
      agent_name: 'endurance-06',
      reproduction_steps: [
        'Open analytics dashboard',
        'Let it run with auto-refresh enabled',
        'Wait 5 minutes',
        'Browser tab becomes unresponsive and crashes'
      ],
      first_seen_at: new Date(now.getTime() - 12 * 60 * 60 * 1000), // 12 hours ago
      occurrence_count: 12,
      swarm_job_id: 'swarm-122',
      created_at: new Date(now.getTime() - 12 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 6 * 60 * 60 * 1000)
    },
    {
      id: 'bug-8',
      url: 'https://demo.keystone.com/products/12345',
      description: 'Image carousel shows broken images on slow connections',
      severity: 'medium',
      agent_name: 'slow-network-07',
      reproduction_steps: [
        'Throttle network to 3G speed',
        'Navigate to product detail page',
        'Image carousel shows broken image icons',
        'Images never load even after waiting'
      ],
      first_seen_at: new Date(now.getTime() - 72 * 60 * 60 * 1000), // 3 days ago
      occurrence_count: 5,
      swarm_job_id: 'swarm-120',
      created_at: new Date(now.getTime() - 72 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 48 * 60 * 60 * 1000)
    },
    {
      id: 'bug-9',
      url: 'https://demo.keystone.com/checkout/payment',
      description: 'Credit card field accepts invalid card numbers',
      severity: 'high',
      agent_name: 'validator-08',
      reproduction_steps: [
        'Proceed to payment step',
        'Enter "1234 5678 9012 3456" as card number',
        'Form accepts it as valid',
        'Payment fails at processing'
      ],
      first_seen_at: new Date(now.getTime() - 4 * 60 * 60 * 1000), // 4 hours ago
      occurrence_count: 67,
      swarm_job_id: 'swarm-124',
      created_at: new Date(now.getTime() - 4 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 3 * 60 * 60 * 1000)
    },
    {
      id: 'bug-10',
      url: 'https://demo.keystone.com/support/chat',
      description: 'Chat widget covers important page content on mobile',
      severity: 'low',
      agent_name: 'mobile-thumb-03',
      reproduction_steps: [
        'Open any page on mobile device',
        'Chat widget appears in bottom right',
        'Widget covers "Add to Cart" button',
        'No way to minimize or move widget'
      ],
      first_seen_at: new Date(now.getTime() - 36 * 60 * 60 * 1000), // 1.5 days ago
      occurrence_count: 3,
      swarm_job_id: 'swarm-121',
      created_at: new Date(now.getTime() - 36 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 24 * 60 * 60 * 1000)
    },
    {
      id: 'bug-11',
      url: 'https://demo.keystone.com/api/notifications',
      description: 'WebSocket connection drops every 30 seconds',
      severity: 'medium',
      agent_name: 'connection-monitor-09',
      reproduction_steps: [
        'Login to application',
        'Open browser console',
        'Watch network tab',
        'WebSocket disconnects and reconnects every 30s'
      ],
      first_seen_at: new Date(now.getTime() - 8 * 60 * 60 * 1000), // 8 hours ago
      occurrence_count: 28,
      swarm_job_id: 'swarm-123',
      created_at: new Date(now.getTime() - 48 * 60 * 60 * 1000),
      updated_at: new Date(now.getTime() - 24 * 60 * 60 * 1000)
    },
    {
      id: 'bug-12',
      url: 'https://demo.keystone.com/account/subscription',
      description: 'Cancel subscription button does nothing when clicked',
      severity: 'critical',
      agent_name: 'functionality-tester-10',
      reproduction_steps: [
        'Go to account subscription page',
        'Click "Cancel Subscription"',
        'Confirm in modal',
        'Nothing happens, subscription remains active'
      ],
      first_seen_at: new Date(now.getTime() - 30 * 60 * 1000), // 30 minutes ago
      occurrence_count: 18,
      swarm_job_id: 'swarm-124',
      created_at: new Date(now.getTime() - 30 * 60 * 1000),
      updated_at: new Date(now.getTime() - 15 * 60 * 1000)
    }
  ];
}

// Convert demo bugs to video bug format for the video bugs page
export function generateDemoVideoBugs(): BugSummary[] {
  const bugs = generateDemoBugReports();

  return bugs.map((bug, index) => ({
    id: bug.id,
    flow_id: `flow-${index}`,
    flow_title: getFlowTitleFromUrl(bug.url),
    timestamp: bug.first_seen_at.toISOString(),

    // Mock visual data
    thumbnail_frame: `data:image/svg+xml;base64,${btoa(generateThumbnailSvg(bug))}`,
    preview_frames: generatePreviewFrames(),
    rrweb_session_url: `/api/v1/rrweb/session/${bug.id}`,

    // Action context
    action_sequence: bug.reproduction_steps[bug.reproduction_steps.length - 1],
    failed_step_index: bug.reproduction_steps.length - 1,
    total_steps: bug.reproduction_steps.length,

    // Error details
    error_type: mapToErrorType(bug),
    error_message: bug.description,
    severity: bug.severity,

    // Network/console context
    network_error_summary: bug.description.includes('CORS') ? 'CORS - No Access-Control-Allow-Origin header' : undefined,
    console_error_count: bug.severity === 'critical' ? 5 : bug.severity === 'high' ? 3 : 1,

    // Metadata
    occurrence_count: bug.occurrence_count || 0,
    first_seen_at: bug.first_seen_at.toISOString(),
    last_seen_at: bug.first_seen_at.toISOString(),
    agent_name: bug.agent_name,
    swarm_job_id: bug.swarm_job_id
  }));
}

// Helper functions
function getFlowTitleFromUrl(url: string): string {
  const path = new URL(url).pathname;
  const flowTitles: Record<string, string> = {
    '/checkout': 'Checkout Flow',
    '/products': 'Product Browse Flow',
    '/api/cart': 'Shopping Cart Flow',
    '/profile/settings': 'Profile Update Flow',
    '/search': 'Search Flow',
    '/auth/login': 'Login Flow',
    '/dashboard/analytics': 'Analytics Dashboard Flow',
    '/checkout/payment': 'Payment Flow',
    '/support/chat': 'Support Chat Flow',
    '/account/subscription': 'Subscription Management Flow'
  };

  return Object.entries(flowTitles).find(([key]) => path.includes(key))?.[1] || 'General Flow';
}

function mapToErrorType(bug: BugReport): BugSummary['error_type'] {
  if (bug.description.includes('CORS')) return 'network_error';
  if (bug.description.includes('rate limit') || bug.description.includes('Too many')) return 'rate_limit';
  if (bug.description.includes('unresponsive') || bug.description.includes('nothing happens')) return 'ui_state_error';
  if (bug.description.includes('loading') || bug.description.includes('timeout')) return 'timeout';
  if (bug.description.includes('disappear') || bug.description.includes('vanish')) return 'element_not_found';
  return 'assertion_failed';
}

function generateThumbnailSvg(bug: BugReport): string {
  const color = bug.severity === 'critical' ? '#ef4444' :
                bug.severity === 'high' ? '#f97316' :
                bug.severity === 'medium' ? '#eab308' : '#6b7280';

  return `
    <svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#f3f4f6"/>
      <rect x="40" y="40" width="1200" height="80" fill="${color}" opacity="0.1" rx="8"/>
      <text x="640" y="85" font-family="Arial" font-size="24" fill="${color}" text-anchor="middle">
        ${bug.description.substring(0, 60)}...
      </text>
      <text x="640" y="200" font-family="Arial" font-size="18" fill="#6b7280" text-anchor="middle">
        ${bug.agent_name} - ${bug.occurrence_count} occurrences
      </text>
      <circle cx="640" cy="400" r="60" fill="${color}" opacity="0.2"/>
      <text x="640" y="410" font-family="Arial" font-size="48" fill="${color}" text-anchor="middle">!</text>
    </svg>
  `;
}

function generatePreviewFrames(): string[] {
  const frames = [];
  const steps = ['Initial State', 'User Action', 'Processing', 'Error State'];

  for (let i = 0; i < 4; i++) {
    const svg = `
      <svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
        <rect width="100%" height="100%" fill="#f9fafb"/>
        <text x="640" y="360" font-family="Arial" font-size="32" fill="#374151" text-anchor="middle">
          Step ${i + 1}: ${steps[i]}
        </text>
        <rect x="440" y="400" width="400" height="60" fill="${i === 3 ? '#ef4444' : '#3b82f6'}" opacity="0.2" rx="8"/>
      </svg>
    `;
    frames.push(`data:image/svg+xml;base64,${btoa(svg)}`);
  }

  return frames;
}
