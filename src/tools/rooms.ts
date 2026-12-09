import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { matrixClient } from "../client.js";

export function registerRoomTools(server: McpServer) {
  server.tool(
    "list_rooms",
    "List all rooms I've joined, with their names, topics, and member counts",
    {
      filter: z
        .enum(["all", "direct", "groups"])
        .optional()
        .default("all")
        .describe(
          "Filter: 'all' (default), 'direct' (DMs only), 'groups' (group rooms only)"
        ),
    },
    async ({ filter }) => {
      const rooms = await matrixClient.getAllRooms();

      let filtered = rooms;
      if (filter === "direct") {
        filtered = rooms.filter(
          (r) => r.is_direct || r.member_count === 2
        );
      } else if (filter === "groups") {
        filtered = rooms.filter(
          (r) => !r.is_direct && r.member_count > 2
        );
      }

      if (filtered.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text:
                filter === "all"
                  ? "You haven't joined any rooms."
                  : `No ${filter === "direct" ? "direct message" : "group"} rooms found.`,
            },
          ],
        };
      }

      const lines = filtered.map((r) => {
        const name = r.name || "(unnamed)";
        const type = r.is_direct || r.member_count === 2 ? "DM" : "Group";
        const members =
          r.member_count <= 5
            ? r.members.map((m) => m.displayname || m.user_id).join(", ")
            : `${r.member_count} members`;
        const topic = r.topic ? ` — ${r.topic}` : "";
        return `• [${type}] ${name}${topic} (${members})`;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `${filtered.length} rooms:\n\n${lines.join("\n")}`,
          },
        ],
      };
    }
  );

  server.tool(
    "find_room",
    "Find a room by name, topic, or by the name of a person in it",
    {
      query: z
        .string()
        .describe(
          "Room name, topic keyword, or person name/user ID to find"
        ),
    },
    async ({ query }) => {
      const rooms = await matrixClient.getAllRooms();
      const q = query.toLowerCase();

      const matches = rooms.filter((r) => {
        if (r.name?.toLowerCase().includes(q)) return true;
        if (r.topic?.toLowerCase().includes(q)) return true;
        return r.members.some(
          (m) =>
            m.user_id.toLowerCase().includes(q) ||
            m.displayname?.toLowerCase().includes(q)
        );
      });

      if (matches.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No rooms found matching "${query}".`,
            },
          ],
        };
      }

      const lines = matches.map((r) => {
        const name = r.name || "(unnamed)";
        const type = r.is_direct || r.member_count === 2 ? "DM" : "Group";
        const members = r.members
          .map((m) => m.displayname || m.user_id)
          .join(", ");
        return `• [${type}] ${name} — ${members}\n  ID: ${r.room_id}`;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Found ${matches.length} room(s) matching "${query}":\n\n${lines.join("\n\n")}`,
          },
        ],
      };
    }
  );

  server.tool(
    "room_info",
    "Get detailed information about a specific room",
    {
      room: z.string().describe("Room name, alias, or ID"),
    },
    async ({ room }) => {
      const roomId = await matrixClient.resolveRoomTarget(room);
      const info = await matrixClient.getRoomInfo(roomId);

      const lines = [
        `**${info.name || "(unnamed room)"}**`,
        info.topic ? `Topic: ${info.topic}` : null,
        `Type: ${info.is_direct || info.member_count === 2 ? "Direct message" : "Group room"}`,
        `Members (${info.member_count}): ${info.members.map((m) => m.displayname || m.user_id).join(", ")}`,
        `Room ID: ${info.room_id}`,
      ].filter(Boolean);

      return {
        content: [
          { type: "text" as const, text: lines.join("\n") },
        ],
      };
    }
  );

  server.tool(
    "create_room",
    "Create a new room or group conversation",
    {
      name: z.string().describe("Name for the room"),
      topic: z.string().optional().describe("Room topic or description"),
      invite: z
        .array(z.string())
        .optional()
        .describe("People to invite (display names or user IDs)"),
      private: z
        .boolean()
        .optional()
        .default(true)
        .describe("Whether the room is private (default: true)"),
    },
    async ({ name, topic, invite, private: isPrivate }) => {
      const body: Record<string, unknown> = {
        name,
        preset: isPrivate ? "private_chat" : "public_chat",
      };
      if (topic) body.topic = topic;

      if (invite && invite.length > 0) {
        const resolved: string[] = [];
        for (const person of invite) {
          if (person.startsWith("@")) {
            resolved.push(person);
          } else {
            const result = await matrixClient.request<{
              results: Array<{ user_id: string }>;
            }>({
              method: "POST",
              path: "/_matrix/client/v3/user_directory/search",
              body: { search_term: person, limit: 1 },
            });
            if (result.results.length > 0) {
              resolved.push(result.results[0].user_id);
            }
          }
        }
        if (resolved.length > 0) body.invite = resolved;
      }

      const data = await matrixClient.request<{ room_id: string }>({
        method: "POST",
        path: "/_matrix/client/v3/createRoom",
        body,
      });

      const invitedCount = (body.invite as string[] | undefined)?.length || 0;
      const inviteText =
        invitedCount > 0 ? ` and invited ${invitedCount} people` : "";

      return {
        content: [
          {
            type: "text" as const,
            text: `Created ${isPrivate ? "private" : "public"} room "${name}"${inviteText}.\nRoom ID: ${data.room_id}`,
          },
        ],
      };
    }
  );

  server.tool(
    "join_room",
    "Join a room by name, alias, or ID",
    {
      room: z
        .string()
        .describe("Room name, alias (#room:server), or room ID"),
    },
    async ({ room }) => {
      const target = room.startsWith("!") || room.startsWith("#")
        ? room
        : `#${room}`;

      const data = await matrixClient.request<{ room_id: string }>({
        method: "POST",
        path: `/_matrix/client/v3/join/${encodeURIComponent(target)}`,
        body: {},
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Joined room ${data.room_id}`,
          },
        ],
      };
    }
  );

  server.tool(
    "leave_room",
    "Leave a room",
    {
      room: z.string().describe("Room name, alias, or ID to leave"),
      reason: z.string().optional().describe("Reason for leaving"),
    },
    async ({ room, reason }) => {
      const roomId = await matrixClient.resolveRoomTarget(room);

      await matrixClient.request({
        method: "POST",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/leave`,
        body: reason ? { reason } : {},
      });

      return {
        content: [
          { type: "text" as const, text: `Left the room.` },
        ],
      };
    }
  );

  server.tool(
    "invite_to_room",
    "Invite someone to a room",
    {
      person: z
        .string()
        .describe("Person to invite (display name or user ID)"),
      room: z.string().describe("Room name, alias, or ID"),
    },
    async ({ person, room }) => {
      const roomId = await matrixClient.resolveRoomTarget(room);

      let userId: string;
      if (person.startsWith("@")) {
        userId = person;
      } else {
        const result = await matrixClient.request<{
          results: Array<{ user_id: string; display_name?: string }>;
        }>({
          method: "POST",
          path: "/_matrix/client/v3/user_directory/search",
          body: { search_term: person, limit: 1 },
        });
        if (result.results.length === 0) {
          throw new Error(`User "${person}" not found.`);
        }
        userId = result.results[0].user_id;
      }

      await matrixClient.request({
        method: "POST",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/invite`,
        body: { user_id: userId },
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Invited ${userId} to the room.`,
          },
        ],
      };
    }
  );

  server.tool(
    "kick_from_room",
    "Remove someone from a room",
    {
      person: z.string().describe("User ID (@user:server) to remove"),
      room: z.string().describe("Room name, alias, or ID"),
      reason: z.string().optional().describe("Reason"),
    },
    async ({ person, room, reason }) => {
      const roomId = await matrixClient.resolveRoomTarget(room);

      await matrixClient.request({
        method: "POST",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/kick`,
        body: { user_id: person, reason },
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Removed ${person} from the room.`,
          },
        ],
      };
    }
  );

  server.tool(
    "set_room_name",
    "Change the name of a room",
    {
      room: z.string().describe("Room name, alias, or ID"),
      name: z.string().describe("New room name"),
    },
    async ({ room, name }) => {
      const roomId = await matrixClient.resolveRoomTarget(room);

      await matrixClient.request({
        method: "PUT",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/m.room.name/`,
        body: { name },
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Room renamed to "${name}".`,
          },
        ],
      };
    }
  );

  server.tool(
    "set_room_topic",
    "Change the topic of a room",
    {
      room: z.string().describe("Room name, alias, or ID"),
      topic: z.string().describe("New topic"),
    },
    async ({ room, topic }) => {
      const roomId = await matrixClient.resolveRoomTarget(room);

      await matrixClient.request({
        method: "PUT",
        path: `/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/m.room.topic/`,
        body: { topic },
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Topic updated.`,
          },
        ],
      };
    }
  );
}
