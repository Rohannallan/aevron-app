# Explorer attachments V1 — implementation plan and audits

Status: slices 1–7 implemented. Automated gates pass. Live mic/file/session browser checks (B1–B10) still need a thinker pass before calling V1 done. Do not deploy unless asked. Speech stays on OpenAI `whisper-1` until quality is judged bad; the adapter is the only swap point.

## Goal

A thinker can speak a short thought, attach a transcript/recording/document, paste a link, or pin graph objects with `@`.

- **Dashboard capture bar** is the universal front door: after extract/review, each candidate is **Capture** or **Explore**.
- **Explorer session composer** brings the same material **into this inquiry** as evidence. It does not mint ideas and does not run capture agents.
- Live Voice on dashboard and Explorer uses the same Whisper adapter. Explorer’s browser `SpeechRecognition` (`en-US`) is removed.

## Non-goals (fail the plan if they ship)

- Wispr, Deepgram, AssemblyAI, Groq, or an STT settings UI
- Meeting bots, audio replay, codebook/tags, silence/WPM/accent scores
- Translating sources into English on capture
- Updating cognitive traits from speech
- Auto-minting unlabelled or guest speech as `asserted` user beliefs
- Dashboard `@` for ideas/threads (dashboard `@` stays entities)
- Focus-group diarization (4+ unlabelled speakers)

## Architecture

```
live mic / uploaded audio
        │
        ▼
lib/speech/transcribe.ts     ← only OpenAI-shaped code
        │
        ▼
labelled transcript text     ← also from .txt/.vtt/.srt/.md parse
        │
   ┌────┴────┐
   ▼         ▼
Dashboard   Explorer turn
review      attachments[]
Capture|    evidence only
Explore
```

### Contracts

**`transcribeAudio`** (`lib/speech/transcribe.ts`)

- In: `File`, `languageMode: 'profile' | 'auto'`, optional `preferredLanguage`
- Out: `{ ok: true, text, language? } | { ok: false, error, code? }`
- Model: `whisper-1` via `getOpenAI()`
- Reject empty audio, files `> 25MB`, no-speech / empty text
- Provider env `SPEECH_PROVIDER` may exist but V1 only implements `openai`

**`ParsedTranscript`** (`lib/transcript/parse-captions.ts`)

- `{ text, cues: { speaker: string | null, startMs?, endMs?, text }[] }`
- Formats: VTT (`<v Speaker>`), SRT, `Speaker:` / `Name:` lines in `.txt`
- `formatTranscriptForCapture(parsed)` → labelled plain text for decomposer / Explorer

**`SendMessageRequest` extension**

```ts
attachments?: Array<{
  kind: 'transcript' | 'document' | 'url' | 'audio_transcript'
  name: string
  text: string
  mime_type?: string
}>
mentions?: Array<
  | { kind: 'idea'; id: string }
  | { kind: 'entity'; id: string; name?: string }
  | { kind: 'thread'; id: string }
  | { kind: 'session'; id: string }
>
```

- Non-regenerate POST allowed if `content.trim()` **or** attachment text exists
- Attachments: turn-instruction evidence block only. **No** `mintedIdeaId`, **no** capture pipeline
- Mentions `idea`: hydrate → `selection_reason: 'user_pinned'` → `mergeRetrievedIdeas(pinned, supplemental, semantic)`
- Mentions `session`/`thread`: transcript/thread excerpt injection, not mint

**Shared file accept list** (`lib/uploaded-document.ts`)

Documents (existing) + `.vtt` `.srt` + audio `.mp3 .m4a .wav .webm .mp4`.  
`MAX_UPLOADED_DOCUMENT_BYTES = 25MB`. Count 5. Live mic duration cap 3 minutes client-side.

**Provenance**

- Labelled speaker mapped to thinker → `authorRole: 'user'`, `stance: 'asserted'`
- Everyone else / unknown → `authorRole: 'external'`, `stance: 'quoted'`
- File confirm must not mint unknown-speaker lines as asserted user beliefs (default quoted unless user marks “this is me”)

