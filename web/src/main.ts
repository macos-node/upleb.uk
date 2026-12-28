import "./style.css";
import { buildGraph, type Graph, type Hub, type Repo } from "./graph";
import { createMap } from "./map";
import { watchRepos, type RelayState } from "./relay";
import { STUBS } from "./stubs";
import type { HubKind } from "./tags";

const RELAY = (import.meta.env.DEV && new URLSearchParams(location.search).get("relay")) || "wss://git.upleb.uk";
const KINDS: { kind: HubKind; label: string }[] = [
  { kind: "project", label: "project" },
  { kind: "protocol", label: "protocol" },
  { kind: "type", label: "type" },
];

const $ = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;
type Child = Node | string | null | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Child[]) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c): c is Node | string => !!c));
  return el;
}
const link = (href: string, text: string) => h("a", { href, textContent: text, target: "_blank", rel: "noopener noreferrer" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const day = (s: number) => new Date(s * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

// The code pages ask for this cookie before they open, to keep crawlers out;
// setting it here means "browse code" skips that step (public/gate.html).
document.cookie = "upleb_ok=1; path=/; max-age=31536000; SameSite=Lax; Secure";

let graph: Graph | null = null;
let relay: RelayState = "connecting";
let picked: string | null = null;
let view: "map" | "list" = location.hash === "#list" ? "list" : "map";
const on = new Set<HubKind>(["project", "protocol", "type"]);
const folded = new Set<string>();

const card = $<HTMLElement>("card");
const map = createMap($<SVGSVGElement>("map"), pick);
const shownHubs = (): Hub[] => graph?.hubs.filter((x) => on.has(x.kind)) ?? [];

function copyButton(text: string, what: string) {
  const b = h("button", { type: "button", className: "copy", textContent: "copy", ariaLabel: `Copy ${what}` });
  b.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = "copied";
    } catch {
      b.textContent = "couldn't copy";
    }
    setTimeout(() => (b.textContent = "copy"), 1500);
  };
  return b;
}
const field = (label: string, value: string, what: string) =>
  h("div", { className: "field" }, h("span", { className: "k", textContent: label }),
    h("code", { textContent: value, title: value }), copyButton(value, what));

function tagButtons(repo: Repo) {
  const hubs = shownHubs();
  return h("div", { className: "tags" }, ...repo.tags.map((t) => {
    const hub = hubs.find((x) => x.tag === t);
    return hub
      ? h("button", { type: "button", className: `tag ${hub.kind}`, textContent: t, onclick: () => pick(hub.id) })
      : h("span", { className: "tag", textContent: t });
  }));
}

const published = (repos: Repo[]) => repos.filter((r) => !r.stub).length;
/** "10 repos · 2 in development" */
const tally = (repos: Repo[]) =>
  [plural(published(repos), "repo"), repos.length > published(repos) && `${repos.length - published(repos)} in development`].filter(Boolean).join(" · ");

function repoBody(repo: Repo) {
  if (repo.stub)
    return [
      h("p", { className: "stage-note", textContent: "in development" }),
      h("p", { className: "about", textContent: repo.description }),
      tagButtons(repo),
      h("p", { className: "meta", textContent: "Not released yet, and the source is not public." }),
      repo.web && h("p", { className: "links" }, link(repo.web, "about " + repo.name)),
    ];
  return [
    h("p", { className: "about", textContent: repo.description || "No description." }),
    field("npub", repo.npub, "npub"),
    field("nostr", repo.cloneNostr, "nostr clone address"),
    repo.cloneHttps && field("https", repo.cloneHttps, "https clone address"),
    tagButtons(repo),
    h("p", { className: "meta" }, `${repo.release ? `${repo.release} · ` : ""}updated ${day(repo.updatedAt)}`),
    h("p", { className: "links" }, link(repo.browse, "browse code"), repo.web && link(repo.web, new URL(repo.web).hostname.replace(/^www\./, ""))),
  ];
}

function drawCard() {
  const repo = graph?.repos.find((r) => r.id === picked);
  const hub = shownHubs().find((x) => x.id === picked);
  if (!repo && !hub) picked = null;
  card.hidden = view !== "map" || !picked;
  map.select(picked, shownHubs());
  // On a phone the card is a sheet over the bottom of the page instead.
  map.cover(!card.hidden && matchMedia("(min-width: 900px)").matches ? 346 : 0);
  if (card.hidden) return card.replaceChildren();
  const close = h("button", { type: "button", className: "close", textContent: "×", ariaLabel: "Close", onclick: () => pick(null) });
  if (repo) return card.replaceChildren(h("div", { className: "head" }, h("h2", { textContent: repo.name }), close), ...repoBody(repo).filter((x) => !!x));
  const names = hub!.repos.map((id) => graph!.repos.find((r) => r.id === id)!);
  const fold = h("button", { type: "button", className: "fold", textContent: folded.has(hub!.id) ? "open out on the map" : "fold away" });
  fold.onclick = () => {
    if (!folded.delete(hub!.id)) folded.add(hub!.id);
    draw();
  };
  card.replaceChildren(
    h("div", { className: "head" }, h("h2", { textContent: hub!.tag }), close),
    h("p", { className: "meta", textContent: `${hub!.kind} · ${tally(names)}` }),
    h("div", { className: "members" }, ...names.map((r) => h("button", {
      type: "button", textContent: r.name,
      onclick: () => {
        for (const x of graph!.hubs) if (x.repos.includes(r.id)) folded.delete(x.id);
        picked = r.id;
        draw();
      },
    }))),
    ...(hub!.kind === "project" ? [fold] : []),
  );
}
function pick(id: string | null) {
  picked = id === picked ? null : id;
  if (view === "list" && picked) setView("map");
  else drawCard();
}

function drawList() {
  const projects = graph!.hubs.filter((x) => x.kind === "project");
  const placed = new Set(projects.flatMap((p) => p.repos));
  const groups = [
    ...projects.map((p) => ({ title: p.tag, repos: graph!.repos.filter((r) => p.repos.includes(r.id)) })),
    { title: projects.length ? "not in a project" : "repositories", repos: graph!.repos.filter((r) => !placed.has(r.id)) },
  ].filter((g) => g.repos.length);
  $<HTMLElement>("list").replaceChildren(...groups.map((g) =>
    h("section", {}, h("h2", { textContent: g.title }),
      ...g.repos.map((r) => h("article", {}, h("h3", { textContent: r.name }), ...repoBody(r).filter((x) => !!x))))));
}

function draw() {
  const msg = $<HTMLElement>("message");
  msg.className = `message ${relay}`;
  msg.textContent = graph && published(graph.repos) ? "" : relay === "down" ? "can't reach git.upleb.uk · trying again…"
    : graph ? "no repositories published yet" : "loading from git.upleb.uk…";
  const chip = $<HTMLElement>("relay");
  chip.className = `relay ${relay}`;
  chip.textContent = `git.upleb.uk${relay === "down" ? " · can't be reached" : ""}`;
  chip.title = relay === "live" ? "Connected: new repos appear by themselves" : relay;
  $<HTMLElement>("count").textContent = graph ? tally(graph.repos) : "";
  for (const v of ["map", "list"] as const) $<HTMLElement>(`view-${v}`).setAttribute("aria-pressed", String(view === v));
  $<HTMLElement>("map").classList.toggle("off", view !== "map");
  $<HTMLElement>("list").hidden = view !== "list";
  $<HTMLElement>("kinds").hidden = view !== "map";
  if (!graph) return;
  $<HTMLElement>("kinds").replaceChildren(h("span", { textContent: "link by" }), ...KINDS
    .filter((k) => graph!.hubs.some((x) => x.kind === k.kind))
    .map((k) => {
      const b = h("button", { type: "button", className: k.kind, textContent: k.label });
      b.setAttribute("aria-pressed", String(on.has(k.kind)));
      b.onclick = () => {
        if (!on.delete(k.kind)) on.add(k.kind);
        draw();
        $<HTMLElement>("kinds").querySelector<HTMLElement>(`.${k.kind}`)?.focus();
      };
      return b;
    }));
  if (view === "map") map.update({ repos: graph.repos, hubs: shownHubs() }, new Set([...folded].filter((id) => shownHubs().some((x) => x.id === id))));
  else drawList();
  drawCard();
}
function setView(v: typeof view) {
  view = v;
  history.replaceState(null, "", v === "list" ? "#list" : location.pathname + location.search);
  draw();
  map.show(v === "map");
}

$<HTMLElement>("view-map").onclick = () => setView("map");
$<HTMLElement>("view-list").onclick = () => setView("list");
addEventListener("keydown", (e) => e.key === "Escape" && picked && pick(null));

draw();
watchRepos(RELAY, (events) => { graph = buildGraph(events, STUBS); draw(); }, (s) => { relay = s; draw(); });
