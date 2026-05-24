import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {basename} from "node:path";

const ROOT = new URL("../", import.meta.url);
const envPath = new URL(".env", ROOT);
const dataPath = new URL("src/videoData.ts", ROOT);
const samplePath = new URL("public/voice_samples/新錄音 30.m4a", ROOT);
const voiceMetaPath = new URL("public/voice_samples/elevenlabs_voice_clone.json", ROOT);
const outputDir = new URL("public/audio_cloned/", ROOT);

const readText = (url) => readFileSync(url, "utf8");

const loadDotEnv = () => {
  if (!existsSync(envPath)) return;
  for (const line of readText(envPath).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (process.env[key]) continue;
    process.env[key] = rawValue.replace(/^['"]|['"]$/g, "");
  }
};

const extractFullNarrations = () => {
  const text = readText(dataPath);
  const match = text.match(/export const fullSegments: Segment\[\] = \[([\s\S]*?)\];/);
  if (!match) throw new Error("Could not find fullSegments in src/videoData.ts");
  const narrations = [...match[1].matchAll(/(?:narration|"narration")\s*:?\s*"([^"]+)"/g)].map((m) =>
    JSON.parse(`"${m[1]}"`),
  );
  if (narrations.length === 0) throw new Error("No narrations found");
  return narrations;
};

const getApiKey = () => {
  loadDotEnv();
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) {
    throw new Error("Missing ELEVENLABS_API_KEY. Put it in .env or export it before running.");
  }
  return key;
};

const getSavedVoiceId = () => {
  if (process.env.ELEVENLABS_VOICE_ID) return process.env.ELEVENLABS_VOICE_ID;
  if (!existsSync(voiceMetaPath)) return null;
  const meta = JSON.parse(readText(voiceMetaPath));
  return meta.voice_id ?? null;
};

const saveVoiceMeta = (meta) => {
  writeFileSync(voiceMetaPath, `${JSON.stringify(meta, null, 2)}\n`);
};

const createVoiceClone = async (apiKey) => {
  const sample = readFileSync(samplePath);
  const form = new FormData();
  form.append("name", "PCMIS authorized narrator clone");
  form.append(
    "description",
    "Authorized voice sample for the P(C)MIS public works training narration video.",
  );
  form.append("remove_background_noise", "false");
  form.append("files", new Blob([sample], {type: "audio/mp4"}), basename(samplePath.pathname));

  const response = await fetch("https://api.elevenlabs.io/v1/voices/add", {
    method: "POST",
    headers: {"xi-api-key": apiKey},
    body: form,
  });

  const bodyText = await response.text();
  if (!response.ok) {
    throw new Error(`Create voice failed (${response.status}): ${bodyText}`);
  }

  const meta = JSON.parse(bodyText);
  saveVoiceMeta({
    ...meta,
    created_at: new Date().toISOString(),
    sample: "public/voice_samples/新錄音 30.m4a",
  });

  if (meta.requires_verification) {
    throw new Error(
      `Voice clone was created but requires verification in ElevenLabs before use. voice_id=${meta.voice_id}`,
    );
  }

  return meta.voice_id;
};

const ensureVoiceId = async (apiKey) => {
  const saved = getSavedVoiceId();
  if (saved) return saved;
  return createVoiceClone(apiKey);
};

const synthesize = async ({apiKey, voiceId, text, previousText, nextText, outUrl}) => {
  const response = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        language_code: "zh",
        previous_text: previousText || undefined,
        next_text: nextText || undefined,
        voice_settings: {
          stability: 0.58,
          similarity_boost: 0.86,
          style: 0.18,
          use_speaker_boost: true,
        },
      }),
    },
  );

  const audio = Buffer.from(await response.arrayBuffer());
  if (!response.ok) {
    throw new Error(`TTS failed (${response.status}) for ${outUrl.pathname}: ${audio.toString("utf8")}`);
  }
  writeFileSync(outUrl, audio);
};

const main = async () => {
  const apiKey = getApiKey();
  mkdirSync(outputDir, {recursive: true});
  const voiceId = await ensureVoiceId(apiKey);
  console.log(`Using ElevenLabs voice_id=${voiceId}`);

  const narrations = extractFullNarrations();
  for (let i = 0; i < narrations.length; i += 1) {
    const stem = String(i + 1).padStart(2, "0");
    const outUrl = new URL(`full_${stem}.mp3`, outputDir);
    await synthesize({
      apiKey,
      voiceId,
      text: narrations[i],
      previousText: narrations[i - 1],
      nextText: narrations[i + 1],
      outUrl,
    });
    console.log(`public/audio_cloned/full_${stem}.mp3`);
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
