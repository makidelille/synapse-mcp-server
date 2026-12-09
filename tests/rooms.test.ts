import { describe, it, expect, beforeEach } from "vitest";
import {
  mockMatrix,
  findCall,
  standardRoomSetup,
  sendEventRoute,
  whoamiRoute,
  joinedRoomsRoute,
  roomStateRoute,
  MY_USER_ID,
} from "./harness.js";
import { callTool, resetClient } from "./call-tool.js";

beforeEach(() => {
  resetClient();
});

describe("list_rooms", () => {
  it("#20 — lists all rooms", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("list_rooms", { filter: "all" });

    expect(result).toContain("3 rooms");
    expect(result).toContain("General");
    expect(result).toContain("Dev Team");
  });

  it("#21 — DMs only", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("list_rooms", { filter: "direct" });

    expect(result).toContain("DM");
    expect(result).not.toContain("Dev Team");
  });

  it("#22 — groups only", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("list_rooms", { filter: "groups" });

    expect(result).toContain("General");
    expect(result).toContain("Dev Team");
  });

  it("#23 — no rooms", async () => {
    mockMatrix(whoamiRoute(), joinedRoomsRoute([]));

    const result = await callTool("list_rooms", { filter: "all" });

    expect(result).toContain("haven't joined");
  });
});

describe("find_room", () => {
  it("#24 — finds by room name", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("find_room", { query: "General" });

    expect(result).toContain("General");
    expect(result).toContain("!general:srv");
  });

  it("#25 — finds by person name", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("find_room", { query: "Charlie" });

    expect(result).toContain("Dev Team");
  });

  it("#26 — finds by topic", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("find_room", { query: "Development" });

    expect(result).toContain("Dev Team");
  });

  it("#27 — no match", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("find_room", { query: "xyzzy" });

    expect(result).toContain("No rooms found");
  });
});

describe("room_info", () => {
  it("#28 — by name", async () => {
    mockMatrix(...standardRoomSetup());

    const result = await callTool("room_info", { room: "General" });

    expect(result).toContain("General");
    expect(result).toContain("General discussion");
    expect(result).toContain("Alice");
    expect(result).toContain("Bob");
    expect(result).toContain("Group room");
  });

  it("#29 — by alias", async () => {
    mockMatrix(
      {
        path: /directory\/room/,
        response: { room_id: "!general:srv", servers: ["srv"] },
      },
      ...standardRoomSetup()
    );

    const result = await callTool("room_info", { room: "#dev:srv" });

    expect(findCall("GET", "/directory/room/")).toBeDefined();
  });
});

describe("create_room", () => {
  it("#30 — private room", async () => {
    mockMatrix({
      method: "POST",
      path: "/createRoom",
      response: { room_id: "!new:srv" },
    });

    const result = await callTool("create_room", {
      name: "Test",
      private: true,
    });

    expect(result).toContain("private");
    expect(result).toContain("Test");
    const call = findCall("POST", "/createRoom");
    expect(call!.body).toMatchObject({
      name: "Test",
      preset: "private_chat",
    });
  });

  it("#31 — public room with topic", async () => {
    mockMatrix({
      method: "POST",
      path: "/createRoom",
      response: { room_id: "!new:srv" },
    });

    const result = await callTool("create_room", {
      name: "Public",
      private: false,
      topic: "Welcome",
    });

    expect(result).toContain("public");
    const call = findCall("POST", "/createRoom");
    expect(call!.body).toMatchObject({
      preset: "public_chat",
      topic: "Welcome",
    });
  });

  it("#32 — with invite by name (resolves via user_directory)", async () => {
    mockMatrix(
      {
        method: "POST",
        path: /user_directory\/search/,
        response: { results: [{ user_id: "@alice:srv" }], limited: false },
      },
      {
        method: "POST",
        path: "/createRoom",
        response: { room_id: "!new:srv" },
      }
    );

    const result = await callTool("create_room", {
      name: "Team",
      invite: ["Alice"],
    });

    expect(result).toContain("invited 1");
    const call = findCall("POST", "/createRoom");
    expect((call!.body as any).invite).toContain("@alice:srv");
  });
});

describe("join_room", () => {
  it("#33 — by alias", async () => {
    mockMatrix({
      method: "POST",
      path: /join/,
      response: { room_id: "!abc:srv" },
    });

    const result = await callTool("join_room", { room: "#public:srv" });

    expect(result).toContain("Joined");
    const call = findCall("POST", "/join/");
    expect(call!.path).toContain("%23public");
  });

  it("#34 — by room ID", async () => {
    mockMatrix({
      method: "POST",
      path: /join/,
      response: { room_id: "!abc:srv" },
    });

    const result = await callTool("join_room", { room: "!abc:srv" });

    expect(result).toContain("Joined");
  });
});

describe("leave_room", () => {
  it("#35 — by name with reason", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      { method: "POST", path: /leave/, response: {} }
    );

    const result = await callTool("leave_room", {
      room: "General",
      reason: "bye",
    });

    expect(result).toContain("Left");
    const call = findCall("POST", "/leave");
    expect(call!.body).toMatchObject({ reason: "bye" });
  });
});

describe("invite_to_room", () => {
  it("#36 — by user ID", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      { method: "POST", path: /invite/, response: {} }
    );

    const result = await callTool("invite_to_room", {
      person: "@bob:srv",
      room: "General",
    });

    expect(result).toContain("Invited");
    const call = findCall("POST", "/invite");
    expect(call!.body).toMatchObject({ user_id: "@bob:srv" });
  });

  it("#37 — by display name", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        method: "POST",
        path: /user_directory\/search/,
        response: {
          results: [{ user_id: "@bob:srv", display_name: "Bob" }],
          limited: false,
        },
      },
      { method: "POST", path: /invite/, response: {} }
    );

    const result = await callTool("invite_to_room", {
      person: "Bob",
      room: "General",
    });

    expect(result).toContain("@bob:srv");
  });

  it("#38 — person not found", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        method: "POST",
        path: /user_directory\/search/,
        response: { results: [], limited: false },
      }
    );

    await expect(
      callTool("invite_to_room", { person: "Inconnu", room: "General" })
    ).rejects.toThrow(/not found/);
  });
});

describe("kick_from_room", () => {
  it("#39 — kick with reason", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      { method: "POST", path: /kick/, response: {} }
    );

    const result = await callTool("kick_from_room", {
      person: "@bob:srv",
      room: "General",
      reason: "spam",
    });

    expect(result).toContain("Removed");
    const call = findCall("POST", "/kick");
    expect(call!.body).toMatchObject({
      user_id: "@bob:srv",
      reason: "spam",
    });
  });
});

describe("set_room_name", () => {
  it("#40 — renames a room", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      { method: "PUT", path: /state\/m.room.name/, response: { event_id: "$ev" } }
    );

    const result = await callTool("set_room_name", {
      room: "General",
      name: "Main",
    });

    expect(result).toContain("Main");
    const call = findCall("PUT", "/state/m.room.name/");
    expect(call!.body).toMatchObject({ name: "Main" });
  });
});

describe("set_room_topic", () => {
  it("#41 — changes topic", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      { method: "PUT", path: /state\/m.room.topic/, response: { event_id: "$ev" } }
    );

    const result = await callTool("set_room_topic", {
      room: "General",
      topic: "New topic",
    });

    expect(result).toContain("updated");
    const call = findCall("PUT", "/state/m.room.topic/");
    expect(call!.body).toMatchObject({ topic: "New topic" });
  });
});
