import type { Logger } from "../core/context.js";

interface BackendClientConfig {
  baseUrl?: string;
  apiKey?: string;
  logger: Logger;
}

interface AIAssertRequest {
  html: string;
  screenshot?: string;
  assertion: string;
  viewport?: any;
  highlightSelector?: string;
}

interface AIAssertResponse {
  passed: boolean;
  reasoningPath: string;
  confidence?: number;
}

interface EmailInboxResponse {
  full_address: string;
  inbox_name: string;
  organization_id: number;
}

interface EmailMessage {
  id: string;
  subject: string;
  from: string;
  to: string;
  body: string;
  html?: string;
  receivedAt: string;
  attachments?: Array<{ name: string; size: number; type: string }>;
}

interface AIExecuteObjectiveRequest {
  objective: string;
  session_id: string;
  current_url: string;
  dom_snapshot: string | Record<string, any>;
  screenshot_base64?: string;
  page_text?: string;
  include_visual_context?: boolean;
  max_attempts?: number;
  timeout?: number;
  cost_limit?: number;
  lock_success_path?: boolean;
  mode?: string;
  verifyOnce?: boolean;
  step_id?: string;  // ID of the step for substep association
}

interface AIExecuteObjectiveResponse {
  success: boolean;
  actions: Array<{
    verb: string;
    args: Record<string, any>;
    reasoning: string;
    confidence: number;
  }>;
  thinking_process: string[];
  substeps: any[];
  total_cost: number;
  error?: string;
}

export class BackendClient {
  private baseUrl: string;
  private apiKey: string | undefined;
  private logger: Logger;

  constructor(config: BackendClientConfig) {
    // Handle Docker environment mapping
    const backendUrl = config.baseUrl || process.env['BACKEND_URL'] || "http://localhost:8000";
    this.baseUrl = backendUrl === "http://localhost:8000" ? "http://host.docker.internal:8000" : backendUrl;
    this.apiKey = config.apiKey || process.env['RUNNER_API_KEY'];
    this.logger = config.logger;
  }

  /**
   * Generic request method for backend API calls
   */
  private async request<T>({
    method = "GET",
    path,
    body,
    headers = {}
  }: {
    method?: string;
    path: string;
    body?: any;
    headers?: Record<string, string>;
  }): Promise<T> {
    const url = `${this.baseUrl}${path}`;

    // Build headers
    const requestHeaders: Record<string, string> = {
      "accept": "application/json",
      ...headers
    };

    // Add content-type for JSON body
    if (body && typeof body === "object") {
      requestHeaders["content-type"] = "application/json";
    }

    // Add API key authentication if available
    if (this.apiKey) {
      requestHeaders["X-Runner-API-Key"] = this.apiKey;
    } else {
      this.logger.warn("No RUNNER_API_KEY configured - making unauthenticated request");
    }

    // Build request options
    const options: RequestInit = {
      method,
      headers: requestHeaders
    };

    // Add body if provided
    if (body) {
      options.body = typeof body === "object" ? JSON.stringify(body) : body;
    }

    this.logger.debug(`Backend request: ${method} ${path}`, {
      hasApiKey: !!this.apiKey
    });

    // Make request
    const res = await fetch(url, options);

    if (!res.ok) {
      const text = await res.text();
      const errorMsg = `Backend request failed: ${method} ${path} - HTTP ${res.status}: ${text}`;
      this.logger.error(errorMsg, {
        status: res.status,
        statusText: res.statusText,
        responseText: text.substring(0, 500)
      });
      throw new Error(errorMsg);
    }

    // Parse JSON response
    const result = await res.json();
    return result as T;
  }

  /**
   * Enhanced AI assertion call supporting multimodal validation
   */
  async aiAssert(request: AIAssertRequest): Promise<AIAssertResponse> {
    this.logger.info("Calling AI assertion API", {
      hasScreenshot: !!request.screenshot,
      assertion: request.assertion
    });

    return this.request<AIAssertResponse>({
      method: "POST",
      path: "/api/v1/ai/assert",
      body: request
    });
  }

  /**
   * Create a new email inbox
   */
  async createEmailInbox(request: { inbox_name: string; organization_id: number; custom_email?: string }): Promise<EmailInboxResponse> {
    this.logger.info("Creating email inbox", request);

    return this.request<EmailInboxResponse>({
      method: "POST",
      path: "/api/v1/runner/test-emails/inboxes",
      body: request
    });
  }

  /**
   * Get emails for a specific inbox
   */
  async getEmailMessages(emailAddress: string): Promise<EmailMessage[]> {
    this.logger.info("Fetching email messages", { emailAddress });

    return this.request<EmailMessage[]>({
      method: "GET",
      path: `/api/email/inbox/${encodeURIComponent(emailAddress)}/messages`
    });
  }

  /**
   * Execute natural language objective
   */
  async executeObjective(request: AIExecuteObjectiveRequest): Promise<AIExecuteObjectiveResponse> {
    this.logger.info("Executing AI objective", {
      objective: request.objective,
      hasScreenshot: !!request.screenshot_base64,
      session_id: request.session_id,
      step_id: request.step_id,
      mode: request.mode,
      has_step_id: !!request.step_id
    });

    return this.request<AIExecuteObjectiveResponse>({
      method: "POST",
      path: "/api/v1/ai/execute-objective",
      body: request
    });
  }

  /**
   * Report a bug during test execution
   */
  async reportBug(request: {
    description: string;
    screenshot?: string;
    html?: string;
    error?: string;
    stepId?: string;
    testId?: string;
  }): Promise<{ success: boolean; bugId?: string }> {
    this.logger.info("Reporting bug", { description: request.description });

    return this.request<{ success: boolean; bugId?: string }>({
      method: "POST",
      path: "/api/v1/bugs",
      body: request
    });
  }
}

/**
 * Create a backend client instance
 */
export function createBackendClient(logger: Logger): BackendClient {
  return new BackendClient({ logger });
}
