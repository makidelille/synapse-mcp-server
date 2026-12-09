import { describe, it, expect, beforeEach } from "vitest";
import {
  mockMatrix,
  findCall,
  findCalls,
  standardRoomSetup,
  sendEventRoute,
  messagesRoute,
  whoamiRoute,
  joinedRoomsRoute,
  roomStateRoute,
  MY_USER_ID,
} from "./harness.js";
import { callTool, resetClient } from "./call-tool.js";

beforeEach(() => {
  resetClient();
});

describe("send_message", () => {
  it("#1 — sends to a room ID", async () => {
    mockMatrix(sendEventRoute("!room:srv"));

    const result = await callTool("send_message", {
      to: "!room:srv",
      message: "hello",
    });

    expect(result).toContain("Message sent");
    const call = findCall("PUT", "/send/m.room.message/");
    expect(call).toBeDefined();
    expect(call!.body).toMatchObject({ msgtype: "m.text", body: "hello" });
  });

  it("#2 — sends to an alias", async () => {
    mockMatrix(
      {
        path: /directory\/room/,
        response: { room_id: "!r1:srv", servers: ["srv"] },
      },
      sendEventRoute("!r1:srv")
    );

    const result = await callTool("send_message", {
      to: "#general:srv",
      message: "hi",
    });

    expect(result).toContain("Message sent");
    expect(findCall("GET", "/directory/room/")).toBeDefined();
  });

  it("#3 — sends DM to user ID, creates room if needed", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        method: "POST",
        path: "/createRoom",
        response: { room_id: "!new_dm:srv" },
      },
      sendEventRoute()
    );

    const result = await callTool("send_message", {
      to: "@newuser:srv",
      message: "hey",
    });

    expect(result).toContain("Message sent");
    const createCall = findCall("POST", "/createRoom");
    expect(createCall).toBeDefined();
    expect(createCall!.body).toMatchObject({
      is_direct: true,
      invite: ["@newuser:srv"],
    });
  });

  it("#4 — sends DM to person by display name", async () => {
    mockMatrix(...standardRoomSetup(), sendEventRoute());

    const result = await callTool("send_message", {
      to: "Alice",
      message: "hi",
    });

    expect(result).toContain("Message sent");
    expect(result).toContain("DM to Alice");
    const call = findCall("PUT", "/send/m.room.message/");
    expect(call).toBeDefined();
    expect(call!.path).toContain("dm_alice");
  });

  it("#5 — sends to a room by name", async () => {
    mockMatrix(...standardRoomSetup(), sendEventRoute());

    const result = await callTool("send_message", {
      to: "General",
      message: "hi",
    });

    expect(result).toContain("Message sent");
    expect(result).toContain('"General"');
  });

  it("#6 — errors when target not found", async () => {
    mockMatrix(
      ...standardRoomSetup()
    );

    await expect(
      callTool("send_message", { to: "Inexistant", message: "hi" })
    ).rejects.toThrow(/Could not find/);
  });

  it("#7 — sends with HTML formatting", async () => {
    mockMatrix(sendEventRoute());

    const result = await callTool("send_message", {
      to: "!room:srv",
      message: "hello",
      html: "<b>hello</b>",
    });

    expect(result).toContain("Message sent");
    const call = findCall("PUT", "/send/m.room.message/");
    expect(call!.body).toMatchObject({
      format: "org.matrix.custom.html",
      formatted_body: "<b>hello</b>",
    });
  });
});

describe("reply_to", () => {
  it("#8 — replies to an event", async () => {
    mockMatrix(sendEventRoute());

    const result = await callTool("reply_to", {
      room_id: "!r:srv",
      event_id: "$ev1",
      message: "ok",
    });

    expect(result).toContain("Reply sent");
    const call = findCall("PUT", "/send/m.room.message/");
    expect(call!.body).toMatchObject({
      "m.relates_to": { "m.in_reply_to": { event_id: "$ev1" } },
    });
  });
});

describe("react", () => {
  it("#9 — reacts with emoji", async () => {
    mockMatrix(sendEventRoute());

    const result = await callTool("react", {
      room_id: "!r:srv",
      event_id: "$ev1",
      emoji: "👍",
    });

    expect(result).toContain("👍");
    const call = findCall("PUT", "/send/m.reaction/");
    expect(call!.body).toMatchObject({
      "m.relates_to": {
        rel_type: "m.annotation",
        event_id: "$ev1",
        key: "👍",
      },
    });
  });
});

