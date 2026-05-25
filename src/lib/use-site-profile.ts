'use client';

import { useEffect, useState } from 'react';

import { apiClient, ApiNotFoundError } from './api-client';
import type { SiteProfile } from '../types/index';

/**
 * Two-layer profile cache for the public site:
 *
 *  1. **Module-level cache** — shared by every component that calls
 *     `useSiteProfile()` on the same page, so Hero + About make one
 *     round-trip not two.
 *  2. **`localStorage` cache** — survives page reloads, so a returning
 *     visitor sees their saved profile content synchronously instead of
 *     flashing the build-time defaults from site-config.ts for the
 *     ~100–300 ms it takes the API to respond.
 *
 * Why both: useState's initial value must be deterministic across SSR
 * (no localStorage) and the first client render (would diverge), so we
 * can't seed state directly from `localStorage` without producing a
 * hydration mismatch.  The effect reads localStorage *after* hydration,
 * making the swap happen ~5 ms after first paint instead of ~200 ms.
 */
const LOCAL_STORAGE_KEY = 'site:profile';

interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function readLocalCache(): SiteProfile | null {
  const g = globalThis as { localStorage?: MinimalStorage };
  if (!g.localStorage) return null;
  try {
    const raw = g.localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as SiteProfile) : null;
  } catch {
    return null;
  }
}

function writeLocalCache(profile: SiteProfile | null): void {
  const g = globalThis as { localStorage?: MinimalStorage };
  if (!g.localStorage) return;
  try {
    if (profile === null) {
      g.localStorage.removeItem(LOCAL_STORAGE_KEY);
    } else {
      g.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Quota errors, private-browsing modes, etc. — silently ignore;
    // the in-memory cache + API refresh still works.
  }
}

let cachedProfile: SiteProfile | null = null;
let pendingFetch: Promise<SiteProfile | null> | null = null;

function fetchProfile(): Promise<SiteProfile | null> {
  if (pendingFetch) return pendingFetch;
  pendingFetch = apiClient
    .getSiteProfile()
    .then((p) => {
      cachedProfile = p;
      writeLocalCache(p);
      return p;
    })
    .catch((err: unknown) => {
      if (err instanceof ApiNotFoundError) {
        // Profile was deleted on the server — wipe the cache so we don't
        // keep showing stale data after a reset.
        writeLocalCache(null);
        return null;
      }
      // Other transient errors — keep whatever cached value we had.
      return cachedProfile;
    })
    .finally(() => {
      pendingFetch = null;
    });
  return pendingFetch;
}

export function useSiteProfile(): {
  profile: SiteProfile | null;
  loaded: boolean;
} {
  const [profile, setProfile] = useState<SiteProfile | null>(cachedProfile);
  const [loaded, setLoaded] = useState<boolean>(cachedProfile !== null);

  useEffect(() => {
    let cancelled = false;

    // 1. Synchronous read of the persisted cache — instant swap for
    //    return visitors.  Only runs on the client (no localStorage on
    //    the server), so it's safely deferred to useEffect.
    if (!cachedProfile) {
      const local = readLocalCache();
      if (local) {
        cachedProfile = local;
        setProfile(local);
        setLoaded(true);
      }
    }

    // 2. Background refresh from the API.  If the saved profile changed
    //    between visits, this re-renders with the fresh data; usually
    //    invisible because the cached value already matches.
    void fetchProfile().then((p) => {
      if (cancelled) return;
      setProfile(p);
      setLoaded(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  return { profile, loaded };
}
