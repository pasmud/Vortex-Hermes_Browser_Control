/**
 * Test client for Hermes Bridge.
 *
 * Usage:
 *   node dist/test-client.js status
 *   node dist/test-client.js execute "Open https://example.com and tell me the page title"
 *   node dist/test-client.js stop
 *
 * Environment:
 *   BRIDGE_URL  - Base URL (default: http://localhost:38401)
 *   AUTH_TOKEN  - Auth token (default: none)
 */

const BRIDGE_URL = process.env.BRIDGE_URL ?? "http://localhost:38401";
const AUTH_TOKEN = process.env.AUTH_TOKEN ?? "";

async function request(path: string, method: string = "GET", body?: unknown): Promise<unknown> {
  const url = `${BRIDGE_URL}${path}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (AUTH_TOKEN) headers["X-Auth-Token"] = AUTH_TOKEN;

  const response = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json();
  return data;
}

async function main() {
  const command = process.argv[2];
  const args = process.argv.slice(3);

  switch (command) {
    case "status": {
      const result = await request("/api/status");
      console.log("Bridge status:", JSON.stringify(result, null, 2));
      break;
    }

    case "execute": {
      const task = args[0];
      if (!task) {
        console.error("Usage: test-client execute <task description>");
        process.exit(1);
      }
      console.log(`Executing: "${task}"`);
      console.log("Waiting for result (may take a while)...\n");

      const result = await request("/api/execute", "POST", {
        task,
        timeout_ms: 120000,
      });
      console.log("Result:", JSON.stringify(result, null, 2));
      break;
    }

    case "stop": {
      const result = await request("/api/stop", "POST");
      console.log("Stop:", JSON.stringify(result, null, 2));
      break;
    }

    default:
      console.log("Hermes Bridge Test Client");
      console.log("");
      console.log("Usage:");
      console.log("  node dist/test-client.js status");
      console.log('  node dist/test-client.js execute "Open https://example.com"');
      console.log("  node dist/test-client.js stop");
      console.log("");
      console.log("Environment:");
      console.log("  BRIDGE_URL  - Base URL (default: http://localhost:38401)");
      console.log("  AUTH_TOKEN  - Auth token");
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
