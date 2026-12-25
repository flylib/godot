import { Box3, Plane, Raycaster, Vector2, Vector3 } from "three";
import { clone as cloneTree } from "three/addons/utils/SkeletonUtils.js";
import { createAnimator } from "./animation";
import type { Animator } from "./animation";
import type { Game, GameNode, PlayOptions, Pointer, Stop, UiNode } from "./game-api";
import type { LiteScene } from "./model";
import { ndc } from "./platform-wechat";
import type { Ui } from "./ui";

/** Wraps what game code throws, so that it is not reported as a problem of the runtime. */
export class GameCodeError extends Error {
  constructor(readonly original: unknown) { super(original instanceof Error ? original.message : String(original)); }
}
/** The exported scene, or a copy of a part of it. Paths are always those of the exported scene. */
type Tree = { root: any; nodes: Map<string, any>; animator: Animator };

const join = (base: string, path: string) => {
  const rest = path.replace(/^(\.\/)+|\/+$/g, "");
  return rest === "." || rest === "" ? base : base === "." ? rest : base + "/" + rest;
};
const below = (base: string, path: string) => base === "." || path.startsWith(base + "/");
const quote = (names: string[]) => names.map(n => JSON.stringify(n)).join(", ");

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** Up to three names close to a wrong one. */
export function suggest(wanted: string, names: Iterable<string>): string[] {
  const last = (p: string) => p.slice(p.lastIndexOf("/") + 1).toLowerCase();
  const target = last(wanted);
  return [...names].map(name => ({ name, score: editDistance(target, last(name)) }))
    .filter(({ name, score }) => score <= Math.max(1, Math.floor(target.length / 3)) || (target.length > 2 && last(name).includes(target)))
    .sort((a, b) => a.score - b.score).slice(0, 3).map(({ name }) => name);
}