**Language**

- Live mic: `languageMode: 'profile'` (today’s Whisper pin)
- Uploaded audio: `languageMode: 'auto'`

---

## Slice 1 — Speech adapter + `/api/voice`

**Files:** `lib/speech/transcribe.ts` (new), `app/api/voice/route.ts`, tests in `scripts/test-explorer-integrity.ts` or `scripts/audit-explorer-attachments-v1.ts`

**Do**

- Move Whisper call out of the route
- Route: auth, FormData `audio`, profile language, HTTP mapping, **25MB check**
- Adapter throws/returns structured failure; route stays 401/400/500 as today

**Audits**

| ID | Check |
|----|--------|
| A1.1 | `grep` `/api/voice` Whisper `transcriptions.create` is **absent**; only adapter calls OpenAI audio |
| A1.2 | Unauthenticated POST `/api/voice` → 401 |
| A1.3 | Missing `audio` → 400 `{ error: 'No audio file' }` |
| A1.4 | Adapter unit: empty text → `ok: false`; oversized blob rejected before OpenAI |
| A1.5 | `toWhisperLanguageCode('auto')` still omits `language`; `hinglish` still maps `hi` for live profile mode |
| A1.6 | CaptureBar and VoiceCapture still `POST /api/voice` (no client rewrite required) |

---

## Slice 2 — Explorer live Voice onto Whisper

**Files:** `SessionChat.tsx`, `ExplorerHome.tsx`, shared client helper optional `lib/speech/record-and-transcribe.ts`

**Do**

- Replace `SpeechRecognition` with MediaRecorder → `POST /api/voice` → `appendText` / home thought append
- Cap recording ~3 minutes; show transcribing state
- Remove `en-US` Web Speech types if unused
- Keep `VoiceInputButton` presentational

**Audits**

| ID | Check |
|----|--------|
| A2.1 | `grep` `webkitSpeechRecognition` / `SpeechRecognition` in `app/exploration` is **zero** |
| A2.2 | Session + home voice both call `/api/voice` |
| A2.3 | Browser: Explorer session mic appends into composer without sending |
| A2.4 | Browser: Explorer home mic appends into start-session field |
| A2.5 | Safari/Chrome: no Web Speech required |
| A2.6 | Dashboard Voice still capture-as-typed-text (regression) |

---

## Slice 3 — Accept list + labelled transcript parse

**Files:** `lib/transcript/parse-captions.ts` (new), `lib/uploaded-document.ts`, `lib/extract-expression-sample.ts`, extract route

**Do**

- Parse VTT/SRT/`Speaker:` into labelled text
- Client `.vtt` `.srt` `.txt` via `readTextFile` + parse
- Server extract path same types
- Audio extensions accepted but extraction delegated to slice 5; until 5, audio may 400 with a clear “processing not ready” only if 5 is not in the same PR — **this plan ships 3+4+5 together for audio**; 3 can land labelled text alone

**Audits**

| ID | Check |
|----|--------|
| A3.1 | Fixture VTT with `<v Interviewer>` and `<v Guest>` → two speaker labels in formatted text |
| A3.2 | Fixture SRT round-trip text non-empty |
| A3.3 | `Speaker: hello` txt line labelled |
| A3.4 | Unlabelled paragraph → speaker `null` / treated quoted downstream |
| A3.5 | `.exe` / random type still rejected |
| A3.6 | File > 25MB rejected with existing size error |

---

## Slice 4 — Dashboard File: transcript/audio → existing review

**Files:** `CaptureBar.tsx` (only if accept string needs audio; should inherit from `UPLOADED_DOCUMENT_ACCEPT`), `capture-file.ts` only if speaker-aware mint rules need a flag, `confirmFileCapture` provenance

**Do**

