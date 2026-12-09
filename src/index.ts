#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerConversationTools } from "./tools/conversations.js";
import { registerRoomTools } from "./tools/rooms.js";
import { registerPeopleTools } from "./tools/people.js";

export function createServer(): McpServer {
  const server = new McpServer({
    name: "synapse-mcp-server",
    version: "0.2.0",
  });

  registerConversationTools(server);
  registerRoomTools(server);
  registerPeopleTools(server);

  return server;
}

async function main() {
  const transport = process.env.MCP_TRANSPORT || "stdio";
  const homeserver = process.env.MATRIX_HOMESERVER_URL || "(not set)";
  const hasToken = !!process.env.MATRIX_ACCESS_TOKEN;

  console.error(`Synapse MCP Server v0.2.0`);
  console.error(`  Transport: ${transport}`);
  console.error(`  Homeserver: ${homeserver}`);
  console.error(
    `  Access token: ${hasToken ? "configured" : "⚠️  MISSING — set MATRIX_ACCESS_TOKEN"}`
  );

  if (!hasToken) {
    console.error(
      "\n⚠️  No MATRIX_ACCESS_TOKEN provided. All API calls will fail.\n" +
        "Set it via environment variable.\n"
    );
  }

  if (transport === "http") {
    const { startHttpServer } = await import("./http.js");
    await startHttpServer(createServer);
  } else {
    const { StdioServerTransport } = await import(
      "@modelcontextprotocol/sdk/server/stdio.js"
    );
    const server = createServer();
    const stdioTransport = new StdioServerTransport();
    await server.connect(stdioTransport);
  }
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