describe("read_messages", () => {
  it("#10 — reads from a room ID", async () => {
    mockMatrix(
      messagesRoute("!r:srv", [
        { sender: "@alice:srv", body: "hello", event_id: "$e1" },
        { sender: "@bob:srv", body: "world", event_id: "$e2" },
      ])
    );

    const result = await callTool("read_messages", {
      from: "!r:srv",
      count: 5,
    });

    expect(result).toContain("@alice:srv");
    expect(result).toContain("hello");
    expect(result).toContain("$e1");
    expect(result).toContain("!r:srv");
  });

  it("#11 — reads DM by person name", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      messagesRoute("!dm_alice:srv", [
        { sender: "@alice:srv", body: "hi julien", event_id: "$e1" },
      ])
    );

    const result = await callTool("read_messages", { from: "Alice" });

    expect(result).toContain("DM with Alice");
    expect(result).toContain("hi julien");
  });

  it("#12 — reads from a room by name", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      messagesRoute("!general:srv", [
        { sender: "@bob:srv", body: "hey all", event_id: "$e1" },
      ])
    );

    const result = await callTool("read_messages", { from: "General" });

    expect(result).toContain('"General"');
    expect(result).toContain("hey all");
  });

  it("#13 — returns no messages", async () => {
    mockMatrix(
      messagesRoute("!r:srv", [])
    );

    const result = await callTool("read_messages", { from: "!r:srv" });

    expect(result).toContain("No messages");
  });
});

describe("search_messages", () => {
  it("#14 — searches globally", async () => {
    mockMatrix({
      method: "POST",
      path: "/search",
      response: {
        search_categories: {
          room_events: {
            count: 1,
            results: [
              {
                result: {
                  event_id: "$e1",
                  sender: "@alice:srv",
                  content: { body: "deploy done" },
                  origin_server_ts: 1700000000000,
                  room_id: "!r:srv",
                },
              },
            ],
          },
        },
      },
    });

    const result = await callTool("search_messages", { query: "deploy" });

    expect(result).toContain("deploy done");
    const call = findCall("POST", "/search");
    expect(call!.body).toMatchObject({
      search_categories: {
        room_events: { search_term: "deploy" },
      },
    });
  });

  it("#15 — searches in a specific room by name", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      {
        method: "POST",
        path: "/search",
        response: {
          search_categories: {
            room_events: { count: 0, results: [] },
          },
        },
      }
    );

    await callTool("search_messages", {
      query: "deploy",
      in: "General",
    });

    const call = findCall("POST", "/search");
    const filter = (call!.body as any).search_categories.room_events.filter;
    expect(filter.rooms).toContain("!general:srv");
  });

  it("#16 — no results", async () => {
    mockMatrix({
      method: "POST",
      path: "/search",
      response: {
        search_categories: {
          room_events: { count: 0, results: [] },
        },
      },
    });

    const result = await callTool("search_messages", { query: "xyzzy" });

    expect(result).toContain("No messages found");
  });
});

describe("delete_message", () => {
  it("#17 — deletes a message in a named room", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      { method: "PUT", path: /redact/, response: { event_id: "$redacted" } }
    );

    const result = await callTool("delete_message", {
      room: "General",
      event_id: "$ev1",
    });

    expect(result).toContain("deleted");
    const call = findCall("PUT", "/redact/");
    expect(call!.path).toContain("general");
    expect(call!.path).toContain("%24ev1");
  });

  it("#18 — deletes with reason", async () => {
    mockMatrix(
      { method: "PUT", path: /redact/, response: { event_id: "$redacted" } }
    );

    await callTool("delete_message", {
      room: "!r:srv",
      event_id: "$ev1",
      reason: "spam",
    });

    const call = findCall("PUT", "/redact/");
    expect(call!.body).toMatchObject({ reason: "spam" });
  });
});

describe("mark_as_read", () => {
  it("#19 — marks room as read with receipt + marker", async () => {
    mockMatrix(
      ...standardRoomSetup(),
      messagesRoute("!general:srv", [
        { sender: "@bob:srv", body: "last msg", event_id: "$last" },
      ]),
      { method: "POST", path: /receipt/, response: {} },
      { method: "POST", path: /read_markers/, response: {} }
    );

    const result = await callTool("mark_as_read", { room: "General" });

    expect(result).toContain("read");
    expect(findCall("POST", "/receipt/m.read/")).toBeDefined();
    const markerCall = findCall("POST", "/read_markers");
    expect(markerCall).toBeDefined();
    expect(markerCall!.body).toMatchObject({
      "m.fully_read": "$last",
      "m.read": "$last",
    });
  });
});
