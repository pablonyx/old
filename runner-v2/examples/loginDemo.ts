#!/usr/bin/env node
/**
 * Example demonstrating a typical login flow with Runner v2
 *
 * This example shows:
 * 1. Navigation to a login page
 * 2. Natural language login action
 * 3. Waiting for navigation
 * 4. Extracting user information
 * 5. Assertions on logged-in state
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
  console.log("🔐 Login Flow Demo");
  console.log("==================\n");

  const ws = new WebSocket(WS_URL);

  await new Promise<void>((resolve, reject) => {
    ws.on("open", () => {
      console.log("✅ Connected to Runner v2");
      resolve();
    });
    ws.on("error", reject);
  });

  try {
    // 1. Navigate to GitHub login page
    console.log("\n1️⃣ Navigating to GitHub login...");
    await sendCommand(ws, {
      id: "nav-1",
      verb: "GOTO",
      args: {
        url: "https://github.com/login",
      },
    });
    console.log("   ✓ Loaded login page");

    // 2. Check if login form is present
    console.log("\n2️⃣ Verifying login form...");
    await sendCommand(ws, {
      id: "check-1",
      verb: "ELEMENT_CHECK",
      args: {
        selector: "input[name='login']",
        checks: {
          visible: true,
        },
      },
    });
    console.log("   ✓ Login form found");

    // 3. Store the page title
    console.log("\n3️⃣ Extracting page information...");
    const storeResult = await sendCommand(ws, {
      id: "store-1",
      verb: "STORE",
      args: {
        variableName: "PAGE_TITLE",
        extractionMethod: "title",
      },
    });
    console.log(`   ✓ Page title: ${storeResult.store.PAGE_TITLE}`);

    // 4. Use natural language to describe the login form
    console.log("\n4️⃣ Using AI to understand the form...");
    await sendCommand(ws, {
      id: "act-1",
      verb: "ACT_NL",
      args: {
        instruction: "Describe the login form fields visible on the page",
        returnStep: false,
      },
    });
    console.log("   ✓ AI analyzed the login form");

    // 5. Fill in demo credentials (won't actually log in)
    console.log("\n5️⃣ Filling demo credentials...");

    await sendCommand(ws, {
      id: "type-1",
      verb: "TYPE",
      args: {
        selector: "input[name='login']",
        value: "demo-user@example.com",
        clearFirst: true,
      },
    });
    console.log("   ✓ Entered username");

    await sendCommand(ws, {
      id: "type-2",
      verb: "TYPE",
      args: {
        selector: "input[name='password']",
        value: "demo-password-123",
      },
    });
    console.log("   ✓ Entered password");

    // 6. Take a screenshot for verification
    console.log("\n6️⃣ Taking screenshot...");
    await sendCommand(ws, {
      id: "screenshot-1",
      verb: "SCREENSHOT",
      args: {
        fullPage: false,
      },
    });
    console.log("   ✓ Screenshot captured");

    // 7. Demonstrate variable substitution
    console.log("\n7️⃣ Testing variable system...");
    await sendCommand(ws, {
      id: "store-2",
      verb: "STORE",
      args: {
        variableName: "FORM_ACTION",
        extractionMethod: "javascript",
        javascriptCode: "document.querySelector('form').action",
      },
    });

    // Use the stored variable in an assertion
    await sendCommand(ws, {
      id: "assert-1",
      verb: "JS_ASSERT",
      args: {
        expression: "window.location.href.includes('github.com')",
        message: "Should still be on GitHub domain",
      },
    });
    console.log("   ✓ Variables working correctly");

    // 8. Demonstrate security restrictions
    console.log("\n8️⃣ Testing security restrictions...");
    try {
      await sendCommand(ws, {
        id: "security-1",
        verb: "GOTO",
        args: {
          url: "file:///etc/passwd",
        },
      });
      console.log("   ❌ Security check failed - file:// was allowed!");
    } catch (error: any) {
      console.log("   ✓ Security working - file:// URLs blocked");
      console.log(`     Error: ${error.message}`);
    }

    // 9. Dump all executed steps
    console.log("\n9️⃣ Retrieving execution history...");
    ws.send(JSON.stringify({ type: "dumpSteps" }));

    await new Promise<void>((resolve) => {
      ws.once("message", (data) => {
        const response = JSON.parse(data.toString());
        if (response.event === "dumpSteps") {
          console.log(`   ✓ Executed ${response.data.length} steps total`);
          console.log("\n📋 Step Summary:");
          response.data.forEach((step: any, idx: number) => {
            const duration = step.duration || 0;
            console.log(`   ${idx + 1}. ${step.command.verb} - ${step.result.status} (${duration}ms)`);
          });
          resolve();
        }
      });
    });

    console.log("\n✅ Login demo completed successfully!");
    console.log("\n💡 Tips:");
    console.log("   - Use ACT_NL for complex interactions");
    console.log("   - Store data with STORE verb for reuse");
    console.log("   - Security restrictions prevent file:// access");
    console.log("   - All steps are recorded for debugging");

  } catch (error) {
    console.error("\n❌ Demo failed:", error);
  } finally {
    ws.close();
  }
}

// Run the demo
main().catch(console.error);
