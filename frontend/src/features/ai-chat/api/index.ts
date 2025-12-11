const API_BASE = "/api/v1/ai-chat";

export interface StartChatRequest {
  studio_session_id: string;
  test_id?: number;
  task_type?: string;
  goal?: string;
  base_url?: string;
  mode?: string;
  auth_module_id?: number;
}

export interface StartChatResponse {
  job_id: string;
  ws_url: string;
  message?: string;
}

export async function startChatSession(request: StartChatRequest): Promise<StartChatResponse> {
  const response = await fetch(`${API_BASE}/start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${localStorage.getItem("token") || ""}`,
    },
    body: JSON.stringify(request),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.detail || "Failed to start chat session");
  }

  return response.json();
}

export async function getChatStatus(jobId: string) {
  const response = await fetch(`${API_BASE}/${jobId}/status`, {
    headers: {
      "Authorization": `Bearer ${localStorage.getItem("token") || ""}`,
    },
  });

  if (!response.ok) {
    throw new Error("Failed to get chat status");
  }

  return response.json();
}
