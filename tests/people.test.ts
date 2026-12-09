import { describe, it, expect, beforeEach } from "vitest";
import {
  mockMatrix,
  findCall,
  standardRoomSetup,
  whoamiRoute,
  joinedRoomsRoute,
  MY_USER_ID,
} from "./harness.js";
import { callTool, resetClient } from "./call-tool.js";

beforeEach(() => {
  resetClient();
});

describe("who_am_i", () => {
  it("#42 — returns profile info", async () => {
    mockMatrix(
      whoamiRoute(),
      {
        path: /profile\/(?:@|%40)julien(?::|%3A)test\.srv/,
        response: { displayname: "Julien", avatar_url: "mxc://test/avatar" },
      },
      joinedRoomsRoute(["!r1:srv", "!r2:srv"])
    );

    const result = await callTool("who_am_i", {});

    expect(result).toContain("Julien");
    expect(result).toContain(MY_USER_ID);
    expect(result).toContain("2");
  });
});

describe("find_person", () => {
  it("#43 — finds users", async () => {
    mockMatrix({
      method: "POST",
      path: /user_directory\/search/,
      response: {
        results: [
          { user_id: "@alice:srv", display_name: "Alice" },
          { user_id: "@alicia:srv", display_name: "Alicia" },
        ],
        limited: false,
      },
    });

    const result = await callTool("find_person", { query: "Alice" });

    expect(result).toContain("2 user(s)");
    expect(result).toContain("@alice:srv");
    expect(result).toContain("Alicia");

    const call = findCall("POST", "/user_directory/search");
    expect(call!.body).toMatchObject({ search_term: "Alice", limit: 10 });
  });

  it("#44 — no results", async () => {
    mockMatrix({
      method: "POST",
      path: /user_directory\/search/,
      response: { results: [], limited: false },
    });

    const result = await callTool("find_person", { query: "xyzzy" });

    expect(result).toContain("No users found");
  });
});

describe("person_info", () => {
  it("#45 — by user ID with presence", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        path: /profile\/%40alice/,
        response: { displayname: "Alice", avatar_url: "mxc://test/a" },
      },
      {
        path: /presence\/%40alice.*\/status/,
        response: {
          presence: "online",
          currently_active: true,
          status_msg: "Working",
        },
      }
    );

    const result = await callTool("person_info", {
      person: "@alice:srv",
    });

    expect(result).toContain("Alice");
    expect(result).toContain("@alice:srv");
    expect(result).toContain("🟢 online");
    expect(result).toContain("Working");
    expect(result).toContain("Shared rooms");
  });

  it("#46 — by name (resolves via user_directory)", async () => {
    mockMatrix(
      {
        method: "POST",
        path: /user_directory\/search/,
        response: {
          results: [{ user_id: "@alice:srv" }],
          limited: false,
        },
      },
      ...standardRoomSetup(),
      {
        path: /profile\/%40alice/,
        response: { displayname: "Alice" },
      },
      {
        path: /presence\/%40alice.*\/status/,
        response: { presence: "online", currently_active: true },
      }
    );

    const result = await callTool("person_info", { person: "Alice" });

    expect(result).toContain("Alice");
    expect(findCall("POST", "/user_directory/search")).toBeDefined();
  });

  it("#47 — presence disabled (404) falls back gracefully", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        path: /profile\/%40alice/,
        response: { displayname: "Alice" },
      },
      {
        path: /presence\/%40alice.*\/status/,
        response: { errcode: "M_UNKNOWN", error: "Presence disabled" },
        status: 404,
      }
    );

    const result = await callTool("person_info", {
      person: "@alice:srv",
    });

    expect(result).toContain("Alice");
    expect(result).toContain("unknown");
    expect(result).not.toContain("Error");
  });
});

describe("set_my_status", () => {
  it("#48 — online with message", async () => {
    mockMatrix(
      whoamiRoute(),
      { method: "PUT", path: /presence\/.*\/status/, response: {} }
    );

    const result = await callTool("set_my_status", {
      status: "online",
      message: "Working",
    });

    expect(result).toContain("online");
    expect(result).toContain("Working");
    const call = findCall("PUT", "/presence/");
    expect(call!.body).toMatchObject({
      presence: "online",
      status_msg: "Working",
    });
  });

  it("#49 — away without message", async () => {
    mockMatrix(
      whoamiRoute(),
      { method: "PUT", path: /presence\/.*\/status/, response: {} }
    );

    const result = await callTool("set_my_status", { status: "away" });

    expect(result).toContain("away");
    const call = findCall("PUT", "/presence/");
    expect(call!.body).toMatchObject({ presence: "unavailable" });
  });
});

describe("set_my_name", () => {
  it("#50 — changes display name", async () => {
    mockMatrix(
      whoamiRoute(),
      { method: "PUT", path: /profile\/.*\/displayname/, response: {} }
    );

    const result = await callTool("set_my_name", { name: "Julien D." });

    expect(result).toContain("Julien D.");
    const call = findCall("PUT", "/displayname");
    expect(call!.body).toMatchObject({ displayname: "Julien D." });
  });
});

describe("whats_new", () => {
  it("#51 — unread + invitations", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        path: /sync/,
        response: {
          next_batch: "s_next",
          rooms: {
            join: {
              "!general:srv": {
                timeline: { events: [] },
                unread_notifications: {
                  notification_count: 3,
                  highlight_count: 1,
                },
              },
            },
            invite: {
              "!invite1:srv": {
                invite_state: {
                  events: [
                    {
                      type: "m.room.name",
                      content: { name: "New Project" },
                      sender: "@boss:srv",
                    },
                    {
                      type: "m.room.member",
                      content: { membership: "invite" },
                      sender: "@boss:srv",
                    },
                  ],
                },
              },
            },
          },
        },
      }
    );

    const result = await callTool("whats_new", {});

    expect(result).toContain("pending invitation");
    expect(result).toContain("New Project");
    expect(result).toContain("@boss:srv");
    expect(result).toContain("unread");
    expect(result).toContain("1 mention");
  });

  it("#52 — all caught up", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        path: /sync/,
        response: {
          next_batch: "s_next",
          rooms: {
            join: {
              "!general:srv": {
                timeline: { events: [] },
                unread_notifications: {
                  notification_count: 0,
                  highlight_count: 0,
                },
              },
            },
          },
        },
      }
    );

    const result = await callTool("whats_new", {});

    expect(result).toContain("All caught up");
  });

  it("#53 — pending invitation only", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        path: /sync/,
        response: {
          next_batch: "s_next",
          rooms: {
            invite: {
              "!invite1:srv": {
                invite_state: {
                  events: [
                    {
                      type: "m.room.name",
                      content: { name: "Secret Room" },
                      sender: "@alice:srv",
                    },
                    {
                      type: "m.room.member",
                      content: { membership: "invite" },
                      sender: "@alice:srv",
                    },
                  ],
                },
              },
            },
          },
        },
      }
    );

    const result = await callTool("whats_new", {});

    expect(result).toContain("pending invitation");
    expect(result).toContain("Secret Room");
    expect(result).toContain("@alice:srv");
  });
});
