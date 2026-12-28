// Projects shown before their code is public. Edit by hand. A stub goes away by
// itself once a repo of the same name is announced on the relay, so nothing here
// has to be removed in step with a release. Only put in what may be public.
export type Stub = { name: string; description: string; tags: string[]; web: string };

export const STUBS: Stub[] = [
  {
    name: "nbridge",
    description: "Relay viewer and the signer's monitor: where you say yes or no when an app asks for something unusual.",
    tags: ["n-suite", "nostr"],
    web: "https://nfunc.xyz/nbridge",
  },
  {
    name: "nsign",
    description: "Remote signer: keeps your key at home, encrypted, and signs for the apps you have paired with it.",
    tags: ["n-suite", "nostr"],
    web: "https://nfunc.xyz/nsign",
  },
];
