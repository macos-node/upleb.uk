import {
  forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY,
  type Simulation, type SimulationLinkDatum, type SimulationNodeDatum,
} from "d3-force";
import type { Graph, Hub } from "./graph";
import { ICONS } from "./icons";
import type { HubKind } from "./tags";

type Kind = HubKind | "repo";
type Node = SimulationNodeDatum & { id: string; kind: Kind; label: string; r: number; phase: number; el: SVGGElement; count: SVGTextContentElement | null };
type Link = SimulationLinkDatum<Node> & { kind: HubKind; el: SVGLineElement };

const NS = "http://www.w3.org/2000/svg";
const svg = <K extends keyof SVGElementTagNameMap>(tag: K, cls: string) => {
  const el = document.createElementNS(NS, tag);
  el.setAttribute("class", cls);
  return el;
};
const RADIUS: Record<Kind, number> = { project: 40, protocol: 20, type: 20, repo: 9 };
const still = matchMedia("(prefers-reduced-motion: reduce)");

export function createMap(root: SVGSVGElement, onPick: (id: string | null) => void) {
  const lines = root.appendChild(svg("g", "lines"));
  const dots = root.appendChild(svg("g", "dots"));
  let nodes: Node[] = [];
  let links: Link[] = [];
  let loose = new Set<Node>(); // repos nothing links to: kept along the bottom
  let width = 0;
  let height = 0;
  let covered = 0;
  let frame = 0;
  let visible = true;

  const linkForce = forceLink<Node, Link>([]).id((n) => n.id);
  const sim: Simulation<Node, Link> = forceSimulation<Node, Link>([])
    .force("link", linkForce)
    .force("collide", forceCollide<Node>((n) => (n.kind === "repo" ? 38 : n.r + 20)))
    .stop();

  const resize = () => {
    const box = root.getBoundingClientRect();
    if (!box.width || (box.width === width && box.height === height)) return;
    recentre((box.width - width) / 2, (box.height - height) / 2);
    width = box.width;
    height = box.height;
    arrange();
  };
  // Carry the layout along when the middle moves: the forces that hold it there
  // are too gentle to bring it all the way by themselves.
  const recentre = (dx: number, dy: number) => {
    for (const n of nodes) {
      n.x = (n.x ?? 0) + dx;
      n.y = (n.y ?? 0) + dy;
    }
  };
  // Sets the forces for the space there is, less what an open card covers.
  const arrange = () => {
    const free = width - covered;
    root.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const roomy = Math.min(1.35, Math.sqrt(free * height) / 580);
    linkForce
      .distance((l) => (l.kind === "project" ? 125 : 150) * roomy)
      .strength((l) => (l.kind === "project" ? 0.35 : 0.08));
    sim
      .force("charge", forceManyBody<Node>().strength((n) => (n.kind === "repo" ? -260 : -520) * roomy))
      // Pull harder along the short side, so the map fills the shape it has.
      .force("x", forceX<Node>(free / 2).strength(free < height ? 0.11 : 0.05))
      .force("y", forceY<Node>((n) => (loose.has(n) ? height - 40 : height / 2)).strength((n) => (loose.has(n) ? 0.5 : free < height ? 0.05 : 0.11)));
    sim.alpha(Math.max(sim.alpha(), 0.3));
    run();
  };

  const place = (t: number) => {
    const at = new Map<string, [number, number]>();
    for (const n of nodes) {
      // Room for half the label (13px monospace, about 8px a letter) and the drift.
      const side = Math.max(n.r + 8, n.label.length * 4 + 8);
      n.x = Math.max(side, Math.min(width - covered - side, n.x ?? 0));
      n.y = Math.max(n.r + 8, Math.min(height - n.r - 24, n.y ?? 0));
      // A slow drift on top of the settled layout.
      const d = still.matches || n.fx != null ? 0 : n.kind === "repo" ? 5 : 3;
      const x = n.x + Math.sin(t / 2600 + n.phase) * d;
      const y = n.y + Math.cos(t / 3100 + n.phase * 1.7) * d;
      at.set(n.id, [x, y]);
      n.el.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    }
    for (const l of links) {
      const [x1, y1] = at.get((l.source as Node).id)!;
      const [x2, y2] = at.get((l.target as Node).id)!;
      l.el.setAttribute("x1", x1.toFixed(2));
      l.el.setAttribute("y1", y1.toFixed(2));
      l.el.setAttribute("x2", x2.toFixed(2));
      l.el.setAttribute("y2", y2.toFixed(2));
    }
  };
  const loop = (t: number) => {
    frame = 0;
    if (!visible || !width) return;
    if (sim.alpha() > sim.alphaMin()) sim.tick();
    else if (still.matches) return place(t);
    place(t);
    run();
  };
  function run() {
    if (!frame) frame = requestAnimationFrame(loop);
  }

  const makeNode = (id: string, kind: Kind, label: string, near: Node | undefined, i: number): Node => {
    const el = svg("g", `node ${kind}`);
    el.setAttribute("tabindex", "0");
    el.setAttribute("role", "button");
    const r = RADIUS[kind];
    const hit = svg("circle", "hit");
    hit.setAttribute("r", String(Math.max(r + 6, 22)));
    const dot = svg("circle", "dot");
    dot.setAttribute("r", String(r));
    const text = svg("text", "label");
    text.textContent = label;
    const icon = kind === "repo" ? undefined : ICONS[label];
    text.setAttribute("y", kind === "project" && !icon ? "0" : String(r + 16));
    let count: SVGTextContentElement | null = null;
    if (icon) {
      // The icon fills the circle, so the count follows the name underneath.
      const image = new DOMParser().parseFromString(icon, "image/svg+xml").documentElement;
      image.setAttribute("class", "icon");
      for (const [k, v] of Object.entries({ x: -r, y: -r, width: 2 * r, height: 2 * r })) image.setAttribute(k, String(v));
      el.classList.add("iconed");
      el.append(hit, image, dot, text);
      text.append(" ", (count = svg("tspan", "count")));
    } else el.append(hit, dot, text);
    if (kind !== "repo" && !count) {
      count = svg("text", "count");
      count.setAttribute("y", kind === "project" ? "17" : "4");
      el.append(count);
    }
    dots.append(el);
    const angle = i * 2.399963; // golden angle: spreads the starting points
    const node: Node = {
      id, kind, label, r, el, count, phase: angle,
      x: (near?.x ?? width / 2) + Math.cos(angle) * (near ? 40 : 60 + i * 9),
      y: (near?.y ?? height / 2) + Math.sin(angle) * (near ? 40 : 60 + i * 9),
    };

    let from: { x: number; y: number; moved: boolean } | null = null;
    const point = (e: PointerEvent) => {
      const box = root.getBoundingClientRect();
      return { x: ((e.clientX - box.left) * width) / box.width, y: ((e.clientY - box.top) * height) / box.height };
    };
    el.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      from = { ...point(e), moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!from) return;
      const p = point(e);
      if (!from.moved && Math.hypot(p.x - from.x, p.y - from.y) < 5) return;
      from.moved = true;
      node.fx = p.x;
      node.fy = p.y;
      sim.alpha(Math.max(sim.alpha(), 0.25));
      run();
    });
    const release = (picked: boolean) => {
      const was = from;
      from = null;
      node.fx = node.fy = null;
      if (was && picked && !was.moved) onPick(id);
    };
    el.addEventListener("pointerup", () => release(true));
    el.addEventListener("pointercancel", () => release(false));
    el.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      e.preventDefault();
      onPick(id);
    });
    return node;
  };

  root.addEventListener("click", (e) => {
    if (e.target === root) onPick(null);
  });
  new ResizeObserver(resize).observe(root);
  still.addEventListener("change", run);

  return {
    update(graph: Graph, folded: ReadonlySet<string>) {
      resize();
      const old = new Map(nodes.map((n) => [n.id, n]));
      const hiddenRepos = new Set(graph.hubs.filter((h) => folded.has(h.id)).flatMap((h) => h.repos));
      const repos = graph.repos.filter((r) => !hiddenRepos.has(r.id));
      const shown = new Set(repos.map((r) => r.id));
      const hubs = graph.hubs.filter((h) => h.kind === "project" || h.repos.some((id) => shown.has(id)));
      const keep = new Map<string, Node>();
      const add = (id: string, kind: Kind, label: string, near?: Node) =>
        keep.set(id, old.get(id) ?? makeNode(id, kind, label, near, keep.size));
      for (const h of hubs) add(h.id, h.kind, h.tag);
      for (const r of repos) add(r.id, "repo", r.name, keep.get(hubs.find((h) => h.repos.includes(r.id))?.id ?? ""));
      for (const n of nodes) if (!keep.has(n.id)) n.el.remove();
      const changed = keep.size !== nodes.length || nodes.some((n) => !keep.has(n.id));
      nodes = [...keep.values()];
      const stubs = new Set(graph.repos.filter((r) => r.stub).map((r) => r.id));
      for (const h of hubs) {
        const n = keep.get(h.id)!;
        const count = h.repos.filter((id) => !stubs.has(id)).length;
        n.count!.textContent = folded.has(h.id) ? `+${h.repos.length}` : String(count);
        n.el.setAttribute("aria-label", `${h.kind} ${h.tag}, ${count} repos`);
      }
      for (const r of repos) {
        const n = keep.get(r.id)!;
        n.el.classList.toggle("member", graph.hubs.some((h) => h.kind === "project" && h.repos.includes(r.id)));
        n.el.setAttribute("aria-label", r.stub ? `${r.name}, in development` : `repository ${r.name}`);
        n.el.classList.toggle("stub", !!r.stub);
        n.el.querySelector(".label")!.textContent = r.name;
      }
      lines.replaceChildren();
      const pairs = hubs.flatMap((h) => h.repos.filter((id) => shown.has(id)).map((id) => ({ h, id })));
      links = pairs.map(({ h, id }) => ({ source: keep.get(h.id)!, target: keep.get(id)!, kind: h.kind, el: lines.appendChild(svg("line", `line ${h.kind}${stubs.has(id) ? " stub" : ""}`)) }));
      const tied = new Set(links.flatMap((l) => [l.source, l.target]));
      loose = new Set(nodes.filter((n) => n.kind === "repo" && !tied.has(n)));
      arrange();
      sim.nodes(nodes);
      linkForce.links(links);
      sim.alpha(!old.size ? 1 : changed ? 0.6 : 0.1);
      if (!old.size) sim.tick(180); // open already settled
      run();
    },
    select(id: string | null, hubs: Hub[]) {
      const near = new Set<string>();
      if (id) {
        near.add(id);
        for (const h of hubs) {
          if (h.id === id) h.repos.forEach((r) => near.add(r));
          else if (h.repos.includes(id)) near.add(h.id);
        }
      }
      root.classList.toggle("focused", !!id);
      for (const n of nodes) {
        n.el.classList.toggle("near", near.has(n.id));
        n.el.classList.toggle("picked", n.id === id);
        n.el.setAttribute("aria-pressed", String(n.id === id));
      }
      for (const l of links)
        l.el.classList.toggle("near", (l.source as Node).id === id || (l.target as Node).id === id);
    },
    cover(px: number) {
      if (px === covered) return;
      recentre((covered - px) / 2, 0);
      covered = px;
      arrange();
    },
    show(on: boolean) {
      visible = on;
      if (on) resize();
      run();
    },
  };
}
