import { AnimationClip, AnimationMixer, LoopOnce, LoopPingPong, LoopRepeat, PropertyBinding } from "three";
import type { Loop } from "./contract";

const LOOPS = { none: LoopOnce, linear: LoopRepeat, pingpong: LoopPingPong };
export type Clip = { id: string; player: string; loop: Loop; data: AnimationClip };

/** Plays the clips of one node tree: the exported scene, or a copy that game code made. */
export function createAnimator(root: any, clips: Clip[]) {
  const mixer = new AnimationMixer(root);
  const actions = new Map<string, any>();
  const waiting = new Map<any, () => void>();
  let finished: (() => void)[] = [];
  mixer.addEventListener("finished", ({ action }: any) => {
    const fn = waiting.get(action);
    waiting.delete(action);
    if (fn) finished.push(fn);
  });
  for (const clip of clips) {
    // three.js looks nodes up by name when the action is created. Skip what is not part of this tree.
    const tracks = clip.data.tracks.filter(t => PropertyBinding.findNode(root, PropertyBinding.parseTrackName(t.name).nodeName as string));
    if (!tracks.length) continue;
    const action = mixer.clipAction(tracks.length === clip.data.tracks.length ? clip.data : new AnimationClip(clip.data.name, clip.data.duration, tracks));
    action.setLoop(LOOPS[clip.loop], clip.loop === "none" ? 1 : Infinity);
    action.clampWhenFinished = true; // Godot keeps the last pose.
    actions.set(clip.id, action);
  }
  /** three.js puts nodes back in their first pose when an action stops; Godot leaves them where they are. */
  const halt = (list: any[]) => {
    list = list.filter(a => a?.isScheduled());
    if (!list.length) return;
    const poses: [any, any, any, any][] = [];
    root.traverse((n: any) => { poses.push([n, n.position.clone(), n.quaternion.clone(), n.scale.clone()]); });
    for (const a of list) { waiting.delete(a); a.stop(); }
    for (const [n, position, quaternion, scale] of poses) { n.position.copy(position); n.quaternion.copy(quaternion); n.scale.copy(scale); }
  };
  return {
    actions,
    /** Like Godot, one player plays one animation at a time. */
    play(id: string, onFinished?: () => void) {
      const { player } = clips.find(c => c.id === id)!;
      // Stopping the same action too makes three.js read the current pose again, which game code may have changed.
      halt(clips.filter(c => c.player === player).map(c => actions.get(c.id)));
      const action = actions.get(id);
      if (onFinished) waiting.set(action, onFinished);
      action.reset().play();
    },
    stop(id: string) { halt([actions.get(id)]); },
    update(seconds: number) { mixer.update(seconds); },
    /** Callbacks that became due. Run them after the update: they may start other animations. */
    takeFinished() { const due = finished; finished = []; return due; },
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(root); waiting.clear(); finished = []; actions.clear(); },
  };
}
export type Animator = ReturnType<typeof createAnimator>;
