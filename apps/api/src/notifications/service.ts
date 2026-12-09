import webpush from "web-push";
import { deleteExpoTokens, listExpoTokensForSession, listPushSubscriptionsForSession } from "./repository";

const subject = process.env.VAPID_SUBJECT;
const publicKey = process.env.VAPID_PUBLIC_KEY;
const privateKey = process.env.VAPID_PRIVATE_KEY;

if (subject && publicKey && privateKey) {
  webpush.setVapidDetails(subject, publicKey, privateKey);
}

export function getVapidPublicKey() {
  return publicKey ?? null;
}

export async function notifySessionStarted(sessionId: string, title: string) {
  await Promise.all([sendWebPush(sessionId, title), sendExpoPush(sessionId, title)]);
}

async function sendExpoPush(sessionId: string, title: string) {
  const tokens = await listExpoTokensForSession(sessionId);
  // Expo accepts at most 100 messages per request.
  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100);
    try {
      const res = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch.map((to) => ({
          to, title: `${title} is live`, body: "It's happening now.", data: { sessionId }, sound: "default",
        }))),
      });
      const { data } = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      const dead = batch.filter((_, index) => data?.[index]?.details?.error === "DeviceNotRegistered");
      if (dead.length) await deleteExpoTokens(dead);
    } catch (error) {
      console.error("Failed to deliver Expo push", error);
    }
  }
}

async function sendWebPush(sessionId: string, title: string) {
  if (!subject || !publicKey || !privateKey) return;
  const subscriptions = await listPushSubscriptionsForSession(sessionId);
  const payload = JSON.stringify({
    title: `${title} is live`,
    body: "Your session is happening now.",
    sessionId,
  });

  await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, payload);
    } catch (error: unknown) {
      const statusCode = (error as { statusCode?: number }).statusCode;
      if (statusCode === 404 || statusCode === 410) {
        return;
      }
      console.error("Failed to deliver push notification", error);
    }
  }));
}