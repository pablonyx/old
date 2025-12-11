"use client";

import React, { useState } from "react";
import { Button } from "@/shared/ui/button";
import { Textarea } from "@/shared/ui/textarea";
import { Input } from "@/shared/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { Bot, Sparkles, AlertCircle } from "lucide-react";
import { ChatInterface } from "@/features/ai-chat/components";
import { startChatSession } from "@/features/ai-chat/api";
import { toast } from "sonner";
import { BasicLoader } from "@/shared/ui/loader";

interface AiAgentPanelProps {
  studioSessionId: string;
  baseUrl?: string;
  authModuleId?: number;
}

export default function AiAgentPanel({
  studioSessionId,
  baseUrl = "",
  authModuleId,
}: AiAgentPanelProps) {
  const [goal, setGoal] = useState("");
  const [mode, setMode] = useState("test_generation");
  const [isGenerating, setIsGenerating] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleStartGeneration = async () => {
    if (!goal.trim()) {
      toast.error("Please enter a test goal");
      return;
    }

    setIsGenerating(true);
    setError(null);

    try {
      const response = await startChatSession({
        studio_session_id: studioSessionId,
        task_type: "test_generation",
        goal: goal.trim(),
        base_url: baseUrl,
        mode,
        auth_module_id: authModuleId,
      });

      setJobId(response.job_id);
      toast.success("AI test generation started!");
    } catch (err: any) {
      setError(err.message || "Failed to start test generation");
      toast.error(err.message || "Failed to start test generation");
    } finally {
      setIsGenerating(false);
    }
  };

  if (jobId) {
    // Show chat interface once generation has started
    return (
      <div className="h-full flex flex-col">
        <div className="border-b p-3 bg-gray-50 dark:bg-gray-900">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-purple-600" />
            <h3 className="font-medium">AI Test Generation</h3>
          </div>
          <p className="text-xs text-muted-foreground mt-1">{goal}</p>
        </div>
        <div className="flex-1">
          <ChatInterface
            studioSessionId={studioSessionId}
            onClose={() => {
              setJobId(null);
              setGoal("");
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-2xl mx-auto">
      <div className="space-y-6">
        {/* Header */}
        <div className="text-center">
          <div className="flex justify-center mb-4">
            <div className="p-3 bg-purple-100 dark:bg-purple-900/30 rounded-full">
              <Bot className="w-8 h-8 text-purple-600" />
            </div>
          </div>
          <h2 className="text-2xl font-bold mb-2">AI Test Generator</h2>
          <p className="text-muted-foreground">
            Describe what you want to test and let AI create the test steps for you
          </p>
        </div>

        {/* Form */}
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-2">
              What would you like to test?
            </label>
            <Textarea
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Example: Test the login flow with invalid credentials and verify error messages are shown correctly"
              className="min-h-[100px]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-2">Generation Mode</label>
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="test_generation">
                  <div>
                    <div className="font-medium">Standard Test</div>
                    <div className="text-xs text-muted-foreground">
                      Create a comprehensive end-to-end test
                    </div>
                  </div>
                </SelectItem>
                <SelectItem value="edge_case">
                  <div>
                    <div className="font-medium">Edge Case Testing</div>
                    <div className="text-xs text-muted-foreground">
                      Find bugs and test edge cases
                    </div>
                  </div>
                </SelectItem>
                <SelectItem value="recon">
                  <div>
                    <div className="font-medium">Page Discovery</div>
                    <div className="text-xs text-muted-foreground">
                      Explore and catalog all pages
                    </div>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {baseUrl && (
            <div>
              <label className="block text-sm font-medium mb-2">Base URL</label>
              <Input value={baseUrl} disabled className="bg-gray-50" />
            </div>
          )}
        </div>

        {/* Error display */}
        {error && (
          <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
            <div className="flex gap-2">
              <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0" />
              <p className="text-sm text-red-800 dark:text-red-200">{error}</p>
            </div>
          </div>
        )}

        {/* Action button */}
        <Button
          onClick={handleStartGeneration}
          disabled={isGenerating || !goal.trim()}
          className="w-full"
          size="lg"
        >
          {isGenerating ? (
            <>
              <BasicLoader size={16} className="mr-2" />
              Starting AI Generation...
            </>
          ) : (
            <>
              <Sparkles className="w-5 h-5 mr-2" />
              Generate Test
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
