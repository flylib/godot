// The page: play, look at any frame, make the video.
import { FPS, Film, TOTAL } from "./film.ts";

const find = <E extends HTMLElement>(id: string) => document.getElementById(id) as E;
const play = find<HTMLButtonElement>("play"), slider = find<HTMLInputElement>("frame"), number = find("number"), make = find<HTMLButtonElement>("make"), message = find("message");
const film = new Film(find<HTMLCanvasElement>("film"));
let frame = Math.min(TOTAL - 1, Math.max(0, Number(location.hash.slice(1)) || 0));
let playing: { audio: AudioContext; from: number } | undefined;

function show(n: number) {
  frame = n;
  film.show(n);
  slider.value = String(n);
  number.textContent = `第 ${n} 帧 · ${(n / FPS).toFixed(2)} 秒`;
}

function stop() {
  playing?.audio.close();
  playing = undefined;
  play.textContent = "播放";
  history.replaceState(null, "", `#${frame}`);
}

function start() {
  if (frame >= TOTAL - 1) frame = 0;
  const audio = new AudioContext();
  const source = new AudioBufferSourceNode(audio, { buffer: film.sound });
  source.connect(audio.destination);
  source.start(0, frame / FPS);
  playing = { audio, from: frame };
  play.textContent = "暂停";
  requestAnimationFrame(tick);
}

function tick() {
  if (!playing) return;
  const n = playing.from + Math.floor(playing.audio.currentTime * FPS);
  if (n >= TOTAL) {
    show(TOTAL - 1);
    return stop();
  }
  if (n !== frame) show(n);
  requestAnimationFrame(tick);
}

function wav(sound: AudioBuffer): Blob {
  const samples = sound.getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sound.sampleRate, true);
  view.setUint32(28, sound.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  return new Blob([view]);
}

async function send(path: string, body?: Blob): Promise<string> {
  const answer = await fetch(path, { method: "POST", body });
  if (!answer.ok) throw new Error(await answer.text());
  return answer.text();
}

async function makeVideo() {
  stop();
  for (const o of [play, slider, make]) o.disabled = true;
  try {
    await send("/output/start");
    await send("/output/sound", wav(film.sound));
    for (let n = 0; n < TOTAL; n++) {
      show(n);
      const picture = await new Promise<Blob | null>((done) => find<HTMLCanvasElement>("film").toBlob(done));
      await send(`/output/${n}`, picture!);
      message.textContent = `正在出图：${n + 1} / ${TOTAL}`;
    }
    message.textContent = "正在用 Blender 合成 MP4……";
    message.textContent = await send("/output/finish");
  } catch (error) {
    message.textContent = `出片失败：${(error as Error).message}`;
  }
  for (const o of [play, slider, make]) o.disabled = false;
}

try {
  await film.load();
  slider.max = String(TOTAL - 1);
  show(frame);
  for (const o of [play, slider, make]) o.disabled = false;
} catch (error) {
  message.textContent = `打不开影片：${(error as Error).message}`;
  throw error;
} finally {
  // Reload when a file changes, and stay at the same frame.
  new EventSource("/changes").onmessage = () => {
    history.replaceState(null, "", `#${frame}`);
    location.reload();
  };
}
play.onclick = () => (playing ? stop() : start());
slider.oninput = () => { stop(); show(Number(slider.value)); };
slider.onchange = () => history.replaceState(null, "", `#${frame}`);
make.onclick = makeVideo;
Object.assign(window, { film });
