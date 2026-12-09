import express, { Request, Response } from "express";
import cors from "cors";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";

type ServerFactory = () => McpServer;

export async function startHttpServer(createServer: ServerFactory) {
  const app = express();
  const port = parseInt(process.env.MCP_PORT || "3100", 10);
  const enableAuth = !!process.env.MCP_AUTH_TOKEN;
  const authToken = process.env.MCP_AUTH_TOKEN;

  app.use(cors());
  app.use(express.json());

  if (enableAuth) {
    app.use("/mcp", (req, res, next) => {
      const header = req.headers.authorization;
      if (!header || header !== `Bearer ${authToken}`) {
        res.status(401).json({
          jsonrpc: "2.0",
          error: { code: -32001, message: "Unauthorized" },
          id: null,
        });
        return;
      }
      next();
    });
  }

  const sessions = new Map<
    string,
    { server: McpServer; transport: StreamableHTTPServerTransport }
  >();

  app.post("/mcp", async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    const existing = sessionId ? sessions.get(sessionId) : undefined;

    if (existing) {
      await existing.transport.handleRequest(req, res, req.body);
      return;
    }

    if (sessionId && !existing) {
      res.status(404).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Session not found" },
        id: null,
      });
      return;
    }

    if (!isInitializeRequest(req.body)) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Bad Request: first request must be an initialize request",
        },
        id: null,
      });
      return;
    }

    const server = createServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: () => crypto.randomUUID(),
    });

    transport.onclose = () => {
      const sid = transport.sessionId;
      if (sid) sessions.delete(sid);
    };

    await server.connect(transport);

    const sid = transport.sessionId;
    if (sid) {
      sessions.set(sid, { server, transport });
    }

    await transport.handleRequest(req, res, req.body);
  });

  app.get("/mcp", async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    const existing = sessionId ? sessions.get(sessionId) : undefined;

    if (!existing) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "No valid session ID provided" },
        id: null,
      });
      return;
    }

    await existing.transport.handleRequest(req, res);
  });

  app.delete("/mcp", async (req: Request, res: Response) => {
    const sessionId = req.headers["mcp-session-id"] as string | undefined;
    const existing = sessionId ? sessions.get(sessionId) : undefined;

    if (!existing) {
      res.status(404).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Session not found" },
        id: null,
      });
      return;
    }

    await existing.transport.handleRequest(req, res);
    sessions.delete(sessionId!);
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      server: "synapse-mcp-server",
      version: "0.1.0",
      sessions: sessions.size,
    });
  });

  app.listen(port, "0.0.0.0", () => {
    console.error(`HTTP MCP server listening on http://0.0.0.0:${port}/mcp`);
    console.error(`Health check: http://0.0.0.0:${port}/health`);
    if (enableAuth) {
      console.error(`Auth: Bearer token required`);
    } else {
      console.error(
        `Auth: DISABLED — set MCP_AUTH_TOKEN to enable bearer auth`
      );
    }
  });
}
