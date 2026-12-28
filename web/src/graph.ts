import { npubEncode } from "nostr-tools/nip19";
import type { Stub } from "./stubs";
import { EXTRA, KNOWN, SAME_AS, type HubKind } from "./tags";

export type NostrEvent = {
  id: string;
  kind: number;
  pubkey: string;
  created_at: number;
  tags: string[][];
};

export type Repo = {
  id: string; // `${pubkey}:${d}`
  d: string;
  name: string;
  npub: string;
  description: string;
  web: string | null;
  cloneNostr: string;
  cloneHttps: string | null;
  browse: string;
  tags: string[];
  release: string | null;
  updatedAt: number;
  stub?: boolean; // in development: no code here yet, see stubs.ts
};

export type Hub = { id: string; tag: string; kind: HubKind; repos: string[] };
export type Graph = { repos: Repo[]; hubs: Hub[] };

export const ANNOUNCEMENT = 30617;
export const STATE = 30618;
const HOST = "git.upleb.uk";

const first = (e: NostrEvent, name: string) =>
  e.tags.find((t) => t[0] === name)?.[1]?.trim() ?? "";

/** Announcements are written by whoever pushes, so only plain web links pass. */
export function safeHttps(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? "");
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function normaliseTag(raw: string): string {
  const t = raw.trim().toLowerCase().replace(/^#/, "").replace(/[\s_]+/g, "-");
  return SAME_AS[t] ?? t;
}

/** The newest plain release (v1.2.3) named in the repo's state event. */
export function latestRelease(state: NostrEvent | undefined): string | null {
  let best: { v: number[]; name: string } | null = null;
  // A repo that holds several things tags them by name: ntune-v0.3.2.
  const own = state ? `refs/tags/${first(state, "d")}-` : "";
  for (const [ref] of state?.tags ?? []) {
    const tag = ref?.startsWith(own) ? `refs/tags/${ref.slice(own.length)}` : ref;
    const m = /^refs\/tags\/(v?(\d+)\.(\d+)\.(\d+))$/.exec(tag ?? "");
    if (!m) continue;
    const v = [Number(m[2]), Number(m[3]), Number(m[4])];
    const diff = best ? v[0] - best.v[0] || v[1] - best.v[1] || v[2] - best.v[2] : 1;
    if (diff > 0) best = { v, name: m[1] };
  }
  return best?.name ?? null;
}

export function parseRepo(ann: NostrEvent, state?: NostrEvent): Repo | null {
  const d = first(ann, "d");
  if (ann.kind !== ANNOUNCEMENT || !d) return null;
  const npub = npubEncode(ann.pubkey);
  const clones = ann.tags.find((t) => t[0] === "clone")?.slice(1) ?? [];
  const path = encodeURIComponent(d);
  const tags = ann.tags.filter((t) => t[0] === "t" && t[1]).map((t) => normaliseTag(t[1]));
  return {
    id: `${ann.pubkey}:${d}`,
    d,
    name: first(ann, "name") || d,
    npub,
    description: first(ann, "description"),
    web: safeHttps(first(ann, "web")),
    cloneNostr: `nostr://${npub}/${HOST}/${path}`,
    cloneHttps: safeHttps(clones.find((c) => c.includes(`//${HOST}/`))),
    browse: `https://upleb.uk/${npub}/${path}/`,
    tags: [...new Set([...tags, ...(EXTRA[d] ?? [])])].sort(),
    release: latestRelease(state),
    updatedAt: Math.max(ann.created_at, state?.created_at ?? 0),
  };
}

function stubRepo(s: Stub): Repo {
  return {
    id: `stub:${s.name}`, d: s.name, name: s.name, npub: "", description: s.description, web: safeHttps(s.web),
    cloneNostr: "", cloneHttps: null, browse: "", tags: s.tags.map(normaliseTag).sort(), release: null, updatedAt: 0, stub: true,
  };
}

const ORDER: Record<HubKind, number> = { project: 0, protocol: 1, type: 2 };

export function buildGraph(events: Iterable<NostrEvent>, stubs: Stub[] = []): Graph {
  // Both kinds are replaceable: the newest per author and name wins.
  const newest = new Map<string, NostrEvent>();
  for (const e of events) {
    const key = `${e.kind}:${e.pubkey}:${first(e, "d")}`;
    const cur = newest.get(key);
    if (!cur || e.created_at > cur.created_at || (e.created_at === cur.created_at && e.id < cur.id))
      newest.set(key, e);
  }
  const repos: Repo[] = [];
  for (const e of newest.values()) {
    if (e.kind !== ANNOUNCEMENT) continue;
    const repo = parseRepo(e, newest.get(`${STATE}:${e.pubkey}:${first(e, "d")}`));
    if (repo) repos.push(repo);
  }
  const real = new Set(repos.map((r) => r.d));
  repos.push(...stubs.filter((s) => !real.has(s.name)).map(stubRepo));
  repos.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const byTag = new Map<string, string[]>();
  for (const r of repos) for (const t of r.tags) byTag.set(t, [...(byTag.get(t) ?? []), r.id]);

  const hubs: Hub[] = [];
  for (const [tag, ids] of byTag) {
    const known = Object.hasOwn(KNOWN, tag) ? KNOWN[tag] : undefined;
    // A project shows from its first repo; other tags once they link something.
    if (known !== "project" && ids.length < 2) continue;
    hubs.push({ id: `#${tag}`, tag, kind: known ?? "type", repos: ids });
  }
  hubs.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.tag.localeCompare(b.tag));
  return { repos, hubs };
}
