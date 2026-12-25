import { AddEquation, CustomBlending, LinearFilter, Mesh, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Texture } from "three";
import type { UiBox, UiLook, UiNodeSpec, UiSpec } from "./contract";

export type Rect = { x: number; y: number; width: number; height: number };
/** In screen units: how far the area that is free of notches and the WeChat menu button is from each edge. */
export type Insets = { left: number; top: number; right: number; bottom: number };
type Renderer = { autoClear: boolean; initTexture(texture: Texture): void; render(scene: Scene, camera: OrthographicCamera): void };

export type UiItem = {
  spec: UiNodeSpec; parent: UiItem | null; rect: Rect; text: string; visible: boolean; disabled: boolean;
  /** Called when a finger that went down on this button is lifted while still on it. */
  taps: Set<() => void>;
  /** Fingers that went down on this button. True while they are on it. */
  fingers: Map<number, boolean>;
  mesh: Mesh<PlaneGeometry, ShaderMaterial>; texture: Texture; textureSize: string; drawn: UiLook | null;
};

const rgba = (c: number[]) => `rgba(${c.slice(0, 3).map(v => Math.round(v * 255)).join(",")},${c[3]})`;
const shown = (item: UiItem | null): boolean => { for (; item; item = item.parent) if (!item.visible) return false; return true; };
const contains = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.width && y < r.y + r.height;

/** The rules of Godot's Control, for a window with stretch mode "canvas_items" and aspect "expand". */
export function layoutUi(items: UiItem[], design: number[], width: number, height: number, insets: Insets): number {
  const scale = Math.min(width / design[0], height / design[1]);
  const screen: Rect = { x: 0, y: 0, width: width / scale, height: height / scale };
  for (const item of items) { // Parents come first.
    const p = item.parent?.rect ?? screen, { anchors: a, offsets: o } = item.spec;
    let left = p.x + p.width * a[0] + o[0], top = p.y + p.height * a[1] + o[1];
    let right = p.x + p.width * a[2] + o[2], bottom = p.y + p.height * a[3] + o[3];
    if (item.spec.safeArea) {
      left = Math.max(p.x, insets.left / scale); top = Math.max(p.y, insets.top / scale);
      right = Math.min(p.x + p.width, screen.width - insets.right / scale); bottom = Math.min(p.y + p.height, screen.height - insets.bottom / scale);
    }
    item.rect = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  }
  return scale;
}

function drawBox(ctx: any, box: UiBox, width: number, height: number) {
  const radius = Math.min(box.radius, width / 2, height / 2), border = Math.min(box.border, width / 2, height / 2);
  const outline = (inset: number) => {
    const r = Math.max(0, radius - inset), right = width - inset, bottom = height - inset;
    ctx.beginPath();
    ctx.moveTo(inset + r, inset);
    ctx.arcTo(right, inset, right, bottom, r); ctx.arcTo(right, bottom, inset, bottom, r);
    ctx.arcTo(inset, bottom, inset, inset, r); ctx.arcTo(inset, inset, right, inset, r);
    ctx.closePath();
  };
  ctx.fillStyle = rgba(box.color); outline(border); ctx.fill();
  if (border > 0) { ctx.strokeStyle = rgba(box.borderColor); ctx.lineWidth = border; outline(border / 2); ctx.stroke(); }
}

/**
 * Draws Godot controls over the 3D scene. Each one is painted on a shared 2D canvas and kept as a texture,
 * which is only painted again when it looks different.
 */
