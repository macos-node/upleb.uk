import { describe, expect, it } from "vitest";
import { ANNOUNCEMENT, STATE, buildGraph, latestRelease, normaliseTag, type NostrEvent } from "./graph";

const PK = "50dbc01b9460982c93c17fc506d39a6d27ed822b654cd6c27a6eab74ecdeff98";
let n = 0;
const ann = (d: string, tags: string[] = [], extra: Partial<NostrEvent> = {}, more: string[][] = []): NostrEvent => ({
  id: String(++n).padStart(64, "0"), kind: ANNOUNCEMENT, pubkey: PK, created_at: 100,
  tags: [["d", d], ...tags.map((t) => ["t", t]), ...more], ...extra,
});
const hub = (g: ReturnType<typeof buildGraph>, tag: string) => g.hubs.find((h) => h.tag === tag);

describe("buildGraph", () => {
  it("a new repo joins its project by tag alone", () => {
    const g = buildGraph([ann("one", ["n-suite"]), ann("two", ["n-suite", "audio"])]);
    expect(hub(g, "n-suite")?.repos).toHaveLength(2);
    expect(hub(g, "n-suite")?.kind).toBe("project");
    expect(hub(g, "audio")).toBeUndefined(); // one repo is not a link
  });
  it("an unlisted tag becomes a type once shared", () => {
    expect(hub(buildGraph([ann("a", ["maps"]), ann("b", ["maps"])]), "maps")?.kind).toBe("type");
    expect(buildGraph([ann("a", ["constructor"]), ann("b", ["constructor"])]).hubs[0].kind).toBe("type");
  });
  it("a repo with no tags is kept, unattached", () => {
    const g = buildGraph([ann("solo")]);
    expect(g.repos.map((r) => r.name)).toEqual(["solo"]);
    expect(g.hubs).toEqual([]);
  });
  it("the newest announcement wins, in either order", () => {
    const old = ann("a", ["n-suite"]), now = ann("a", [], { created_at: 200 });
    for (const evs of [[old, now], [now, old]]) expect(buildGraph(evs).hubs).toEqual([]);
  });
  it("two owners' repos of one name stay apart", () => {
    expect(buildGraph([ann("a"), ann("a", [], { pubkey: "5d807e4ef06d24036b99c9a9fc0608b4c61070dcb56a95865f0ee3cff7b6cf8d" })]).repos).toHaveLength(2);
  });
  it("a stub joins its project, and gives way to the real repo", () => {
    const stub = { name: "soon", description: "", tags: ["n-suite"], web: "https://nfunc.xyz/soon" };
    const before = buildGraph([ann("one", ["n-suite"])], [stub]);
    expect(hub(before, "n-suite")?.repos).toContain("stub:soon");
    const after = buildGraph([ann("one", ["n-suite"]), ann("soon", ["n-suite"])], [stub]);
    expect(after.repos.map((r) => [r.name, !!r.stub])).toEqual([["one", false], ["soon", false]]);
  });
  it("drops links that are not https", () => {
    const [r] = buildGraph([ann("a", [], {}, [["web", "javascript:alert(1)"], ["clone", "file://git.upleb.uk/x"]])]).repos;
    expect([r.web, r.cloneHttps]).toEqual([null, null]);
  });
});

it("spellings meet", () => {
  expect(["#N-Suite", "nsuite", "n suite"].map(normaliseTag)).toEqual(["n-suite", "n-suite", "n-suite"]);
});
it("picks the newest plain release", () => {
  const refs = ["v0.9.0", "v0.10.0", "v0.11.0-beta.1", "v0.10.0^{}"].map((t) => [`refs/tags/${t}`, "x"]);
  expect(latestRelease({ ...ann("a", [], { kind: STATE }), tags: refs })).toBe("v0.10.0");
});

it("a tag named after the repo counts as its release, another name's does not", () => {
  const refs = ["ntune-v0.3.1", "ntune-v0.3.2", "ntune-v0.4.0-beta.1", "other-v9.0.0"].map((t) => [`refs/tags/${t}`, "x"]);
  expect(latestRelease({ ...ann("ntune", [], { kind: STATE }), tags: [["d", "ntune"], ...refs] })).toBe("v0.3.2");
});
