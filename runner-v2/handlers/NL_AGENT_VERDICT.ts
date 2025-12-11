import type { VerbHandler, CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { z } from "zod";

/**
 * Schema for NL_AGENT_VERDICT arguments
 */
const ArgsSchema = z.object({
  verdict: z.string().optional().describe("The verdict from the NL agent"),
  description: z.string().optional().describe("Description of the verdict"),
});

/**
 * NL_AGENT_VERDICT handler - Synthetic step for natural language test execution results
 * This is a pass-through step that doesn't perform any browser actions
 */
export class NlAgentVerdictHandler implements VerbHandler {
  readonly verb = "NL_AGENT_VERDICT";

  async execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
    try {
      // Parse and validate arguments
      const args = ArgsSchema.parse(cmd.args);

      ctx.logger.info("NL_AGENT_VERDICT: Recording verdict", {
        verdict: args.verdict,
        description: args.description
      });

      // This is a synthetic step - it always passes
      // The verdict itself is stored for reporting purposes
      return {
        id: cmd.id,
        verb: this.verb,
        status: "passed",
        store: {
          verdict: args.verdict || "",
          verdict_description: args.description || ""
        }
      };
    } catch (error) {
      ctx.logger.error("NL_AGENT_VERDICT: Handler error", { error });
      return {
        id: cmd.id,
        verb: this.verb,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

const handler = new NlAgentVerdictHandler();
export const verb = handler.verb;
export const execute = handler.execute.bind(handler);
