const MATRIX_HOMESERVER_URL =
  process.env.MATRIX_HOMESERVER_URL || "http://localhost:8008";
const MATRIX_ACCESS_TOKEN = process.env.MATRIX_ACCESS_TOKEN || "";

/** Base path for all Matrix Client-Server API v3 endpoints. */
export const API = "/_matrix/client/v3";

/** Build a room-scoped API path. */
export function roomPath(roomId: string, suffix = ""): string {
  return `${API}/rooms/${encodeURIComponent(roomId)}${suffix}`;
}

interface RequestOptions {
  method?: string;
  path: string;
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
}

export interface MatrixError {
  errcode: string;
  error: string;
}

interface RoomMemberContent {
  membership: string;
  displayname?: string;
  is_direct?: boolean;
}

interface RoomNameContent {
  name: string;
}

interface RoomTopicContent {
  topic: string;
}

interface MessageContent {
  msgtype: string;
  body: string;
  format?: string;
  formatted_body?: string;
}

interface RoomStateEvent {
  type: string;
  state_key: string;
  content: RoomMemberContent | RoomNameContent | RoomTopicContent | Record<string, unknown>;
  sender: string;
}

interface RoomEvent {
  type: string;
  event_id: string;
  sender: string;
  origin_server_ts: number;
  content: MessageContent | Record<string, unknown>;
}

export interface RoomInfo {
  room_id: string;
  name: string | null;
  topic: string | null;
  is_direct: boolean;
  members: Array<{ user_id: string; displayname: string | null }>;
  member_count: number;
}

export class MatrixClient {
  private baseUrl: string;
  private accessToken: string;
  private _userId: string | null = null;

  constructor(
    baseUrl: string = MATRIX_HOMESERVER_URL,
    accessToken: string = MATRIX_ACCESS_TOKEN
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.accessToken = accessToken;
  }

