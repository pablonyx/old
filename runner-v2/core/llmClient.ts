import Anthropic from "@anthropic-ai/sdk";

export interface LLMClient {
  chooseElement(candidates: any[], description: string): Promise<number | null>;
  evaluateWaitCondition(params: WaitEvaluationParams): Promise<WaitEvaluationResult>;
}

export interface WaitEvaluationParams {
  condition: string;
  pageContent: string;
  screenshot?: string;
  recentSteps: string[];
  elapsedTime: number;
  previousEvaluations: WaitEvaluationResult[];
}

export interface WaitEvaluationResult {
  conditionMet: boolean;
  suggestedWaitMs: number;
  reasoning: string;
  observations: string[];
  confidence: number;
}

class AnthropicClient implements LLMClient {
  private client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async chooseElement(candidates: any[], description: string): Promise<number | null> {
    try {
      // Build a detailed prompt for element selection
      const candidateList = candidates.map((c, i) => {
        const elementType = c.tagName.toUpperCase();
        const role = c.role ? ` (role=${c.role})` : '';
        const text = c.text || c.name || '';
        const score = c.score ? ` [score: ${c.score.toFixed(2)}]` : '';
        return `${i}: <${elementType}>${role} - "${text.substring(0, 50)}${text.length > 50 ? '...' : ''}" - ${c.selector}${score}`;
      }).join('\n');

      const prompt = `I need to find an element matching this description: "${description}"

Here are the candidates found on the page:
${candidateList}

Important guidelines:
- If looking for a "button", prefer actual <button> elements or elements with role="button" over other elements
- If looking for a "button", avoid selecting <form> elements unless no actual buttons are available
- Consider both the text content and element type
- The score shown is a rough relevance indicator, but use your judgment
- For ambiguous cases, prefer elements that users would naturally interact with

Respond with just the index number (0-${candidates.length - 1}) of the best matching element.`;

      const response = await this.client.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 10,
        temperature: 0,
        messages: [{ role: "user", content: prompt }]
      });

      const content = response.content[0];
      if (!content || content.type !== 'text') {
        return null;
      }

      const index = parseInt(content.text.trim(), 10);

      if (!isNaN(index) && index >= 0 && index < candidates.length) {
        return index;
      }

      return null;
    } catch (error) {
      console.error("Claude element selection failed:", error);
      return null;
    }
  }

  async evaluateWaitCondition(params: WaitEvaluationParams): Promise<WaitEvaluationResult> {
    try {
      const tool = {
        name: "evaluate_wait_condition",
        description: "Evaluate if a wait condition has been met and determine next wait time",
        input_schema: {
          type: "object" as const,
          properties: {
            conditionMet: {
              type: "boolean",
              description: "Whether the wait condition has been satisfied"
            },
            suggestedWaitMs: {
              type: "number",
              description: "Milliseconds to wait before next check (1000-5000)",
              minimum: 1000,
              maximum: 5000
            },
            reasoning: {
              type: "string",
              description: "Explanation of the current state and decision"
            },
            observations: {
              type: "array",
              items: { type: "string" },
              description: "Key observations about the page state"
            },
            confidence: {
              type: "number",
              description: "Confidence in the evaluation (0.0-1.0)",
              minimum: 0,
              maximum: 1
            }
          },
          required: ["conditionMet", "suggestedWaitMs", "reasoning", "observations", "confidence"]
        }
      };

      const messages: any[] = [{
        role: "user",
        content: this.buildWaitEvaluationPrompt(params)
      }];

      // Add screenshot if provided
      if (params.screenshot) {
        messages[0].content = [
          { type: "text", text: this.buildWaitEvaluationPrompt(params) },
          {
            type: "image",
            source: {
              type: "base64",
              media_type: "image/png",
              data: params.screenshot
            }
          }
        ];
      }

      const response = await this.client.messages.create({
        model: "claude-sonnet-4-20250514",
        max_tokens: 1024,
        temperature: 0,
        tools: [tool],
        tool_choice: { type: "tool", name: "evaluate_wait_condition" },
        messages
      });

      // Extract tool use response
      const toolUse = response.content.find((c: any) => c.type === 'tool_use') as any;
      if (toolUse && toolUse.name === 'evaluate_wait_condition') {
        return toolUse.input as WaitEvaluationResult;
      }

      // Fallback
      return {
        conditionMet: false,
        suggestedWaitMs: 2000,
        reasoning: "Failed to evaluate condition",
        observations: [],
        confidence: 0
      };
    } catch (error) {
      console.error("Wait condition evaluation failed:", error);
      return {
        conditionMet: false,
        suggestedWaitMs: 2000,
        reasoning: `Evaluation error: ${error}`,
        observations: [],
        confidence: 0
      };
    }
  }

  private buildWaitEvaluationPrompt(params: WaitEvaluationParams): string {
    const { condition, pageContent, recentSteps, elapsedTime, previousEvaluations } = params;

    let prompt = `Evaluate if this wait condition has been met: "${condition}"

Time elapsed: ${elapsedTime}ms

Recent test steps:
${recentSteps.length > 0 ? recentSteps.join('\n') : 'No recent steps'}`;

    if (previousEvaluations.length > 0) {
      prompt += `\n\nPrevious evaluations:
${previousEvaluations.map((e, i) => `${i + 1}. ${e.reasoning} (waited ${e.suggestedWaitMs}ms)`).join('\n')}`;
    }

    prompt += `\n\nCurrent page content:
${pageContent}

Analyze the page state and determine:
1. Has the condition been met?
2. What do you observe on the page?
3. If waiting more, how long should we wait?

Consider:
- Loading indicators (spinners, "Loading...", progress bars)
- Dynamic content updates
- Error messages
- Network activity indicators
- The context from previous steps
- Whether the page seems stable or still changing

Be specific in your observations and reasoning.`;

    return prompt;
  }
}

export function createLLMClient(): LLMClient | null {
  const apiKey = process.env['ANTHROPIC_API_KEY'];
  if (!apiKey) {
    console.warn("[LLM] ANTHROPIC_API_KEY not set, LLM element selection disabled");
    console.warn("[LLM] Available env vars:", Object.keys(process.env).filter(k => k.includes('ANTHROPIC') || k.includes('API')));
    return null;
  }

  // Creating Anthropic client
  return new AnthropicClient(apiKey);
}
