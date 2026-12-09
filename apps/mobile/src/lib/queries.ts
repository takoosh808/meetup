import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { askForAutoCheckin, syncGeofences, toLocation } from "./checkin";
import type { Session } from "./events";
import { enablePush } from "./push";

export const keys = {
  nearby: (lat: number, lng: number, r: number) => ["nearby", lat, lng, r] as const,
  going: ["going"] as const,
  mine: ["mine"] as const,
  groups: (q: string) => ["groups", q] as const,
  friends: ["friends"] as const,
  posts: ["posts"] as const,
  people: (q: string, activity: string) => ["people", q, activity] as const,
  suggested: ["people", "suggested"] as const,
  profile: (id: string) => ["people", "profile", id] as const,
};

export function useNearby(center: { latitude: number; longitude: number } | null, radiusM: number) {
  // ~1km grid: small pans hit the cache instead of the server.
  const lat = center ? Math.round(center.latitude * 100) / 100 : 0;
  const lng = center ? Math.round(center.longitude * 100) / 100 : 0;
  return useQuery({
    queryKey: keys.nearby(lat, lng, radiusM),
    queryFn: () => api.nearby(lat, lng, radiusM).then((r) => r.sessions),
    enabled: center !== null,
    refetchInterval: 30_000,
    placeholderData: (previous) => previous,
  });
}

function useGoing() {
  const { user } = useAuth();
  return useQuery({ queryKey: keys.going, queryFn: () => api.going().then((r) => r.sessions), refetchInterval: 60_000, enabled: user !== null });
}

export function useMine() {
  const { user } = useAuth();
  return useQuery({ queryKey: keys.mine, queryFn: () => api.mine().then((r) => r.sessions), refetchInterval: 30_000, enabled: user !== null });
}

export function useToggleGoing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (session: Pick<Session, "id" | "current_user_is_heading_there">) => api.toggleGoing(session.id),
    onMutate: async (session) => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      await queryClient.cancelQueries({ queryKey: ["nearby"] });
      const snapshot = queryClient.getQueriesData<Session[]>({ queryKey: ["nearby"] });
      const going = !session.current_user_is_heading_there;
      queryClient.setQueriesData<Session[]>({ queryKey: ["nearby"] }, (list) =>
        list?.map((s) => s.id === session.id
          ? { ...s, current_user_is_heading_there: going, heading_there_count: (s.heading_there_count ?? 0) + (going ? 1 : -1) }
          : s)
      );
      if (going) {
        // First "I'm going" is the moment these permissions make sense to the user.
        askForAutoCheckin().then(() => enablePush()).catch(() => undefined);
      }
      return { snapshot };
    },
    onError: (_error, _session, context) => context?.snapshot.forEach(([key, data]) => queryClient.setQueryData(key, data)),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["nearby"] });
      queryClient.invalidateQueries({ queryKey: keys.going });
      queryClient.invalidateQueries({ queryKey: keys.posts });
    },
  });
}

// Runs while the app is open: keeps geofences in sync, sends check-in fixes near events
// you're going to, and reports the host's position so a live event can end itself.
export function useLocationTracking() {
  const queryClient = useQueryClient();
  const going = useGoing().data ?? [];
  const mine = useMine().data ?? [];
  // Ticks each minute so an event entering its 30-minute window starts tracking on time.
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const soon = now + 30 * 60_000;
  const checkinIds = going.filter((s) => s.status === "live" || new Date(s.scheduled_at).getTime() < soon).map((s) => s.id).join(",");
  const hostIds = mine.filter((s) => s.status === "live").map((s) => s.id).join(",");
  const goingKey = going.map((s) => s.id).join(",");
  const lastSent = useRef(0);

  useEffect(() => {
    syncGeofences(going).catch(() => undefined);
    // Re-sync only when the set of events changes, not on every refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goingKey]);

  useEffect(() => {
    if (!checkinIds && !hostIds) return;
    let subscription: Location.LocationSubscription | undefined;
    let cancelled = false;
    Location.getForegroundPermissionsAsync().then(async ({ granted }) => {
      if (!granted || cancelled) return;
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 15 },
        (position) => {
          if (Date.now() - lastSent.current < 10_000) return;
          lastSent.current = Date.now();
          const location = toLocation(position);
          for (const id of checkinIds ? checkinIds.split(",") : []) {
            api.sendLocation(id, location)
              .then((r) => { if (r.attendanceStatus === "checked_in") queryClient.invalidateQueries({ queryKey: ["nearby"] }); })
              .catch(() => undefined);
          }
          for (const id of hostIds ? hostIds.split(",") : []) {
            api.sendHostLocation(id, location)
              .then((r) => { if (r.status === "ended") queryClient.invalidateQueries({ queryKey: keys.mine }); })
              .catch(() => undefined);
          }
        }
      );
      if (cancelled) subscription.remove();
    });
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [checkinIds, hostIds, queryClient]);
}
