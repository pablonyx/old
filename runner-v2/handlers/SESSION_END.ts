import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";
import { getArtifactCollector } from "../core/artifactCollector.js";
import { S3Uploader } from "../core/s3Uploader.js";

export const verb = "SESSION_END";

/**
 * Handle SESSION_END command - signals the end of a test execution session
 */
export async function execute(
  cmd: CommandPayload,
  ctx: RunnerContext,
): Promise<RunResult> {
  ctx.logger.info("[SESSION_END] Received session end signal", {
    id: cmd.id,
    runId: ctx.runId,
  });

  // Perform any cleanup if needed
  try {
    // Log final state
    ctx.logger.info("[SESSION_END] Session summary", {
      runId: ctx.runId,
      variablesStored: ctx.store.size,
      currentUrl: ctx.page.url(),
    });

    // Stop frame streaming to allow WebSocket to close cleanly
    ctx.logger.info("[SESSION_END] Stopping frame streaming");
    if (ctx.browserDriver && typeof ctx.browserDriver.stopFrameStream === 'function') {
      ctx.browserDriver.stopFrameStream();
    }

    // Wait a bit to ensure any pending navigations complete and rrweb captures them
    ctx.logger.info("[SESSION_END] Waiting for page to stabilize before collecting artifacts");
    try {
      // Wait for any pending navigation to complete
      await ctx.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {
        // Ignore timeout - just proceed
      });

      // Give rrweb a moment to capture final events
      await ctx.page.waitForTimeout(500);
    } catch (error) {
      ctx.logger.warn("[SESSION_END] Error waiting for page to stabilize", { error });
    }

    // Upload artifacts to S3
    const artifactCollector = getArtifactCollector();
    if (artifactCollector && process.env['S3_BUCKET']) {
      ctx.logger.info("[SESSION_END] Collecting and uploading artifacts to S3");
      try {
        // Get timeline with screenshots and entries (console/network events)
        const timeline = artifactCollector.getTimeline("passed");
        const timelineWithEntries = artifactCollector.getTimelineWithEntries();

        // Stop and collect rrweb events
        let rrwebEvents: any[] = [];
        if (ctx.rrwebRecorder) {
          try {
            await ctx.rrwebRecorder.stopRecording();
            // Get events from both sources - recorder and artifact collector
            const recorderEvents = ctx.rrwebRecorder.getEvents();
            const collectorEvents = artifactCollector.getRrwebEvents();

            // Combine events from both sources without deduplication
            // Multiple events can have the same timestamp in rrweb (especially for rapid DOM mutations)
            // so deduplication by timestamp would incorrectly remove valid events
            rrwebEvents = [...collectorEvents, ...recorderEvents]
              .filter(event => event && event.timestamp)
              .sort((a, b) => a.timestamp - b.timestamp);

            ctx.logger.info(`[SESSION_END] Collected ${rrwebEvents.length} rrweb events (${recorderEvents.length} from recorder, ${collectorEvents.length} from collector)`);
          } catch (error) {
            ctx.logger.error("[SESSION_END] Failed to collect rrweb events", { error });
          }
        }

        // Get console logs
        let consoleLogs = "";
        if (ctx.consoleCollector) {
          consoleLogs = ctx.consoleCollector.getNdjson();
          const logCount = ctx.consoleCollector.getLogCount();
          ctx.logger.info(`[SESSION_END] Collected ${logCount} console logs`);
        }

        // Get network HAR
        let networkHAR = null;
        if (ctx.networkCollector) {
          networkHAR = ctx.networkCollector.getHAR();
          const entryCount = ctx.networkCollector.getEntryCount();
          ctx.logger.info(`[SESSION_END] Collected ${entryCount} network entries`);
        }

        // Upload everything to S3
        const uploader = new S3Uploader(ctx.logger);
        await uploader.uploadTestArtifacts(
          ctx.runId,
          timeline,
          rrwebEvents,
          consoleLogs,
          networkHAR,
          timelineWithEntries
        );
        ctx.logger.info("[SESSION_END] All artifacts uploaded successfully");
      } catch (error) {
        ctx.logger.error("[SESSION_END] Failed to upload artifacts", {
          error: error instanceof Error ? error.message : String(error),
        });
        // Don't fail the test run due to artifact upload failure
      }
    } else {
      ctx.logger.info("[SESSION_END] Skipping artifact upload (no collector or S3 bucket)");
    }

    // Return success to acknowledge the command
    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "passed",
      store: {
        sessionEndTime: new Date().toISOString(),
        finalUrl: ctx.page.url(),
      },
    };
  } catch (error) {
    ctx.logger.error("[SESSION_END] Error during session end", {
      error: error instanceof Error ? error.message : String(error),
    });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