- Labelled transcript extract → `analyzeFileCapture` → `CaptureReviewPanel` unchanged UI
- Default `routeIntent: 'capture'`
- Confirm: unknown/external speakers → quoted provenance, not asserted
- Explore still `handoffCaptureToExplorer` as today

**Audits**

| ID | Check |
|----|--------|
| A4.1 | Drop labelled `.txt` on dashboard → review panel opens with ≥1 candidate |
| A4.2 | Confirm Capture → ideas minted; guest-labelled lines not stored as user-asserted provenance |
| A4.3 | Mark Explore on one candidate → redirects `/exploration/[id]?start=1` |
| A4.4 | Existing PDF/docx attach still reviews (regression) |
| A4.5 | Empty VTT (no cues) → empty/error, not silent mint |

---

## Slice 5 — Audio job (chunk Whisper, stitch)

**Files:** `lib/speech/transcribe.ts` (chunk helper), `lib/extract-expression-sample.ts` or `document-jobs` extract path, optional `lib/speech/chunk-audio.ts`

**Do**

- If audio ≤ 25MB: one Whisper call, `languageMode: 'auto'`
- If duration suggests > 25MB: fail V1 with “compress or split; max 25MB / ~60 min target” **or** split on size if we can without ffmpeg. Prefer **reject > 25MB** in V1 if chunking needs ffmpeg we do not have. Document the cap in UI toast.
- No-speech / tiny text vs file size → `ok: false`, no candidates
- Stitched text feeds slice 4 review
- Delete temp audio after successful extract (existing temp-uploads pattern)

**Audits**

| ID | Check |
|----|--------|
| A5.1 | Small fixture wav/webm (or mocked adapter) → non-empty transcript → review |
| A5.2 | Adapter `ok: false` → CaptureBar error toast, no review items |
| A5.3 | File > 25MB → size error before OpenAI |
| A5.4 | `languageMode` for uploads is `auto` (no profile pin) |
| A5.5 | Voice note < 3 min on dashboard mic still **not** this job (still `/api/voice`) |

---

## Slice 6 — Explorer composer File + Link

**Files:** `ExplorerComposer.tsx`, `SessionChat.tsx`, `explorer-types.ts`, `messages/route.ts`, `explorer.ts` (turn instructions), `quoted-reply.ts` or new `lib/exploration/turn-attachments.ts`

**Do**

- Toolbar: Voice, Link, File (paperclip)
- File: same accept list; extract client/server; chip with name; removable
- Link: `isSafePublicUrl` + fetch/extract article or `stripHtmlToPlainText`; chip
- Send `attachments[]`; allow send with attachment + empty optional prompt — if no prompt, inject a short working line server-side (“Work with the attached source.”) so content is never blank for persistence
- Turn: bounded evidence block in `turn_instructions`; cap chars (reuse fetch-page ~12k)
- **No mint**

**Audits**

| ID | Check |
|----|--------|
| A6.1 | Composer toolbar has Link and File; File uses shared accept |
| A6.2 | Route accepts POST with attachment text and whitespace-only `content` (server fills working line) |
| A6.3 | `grep` confirm/mint/capture-file from messages route is **zero** |
| A6.4 | Turn prompt/instruction includes attachment excerpt when sent |
| A6.5 | Browser: attach labelled txt in session → chip → send → assistant can refer to a labelled quote; graph idea count unchanged until Save |
| A6.6 | Unsafe URL rejected (SSRF helper) |
| A6.7 | Send disabled when no text **and** no attachment |
| A6.8 | Quote-reply still works with attachments |

---

## Slice 7 — Explorer `@` entities, ideas, threads

**Files:** composer mention popover (reuse `EntityMentionPopover` or extend), `SessionChat.tsx`, suggest APIs, `explorer.ts` retrieval merge

**Do**

- `@` popover: entities (`POST /api/entities/suggest`), ideas (`GET /api/search`), sessions/threads (`GET /api/exploration/search` and existing thread list if cheap)
- Insert visible `@name` **and** keep `{ kind, id }` on send
- Pin ideas via `mergeRetrievedIdeas`; do not invent embedding search
- Entity create: optional reuse of dashboard create; not required for V1 if suggest+existing ids suffice

