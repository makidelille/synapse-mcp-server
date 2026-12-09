import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { matrixClient } from "../client.js";

export function registerPeopleTools(server: McpServer) {
  server.tool(
    "who_am_i",
    "Show my Matrix identity: user ID, display name, and device info",
    {},
    async () => {
      const whoami = await matrixClient.request<{
        user_id: string;
        device_id?: string;
      }>({
        path: "/_matrix/client/v3/account/whoami",
      });

      const profile = await matrixClient.request<{
        displayname?: string;
        avatar_url?: string;
      }>({
        path: `/_matrix/client/v3/profile/${encodeURIComponent(whoami.user_id)}`,
      });

      const rooms = await matrixClient.getJoinedRoomIds();

      const lines = [
        `**${profile.displayname || whoami.user_id}**`,
        `User ID: ${whoami.user_id}`,
        whoami.device_id ? `Device: ${whoami.device_id}` : null,
        `Joined rooms: ${rooms.length}`,
      ].filter(Boolean);

      return {
        content: [
          { type: "text" as const, text: lines.join("\n") },
        ],
      };
    }
  );

  server.tool(
    "find_person",
    "Search for a person by name or user ID",
    {
      query: z
        .string()
        .describe("Name or user ID to search for"),
    },
    async ({ query }) => {
      const result = await matrixClient.request<{
        results: Array<{
          user_id: string;
          display_name?: string;
          avatar_url?: string;
        }>;
        limited: boolean;
      }>({
        method: "POST",
        path: "/_matrix/client/v3/user_directory/search",
        body: { search_term: query, limit: 10 },
      });

      if (result.results.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No users found matching "${query}".`,
            },
          ],
        };
      }

      const lines = result.results.map((u) => {
        const name = u.display_name || "(no display name)";
        return `• ${name} — ${u.user_id}`;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Found ${result.results.length} user(s):\n\n${lines.join("\n")}`,
          },
        ],
      };
    }
  );

  server.tool(
    "person_info",
    "Get detailed info about a person: profile, presence, and shared rooms",
    {
      person: z
        .string()
        .describe("Display name or user ID (@user:server)"),
    },
    async ({ person }) => {
      let userId: string;
      if (person.startsWith("@")) {
        userId = person;
      } else {
        const result = await matrixClient.request<{
          results: Array<{ user_id: string }>;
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

      const profile = await matrixClient.request<{
        displayname?: string;
        avatar_url?: string;
      }>({
        path: `/_matrix/client/v3/profile/${encodeURIComponent(userId)}`,
      });

      let presenceText = "unknown";
      try {
        const presence = await matrixClient.request<{
          presence: string;
          last_active_ago?: number;
          status_msg?: string;
          currently_active?: boolean;
        }>({
          path: `/_matrix/client/v3/presence/${encodeURIComponent(userId)}/status`,
        });
        presenceText = presence.currently_active
          ? "🟢 online"
          : presence.presence === "unavailable"
            ? "🟡 away"
            : "⚫ offline";
        if (presence.status_msg) {
          presenceText += ` — "${presence.status_msg}"`;
        }
        if (
          presence.last_active_ago &&
          !presence.currently_active
        ) {
          const mins = Math.round(presence.last_active_ago / 60000);
          if (mins < 60) presenceText += ` (${mins}m ago)`;
          else
            presenceText += ` (${Math.round(mins / 60)}h ago)`;
        }
      } catch {
        // Presence may not be enabled
      }

      const rooms = await matrixClient.getAllRooms();
      const sharedRooms = rooms.filter((r) =>
        r.members.some((m) => m.user_id === userId)
      );
      const sharedNames = sharedRooms
        .map((r) => r.name || r.room_id)
        .join(", ");

      const lines = [
        `**${profile.displayname || userId}**`,
        `User ID: ${userId}`,
        `Status: ${presenceText}`,
        sharedRooms.length > 0
          ? `Shared rooms (${sharedRooms.length}): ${sharedNames}`
          : "No shared rooms",
      ];

      return {
        content: [
          { type: "text" as const, text: lines.join("\n") },
        ],
      };
    }
  );

  server.tool(
    "set_my_status",
    "Set my online status and status message",
    {
      status: z
        .enum(["online", "away", "offline"])
        .describe("Status: online, away, or offline"),
      message: z
        .string()
        .optional()
        .describe('Optional status message (e.g. "In a meeting")'),
    },
    async ({ status, message }) => {
      const userId = await matrixClient.getMyUserId();
      const presenceMap = {
        online: "online",
        away: "unavailable",
        offline: "offline",
      } as const;

      await matrixClient.request({
        method: "PUT",
        path: `/_matrix/client/v3/presence/${encodeURIComponent(userId)}/status`,
        body: {
          presence: presenceMap[status],
          status_msg: message,
        },
      });

      const msgText = message ? ` with message "${message}"` : "";
      return {
        content: [
          {
            type: "text" as const,
            text: `Status set to ${status}${msgText}.`,
          },
        ],
      };
    }
  );

  server.tool(
    "set_my_name",
    "Change my display name",
    {
      name: z.string().describe("New display name"),
    },
    async ({ name }) => {
      const userId = await matrixClient.getMyUserId();

      await matrixClient.request({
        method: "PUT",
        path: `/_matrix/client/v3/profile/${encodeURIComponent(userId)}/displayname`,
        body: { displayname: name },
      });

      return {
        content: [
          {
            type: "text" as const,
            text: `Display name changed to "${name}".`,
          },
        ],
      };
    }
  );

  server.tool(
    "whats_new",
    "Check what's new: unread messages, mentions, and invitations across all rooms",
    {},
    async () => {
      const filter = JSON.stringify({
        room: {
          timeline: { limit: 5 },
          state: { lazy_load_members: true },
        },
        presence: { types: [] },
      });

      const data = await matrixClient.request<{
        next_batch: string;
        rooms?: {
          join?: Record<
            string,
            {
              timeline: {
                events: Array<{
                  type: string;
                  sender: string;
                  content: Record<string, unknown>;
                  origin_server_ts: number;
                }>;
              };
              unread_notifications?: {
                notification_count: number;
                highlight_count: number;
              };
            }
          >;
          invite?: Record<
            string,
            {
              invite_state: {
                events: Array<{
                  type: string;
                  content: Record<string, unknown>;
                  sender: string;
                }>;
              };
            }
          >;
        };
      }>({
        path: "/_matrix/client/v3/sync",
        query: { timeout: 0, filter },
      });

      const lines: string[] = [];

      if (data.rooms?.invite) {
        const invites = Object.entries(data.rooms.invite);
        if (invites.length > 0) {
          lines.push(`📨 **${invites.length} pending invitation(s):**`);
          for (const [roomId, invite] of invites) {
            const nameEvent = invite.invite_state.events.find(
              (e) => e.type === "m.room.name"
            );
            const name =
              (nameEvent?.content?.name as string) || roomId;
            const sender =
              invite.invite_state.events.find(
                (e) => e.type === "m.room.member"
              )?.sender || "unknown";
            lines.push(`  • "${name}" from ${sender}`);
          }
          lines.push("");
        }
      }

      if (data.rooms?.join) {
        const unread = Object.entries(data.rooms.join)
          .filter(
            ([, r]) =>
              r.unread_notifications &&
              (r.unread_notifications.notification_count > 0 ||
                r.unread_notifications.highlight_count > 0)
          )
          .sort(
            ([, a], [, b]) =>
              (b.unread_notifications?.highlight_count || 0) -
              (a.unread_notifications?.highlight_count || 0)
          );

        if (unread.length > 0) {
          lines.push(`💬 **${unread.length} room(s) with unread messages:**`);
          const allRooms = await matrixClient.getAllRooms();
          for (const [roomId, room] of unread) {
            const info = allRooms.find((r) => r.room_id === roomId);
            const name = info?.name || roomId;
            const notifs =
              room.unread_notifications?.notification_count || 0;
            const highlights =
              room.unread_notifications?.highlight_count || 0;
            const highlightText =
              highlights > 0 ? `, ${highlights} mention(s)` : "";
            lines.push(
              `  • ${name}: ${notifs} unread${highlightText}`
            );
          }
        } else {
          lines.push("✅ All caught up! No unread messages.");
        }
      }

      if (lines.length === 0) {
        lines.push("✅ Nothing new.");
      }

      return {
        content: [
          { type: "text" as const, text: lines.join("\n") },
        ],
      };
    }
  );
}
