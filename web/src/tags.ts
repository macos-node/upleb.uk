// What each tag means on the map. This is the only file to edit by hand.
//
// Links come from the hashtags in a repo's own announcement on the relay
// (`ngit init … --hashtag n-suite`). A tag not listed here still links repos:
// it is treated as a type once two of them share it.

export type HubKind = "project" | "type" | "protocol";

export const KNOWN: Record<string, HubKind> = {
  "n-suite": "project",

  nostr: "protocol",
  grasp: "protocol",
  bitcoin: "protocol",
  lightning: "protocol",
  blossom: "protocol",

  audio: "type",
  video: "type",
  "media-catalogue": "type",
};

/** Other spellings of the same tag. */
export const SAME_AS: Record<string, string> = {
  nsuite: "n-suite",
  "media-catalog": "media-catalogue",
  ln: "lightning",
};

/** Tags to add to repos whose announcement doesn't carry them yet. Remove a
 *  line once the repo has been re-announced with the tag itself. */
export const EXTRA: Record<string, string[]> = {
  ndisc: ["n-suite"],
  ntree: ["n-suite"],
  nsmpl: ["n-suite"],
  nplay: ["n-suite"],
  nview: ["n-suite"],
  nping: ["n-suite"],
  nid: ["n-suite"],
  nips: ["nostr"],
};
