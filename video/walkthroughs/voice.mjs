// ElevenLabs narration and score for the walkthroughs, the same voice as the Season II
// film (Daniel, eleven_multilingual_v2). The key is read at runtime from
// ELEVENLABS_API_KEY or ~/.config/elevenlabs/.env and never printed or stored here.
// Every line is cached by a hash of its text and settings in out/.vo-cache/, so a
// re-render spends no characters on lines it already has.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CACHE = join(HERE, 'out/.vo-cache');
const KEY_FILE = `${process.env.HOME}/.config/elevenlabs/.env`;
const API = 'https://api.elevenlabs.io/v1';

export const VOICE = {
  id: 'onwK4e9ZLuTAKqWW03F9', // Daniel, as in video/s2
  model: 'eleven_multilingual_v2',
  settings: { stability: 0.5, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true, speed: 1.14 },
};

function key() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY.trim();
  if (existsSync(KEY_FILE)) for (const line of readFileSync(KEY_FILE, 'utf8').split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?ELEVENLABS_API_KEY\s*=\s*(.*?)\s*$/);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  }
  throw new Error('ELEVENLABS_API_KEY not found (env or ~/.config/elevenlabs/.env)');
}

async function post(path, body) {
  for (let i = 1; ; i++) {
    const res = await fetch(API + path, { method: 'POST', headers: { 'xi-api-key': key(), 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    const msg = `${res.status} ${(await res.text()).slice(0, 300)}`; // response body only, never the key
    if (i >= 4 || [400, 401, 402, 403, 422].includes(res.status)) throw new Error(msg);
    await new Promise((r) => setTimeout(r, 1500 * i));
  }
}

export const durationOf = (f) => parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString());

// Two-pass loudnorm to a target, as video/s2/scripts/vofx.mjs does.
export function loudnorm(src, dst, I, extra = []) {
  const ln = `loudnorm=I=${I}:TP=-1.5:LRA=11`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', src, '-af', `${ln}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  const m = JSON.parse(r.stderr.slice(r.stderr.lastIndexOf('{'), r.stderr.lastIndexOf('}') + 1));
  const af = `${ln}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-af', af, ...extra, dst]);
}

// One spoken line -> { file, dur }. Cached.
export async function line(text) {
  mkdirSync(CACHE, { recursive: true });
  const h = createHash('sha1').update(JSON.stringify([text, VOICE])).digest('hex').slice(0, 16);
  const file = join(CACHE, `${h}.mp3`), meta = join(CACHE, `${h}.json`);
  if (existsSync(file) && existsSync(meta)) return { file, dur: JSON.parse(readFileSync(meta, 'utf8')).dur, cached: true };
  const raw = await post(`/text-to-speech/${VOICE.id}?output_format=mp3_44100_128`, { text, model_id: VOICE.model, voice_settings: VOICE.settings });
  const tmp = join(CACHE, `${h}.raw.mp3`);
  writeFileSync(tmp, raw);
  loudnorm(tmp, file, -16, ['-ar', '44100', '-b:a', '128k']);
  const dur = durationOf(file);
  writeFileSync(meta, JSON.stringify({ text, dur, chars: text.length }));
  return { file, dur, cached: false };
}

// One instrumental bed shared by every walkthrough -> out/.vo-cache/score.mp3
export const SCORE_PROMPT = 'Minimal modern underscore for a calm, precise product walkthrough about verified data and signed decisions. Warm soft synth pads, a gentle steady pulse around 90 BPM, sparse clean plucks, light brushed percussion, a subtle low bass. Unobtrusive and even throughout so a narrator sits clearly on top: no big hits, no drops, no risers, no solos. Consistent energy from start to end, ends on a soft held chord. No vocals.';
export async function score(seconds = 300) {
  const file = join(CACHE, 'score.mp3');
  if (existsSync(file)) return file;
  mkdirSync(CACHE, { recursive: true });
  const buf = await post('/music?output_format=mp3_44100_128', { prompt: SCORE_PROMPT, music_length_ms: seconds * 1000, force_instrumental: true });
  writeFileSync(file + '.tmp', buf); renameSync(file + '.tmp', file);
  return file;
}