**Audits**

| ID | Check |
|----|--------|
| A7.1 | `@` opens a popover (not a raw name-only insert without id) |
| A7.2 | Selecting an idea puts its id on `mentions` |
| A7.3 | Pinned idea appears in merged retrieval / turn context (`user_pinned`) |
| A7.4 | Unknown id dropped, does not 500 |
| A7.5 | Dashboard `@` still entities-only (regression) |
| A7.6 | Mentions-only without text still requires content or attachment rule from slice 6 |

---

## Automated audit script

Add `scripts/audit-explorer-attachments-v1.ts` and npm script `test:attachments-v1`.

The script must fail (exit 1) if any of:

1. `app/api/voice/route.ts` still calls `audio.transcriptions.create` directly
2. `app/exploration` still references `webkitSpeechRecognition`
3. `UPLOADED_DOCUMENT_ACCEPT` missing `.vtt` or `.srt`
4. Caption parser fixtures fail
5. `SendMessageRequest` lacks `attachments` / `mentions`
6. Messages route still requires `content.trim()` with no attachment exception
7. Adapter file missing `whisper-1` or `SPEECH_PROVIDER` comment / openai default

Integrity: extend `scripts/test-explorer-integrity.ts` with parser + request-validation unit tests (synthetic; no researcher audio).

Commands after each slice cluster:

```
npx tsc --noEmit --incremental false
npm run test:explorer-integrity
npm run test:attachments-v1
```

Do not log transcripts, prompts, or CoT.

---

## Browser audit (required before calling V1 done)

Use the local app (typically `http://localhost:3001`). Sign-in if needed.

| ID | Surface | Steps | Pass |
|----|---------|-------|------|
| B1 | Dashboard | Mic a short sentence → text appears in capture bar | pending — Voice control is present; needs a live utterance |
| B2 | Dashboard | Attach labelled interview `.txt` → review → Capture one line | pending — Attach control + shared accept list verified; do not mint from this pass |
| B3 | Dashboard | Same file → Explore one line → lands in `/exploration/[id]` | pending |
| B4 | Explorer session | Mic → text in composer, not auto-sent | pending — open any session and tap Voice |
| B5 | Explorer session | Attach same `.txt` → chip → send with a question → reply cites source; no new idea from attach | pending |
| B6 | Explorer session | Link a public https URL → chip → send | pending |
| B7 | Explorer session | `@` an existing idea → send → reply can refer to it | pending — dashboard `@` is entities-only (A7.5) |
| B8 | Mobile width | Composer toolbar usable (no overflow) | pending — session composer only |
| B9 | Regression | PDF attach on dashboard still reviews | pending |
| B10 | Failure | Silent/empty audio or empty VTT shows error, no mint | pending — automated silence/empty/size paths pass |

---

## Build order

1. Slice 1 (adapter)  
2. Slice 2 (Explorer mic)  
3. Slice 3 (parse + accept)  
4. Slices 4–5 (dashboard transcript/audio review)  
5. Slice 6 (session File/Link)  
6. Slice 7 (`@`)  
7. Audit script + browser B1–B10  

If Whisper quality is later judged bad: change **only** `lib/speech/transcribe.ts` (e.g. `gpt-4o-mini-transcribe`). Re-run A1, A2, A5, B1, B4, B10.

## Verification record

Recorded 2026-09-17 against local `http://localhost:3001` (signed in).

Slices 1–7 are implemented. Automated audits cover A1–A7 except the live Capture/Explore UI rows.

