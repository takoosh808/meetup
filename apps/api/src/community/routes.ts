import { Router } from "express";
import { z } from "zod";
import { optionalAuth, requireAuth } from "../auth/middleware";
import { activityTypes } from "../sessions/schemas";
import {
  addGroupMember,
  removeGroupMember,
  createFriendRequest,
  createGroup,
  listFriendships,
  listGroupsForUser,
  isGroupOwner,
  setFriendPriority,
  setGroupPriority,
  updateFriendRequest,
  findUserByUsername,
  createPost,
  deletePost,
  listPosts,
  reportPost,
  searchPeople,
  setBlocked,
  suggestPeople,
  getProfile,
  listFriendEvents,
  listGroupEvents,
} from "./repository";

const groupSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  activityType: z.enum(activityTypes).default("other"),
});

export const communityRouter = Router();
communityRouter.get("/groups", optionalAuth, async (req, res) => {
  const search = typeof req.query.q === "string" ? req.query.q.slice(0, 80) : "";
  res.json({ groups: await listGroupsForUser(req.userId ?? null, search) });
});

communityRouter.get("/groups/:groupId/events", optionalAuth, async (req, res) => {
  res.json({ events: await listGroupEvents(req.params.groupId as string) });
});

communityRouter.get("/posts", optionalAuth, async (req, res) => {
  res.json({ posts: await listPosts(req.userId ?? null) });
});

communityRouter.use(requireAuth);

communityRouter.post("/groups", async (req, res) => {
  const parsed = groupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Invalid group" });
  res.status(201).json({ group: await createGroup(req.userId!, parsed.data.name, parsed.data.description, parsed.data.activityType) });
});

communityRouter.post("/groups/:groupId/members", async (req, res) => {
  const requestedUser = req.body.userId ?? req.userId;
  const userId = z.string().uuid().safeParse(requestedUser);
  if (!userId.success) return res.status(400).json({ error: "Invalid user" });
  if (userId.data !== req.userId && !(await isGroupOwner(req.params.groupId, req.userId!))) {
    return res.status(403).json({ error: "Only the group owner can add members" });
  }
  await addGroupMember(req.params.groupId, userId.data);
  res.status(204).send();
});

communityRouter.delete("/groups/:groupId/members/me", async (req, res) => {
  if (!(await removeGroupMember(req.params.groupId, req.userId!))) {
    return res.status(400).json({ error: "Not a member, or you own this group" });
  }
  res.status(204).send();
});

communityRouter.post("/groups/:groupId/priority", async (req, res) => {
  await setGroupPriority(req.params.groupId, req.userId!, Boolean(req.body.priority));
  res.status(204).send();
});

communityRouter.get("/friends", async (req, res) => {
  res.json({ friendships: await listFriendships(req.userId!) });
});

communityRouter.post("/friends/requests", async (req, res) => {
  const addresseeId = z.string().uuid().safeParse(req.body.userId);
  if (!addresseeId.success || addresseeId.data === req.userId) {
    return res.status(400).json({ error: "Invalid friend" });
  }
  res.status(201).json({ status: await createFriendRequest(req.userId!, addresseeId.data) });
});

communityRouter.post("/friends/requests/:requesterId/accept", async (req, res) => {
  const status = await updateFriendRequest(req.userId!, req.params.requesterId, "accepted");
  if (!status) return res.status(404).json({ error: "Friend request not found" });
  res.json({ status });
});

communityRouter.post("/friends/requests/:requesterId/reject", async (req, res) => {
  const status = await updateFriendRequest(req.userId!, req.params.requesterId, "rejected");
  if (!status) return res.status(404).json({ error: "Friend request not found" });
  res.json({ status });
});

communityRouter.post("/friends/:friendId/priority", async (req, res) => {
  await setFriendPriority(req.userId!, req.params.friendId, Boolean(req.body.priority));
  res.status(204).send();
});

communityRouter.get("/friends/by-username", async (req, res) => {
  const username = z.string().trim().min(1).safeParse(req.query.username);
  if (!username.success) return res.status(400).json({ error: "Username is required" });
  const user = await findUserByUsername(username.data, req.userId!);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ user });
});

communityRouter.get("/friends/:friendId/events", async (req, res) => {
  res.json({ events: await listFriendEvents(req.userId!, req.params.friendId) });
});
const postSchema = z.object({
  body: z.string().trim().min(1, "Write something first").max(500, "Keep it under 500 characters"),
  sessionId: z.string().uuid().optional(),
});

communityRouter.post("/posts", async (req, res) => {
  const parsed = postSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const post = await createPost(req.userId!, parsed.data.body, parsed.data.sessionId);
  if (post === "rate_limited") return res.status(429).json({ error: "That's 10 posts today. Try again tomorrow." });
  if (post === "no_session") return res.status(400).json({ error: "You can only post about upcoming events, or recap one you hosted or went to" });
  res.status(201).json({ post });
});

communityRouter.delete("/posts/:postId", async (req, res) => {
  if (!(await deletePost(req.params.postId, req.userId!))) return res.status(404).json({ error: "Post not found" });
  res.status(204).send();
});

communityRouter.post("/posts/:postId/report", async (req, res) => {
  await reportPost(req.params.postId, req.userId!);
  res.status(204).send();
});

communityRouter.post("/users/:userId/block", async (req, res) => {
  if (req.params.userId === req.userId) return res.status(400).json({ error: "You can't block yourself" });
  await setBlocked(req.userId!, req.params.userId, true);
  res.status(204).send();
});

communityRouter.delete("/users/:userId/block", async (req, res) => {
  await setBlocked(req.userId!, req.params.userId, false);
  res.status(204).send();
});

communityRouter.get("/people", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 60) : "";
  const activity = z.enum(activityTypes).safeParse(req.query.activity);
  if (q.length < 2 && !activity.success) return res.json({ people: [] });
  res.json({ people: await searchPeople(req.userId!, q, activity.success ? activity.data : "") });
});

communityRouter.get("/people/suggested", async (req, res) => {
  res.json({ people: await suggestPeople(req.userId!) });
});

communityRouter.get("/users/:userId", async (req, res) => {
  const profile = await getProfile(req.userId!, req.params.userId);
  if (!profile) return res.status(404).json({ error: "Person not found" });
  res.json({ profile });
});