export function createUi(spec: UiSpec, getCanvas: () => any) {
  const scene = new Scene(), camera = new OrthographicCamera(0, 1, 0, 1, -1, 1), plane = new PlaneGeometry(1, 1);
  const items: UiItem[] = [], byPath = new Map<string, UiItem>();
  let scale = 1, ratio = 1, paints = 0;
  for (const node of spec.nodes) {
    const texture = new Texture();
    // The canvas holds sRGB colors with premultiplied alpha, and Godot blends its UI in sRGB too. So no conversions.
    texture.flipY = false; texture.premultiplyAlpha = true; texture.generateMipmaps = false;
    texture.minFilter = texture.magFilter = LinearFilter;
    const material = new ShaderMaterial({
      uniforms: { map: { value: texture } }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: 2,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "uniform sampler2D map; varying vec2 at; void main() { gl_FragColor = texture2D(map, at); }",
    });
    const mesh = new Mesh(plane, material);
    mesh.renderOrder = items.length; mesh.frustumCulled = false; mesh.visible = false;
    scene.add(mesh);
    const item: UiItem = {
      spec: node, parent: node.parent < 0 ? null : items[node.parent], rect: { x: 0, y: 0, width: 0, height: 0 },
      text: node.text?.value ?? "", visible: node.visible, disabled: node.disabled,
      taps: new Set(), fingers: new Map(), mesh, texture, textureSize: "", drawn: null,
    };
    items.push(item); byPath.set(node.path, item);
  }
  const look = ({ spec: { looks }, disabled, fingers }: UiItem) =>
    (disabled ? looks.disabled : [...fingers.values()].includes(true) ? looks.pressed : null) ?? looks.normal;
  const button = (item: UiItem) => item.spec.type === "button" && !item.disabled;
  const hit = (x: number, y: number) => {
    for (let i = items.length - 1; i >= 0; i--) if (items[i].spec.blocksTouch && shown(items[i]) && contains(items[i].rect, x / scale, y / scale)) return items[i];
    return null;
  };

  function paint(item: UiItem, renderer: Renderer) {
    const current = look(item), { rect, spec: { text } } = item, { box } = current;
    const lines = text && item.text !== "" ? item.text.split("\n") : [];
    const canvas = getCanvas(), ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable");
    const k = scale * ratio;
    // The part of the screen that is painted, in device pixels, so that text stays sharp.
    let left = rect.x * k, top = rect.y * k, right = left + rect.width * k, bottom = top + rect.height * k;
    const plain = !lines.length && !!box && box.radius === 0 && box.border === 0;
    let textTop = 0;
    if (text && lines.length) {
      const [, padTop, , padBottom] = text.padding, free = rect.height - padTop - padBottom - lines.length * text.lineHeight - (lines.length - 1) * text.lineSpacing;
      textTop = padTop + { top: 0, center: free / 2, bottom: free }[text.valign];
      // Text may be higher than its control, and outlines and some letters reach outside.
      const spare = text.outline / 4 + text.size * 0.2;
      top = Math.min(top, (rect.y + textTop - spare) * k); bottom = Math.max(bottom, (rect.y + rect.height - padBottom - (free - (textTop - padTop)) + spare) * k);
      left -= spare * k; right += spare * k;
    }
    [left, top, right, bottom] = plain ? [left, top, right, bottom].map(Math.round) : [Math.floor(left), Math.floor(top), Math.ceil(right), Math.ceil(bottom)];
    const width = plain ? 1 : Math.max(1, right - left), height = plain ? 1 : Math.max(1, bottom - top);
    canvas.width = width; canvas.height = height; // Also clears it.
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, width, height);
    if (plain) { ctx.fillStyle = rgba(box!.color); ctx.fillRect(0, 0, 1, 1); } // One pixel, stretched: cheap even for the whole screen.
    else {
      ctx.setTransform(k, 0, 0, k, rect.x * k - left, rect.y * k - top);
      if (box) drawBox(ctx, box, rect.width, rect.height);
      if (text && lines.length) {
        const [padLeft, , padRight] = text.padding, room = rect.width - padLeft - padRight;
        const x = padLeft + { left: 0, center: room / 2, right: room }[text.align];
        ctx.font = text.size + "px sans-serif"; ctx.textAlign = text.align; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
        lines.forEach((line, i) => {
          const y = textTop + i * (text.lineHeight + text.lineSpacing) + text.lineHeight / 2;
          // Fonts differ between phones: too long a line is squeezed into the control. No measuring needed.
          const put = (how: "strokeText" | "fillText") => { if (room > 0) ctx[how](line, x, y, room); };
          if (text.outline > 0) { ctx.strokeStyle = rgba(text.outlineColor); ctx.lineWidth = text.outline / 2; put("strokeText"); } // Godot: a quarter on each side.
          ctx.fillStyle = rgba(current.textColor); put("fillText");
        });
      }
    }
    const size = width + "x" + height;
    if (item.textureSize !== size) { item.texture.dispose(); item.textureSize = size; } // Texture storage has a fixed size.
    item.texture.image = canvas; item.texture.needsUpdate = true;
    renderer.initTexture(item.texture); // Uploads at once, as the next control uses the same canvas.
    item.mesh.scale.set((right - left) / ratio, (bottom - top) / ratio, 1);
    item.mesh.position.set((left + right) / 2 / ratio, (top + bottom) / 2 / ratio, 0);
    item.drawn = current; paints++;
  }

  return {
    items, byPath, layout(width: number, height: number, pixelRatio: number, insets: Insets) {
      ratio = pixelRatio;
      scale = layoutUi(items, spec.size, width, height, insets);
      camera.right = width; camera.bottom = height; camera.updateProjectionMatrix();
      for (const item of items) item.drawn = null;
    },
    setText(item: UiItem, value: string) { if (item.text !== value) { item.text = value; item.drawn = null; } },
    /** Paints what changed, then draws everything over the current picture. */
    render(renderer: Renderer) {
      let any = false;
      for (const item of items) {
        const empty = item.rect.width <= 0 || item.rect.height <= 0, next = look(item);
        item.mesh.visible = shown(item) && !empty && (next.box !== null || (item.spec.text !== null && item.text !== ""));
        if (!item.mesh.visible) continue;
        any = true;
        if (item.drawn !== next) paint(item, renderer);
      }
      if (!any) return;
      const { autoClear } = renderer;
      renderer.autoClear = false;
      try { renderer.render(scene, camera); } finally { renderer.autoClear = autoClear; }
    },
    /** Returns true if this finger belongs to the UI until it is lifted. */
    press(finger: number, x: number, y: number): boolean {
      const item = hit(x, y);
      if (item && button(item)) item.fingers.set(finger, true);
      return item !== null;
    },
    move(finger: number, x: number, y: number) {
      for (const item of items) if (item.fingers.has(finger)) item.fingers.set(finger, hit(x, y) === item);
    },
    release(finger: number, x: number, y: number) {
      const item = items.find(i => i.fingers.has(finger));
      if (!item) return;
      item.fingers.delete(finger);
      if (button(item) && hit(x, y) === item) for (const fn of [...item.taps]) if (item.taps.has(fn)) fn();
    },
    /** Without a finger: all of them. */
    cancel(finger?: number) { for (const item of items) if (finger === undefined) item.fingers.clear(); else item.fingers.delete(finger); },
    stats: () => ({ paints }),
    dispose() { for (const item of items) { item.texture.dispose(); item.mesh.material.dispose(); item.taps.clear(); item.fingers.clear(); } plane.dispose(); scene.clear(); },
  };
}
export type Ui = ReturnType<typeof createUi>;