| Gate | Result | Notes |
|------|--------|-------|
| `tsc` | pass | `npx tsc --noEmit --incremental false` |
| `test:explorer-integrity` | pass | |
| `test:attachments-v1` | pass | Whisper is stubbed at `fetch`; no provider call, no real audio |
| A1–A3 | pass | Automated in `scripts/audit-explorer-attachments-v1.ts` |
| A4 | partial | A4.2 provenance automated; A4.1/A4.3/A4.4/A4.5 still need a live file review |
| A5 | pass | A5.1–A5.4 automated against the stub; A5.5 unchanged (`/api/voice`) |
| A6–A7 | pass* | Source + send validation automated. A6.5/A6.8/A7.1–A7.3 need a live session send |
| B1–B10 | partial | Dashboard chrome + Explorer home Voice verified; live mic/file/session sends not run |

### Browser chrome checked (not a substitute for B1–B10)

- Dashboard capture bar shows **Voice \| Link \| Attach**. File input `accept` is the shared list (`.txt,.md,.vtt,.srt,…audio`).
- Dashboard **Link** opens `Paste article URL…` + Extract (disabled until a URL).
- Dashboard `@` opens `Entity mentions` (“Type a name to create an entity”). No idea/thread/session rows.
- Explorer home has Voice, Attach link, Attach file, and `@` (same evidence path as the session composer).
- Explorer session composer (code + audit): Voice, Attach link, Attach file, `SessionMentionPopover`, shared accept list.

### How to finish B1–B10

1. Dashboard: record a short sentence with Voice → text lands in the capture field (B1).
2. Dashboard Attach: labelled interview `.txt` → review → Capture one guest line, then Explore one line (B2, B3). Guest lines must stay quoted.
3. Dashboard Attach: existing PDF still reviews (B9). Empty `.vtt` or silent audio errors with no mint (B10).
4. Open any Explorer session: Voice appends without sending (B4). Attach the same `.txt`, send a question (B5). Attach `https://` (B6). `@` an existing idea (B7).
5. Narrow the session to ~390px and confirm Voice/Link/File stay tappable (B8).

### Slice 4–5 decisions

- `.txt`/`.md` are reformatted into speaker turns **only** when the parse finds a
  label, so ordinary notes reach the decomposer exactly as written.
- Confirm writes `idea_provenance` directly with the service client:
  `approve_evidenced_idea` requires a session or import source and a file
  capture has neither. Unlabelled documents write no row at all — absent
  provenance already reads as "not the thinker's assertion" downstream, so
  writing one would be the mint this plan forbids.
- Only `{me, i, user, thinker}` map to the thinker. An idea that blends a
  thinker turn with a guest turn is stored `quoted`, never `asserted`.
- Uploaded audio is transcribed server-side in `extract-expression-sample`
  (`languageMode: 'auto'`), so the browser never holds a provider key. No
  chunking: >25MB is rejected by the adapter, as planned.

### Slice 6–7 decisions

- Session attachments are turn-instruction evidence only. The messages route
  never calls capture/confirm/mint. Empty prompt + attachment text becomes
  `Work with the attached source.`
- Link attach uses `isSafePublicUrl` then a bounded HTML-to-text fetch
  (`/api/exploration/attach-url`). Unsafe URLs 400.
- `@` keeps `{ kind, id }` on send. Unknown/non-UUID mentions drop. Pinned
  ideas merge with `selection_reason: 'user_pinned'`. Sessions inject a quoted
  transcript excerpt; threads pull member ideas the same way.
- Explorer home has the same Voice / Link / File / `@` toolbar. Attachments
  and mentions stash into `sessionStorage` and ride the first auto-started
  turn. Dashboard `@` stays entities.

### Image vision (post-V1)

Photos are no longer OCR-only. Dashboard Capture and Explorer attach run a
visual reading (`extractImageText` `mode: 'visual'`): scene, color, lighting,
layout, objects, mood (marked inference), plus quoted text. PDFs stay `ocr`.
Writing-sample uploads stay `ocr`. Explorer also downscales the photo to JPEG
and sends it as Anthropic image blocks on the generation turn (`image_base64`,
max 3). A already-sent turn cannot recover a file that was never encoded.
