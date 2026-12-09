/** Build a standard MCP text result. */
export function textResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
  };
}

/** Build an MCP error result with isError flag. */
export function errorResult(text: string) {
  return {
    content: [{ type: "text" as const, text }],
    isError: true as const,
  };
}

// --- Shared Matrix API response interfaces ---

export interface MessagesResponse {
  chunk: Array<{
    type: string;
    sender: string;
    content: { msgtype?: string; body?: string } & Record<string, unknown>;
    origin_server_ts: number;
    event_id: string;
  }>;
  start?: string;
  end?: string;
}

export interface SearchResponse {
  search_categories: {
    room_events: {
      results: Array<{
        result: {
          event_id: string;
          sender: string;
          content: { body?: string } & Record<string, unknown>;
          origin_server_ts: number;
          room_id: string;
        };
      }>;
      count: number;
    };
  };
}

export interface SearchFilter {
  rooms?: string[];
  limit?: number;
}

export interface UserDirectoryResponse {
  results: Array<{
    user_id: string;
    display_name?: string;
    avatar_url?: string;
  }>;
  limited: boolean;
}

export interface ProfileResponse {
  displayname?: string;
  avatar_url?: string;
}

export interface PresenceResponse {
  presence: string;
  last_active_ago?: number;
  status_msg?: string;
  currently_active?: boolean;
}

export interface SyncResponse {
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
}
