import { vi, beforeEach } from "vitest";

export interface MockCall {
  method: string;
  path: string;
  body?: unknown;
  query?: Record<string, string>;
}

export interface MockRoute {
  method?: string;
  path: string | RegExp;
  response: unknown;
  status?: number;
}

let mockRoutes: MockRoute[] = [];
let recordedCalls: MockCall[] = [];

export function mockMatrix(...routes: MockRoute[]) {
  mockRoutes = routes;
  recordedCalls = [];
}

export function getCalls(): MockCall[] {
  return recordedCalls;
}

export function findCall(
  method: string,
  pathPattern: string | RegExp
): MockCall | undefined {
  return recordedCalls.find((c) => {
    if (c.method !== method) return false;
    if (typeof pathPattern === "string") return c.path.includes(pathPattern);
    return pathPattern.test(c.path);
  });
}

export function findCalls(
  method: string,
  pathPattern: string | RegExp
): MockCall[] {
  return recordedCalls.filter((c) => {
    if (c.method !== method) return false;
    if (typeof pathPattern === "string") return c.path.includes(pathPattern);
    return pathPattern.test(c.path);
  });
}

function matchRoute(method: string, urlPath: string): MockRoute | undefined {
  return mockRoutes.find((r) => {
    const routeMethod = (r.method || "GET").toUpperCase();
    if (routeMethod !== method.toUpperCase()) return false;
    if (typeof r.path === "string") return urlPath.includes(r.path);
    return r.path.test(urlPath);
  });
}

vi.stubGlobal(
  "fetch",
  vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method = (init?.method || "GET").toUpperCase();
    const parsedUrl = new URL(url);
    const path = parsedUrl.pathname;

    const queryObj: Record<string, string> = {};
    parsedUrl.searchParams.forEach((v, k) => {
      queryObj[k] = v;
    });

    let body: unknown = undefined;
    if (init?.body) {
      try {
        body = JSON.parse(init.body as string);
      } catch {
        body = init.body;
      }
    }

    recordedCalls.push({
      method,
      path,
      body,
      query: Object.keys(queryObj).length > 0 ? queryObj : undefined,
    });

    const route = matchRoute(method, path);
    if (route) {
      return new Response(JSON.stringify(route.response), {
        status: route.status || 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    return new Response(
      JSON.stringify({
        errcode: "M_NOT_FOUND",
        error: `No mock for ${method} ${path}`,
      }),
      { status: 404, headers: { "Content-Type": "application/json" } }
    );
  })
);

beforeEach(() => {
  mockRoutes = [];
  recordedCalls = [];
});

// --- Shared mock data factories ---

/** Escape a Matrix ID for use in a regex that matches both raw and percent-encoded URL paths. */
function escapeForUrlRegex(id: string): string {
  const urlEncodings: Record<string, string> = {
    "!": "%21",
    ":": "%3A",
    "@": "%40",
    "#": "%23",
  };
  let result = "";
  for (const ch of id) {
    if (ch in urlEncodings) {
      // These chars are not regex-special (except $ which isn't here), so no escaping needed
      result += `(?:${ch}|${urlEncodings[ch]})`;
    } else if (/[.*+?^${}()|[\]\\]/.test(ch)) {
      result += "\\" + ch;
    } else {
      result += ch;
    }
  }
  return result;
}

export const MY_USER_ID = "@julien:test.srv";
export const BASE_URL = "http://localhost:8008";

export function whoamiRoute() {
  return {
    path: "/account/whoami",
    response: { user_id: MY_USER_ID, device_id: "DEVICE1" },
  };
}

export function joinedRoomsRoute(roomIds: string[]) {
  return { path: "/joined_rooms", response: { joined_rooms: roomIds } };
}

export function roomStateRoute(
  roomId: string,
  opts: {
    name?: string;
    topic?: string;
    members: Array<{ user_id: string; displayname?: string; is_direct?: boolean }>;
  }
) {
  const events: unknown[] = [];
  if (opts.name) {
    events.push({
      type: "m.room.name",
      state_key: "",
      content: { name: opts.name },
      sender: opts.members[0]?.user_id || MY_USER_ID,
    });
  }
  if (opts.topic) {
    events.push({
      type: "m.room.topic",
      state_key: "",
      content: { topic: opts.topic },
      sender: opts.members[0]?.user_id || MY_USER_ID,
    });
  }
  for (const m of opts.members) {
    events.push({
      type: "m.room.member",
      state_key: m.user_id,
      content: {
        membership: "join",
        displayname: m.displayname || null,
        is_direct: m.is_direct || false,
      },
      sender: m.user_id,
    });
  }

  return {
    path: new RegExp(
      `rooms/${escapeForUrlRegex(roomId)}/state$`
    ),
    response: events,
  };
}

export function messagesRoute(
  roomId: string,
  messages: Array<{ sender: string; body: string; event_id: string; ts?: number }>
) {
  return {
    path: new RegExp(
      `rooms/${escapeForUrlRegex(roomId)}/messages`
    ),
    response: {
      chunk: messages.map((m, i) => ({
        type: "m.room.message",
        event_id: m.event_id,
        sender: m.sender,
        origin_server_ts: m.ts || 1700000000000 + i * 1000,
        content: { msgtype: "m.text", body: m.body },
      })),
      start: "s_start",
      end: "s_end",
    },
  };
}

export function sendEventRoute(roomId?: string) {
  const pattern = roomId
    ? new RegExp(
        `rooms/${escapeForUrlRegex(roomId)}/send/`
      )
    : /rooms\/.*\/send\//;
  return {
    method: "PUT",
    path: pattern,
    response: { event_id: "$sent_event" },
  };
}

export function standardRoomSetup() {
  return [
    whoamiRoute(),
    joinedRoomsRoute(["!general:srv", "!dm_alice:srv", "!dev:srv"]),
    roomStateRoute("!general:srv", {
      name: "General",
      topic: "General discussion",
      members: [
        { user_id: MY_USER_ID, displayname: "Julien" },
        { user_id: "@alice:srv", displayname: "Alice" },
        { user_id: "@bob:srv", displayname: "Bob" },
      ],
    }),
    roomStateRoute("!dm_alice:srv", {
      name: null as unknown as string,
      members: [
        { user_id: MY_USER_ID, displayname: "Julien", is_direct: true },
        { user_id: "@alice:srv", displayname: "Alice" },
      ],
    }),
    roomStateRoute("!dev:srv", {
      name: "Dev Team",
      topic: "Development stuff",
      members: [
        { user_id: MY_USER_ID, displayname: "Julien" },
        { user_id: "@charlie:srv", displayname: "Charlie" },
        { user_id: "@bob:srv", displayname: "Bob" },
        { user_id: "@alice:srv", displayname: "Alice" },
      ],
    }),
  ];
}