  /** Make an authenticated request to the Matrix homeserver. */
  async request<T>(options: RequestOptions): Promise<T> {
    const { method = "GET", path, body, query } = options;

    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.accessToken}`,
    };

    if (body) {
      headers["Content-Type"] = "application/json";
    }

    const response = await fetch(url.toString(), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    const responseBody = await response.text();
    let parsed: unknown;

    try {
      parsed = JSON.parse(responseBody);
    } catch {
      if (!response.ok) {
        throw new Error(
          `Matrix API error ${response.status}: ${responseBody}`
        );
      }
      return {} as T;
    }

    if (!response.ok) {
      const err = parsed as MatrixError;
      throw new Error(
        `Matrix API error ${response.status}: [${err.errcode}] ${err.error}`
      );
    }

    return parsed as T;
  }

  /** Get the authenticated user's ID, caching after first call. */
  async getMyUserId(): Promise<string> {
    if (this._userId) return this._userId;
    const data = await this.request<{ user_id: string }>({
      path: `${API}/account/whoami`,
    });
    this._userId = data.user_id;
    return data.user_id;
  }

  /** Get the list of room IDs the user has joined. */
  async getJoinedRoomIds(): Promise<string[]> {
    const data = await this.request<{ joined_rooms: string[] }>({
      path: `${API}/joined_rooms`,
    });
    return data.joined_rooms;
  }

  /** Fetch the full state of a room. */
  async getRoomState(roomId: string): Promise<RoomStateEvent[]> {
    return this.request<RoomStateEvent[]>({
      path: roomPath(roomId, "/state"),
    });
  }

  /** Build a RoomInfo summary from a room's state events. */
  async getRoomInfo(roomId: string): Promise<RoomInfo> {
    const state = await this.getRoomState(roomId);
    const myUserId = await this.getMyUserId();

    const nameEvent = state.find((e) => e.type === "m.room.name");
    const name = nameEvent
      ? (nameEvent.content as RoomNameContent).name || null
      : null;

    const topicEvent = state.find((e) => e.type === "m.room.topic");
    const topic = topicEvent
      ? (topicEvent.content as RoomTopicContent).topic || null
      : null;

    const joinedMembers = state.filter(
      (e) =>
        e.type === "m.room.member" &&
        (e.content as RoomMemberContent).membership === "join"
    );

    const members = joinedMembers.map((m) => ({
      user_id: m.state_key,
      displayname: (m.content as RoomMemberContent).displayname || null,
    }));

    const directEvent = state.find(
      (e) => e.type === "m.room.member" && e.state_key === myUserId
    );
    const isDirect = directEvent
      ? (directEvent.content as RoomMemberContent).is_direct || false
      : false;

    return {
      room_id: roomId,
      name,
      topic,
      is_direct: isDirect,
      members,
      member_count: members.length,
    };
  }

  /** Get info for all joined rooms, silently skipping rooms whose state can't be fetched. */
  async getAllRooms(): Promise<RoomInfo[]> {
    const roomIds = await this.getJoinedRoomIds();
    const rooms = await Promise.all(
      roomIds.map((id) => this.getRoomInfo(id).catch(() => null))
    );
    return rooms.filter((r): r is RoomInfo => r !== null);
  }

  /** Find a DM or room containing a user by user ID or display name. Prefers DMs. */
  async findRoomWithUser(
    nameOrId: string
  ): Promise<RoomInfo | null> {
    const rooms = await this.getAllRooms();
    const query = nameOrId.toLowerCase();

    for (const room of rooms) {
      for (const member of room.members) {
        if (member.user_id.toLowerCase() === query) return room;
        if (
          member.displayname &&
          member.displayname.toLowerCase().includes(query)
        ) {
          if (room.is_direct || room.member_count === 2) return room;
        }
      }
    }

    for (const room of rooms) {
      for (const member of room.members) {
        if (
          member.displayname &&
          member.displayname.toLowerCase().includes(query)
        ) {
          return room;
        }
      }
    }

    return null;
  }

  /** Find a joined room by name. Prefers exact match, falls back to substring. */
  async findRoomByName(name: string): Promise<RoomInfo | null> {
    const rooms = await this.getAllRooms();
    const query = name.toLowerCase();

    const exact = rooms.find(
      (r) => r.name?.toLowerCase() === query
    );
    if (exact) return exact;

    return (
      rooms.find((r) =>
        r.name?.toLowerCase().includes(query)
      ) || null
    );
  }

  /** Get an existing DM room with a user, or create one if none exists. */
  async getOrCreateDmRoom(userId: string): Promise<string> {
    const rooms = await this.getAllRooms();
    const existing = rooms.find(
      (r) =>
        (r.is_direct || r.member_count === 2) &&
        r.members.some((m) => m.user_id === userId)
    );
    if (existing) return existing.room_id;

    const data = await this.request<{ room_id: string }>({
      method: "POST",
      path: `${API}/createRoom`,
      body: {
        is_direct: true,
        invite: [userId],
        preset: "trusted_private_chat",
      },
    });
    return data.room_id;
  }

  /** Resolve a flexible target (room ID, alias, person name/ID, or room name) to a room ID and label. */
  async resolveRoomOrPerson(target: string): Promise<{ roomId: string; label: string }> {
    if (target.startsWith("@")) {
      const room = await this.findRoomWithUser(target);
      if (!room)
        throw new Error(`No conversation found with ${target}`);
      return { roomId: room.room_id, label: `DM with ${target}` };
    }

    if (target.startsWith("!") || target.startsWith("#")) {
      const roomId = await this.resolveRoomTarget(target);
      return { roomId, label: target };
    }

    const dm = await this.findRoomWithUser(target);
    if (dm && (dm.is_direct || dm.member_count === 2)) {
      return { roomId: dm.room_id, label: `DM with ${target}` };
    }

    const namedRoom = await this.findRoomByName(target);
    if (namedRoom) {
      return { roomId: namedRoom.room_id, label: `"${namedRoom.name}"` };
    }

    throw new Error(
      `Could not find a room or person matching "${target}". Try using a room ID (!...), alias (#...), or exact user ID (@...).`
    );
  }

  /** Resolve a room ID (!...), alias (#...), or name to a room ID. */
  async resolveRoomTarget(target: string): Promise<string> {
    if (target.startsWith("!")) return target;

    if (target.startsWith("#")) {
      const data = await this.request<{ room_id: string }>({
        path: `${API}/directory/room/${encodeURIComponent(target)}`,
      });
      return data.room_id;
    }

    const byName = await this.findRoomByName(target);
    if (byName) return byName.room_id;

    throw new Error(
      `Could not find room "${target}". Use a room ID (!...), alias (#...), or room name.`
    );
  }

  /** Resolve a display name or user ID (@...) to a user ID, searching the user directory if needed. */
  async resolveUserId(person: string): Promise<string> {
    if (person.startsWith("@")) return person;

    const result = await this.request<{
      results: Array<{ user_id: string }>;
    }>({
      method: "POST",
      path: `${API}/user_directory/search`,
      body: { search_term: person, limit: 1 },
    });

    if (result.results.length === 0) {
      throw new Error(`User "${person}" not found.`);
    }

    return result.results[0].user_id;
  }

  /** Format a Unix timestamp (ms) as an ISO 8601 string. */
  formatTimestamp(ts: number): string {
    return new Date(ts).toISOString();
  }

  /** Extract and format m.room.message events into a simple array. */
  formatMessages(
    events: RoomEvent[]
  ): Array<{
    sender: string;
    time: string;
    body: string;
    event_id: string;
  }> {
    return events
      .filter((e) => e.type === "m.room.message")
      .map((e) => ({
        sender: e.sender,
        time: this.formatTimestamp(e.origin_server_ts),
        body: (e.content as MessageContent).body || "",
        event_id: e.event_id,
      }));
  }
}

export const matrixClient = new MatrixClient();