export function createGame(app: LiteScene, view: () => { width: number; height: number }, onRestart: () => void, ui: Ui) {
  const { scene, camera, spec } = app;
  const main: Tree = { root: scene, nodes: app.nodes, animator: app.animator };
  const copies = new Set<Tree>();
  const known = new WeakMap<any, GameNode>();
  const updates = new Set<(delta: number) => void>();
  const timers = new Set<{ left: number; every: number | null; fn: () => void }>();
  const pointers = { press: new Set<(p: Pointer) => void>(), drag: new Set<(p: Pointer) => void>(), release: new Set<(p: Pointer) => void>() };
  let ended = false, pressed = false;

  const run = <A extends unknown[]>(fn: (...args: A) => unknown, ...args: A) => {
    if (ended) return;
    try { fn(...args); } catch (err) { throw err instanceof GameCodeError ? err : new GameCodeError(err); }
  };
  const callback = (fn: unknown, name: string) => {
    if (typeof fn !== "function") throw new TypeError(name + " needs a function");
  };
  const listen = <T>(set: Set<T>, fn: T, name: string): Stop => {
    callback(fn, name);
    const entry = ((...args: any[]) => (fn as any)(...args)) as T; // The same function may be added twice.
    set.add(entry);
    return () => { set.delete(entry); };
  };
  /** A callback may add or remove others: new ones wait for the next round, removed ones no longer run. */
  const each = <T>(set: Set<T>, fn: (item: T) => void) => { for (const item of [...set]) if (set.has(item) && !ended) fn(item); };
  const timer = (seconds: number, every: boolean, fn: () => void): Stop => {
    callback(fn, every ? "every" : "after");
    if (!Number.isFinite(seconds) || seconds < 0 || (every && seconds === 0)) throw new RangeError("invalid number of seconds: " + seconds);
    const entry = { left: seconds, every: every ? seconds : null, fn };
    timers.add(entry);
    return () => { timers.delete(entry); };
  };
  const inScene = (object: any) => { for (let o = object; o; o = o.parent) if (o === scene) return true; return false; };
  const shown = (object: any) => { for (let o = object; o; o = o.parent) { if (!o.visible) return false; if (o === scene) return true; } return false; };

  function find(tree: Tree, path: string, asked: string): GameNode {
    const object = tree.nodes.get(path);
    if (object) return wrap(tree, path, object);
    if (ui.byPath.has(path)) throw new Error(JSON.stringify(asked) + " is a UI node; use game.ui()");
    const close = suggest(asked, tree.nodes.keys());
    throw new Error("node " + JSON.stringify(asked) + " not found" + (close.length ? "; did you mean " + quote(close) + "?" : ". Use the path shown in Godot, relative to the root node; skeletons and bone attachments are not available."));
  }
  const controls = new Map<string, UiNode>();
  function findUi(path: string): UiNode {
    const full = join(".", path), existing = controls.get(full);
    if (existing) return existing;
    const item = ui.byPath.get(full), name = JSON.stringify(path);
    if (!item) {
      if (main.nodes.has(full)) throw new Error(name + " is a 3D node; use game.get()");
      const close = suggest(path, ui.byPath.keys());
      throw new Error("UI node " + name + " not found" + (close.length ? "; did you mean " + quote(close) + "?" : ". Use the path shown in Godot, relative to the root node."));
    }
    const only = (ok: boolean, what: string) => { if (!ok) throw new Error(name + " is not a " + what); };
    const node: UiNode = {
      path: full,
      get text() { return item.text; },
      set text(v) { only(item.spec.text !== null, "Label or Button, so it has no text"); ui.setText(item, String(v)); },
      get visible() { return item.visible; }, set visible(v) { item.visible = Boolean(v); },
      get disabled() { return item.disabled; },
      set disabled(v) { only(item.spec.type === "button", "Button, so it cannot be disabled"); item.disabled = Boolean(v); },
      onTap(fn) {
        only(item.spec.type === "button", "Button, so it cannot be tapped");
        callback(fn, "onTap");
        const entry = () => run(fn);
        item.taps.add(entry);
        return () => { item.taps.delete(entry); };
      },
    };
    controls.set(full, node);
    return node;
  }
  /** The same rule as for LiteInteraction: a player below the node wins over one elsewhere. */
  function clipId(tree: Tree, path: string, animation: string, player?: string): string {
    const named = spec.clips.filter(c => c.source === animation);
    if (!named.length) {
      const close = suggest(animation, new Set(spec.clips.map(c => c.source)));
      throw new Error("animation " + JSON.stringify(animation) + " not found" + (close.length ? "; did you mean " + quote(close) + "?" : ""));
    }
    let found = player === undefined ? named.filter(c => below(path, c.playerPath)) : named.filter(c => c.playerPath === player);
    if (!found.length && player === undefined) found = named;
    if (found.length !== 1) {
      throw new Error("animation " + JSON.stringify(animation) + (found.length ? " exists in several players; set player to one of " : " is not in player " + JSON.stringify(player) + "; it is in ") + quote(named.map(c => c.playerPath)));
    }
    if (!tree.animator.actions.has(found[0].id)) throw new Error("animation " + JSON.stringify(animation) + " does not move anything in this copy of " + JSON.stringify(path));
    return found[0].id;
  }
  function wrap(tree: Tree, path: string, object: any): GameNode {
    const existing = known.get(object);
    if (existing) return existing;
    const usable = () => { if (!inScene(object)) throw new Error("node " + JSON.stringify(path) + " was removed"); };
    const node: GameNode = {
      path, object3D: object,
      get position() { return object.position; }, get rotation() { return object.rotation; }, get scale() { return object.scale; },
      get visible() { return object.visible; }, set visible(v) { object.visible = Boolean(v); },
      get removed() { return !inScene(object); },
      get: child => find(tree, join(path, child), child),
      onTap(fn) {
        let set = app.tapHandlers.get(object);
        if (!set) app.tapHandlers.set(object, set = new Set());
        callback(fn, "onTap");
        const entry = () => run(fn);
        set.add(entry);
        return () => { set.delete(entry); };
      },
      play(animation: string, options: PlayOptions = {}) {
        usable();
        if (options.onFinished !== undefined) callback(options.onFinished, "onFinished");
        tree.animator.play(clipId(tree, path, animation, options.player), options.onFinished);
      },
      stop(animation, options = {}) { usable(); tree.animator.stop(clipId(tree, path, animation, options.player)); },
      isPlaying: (animation, options = {}) => tree.animator.actions.get(clipId(tree, path, animation, options.player))?.isRunning() ?? false,
      clone() {
        usable();
        if (path === ".") throw new Error("the root node cannot be cloned");
        const inside = new Set<any>();
        object.traverse((o: any) => { inside.add(o); });
        object.traverse((o: any) => {
          if (o.isSkinnedMesh && !o.skeleton.bones.every((b: any) => inside.has(b))) throw new Error("clone the parent of " + JSON.stringify(path) + ": its skeleton is outside this node");
        });
        const copy = cloneTree(object);
        const pairs = new Map<any, any>();
        const pair = (a: any, b: any) => { pairs.set(a, b); a.children.forEach((child: any, i: number) => pair(child, b.children[i])); };
        pair(object, copy);
        copy.visible = true;
        const nodes = new Map<string, any>();
        for (const [p, o] of tree.nodes) if (pairs.has(o)) nodes.set(p, pairs.get(o));
        const made: Tree = { root: copy, nodes, animator: createAnimator(copy, app.clips) };
        object.parent.add(copy);
        copies.add(made);
        return wrap(made, path, copy);
      },
      remove() {
        if (!inScene(object)) return;
        for (let o: any = camera; o; o = o.parent) if (o === object) throw new Error("the camera cannot be removed");
        object.removeFromParent();
        for (const t of [...copies]) if (!inScene(t.root)) { copies.delete(t); release(t); }
      },
    };
    known.set(object, node);
    return node;
  }
  /** Copies share meshes and materials with the original, but not skeletons. */
  const release = (tree: Tree) => { tree.animator.dispose(); tree.root.traverse((o: any) => { o.skeleton?.dispose(); }); };

  const corners = new Box3();
  const bounds = (object: any) => {
    const box = new Box3();
    object.updateWorldMatrix(true, true);
    object.traverseVisible((o: any) => {
      if (!o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(corners.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld));
    });
    return box;
  };
  const game: Game = {
    get width() { return view().width; }, get height() { return view().height; },
    get: path => find(main, join(".", path), path),
    ui: findUi,
    onUpdate: fn => listen(updates, fn, "onUpdate"),
    after: (seconds, fn) => timer(seconds, false, fn),
    every: (seconds, fn) => timer(seconds, true, fn),
    onPress: fn => listen(pointers.press, fn, "onPress"),
    onDrag: fn => listen(pointers.drag, fn, "onDrag"),
    onRelease: fn => listen(pointers.release, fn, "onRelease"),
    overlaps(a, b) {
      if (!shown(a.object3D) || !shown(b.object3D)) return false;
      return bounds(a.object3D).intersectsBox(bounds(b.object3D));
    },
    restart() { if (!ended) { ended = true; onRestart(); } },
    three: { scene, camera },
  };
  const ray = new Raycaster();
  return {
    game, run,
    update(delta: number) {
      if (ended) return;
      const animators = [app.animator, ...[...copies].map(c => c.animator)];
      for (const a of animators) a.update(delta);
      for (const a of animators) for (const fn of a.takeFinished()) run(fn);
      each(timers, t => {
        t.left -= delta;
        while (t.left <= 1e-9 && timers.has(t) && !ended) {
          if (t.every === null) timers.delete(t); else t.left += t.every;
          run(t.fn);
        }
      });
      each(updates, fn => run(fn, delta));
    },
    pointer(kind: "press" | "drag" | "release", x: number, y: number, dx: number, dy: number) {
      if (kind !== "press" && !pressed) return; // Pressed before a restart.
      pressed = kind !== "release";
      const at: Pointer = {
        x, y, dx, dy,
        on(axis, value) {
          const { width, height } = view(), [nx, ny] = ndc(x, y, width, height);
          camera.updateWorldMatrix(true, false);
          ray.setFromCamera(new Vector2(nx, ny), camera);
          const point = ray.ray.intersectPlane(new Plane(new Vector3(+(axis === "x"), +(axis === "y"), +(axis === "z")), -value), new Vector3());
          return point && { x: point.x, y: point.y, z: point.z };
        },
      };
      each(pointers[kind], fn => run(fn, at));
    },
    /** Game code stops running; the scene stays on screen until it is disposed. */
    end() { ended = true; },
    dispose() { ended = true; copies.forEach(release); copies.clear(); updates.clear(); timers.clear(); },
  };
}
export type GameSession = ReturnType<typeof createGame>;
