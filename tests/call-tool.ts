import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/index.js";
import { matrixClient } from "../src/client.js";

export async function callTool(
  name: string,
  args: Record<string, unknown> = {}
): Promise<string> {
  // Reset cached userId between calls
  (matrixClient as unknown as { _userId: string | null })._userId = null;

  const server = createServer();
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  const client = new Client({ name: "test-client", version: "1.0" });

  await Promise.all([
    client.connect(clientTransport),
    server.connect(serverTransport),
  ]);

  const result = await client.callTool({ name, arguments: args });

  const textParts = (result.content as Array<{ type: string; text: string }>)
    .filter((c) => c.type === "text")
    .map((c) => c.text);

  await client.close();

  if (result.isError) {
    throw new Error(textParts.join("\n"));
  }

  return textParts.join("\n");
}

export function resetClient() {
  (matrixClient as unknown as { _userId: string | null })._userId = null;
}
