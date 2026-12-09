import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import type { ActivityType, Phase, Recurrence, Session } from "./events";

// In development the phone reaches your PC at the same address it loads the app from (Metro),
// so the API is found without typing an IP. Release builds use EXPO_PUBLIC_API_URL or the deployed API.
const devHost = __DEV__ ? Constants.expoConfig?.hostUri?.split(":")[0] : undefined;
const API_URL = process.env.EXPO_PUBLIC_API_URL
  ?? (devHost ? `http://${devHost}:4000` : "https://meetup-2ltu.onrender.com");
const TIMEOUT_MS = 20_000;

// The auth provider listens so a rejected token signs you out instead of failing every request.
let onUnauthorized: () => void = () => undefined;
export const setUnauthorizedHandler = (handler: () => void) => { onUnauthorized = handler; };
export const TOKEN_KEY = "meetup.token";

export interface User { id: string; email: string; displayName: string; isAdmin: boolean }
export interface Group {
  id: string; name: string; description: string | null; activity_type: ActivityType;
  role: "owner" | "member"; member_count: number; upcoming_count: number; owner_name: string;
  is_member: boolean; priority_updates: boolean;
}
export interface Friendship {
  requester_id: string; addressee_id: string; status: "pending" | "accepted" | "rejected";
  requester_name: string; addressee_name: string; incoming: boolean; priority_updates: boolean;
}
export interface GoingSession {
  id: string; title: string; status: string; scheduled_at: string; duration_minutes: number;
  checkin_radius_m: number; latitude: number; longitude: number; rsvp_status: string;
}
interface CommunityEvent { id: string; title: string; activity_type: ActivityType; status: string; scheduled_at: string; duration_minutes: number }
export type StoryEvent = Pick<Session, "id" | "title" | "activity_type" | "status" | "scheduled_at" | "duration_minutes"
  | "heading_there_count" | "checked_in_count" | "current_user_is_heading_there">;
export interface Post {
  id: string; body: string; created_at: string; author_id: string; author_name: string; phase: Phase;
  session: StoryEvent | null;
  /** After an event: its next run, if there is one. */
  next_session: StoryEvent | null;
}
export interface Person { id: string; display_name: string; friendship?: Friendship["status"] | null; shared_count?: number; shares_group?: boolean }
export interface Profile {
  id: string; display_name: string; created_at: string; friendship: Friendship["status"] | null;
  activities: ActivityType[]; shared_groups: { id: string; name: string; activity_type: ActivityType }[];
  upcoming: Pick<Session, "id" | "title" | "activity_type" | "status" | "scheduled_at" | "duration_minutes">[];
}
export interface Location { latitude: number; longitude: number; accuracyM: number }
export interface SessionInput {
  title: string; activityType: ActivityType; description?: string; scheduledAt: string; durationMinutes: number;
  broadcastRadiusM: number; checkinRadiusM: number; shutoffRadiusM: number;
  recurrence: Recurrence; repeatDays: number[]; timezone: string;
  groupId?: string; anchor: Location;
}

// Read on every call so the background check-in task (no React tree) uses the same path.
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, controller.signal.aborted
      ? "The server is taking too long. Try again in a moment."
      : "Can't reach the server. Check your connection.");
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 && token) onUnauthorized();
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Something went wrong (${res.status}).`);
  return body as T;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

const send = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  login: (email: string, password: string) => request<{ token: string; user: User }>("/auth/login", send("POST", { email, password })),
  signup: (email: string, password: string, displayName: string) =>
    request<{ token: string; user: User }>("/auth/signup", send("POST", { email, password, displayName })),
  me: () => request<{ user: User }>("/auth/me"),

  nearby: (latitude: number, longitude: number, radiusM: number) =>
    request<{ sessions: Session[] }>(`/sessions/nearby?latitude=${latitude}&longitude=${longitude}&radiusM=${radiusM}`),
  going: () => request<{ sessions: GoingSession[] }>("/sessions/going"),
  mine: () => request<{ sessions: Session[] }>("/sessions/mine"),
  toggleGoing: (id: string) => request<{ isHeadingThere: boolean }>(`/sessions/${id}/rsvp`, send("POST")),
  directions: (id: string) => request<{ anchor: { latitude: number; longitude: number } }>(`/sessions/${id}/directions`),
  sendLocation: (id: string, location: Location) =>
    request<{ attendanceStatus: "heading_there" | "checked_in" }>(`/sessions/${id}/location`, send("POST", location)),
  sendHostLocation: (id: string, location: Location) =>
    request<{ status: "live" | "ended" }>(`/sessions/${id}/host-location`, send("POST", location)),
  createSession: (input: SessionInput) => request<{ session: Session }>("/sessions", send("POST", input)),
  updateSession: (id: string, input: SessionInput) => request<{ session: Session }>(`/sessions/${id}`, send("PUT", input)),
  deleteSession: (id: string) => request<void>(`/sessions/${id}`, send("DELETE")),
  startSession: (id: string) => request<{ session: Session }>(`/sessions/${id}/start`, send("POST")),
  endSession: (id: string) => request<{ session: Session }>(`/sessions/${id}/end`, send("POST")),
  setTimeLeft: (id: string, remainingMinutes: number) =>
    request<{ session: Session }>(`/sessions/${id}/time-limit`, send("POST", { remainingMinutes })),

  groups: (q = "") => request<{ groups: Group[] }>(`/community/groups?q=${encodeURIComponent(q)}`),
  createGroup: (name: string, activityType: ActivityType, description?: string) =>
    request<{ group: Group }>("/community/groups", send("POST", { name, activityType, description })),
  joinGroup: (id: string) => request<void>(`/community/groups/${id}/members`, send("POST", {})),
  leaveGroup: (id: string) => request<void>(`/community/groups/${id}/members/me`, send("DELETE")),
  setGroupPriority: (id: string, priority: boolean) => request<void>(`/community/groups/${id}/priority`, send("POST", { priority })),
  groupEvents: (id: string) => request<{ events: CommunityEvent[] }>(`/community/groups/${id}/events`),

  friends: () => request<{ friendships: Friendship[] }>("/community/friends"),
  requestFriend: (userId: string) => request<{ status: string }>("/community/friends/requests", send("POST", { userId })),
  answerFriend: (requesterId: string, decision: "accept" | "reject") =>
    request<{ status: string }>(`/community/friends/requests/${requesterId}/${decision}`, send("POST")),

  posts: () => request<{ posts: Post[] }>("/community/posts"),
  createPost: (body: string, sessionId?: string) => request<{ post: { id: string } }>("/community/posts", send("POST", { body, sessionId })),
  deletePost: (id: string) => request<void>(`/community/posts/${id}`, send("DELETE")),
  reportPost: (id: string) => request<void>(`/community/posts/${id}/report`, send("POST")),
  blockUser: (id: string) => request<void>(`/community/users/${id}/block`, send("POST")),
  people: (q: string, activity: string) =>
    request<{ people: Person[] }>(`/community/people?q=${encodeURIComponent(q)}&activity=${encodeURIComponent(activity)}`),
  profile: (id: string) => request<{ profile: Profile }>(`/community/users/${id}`),
  suggestedPeople: () => request<{ people: Person[] }>("/community/people/suggested"),

  registerPushToken: (token: string) => request<void>("/notifications/expo-token", send("POST", { token })),
};
