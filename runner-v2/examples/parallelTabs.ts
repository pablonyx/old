#!/usr/bin/env node
/**
 * Example demonstrating parallel tab support in Runner v2
 *
 * This example shows how to:
 * 1. Open multiple tabs
 * 2. Navigate to different URLs in each tab
 * 3. Execute commands on specific tabs
 * 4. Switch between tabs
 */

import WebSocket from "ws";

const WS_URL = process.env['WS_URL'] || "ws://localhost:9222/control";

async function sendCommand(ws: WebSocket, command: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const handler = (data: Buffer) => {
      const result = JSON.parse(data.toString());
      if (result.id === command.id) {
        ws.off("message", handler);
        if (result.status === "error") {
          reject(new Error(result.error));
        } else {
          resolve(result);
        }
      }
    };

    ws.on("message", handler);
    ws.send(JSON.stringify(command));
  });
}

async function main() {
  console.log("Connecting to Runner v2...");

  const ws = new WebSocket(WS_URL);

  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => {
      console.log("Connected!");
      resolve();
    });
    ws.on("error", reject);
  });

  try {
    // Navigate to Google in the main tab (tab 0)
    console.log("\n1. Navigating to Google in main tab...");
    await sendCommand(ws, {
      id: "cmd-1",
      verb: "GOTO",
      args: { url: "https://www.google.com" },
      targetTab: 0,
    });

    // Open a new tab and navigate to GitHub
    console.log("\n2. Opening new tab for GitHub...");
    const openTabResult = await sendCommand(ws, {
      id: "cmd-2",
      verb: "OPEN_TAB",
      args: { url: "https://github.com", switchTo: true },
    });
    const githubTabId = openTabResult.store.tabId;
    console.log(`   New tab ID: ${githubTabId}`);

    // Type in GitHub search (current tab)
    console.log("\n3. Searching on GitHub...");
    await sendCommand(ws, {
      id: "cmd-3",
      verb: "TYPE",
      args: {
        selector: "input[type='text'][placeholder*='Search']",
        value: "playwright",
      },
      targetTab: githubTabId,
    });

    // Open another tab for Stack Overflow
    console.log("\n4. Opening another tab for Stack Overflow...");
    const soTabResult = await sendCommand(ws, {
      id: "cmd-4",
      verb: "OPEN_TAB",
      args: { url: "https://stackoverflow.com", switchTo: false },
    });
    const soTabId = soTabResult.store.tabId;
    console.log(`   Stack Overflow tab ID: ${soTabId}`);

    // Go back to Google tab and search
    console.log("\n5. Searching on Google (tab 0)...");
    await sendCommand(ws, {
      id: "cmd-5",
      verb: "TYPE",
      args: {
        selector: "textarea[name='q']",
        value: "Runner v2 test automation",
      },
      targetTab: 0,
    });

    // Take screenshots of all tabs
    console.log("\n6. Taking screenshots of all tabs...");
    for (const tabId of [0, githubTabId, soTabId]) {
      console.log(`   Screenshot of tab ${tabId}...`);
      await sendCommand(ws, {
        id: `screenshot-${tabId}`,
        verb: "SCREENSHOT",
        args: { fullPage: false },
        targetTab: tabId,
      });
    }

    // Dump all steps to see tab execution
    console.log("\n7. Dumping execution timeline...");
    ws.send(JSON.stringify({ type: "dumpSteps" }));

    await new Promise<void>((resolve) => {
      ws.once("message", (data) => {
        const response = JSON.parse(data.toString());
        if (response.event === "dumpSteps") {
          console.log("\nExecution Timeline:");
          response.data.forEach((step: any, idx: number) => {
            const tabInfo = step.tabId !== undefined ? ` [Tab ${step.tabId}]` : "";
            console.log(`  ${idx + 1}. ${step.command.verb}${tabInfo} - ${step.result.status}`);
          });
          resolve();
        }
      });
    });

    console.log("\n✅ Parallel tabs example completed successfully!");

  } catch (error) {
    console.error("\n❌ Error:", error);
  } finally {
    ws.close();
  }
}

// Run the example
main().catch(console.error);
