// Video-First Bug Tracking Types

export interface BugSummary {
  // Core identification
  id: string;
  flow_id?: string;
  flow_title?: string;
  timestamp: string;

  // Visual data
  thumbnail_frame: string; // Base64 or URL to the error moment screenshot
  preview_frames: string[]; // 3-4 key frames for hover preview
  rrweb_session_url: string; // Full recording

  // Action context
  action_sequence: string; // Simplified: "Clicked login 5x → Button disabled"
  failed_step_index: number;
  total_steps: number;

  // Error details
  error_type: 'element_not_found' | 'network_error' | 'timeout' | 'assertion_failed' | 'ui_state_error' | 'rate_limit';
  error_message: string;
  severity: 'low' | 'medium' | 'high' | 'critical';

  // Network/console context (summary only)
  network_error_summary?: string; // e.g., "429 Too Many Requests"
  console_error_count: number;

  // Metadata
  occurrence_count: number;
  first_seen_at: string;
  last_seen_at: string;
  agent_name: string;
  swarm_job_id: string;
}

export interface BugDetail extends BugSummary {
  // Full rrweb data
  rrweb_events: any[]; // Full rrweb event array

  // Complete action history with timing and reasoning
  steps: Array<{
    index: number;
    type: string;
    selector?: string;
    value?: string;
    timestamp: number;
    duration_ms: number;
    reasoning?: string; // From runner-v2
    success: boolean;
  }>;

  // Full network/console logs
  network_requests: Array<{
    timestamp: number;
    method: string;
    url: string;
    status: number;
    duration_ms: number;
    error?: string;
    request_headers?: Record<string, string>;
    response_headers?: Record<string, string>;
    request_body?: any;
    response_body?: any;
  }>;

  console_logs: Array<{
    timestamp: number;
    level: 'log' | 'info' | 'warn' | 'error';
    message: string;
    stack?: string;
  }>;

  // DOM state snapshots
  dom_snapshots: Array<{
    timestamp: number;
    html: string;
    description: string; // e.g., "Before click", "After API response"
  }>;

  // Analysis
  natural_language_summary: string; // Generated from reasoning traces
  expected_behavior: string;
  actual_behavior: string;
  reproduction_yaml: string;
  similar_bugs: Array<{
    id: string;
    similarity_score: number;
    description: string;
  }>;

  // Visual analysis
  visual_changes: Array<{
    timestamp: number;
    description: string; // e.g., "Button changed from enabled to disabled"
    before_image?: string;
    after_image?: string;
  }>;
}

// Configuration for bug grid display
export interface BugGridConfig {
  thumbnailSize: 'small' | 'medium' | 'large';
  previewOnHover: boolean;
  groupBy: 'severity' | 'error_type' | 'flow' | 'time';
  sortBy: 'recent' | 'severity' | 'occurrences';
}

// Timeline marker for rrweb player
export interface TimelineMarker {
  timestamp: number;
  type: 'action' | 'error' | 'network' | 'console';
  label: string;
  color: string;
  isError?: boolean;
}

// Context panel tab data
export interface ContextPanelData {
  network: {
    requests: BugDetail['network_requests'];
    errorCount: number;
    totalDuration: number;
  };
  console: {
    logs: BugDetail['console_logs'];
    errorCount: number;
    warningCount: number;
  };
  dom: {
    snapshots: BugDetail['dom_snapshots'];
    currentSnapshot?: BugDetail['dom_snapshots'][0];
  };
}

// Demo bug templates for different error types
export const BUG_DEMO_TEMPLATES = {
  rate_limit: {
    error_type: 'rate_limit' as const,
    action_sequence: 'Clicked login button 5x → 429 Too Many Requests',
    network_error_summary: '429 Too Many Requests - Rate limit exceeded',
    severity: 'high' as const,
    console_error_count: 1
  },
  element_not_found: {
    error_type: 'element_not_found' as const,
    action_sequence: 'Selected country → Waited for states → Element "#state-dropdown" not found',
    network_error_summary: '500 Internal Server Error - /api/states',
    severity: 'critical' as const,
    console_error_count: 3
  },
  ui_state_error: {
    error_type: 'ui_state_error' as const,
    action_sequence: 'Hovered tooltip → Moved mouse away → Tooltip remained visible',
    severity: 'low' as const,
    console_error_count: 0
  },
  network_error: {
    error_type: 'network_error' as const,
    action_sequence: 'Added item to cart → CORS error on /api/cart',
    network_error_summary: 'CORS - No Access-Control-Allow-Origin header',
    severity: 'critical' as const,
    console_error_count: 5
  }
};
