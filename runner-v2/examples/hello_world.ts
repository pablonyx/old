#!/usr/bin/env tsx
/**
 * Hello World example for Runner v2
 *
 * This example demonstrates:
 * - Connecting to the WebSocket server
 * - Executing basic commands (GOTO, TYPE, CLICK)
 * - Handling results
 * - Observing browser events
 */

import WebSocket from "ws";

const CONTROL_URL = "ws://localhost:9222/control";
const OBSERVE_URL = "ws://localhost:9222/observe";

// Helper to send commands
function sendCommand(ws: WebSocket, verb: string, args: Record<string, unknown>): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = `cmd-${Date.now()}`;

    const handler = (data: WebSocket.RawData) => {
      const result = JSON.parse(data.toString());
      if (result.id === id) {
        ws.off("message", handler);
        if (result.status === "error") {
          reject(new Error(result.error));
        } else {
          resolve(result);
        }
      }
    };

    ws.on("message", handler);

    ws.send(JSON.stringify({
      type: "execute",
      payload: { id, verb, args }
    }));
  });
}

async function runHelloWorld() {
  console.log("🚀 Starting Hello World example...\n");

  // Connect to control channel
  const control = new WebSocket(CONTROL_URL);
  await new Promise((resolve) => control.once("open", resolve));
  console.log("✅ Connected to control channel");

  // Connect to observe channel (optional, for monitoring)
  const observe = new WebSocket(OBSERVE_URL);
  await new Promise((resolve) => observe.once("open", resolve));
  console.log("✅ Connected to observe channel\n");

  // Set up observe listeners
  observe.on("message", (data) => {
    const event = JSON.parse(data.toString());
    if (event.event === "log") {
      console.log(`[Browser Log] ${event.message}`);
    }
  });

  try {
    // Step 1: Navigate to example.com
    console.log("📍 Step 1: Navigate to example.com");
    await sendCommand(control, "GOTO", {
      url: "https://example.com"
    });
    console.log("✅ Navigation complete\n");

    // Step 2: Check if page loaded correctly
    console.log("📍 Step 2: Check page title");
    await sendCommand(control, "PAGE_CHECK", {
      assertion: "title",
      expected: "Example Domain"
    });
    console.log("✅ Page title verified\n");

    // Step 3: Find and verify heading
    console.log("📍 Step 3: Check heading text");
    await sendCommand(control, "ELEMENT_CHECK", {
      selector: "h1",
      assertion: "text",
      expected: "Example Domain"
    });
    console.log("✅ Heading verified\n");

    // Step 4: Click the "More information..." link
    console.log("📍 Step 4: Click 'More information' link");
    await sendCommand(control, "CLICK", {
      selector: "a[href*='iana.org']"
    });
    console.log("✅ Link clicked\n");

    // Step 5: Wait for navigation
    console.log("📍 Step 5: Wait for page load");
    await sendCommand(control, "WAIT", {
      condition: "domcontentloaded",
      timeout: 5000
    });
    console.log("✅ Page loaded\n");

    // Step 6: Natural language action example
    console.log("📍 Step 6: Use natural language to find something");
    await sendCommand(control, "ACT_NL", {
      description: "click on the IANA logo",
      useVision: false
    });
    console.log("✅ Natural language action executed\n");

    // Step 7: Take a screenshot
    console.log("📍 Step 7: Take screenshot");
    control.send(JSON.stringify({ type: "screenshot" }));
    const screenshotData = await new Promise<string>((resolve) => {
      control.once("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "screenshot") {
          resolve(msg.data);
        }
      });
    });
    console.log(`✅ Screenshot captured (${screenshotData.length} bytes)\n`);

    // Step 8: Get execution summary
    console.log("📍 Step 8: Get execution summary");
    control.send(JSON.stringify({ type: "dumpSteps" }));
    const steps = await new Promise<any[]>((resolve) => {
      control.once("message", (data) => {
        const msg = JSON.parse(data.toString());
        if (msg.type === "steps") {
          resolve(msg.steps);
        }
      });
    });
    console.log(`✅ Total steps executed: ${steps.length}`);
    console.log(`✅ Passed: ${steps.filter(s => s.result.status === "passed").length}`);
    console.log(`✅ Failed: ${steps.filter(s => s.result.status === "error").length}\n`);

    console.log("🎉 Hello World example completed successfully!");

  } catch (error) {
    console.error("❌ Error:", error);
  } finally {
    // Clean up connections
    control.close();
    observe.close();
  }
}

// Run the example
runHelloWorld().catch(console.error);
