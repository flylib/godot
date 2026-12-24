import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, Vector3 } from "three";
import { findByLiteId, loadLiteScene } from "../src/model";
import { inspectGLB } from "../src/contract";
const dir = process.env.LITE_FIXTURE_DIR!;
const read = async (path: string) => Uint8Array.from(readFileSync(join(dir, path))).buffer;
test("real Godot export: camera, lights and every tap target work", async () => {
  const app = await loadLiteScene(read);
  try {
    const json = inspectGLB(await read(app.spec.models[0].file));
    const count = (flag: string) => { let n = 0; app.scene.traverse((o: any) => { if (o[flag]) n++; }); return n; };
    assert.equal(count("isLight"), 1 + (json.extensions?.KHR_lights_punctual?.lights.length ?? 0));
    assert.equal(app.camera.userData.lite_id, app.spec.camera.node);
    app.camera.aspect = 320 / 480; app.camera.updateProjectionMatrix(); app.scene.updateMatrixWorld(true);
    assert.equal(app.tap(5, 5), null);
    for (const i of app.spec.interactions) {
      const at = new Box3().setFromObject(findByLiteId(app.scene, i.target), true).getCenter(new Vector3()).project(app.camera);
      assert.equal(app.tap(at.x, at.y), i.action.clip, "tap on " + i.target);
      assert.ok(app.actions.get(i.action.clip).isRunning());
    }
  } finally { app.dispose(); }
});
const poses = dir + ".poses.json"; // Written by demo/tests/test_export.py: where Godot itself puts things.
test("animations move everything exactly as in Godot", { skip: !existsSync(poses) }, async () => {
  const samples = JSON.parse(readFileSync(poses, "utf8"));
  assert.ok(samples.length > 20);
  let app: any, last = "";
  let worst = 0;
  for (const s of samples) {
    if (s.clip !== last || s.after) {
      app?.dispose(); app = await loadLiteScene(read);
      if (s.after) { app.play(s.after.clip); app.update(s.after.time); }
      app.play(s.clip); last = s.clip; app.time = 0;
    }
    app.update(s.time - app.time); app.time = s.time;
    app.scene.updateMatrixWorld(true);
    let node = findByLiteId(app.scene, s.target);
    if (s.child) { const found: any[] = []; node.traverse((n: any) => { if (n.name.startsWith(s.child)) found.push(n); }); node = found[0]; }
    const d = node.localToWorld(new Vector3(...(s.local as [number, number, number]))).distanceTo(new Vector3(...(s.world as [number, number, number])));
    worst = Math.max(worst, d);
    assert.ok(d < 0.005, `${s.clip} at ${s.time}s: ${s.target}/${s.child} is ${d.toFixed(4)} off`);
  }
  app.dispose();
  console.log(samples.length + " poses, largest difference " + worst.toExponential(1));
});
