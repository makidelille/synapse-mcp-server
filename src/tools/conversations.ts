import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { matrixClient } from "../client.js";
import { randomUUID } from "node:crypto";

export function registerConversationTools(server: McpServer) {
  server.tool(
    "send_message",
    "Send a message to a room or person. Accepts a room name, alias (#...), room ID (!...), or a person's display name / user ID (@...).",
    {
      to: z
        .string()
        .describe(
          'Who or where to send the message. Can be a room name ("General"), alias (#general:server), room ID (!abc:server), display name ("Alice"), or user ID (@alice:server).'
        ),
      message: z.string().describe("The message text to send"),
      html: z
        .string()
        .optional()
        .describe("Optional HTML-formatted version of the message"),
    },
    async ({ to, message, html }) => {
      let roomId: string;
      let context: string;

      if (to.startsWith("@")) {
        roomId = await matrixClient.getOrCreateDmRoom(to);
        context = `DM to ${to}`;
      } else if (to.startsWith("!") || to.startsWith("#")) {
        roomId = await matrixClient.resolveRoomTarget(to);
        context = `room ${to}`;
      } else {
        const dmRoom = await matrixClient.findRoomWithUser(to);
        if (dmRoom && (dmRoom.is_direct || dmRoom.member_count === 2)) {
          roomId = dmRoom.room_id;
          context = `DM to ${to} (${dmRoom.name || dmRoom.room_id})`;
        } else {
          const namedRoom = await matrixClient.findRoomByName(to);
          if (namedRoom) {
            roomId = namedRoom.room_id;
            context = `room "${namedRoom.name}"`;
          } else {
            throw new Error(
              `Could not find a room or person matching "${to}". Try using a room ID (!...), alias (#...), or exact user ID (@...).`
            );
          }
        }
      }

      const txnId = randomUUID();
      const content: Record<string, unknown> = {
        msgtype: "m.text",
        body: message,
      };
      if (html) {
        content.format = "org.matrix.custom.html";
        content.formatted_body = html;
      }

      const data = await matrixClient.request<{ event_id: string }>({
        method: "PUT",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${txnId}`,
        body: content,
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Message sent to ${context} (event: ${data.event_id})`,
          },
        ],
      };
    }
  );

  server.tool(
    "reply_to",
    "Reply to a specific message. Use event_id and room_id from a previous read_messages call.",
    {
      room_id: z.string().describe("Room ID (!...) from read_messages output"),
      event_id: z.string().describe("Event ID ($...) of the message to reply to"),
      message: z.string().describe("Your reply text"),
    },
    async ({ room_id, event_id, message }) => {
      const txnId = randomUUID();

      const data = await matrixClient.request<{ event_id: string }>({
        method: "PUT",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(room_id)}/send/m.room.message/${txnId}`,
        body: {
          msgtype: "m.text",
          body: message,
          "m.relates_to": {
            "m.in_reply_to": { event_id },
          },
        },
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Reply sent (event: ${data.event_id})`,
          },
        ],
      };
    }
  );

  server.tool(
    "react",
    "React to a message with an emoji. Use event_id and room_id from a previous read_messages call.",
    {
      room_id: z.string().describe("Room ID (!...) from read_messages output"),
      event_id: z.string().describe("Event ID ($...) of the message to react to"),
      emoji: z.string().describe("The emoji reaction (e.g. 👍, ❤️, 🎉)"),
    },
    async ({ room_id, event_id, emoji }) => {
      const txnId = randomUUID();

      await matrixClient.request({
        method: "PUT",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(room_id)}/send/m.reaction/${txnId}`,
        body: {
          "m.relates_to": {
            rel_type: "m.annotation",
            event_id,
            key: emoji,
          },
        },
      });

      return {
        content: [
          { type: "text" as const, text: `Reacted with ${emoji}` },
        ],
      };
    }
  );

  server.tool(
    "read_messages",
    "Read recent messages from a room or conversation with a person",
    {
      from: z
        .string()
        .describe(
          'Room name, alias, ID, or person name/ID to read messages from'
        ),
      count: z
        .number()
        .optional()
        .default(20)
        .describe("Number of messages to read (default 20)"),
    },
    async ({ from, count }) => {
      let roomId: string;
      let label: string;

      if (from.startsWith("@")) {
        const room = await matrixClient.findRoomWithUser(from);
        if (!room)
          throw new Error(`No conversation found with ${from}`);
        roomId = room.room_id;
        label = `DM with ${from}`;
      } else if (from.startsWith("!") || from.startsWith("#")) {
        roomId = await matrixClient.resolveRoomTarget(from);
        label = from;
      } else {
        const dm = await matrixClient.findRoomWithUser(from);
        if (dm && (dm.is_direct || dm.member_count === 2)) {
          roomId = dm.room_id;
          label = `DM with ${from}`;
        } else {
          const namedRoom = await matrixClient.findRoomByName(from);
          if (namedRoom) {
            roomId = namedRoom.room_id;
            label = `"${namedRoom.name}"`;
          } else {
            throw new Error(
              `Could not find a room or person matching "${from}".`
            );
          }
        }
      }

      const data = await matrixClient.request<{
        chunk: Array<{
          type: string;
          sender: string;
          content: Record<string, unknown>;
          origin_server_ts: number;
          event_id: string;
        }>;
      }>({
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages`,
        query: { dir: "b", limit: count },
      });

      const messages = matrixClient.formatMessages(data.chunk).reverse();

      if (messages.length === 0) {
        return {
          content: [
            { type: "text" as const, text: `No messages found in ${label}.` },
          ],
        };
      }

      const formatted = messages
        .map((m) => `[${m.time}] ${m.sender}: ${m.body}  (event: ${m.event_id})`)
        .join("\n");

      return {
        content: [
          {
            type: "text" as const,
            text: `Last ${messages.length} messages from ${label} (room: ${roomId}):\n\n${formatted}`,
          },
        ],
      };
    }
  );

  server.tool(
    "search_messages",
    "Search for messages containing specific text, optionally in a specific room or conversation",
    {
      query: z.string().describe("Text to search for"),
      in: z
        .string()
        .optional()
        .describe(
          "Optional: limit search to a room name, alias, ID, or person"
        ),
      count: z.number().optional().default(10).describe("Max results"),
    },
    async ({ query, in: scope, count }) => {
      const filter: Record<string, unknown> = {};

      if (scope) {
        let roomId: string | undefined;
        if (scope.startsWith("!") || scope.startsWith("#")) {
          roomId = await matrixClient.resolveRoomTarget(scope);
        } else {
          const room =
            (await matrixClient.findRoomWithUser(scope)) ||
            (await matrixClient.findRoomByName(scope));
          roomId = room?.room_id;
        }
        if (roomId) filter.rooms = [roomId];
      }

      const data = await matrixClient.request<{
        search_categories: {
          room_events: {
            results: Array<{
              result: {
                event_id: string;
                sender: string;
                content: Record<string, unknown>;
                origin_server_ts: number;
                room_id: string;
              };
            }>;
            count: number;
          };
        };
      }>({
        method: "POST",
        path: "/_matrix/client/v3/search",
        body: {
          search_categories: {
            room_events: {
              search_term: query,
              filter: { ...filter, limit: count },
              order_by: "recent",
            },
          },
        },
      });

      const results =
        data.search_categories.room_events.results.map((r) => ({
          sender: r.result.sender,
          time: matrixClient.formatTimestamp(r.result.origin_server_ts),
          body: r.result.content.body as string,
          room_id: r.result.room_id,
          event_id: r.result.event_id,
        }));

      if (results.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No messages found matching "${query}".`,
            },
          ],
        };
      }

      const formatted = results
        .map((r) => `[${r.time}] ${r.sender} in ${r.room_id}: ${r.body}`)
        .join("\n");

      return {
        content: [
          {
            type: "text" as const,
            text: `Found ${data.search_categories.room_events.count} results for "${query}":\n\n${formatted}`,
          },
        ],
      };
    }
  );

  server.tool(
    "delete_message",
    "Delete (redact) a message from a room",
    {
      room: z.string().describe("Room name, alias, or ID"),
      event_id: z.string().describe("Event ID of the message to delete"),
      reason: z.string().optional().describe("Reason for deletion"),
    },
    async ({ room, event_id, reason }) => {
      const roomId = await matrixClient.resolveRoomTarget(room);
      const txnId = randomUUID();

      await matrixClient.request({
        method: "PUT",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/redact/${encodeURIComponent(event_id)}/${txnId}`,
        body: reason ? { reason } : {},
      });

      return {
        content: [
          { type: "text" as const, text: "Message deleted." },
        ],
      };
    }
  );

  server.tool(
    "mark_as_read",
    "Mark all messages in a room as read",
    {
      room: z.string().describe("Room name, alias, ID, or person name"),
    },
    async ({ room }) => {
      let roomId: string;
      if (room.startsWith("!") || room.startsWith("#")) {
        roomId = await matrixClient.resolveRoomTarget(room);
      } else {
        const found =
          (await matrixClient.findRoomWithUser(room)) ||
          (await matrixClient.findRoomByName(room));
        if (!found) throw new Error(`Could not find "${room}".`);
        roomId = found.room_id;
      }

      const data = await matrixClient.request<{
        chunk: Array<{ event_id: string }>;
      }>({
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages`,
        query: { dir: "b", limit: 1 },
      });

      if (data.chunk.length > 0) {
        const lastEventId = data.chunk[0].event_id;
        await matrixClient.request({
          method: "POST",
          path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/receipt/m.read/${encodeURIComponent(lastEventId)}`,
          body: {},
        });
        await matrixClient.request({
          method: "POST",
          path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/read_markers`,
          body: {
            "m.fully_read": lastEventId,
            "m.read": lastEventId,
          },
        });
      }

      return {
        content: [
          { type: "text" as const, text: `Marked as read.` },
        ],
      };
    }
  );
}
