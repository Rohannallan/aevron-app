/**
 * Audits for Explorer attachments V1: speech adapter (1), Explorer Whisper
 * voice (2), labelled transcript parse + accept list (3), speaker-aware
 * capture provenance (4), uploaded-audio transcription (5), session
 * File/Link attachments (6), and Explorer `@` mentions (7).
 *
 * Every fixture is synthetic — no researcher transcript, no real audio, and no
 * network. Reject-before-provider paths run with `OPENAI_API_KEY` removed so a
 * leaked call would throw; the transcription paths run against a stubbed
 * `fetch` that answers the Whisper endpoint locally.
 *
 * Run: npx tsx scripts/audit-explorer-attachments-v1.ts
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  formatIfLabelledTranscript,
  formatTranscriptForCapture,
  hasSpeakerLabels,
  parseSpeakerScript,
  parseSrt,
  parseTranscriptFile,
  parseVtt,
} from '../lib/transcript/parse-captions'
import {
  extractUploadedDocumentText,
  isAcceptedUploadedDocument,
  isAudioUpload,
  MAX_UPLOADED_DOCUMENT_BYTES,
  UPLOADED_DOCUMENT_ACCEPT,
} from '../lib/uploaded-document'
import { extractExpressionSampleText } from '../lib/extract-expression-sample'
import {
  captureEvidenceRefs,
  isThinkerSpeaker,
  labelledCaptureSource,
} from '../lib/capture/transcript-provenance'
import { MAX_SPEECH_BYTES, transcribeAudio } from '../lib/speech/transcribe'
import { toWhisperLanguageCode } from '../lib/language/reply-language'
import {
  ATTACHED_SOURCE_WORKING_LINE,
  attachmentKindFromFileName,
  buildAttachmentInstruction,
  buildExplorerUserContent,
  isImageAttachment,
  mergeUserAttachmentReceipts,
  parseSessionAttachments,
  parseSessionMentions,
  resolveTurnContent,
  toAttachmentReceipts,
} from '../lib/exploration/session-attachments'
import { validateSendMessageRequest } from '../lib/exploration/validate-send-message'

const LABELLED_VTT = `WEBVTT

NOTE recorded synthetically for tests

1
00:00:01.000 --> 00:00:04.500
<v Interviewer>What made the pricing model break?

2
00:00:04.600 --> 00:00:09.000
<v Guest>Usage grew faster than the seats we billed for.

3
00:00:09.100 --> 00:00:12.000
<v Guest>So <i>every</i> renewal became a renegotiation.
`

const LABELLED_SRT = `1
00:00:00,500 --> 00:00:03,000
Interviewer: Where did the estimate come from?

2
00:00:03,100 --> 00:00:06,200
Guest: A spreadsheet nobody had opened in a year.
`

const SPEAKER_SCRIPT = `[00:12] Priya: The retention curve flattens after week three,
and nobody could explain why.

Marcus: We never instrumented the second session.

Note the caveat: this is a paraphrase, not a quote.
`

const UNLABELLED_TEXT = `The estimate was wrong because the sample was small.

Everything downstream inherited that error.
`

/** `Me:` is the thinker; `Priya:` is a guest whose claims are not the thinker's. */
const THINKER_INTERVIEW = `Me: Pricing broke because usage grew faster than the seats we billed for.

Priya: We never instrumented the second session, so retention looked flat.

Me: Every renewal turned into a renegotiation we had not planned for.
`

const LABELLED_MARKDOWN = `# Interview notes

- Me: Pricing broke because usage grew faster than the seats we billed for.
- Priya: We never instrumented the second session, so retention looked flat.
`

const GENERIC_MARKDOWN = `# Weekly note

The estimate was wrong because the sample was small.
`

/** Size-only stand-in — these paths must reject before any file is read. */
function fileStub(name: string, size: number): File {
  return { name, size } as unknown as File
}

function textFile(name: string, contents: string): File {
  return new File([contents], name, { type: 'text/plain' })
}

/**
 * `readTextFile` uses the browser FileReader. Node has `File` but no reader, so
 * the client extraction path gets a minimal one for these fixtures.
 */
function installFileReader(): void {
  if ('FileReader' in globalThis) return
  class NodeFileReader {
    onload: ((event: { target: { result: string } }) => void) | null = null
    onerror: (() => void) | null = null
    readAsText(file: File) {
      file.text().then(
        (text) => this.onload?.({ target: { result: text } }),
        () => this.onerror?.()
      )
    }
  }
  ;(globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader
}

function auditCaptionParsing() {
  const vtt = parseVtt(LABELLED_VTT)
  assert.equal(vtt.cues.length, 3)
  assert.deepEqual(
    vtt.cues.map((cue) => cue.speaker),
    ['Interviewer', 'Guest', 'Guest']
  )
  assert.equal(vtt.cues[0].startMs, 1000)
  assert.equal(vtt.cues[0].endMs, 4500)
  assert.ok(!vtt.text.includes('<v '), 'voice tags never reach the body text')
  assert.ok(!vtt.text.includes('<i>'), 'inline cue tags are stripped')

  const formattedVtt = formatTranscriptForCapture(vtt)
  assert.ok(formattedVtt.startsWith('Interviewer: What made the pricing model break?'))
  assert.ok(formattedVtt.includes('\n\nGuest: Usage grew faster'))
  assert.equal(formattedVtt.match(/^Guest:/gm)?.length, 1, 'same-speaker runs merge into one turn')
  assert.ok(formattedVtt.includes('every renewal became a renegotiation'))

  const srt = parseSrt(LABELLED_SRT)
  assert.equal(srt.cues.length, 2)
  assert.ok(srt.text.trim().length > 0)
  assert.equal(srt.cues[0].speaker, 'Interviewer')
  assert.equal(srt.cues[1].speaker, 'Guest')
  const formattedSrt = formatTranscriptForCapture(srt)
  assert.ok(formattedSrt.includes('Interviewer: Where did the estimate come from?'))
  assert.ok(formattedSrt.includes('Guest: A spreadsheet nobody had opened in a year.'))

  const script = parseSpeakerScript(SPEAKER_SCRIPT)
  assert.equal(script.cues[0].speaker, 'Priya', 'leading timestamps do not hide the label')
  assert.ok(
    script.cues[0].text.includes('and nobody could explain why'),
    'continuation lines stay with the speaker turn'
  )
  assert.equal(script.cues[1].speaker, 'Marcus')
  assert.equal(
    script.cues[2].speaker,
    null,
    'a sentence that happens to contain a colon is not a speaker'
  )

  const unlabelled = parseSpeakerScript(UNLABELLED_TEXT)
  assert.ok(unlabelled.cues.length > 0)
  assert.ok(
    unlabelled.cues.every((cue) => cue.speaker === null),
    'unlabelled prose stays unattributed for downstream quoted provenance'
  )
  const formattedUnlabelled = formatTranscriptForCapture(unlabelled)
  assert.ok(!formattedUnlabelled.includes(':'), 'no speaker labels are invented')
  assert.ok(formattedUnlabelled.includes('The estimate was wrong'))

  assert.deepEqual(parseTranscriptFile('interview.vtt', LABELLED_VTT), vtt)
  assert.deepEqual(parseTranscriptFile('interview.srt', LABELLED_SRT), srt)
  assert.deepEqual(parseTranscriptFile('notes.txt', SPEAKER_SCRIPT), script)

  const emptyVtt = parseVtt('WEBVTT\n\n')
  assert.deepEqual(emptyVtt.cues, [], 'a caption file with no cues yields nothing to mint')
  assert.equal(formatTranscriptForCapture(emptyVtt), '')
  assert.equal(formatTranscriptForCapture(parseSrt('')), '')

  console.log('✓ captions: VTT voice spans, SRT round-trip, labelled/unlabelled text, empty files')
}

async function auditAcceptList() {
  for (const name of ['notes.vtt', 'notes.srt', 'notes.txt', 'deck.pptx', 'memo.pdf']) {
    assert.ok(isAcceptedUploadedDocument(fileStub(name, 1024)), `${name} is accepted`)
  }
  for (const extension of ['vtt', 'srt', 'mp3', 'm4a', 'wav', 'webm', 'mp4']) {
    assert.ok(
      UPLOADED_DOCUMENT_ACCEPT.split(',').includes(`.${extension}`),
      `accept string offers .${extension}`
    )
  }
  assert.ok(!isAcceptedUploadedDocument(fileStub('installer.exe', 1024)))
  assert.ok(!isAcceptedUploadedDocument(fileStub('archive', 1024)))
  assert.ok(isAudioUpload(fileStub('standup.m4a', 1024)))
  assert.ok(!isAudioUpload(fileStub('standup.vtt', 1024)))

  assert.deepEqual(await extractUploadedDocumentText(fileStub('installer.exe', 1024)), {
    ok: false,
    error: 'Unsupported file type',
  })
  assert.deepEqual(
    await extractUploadedDocumentText(fileStub('interview.vtt', MAX_UPLOADED_DOCUMENT_BYTES + 1)),
    { ok: false, error: 'File is larger than 25MB' }
  )
  const encoder = new TextEncoder()
  const serverVtt = await extractExpressionSampleText(
    'interview.vtt',
    encoder.encode(LABELLED_VTT).buffer as ArrayBuffer
  )
  assert.ok(serverVtt.ok)
  assert.ok(serverVtt.text.includes('Interviewer: What made the pricing model break?'))
  assert.ok(serverVtt.text.includes('Guest: Usage grew faster'))

  const serverSrt = await extractExpressionSampleText(
    'interview.srt',
    encoder.encode(LABELLED_SRT).buffer as ArrayBuffer
  )
  assert.ok(serverSrt.ok)
  assert.equal(serverSrt.chars, serverSrt.text.length)

  const serverEmpty = await extractExpressionSampleText(
    'empty.vtt',
    encoder.encode('WEBVTT\n\n').buffer as ArrayBuffer
  )
  assert.deepEqual(serverEmpty, { ok: false, error: 'Could not extract text from this file' })

  console.log('✓ accept list: .vtt/.srt parse client and server, .exe rejected')
}

/** Slice 4: `Speaker:` notes gain turns; ordinary notes keep their own shape. */
async function auditLabelledTextExtraction() {
  installFileReader()

  const clientScript = await extractUploadedDocumentText(textFile('interview.txt', SPEAKER_SCRIPT))
  assert.ok(clientScript.ok)
  assert.ok(clientScript.text.startsWith('Priya: The retention curve flattens'))
  assert.ok(clientScript.text.includes('\n\nMarcus: We never instrumented the second session.'))

  const clientNotes = await extractUploadedDocumentText(textFile('notes.txt', UNLABELLED_TEXT))
  assert.ok(clientNotes.ok)
  assert.equal(clientNotes.text, UNLABELLED_TEXT, 'notes without speakers are passed through raw')

  const clientMarkdown = await extractUploadedDocumentText(
    textFile('interview.md', LABELLED_MARKDOWN)
  )
  assert.ok(clientMarkdown.ok)
  assert.ok(clientMarkdown.text.includes('Me: Pricing broke because usage grew faster'))
  assert.ok(clientMarkdown.text.includes('Priya: We never instrumented the second session'))

  const genericMarkdown = await extractUploadedDocumentText(
    textFile('weekly.md', GENERIC_MARKDOWN)
  )
  assert.ok(genericMarkdown.ok)
  assert.ok(!genericMarkdown.text.includes(':'), 'a generic note is never given speaker labels')
  assert.ok(genericMarkdown.text.startsWith('Weekly note'), 'markdown stripping still applies')

  const encoder = new TextEncoder()
  const serverScript = await extractExpressionSampleText(
    'interview.txt',
    encoder.encode(THINKER_INTERVIEW).buffer as ArrayBuffer
  )
  assert.ok(serverScript.ok)
  assert.ok(serverScript.text.startsWith('Me: Pricing broke'))
  assert.ok(serverScript.text.includes('Priya: We never instrumented'))

  const serverNotes = await extractExpressionSampleText(
    'notes.txt',
    encoder.encode(UNLABELLED_TEXT).buffer as ArrayBuffer
  )
  assert.ok(serverNotes.ok)
  assert.equal(serverNotes.text, UNLABELLED_TEXT.trim())

  assert.equal(formatIfLabelledTranscript('notes.txt', UNLABELLED_TEXT), UNLABELLED_TEXT)
  assert.ok(hasSpeakerLabels(parseSpeakerScript(THINKER_INTERVIEW)))
  assert.ok(!hasSpeakerLabels(parseSpeakerScript(UNLABELLED_TEXT)))

  console.log('✓ labelled text: Speaker: notes format, generic .txt/.md stay unlabelled')
}

/** Slice 4: a guest turn is never stored as something the thinker asserted. */
function auditCaptureProvenance() {
  assert.equal(
    labelledCaptureSource(UNLABELLED_TEXT),
    null,
    'an unlabelled document writes no provenance at all'
  )
  assert.ok(isThinkerSpeaker('Me') && isThinkerSpeaker('  user '))
  assert.ok(!isThinkerSpeaker('Interviewer') && !isThinkerSpeaker('Guest 2'))
  assert.ok(!isThinkerSpeaker(null))

  const source = labelledCaptureSource(THINKER_INTERVIEW)
  assert.ok(source)

  const guest = captureEvidenceRefs(
    source,
    'We never instrumented the second session, so retention looked flat.'
  )
  assert.equal(guest.length, 1)
  assert.equal(guest[0].authorRole, 'external')
  assert.equal(guest[0].stance, 'quoted')
  assert.equal(guest[0].locator.speakerLabel, 'Priya')
  assert.equal(guest[0].sourceType, 'uploaded_file')
  assert.equal(guest[0].contentHash.length, 64)

  const thinker = captureEvidenceRefs(
    source,
    'Pricing broke because usage grew faster than the seats we billed for.'
  )
  assert.equal(thinker.length, 1)
  assert.equal(thinker[0].authorRole, 'user')
  assert.equal(thinker[0].stance, 'asserted')

  const blended = captureEvidenceRefs(
    source,
    'Usage grew faster than the seats we billed for, and we never instrumented the second session, so retention looked flat.'
  )
  assert.equal(blended.length, 2)
  assert.ok(
    !blended.some((ref) => ref.authorRole === 'user' && ref.stance === 'asserted'),
    'an idea blending the thinker and a guest is quoted, never asserted'
  )

  assert.deepEqual(
    captureEvidenceRefs(source, 'A finance review unrelated to anything said in this recording.'),
    [],
    'no invented evidence when nothing in the source was quoted'
  )

  const wholeTranscript = captureEvidenceRefs(source, THINKER_INTERVIEW)
  assert.equal(wholeTranscript.length, 3, 'one hour of talk is not one asserted belief')
  assert.ok(wholeTranscript.every((ref) => ref.stance === 'quoted'))

  console.log('✓ provenance: guest and blended turns stay quoted, unlabelled sources write nothing')
}

async function auditSpeechAdapter() {
  assert.equal(MAX_SPEECH_BYTES, MAX_UPLOADED_DOCUMENT_BYTES)

  // No key: any provider call would throw instead of returning ok: false.
  const savedKey = process.env.OPENAI_API_KEY
  delete process.env.OPENAI_API_KEY
  try {
    const oversized = await transcribeAudio({
      file: fileStub('long.webm', MAX_SPEECH_BYTES + 1),
      languageMode: 'profile',
      preferredLanguage: 'en',
    })
    assert.deepEqual(oversized, {
      ok: false,
      error: 'Audio is larger than 25MB',
      code: 'too_large',
    })

    const empty = await transcribeAudio({
      file: fileStub('silence.webm', 0),
      languageMode: 'auto',
    })
    assert.deepEqual(empty, { ok: false, error: 'Audio file is empty', code: 'empty_audio' })
  } finally {
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = savedKey
  }

  // Live mic pins Hinglish to Hindi; auto detection stays unpinned.
  assert.equal(toWhisperLanguageCode('hinglish'), 'hi')
  assert.equal(toWhisperLanguageCode('auto'), null)

  console.log('✓ speech adapter: 25MB and empty-audio rejection before any provider call')
}

/**
 * Whisper is answered locally. The OpenAI client caches the `fetch` it was
 * built with, so the stub is installed once and its reply is swapped per case.
 */
const whisperRequests: FormData[] = []
let whisperText = ''

function installWhisperStub(): () => void {
  const realFetch = globalThis.fetch
  const savedKey = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'test-only-key'

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!url.includes('/audio/transcriptions')) return realFetch(input, init)

    const body = init?.body
    assert.ok(body instanceof FormData, 'Whisper is called with multipart form data')
    whisperRequests.push(body)
    return new Response(JSON.stringify({ text: whisperText }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch

  return () => {
    globalThis.fetch = realFetch
    if (savedKey === undefined) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = savedKey
  }
}

async function auditAudioTranscription() {
  const restore = installWhisperStub()
  const encoder = new TextEncoder()
  const audioBytes = encoder.encode('synthetic bytes standing in for a recording')
    .buffer as ArrayBuffer

  try {
    whisperText = THINKER_INTERVIEW
    whisperRequests.length = 0
    const labelled = await extractExpressionSampleText('standup.m4a', audioBytes)
    assert.ok(labelled.ok, 'an uploaded recording now returns a transcript')
    assert.ok(labelled.text.startsWith('Me: Pricing broke'))
    assert.ok(labelled.text.includes('Priya: We never instrumented'))
    assert.equal(labelled.chars, labelled.text.length)

    assert.equal(whisperRequests.length, 1)
    const request = whisperRequests[0]
    assert.equal(request.get('model'), 'whisper-1')
    assert.equal(request.get('language'), null, 'uploads are detected, never pinned to a profile')
    assert.equal((request.get('file') as File).name, 'standup.m4a')

    whisperText = 'A single spoken paragraph with nobody named anywhere in it.'
    whisperRequests.length = 0
    const unlabelled = await extractExpressionSampleText('memo.mp3', audioBytes)
    assert.ok(unlabelled.ok)
    assert.equal(unlabelled.text, whisperText, 'speech without names is not given labels')

    whisperText = '   '
    whisperRequests.length = 0
    const silent = await extractExpressionSampleText('silence.wav', audioBytes)
    assert.deepEqual(silent, { ok: false, error: 'No speech detected in this audio' })

    whisperRequests.length = 0
    const oversized = await extractExpressionSampleText(
      'long-meeting.mp3',
      new ArrayBuffer(MAX_UPLOADED_DOCUMENT_BYTES + 1)
    )
    assert.deepEqual(oversized, { ok: false, error: 'File is larger than 25MB' })
    assert.equal(whisperRequests.length, 0, 'oversized audio never reaches the provider')

    whisperText = 'Live mic sentence.'
    whisperRequests.length = 0
    const pinned = await transcribeAudio({
      file: new File([audioBytes], 'live.webm', { type: 'audio/webm' }),
      languageMode: 'profile',
      preferredLanguage: 'hinglish',
    })
    assert.ok(pinned.ok)
    assert.equal(pinned.language, 'hi')
    assert.equal(whisperRequests[0].get('language'), 'hi', 'the live mic still pins the profile')

    whisperRequests.length = 0
    const detected = await transcribeAudio({
      file: new File([audioBytes], 'upload.webm', { type: 'audio/webm' }),
      languageMode: 'auto',
    })
    assert.ok(detected.ok)
    assert.equal(detected.language, undefined)
    assert.equal(whisperRequests[0].get('language'), null)
  } finally {
    restore()
  }

  console.log('✓ audio: uploads transcribe unpinned, silence and oversized files never mint')
}

/** Whisper stays server-side: the browser hands audio to the extract API. */
async function auditClientAudioUsesApi() {
  const realFetch = globalThis.fetch
  const calls: string[] = []

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const body = init?.body
    assert.ok(body instanceof FormData, 'the file itself is posted, not its text')
    assert.equal((body.get('file') as File).name, 'standup.m4a')
    return new Response(JSON.stringify({ text: 'Me: a transcript body.', chars: 22 }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch

  try {
    const result = await extractUploadedDocumentText(
      new File([new Uint8Array(2048)], 'standup.m4a', { type: 'audio/mp4' })
    )
    assert.ok(result.ok)
    assert.deepEqual(calls, ['/api/extract-expression-sample'])
  } finally {
    globalThis.fetch = realFetch
  }

  console.log('✓ client audio: extraction is delegated to the server, not transcribed in-browser')
}

function sourceFiles(directory: string, extensions: string[]): string[] {
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((entry) => extensions.some((extension) => entry.endsWith(extension)))
    .map((entry) => join(directory, entry))
}

function auditSources() {
  const voiceRoute = readFileSync('app/api/voice/route.ts', 'utf8')
  assert.ok(
    !voiceRoute.includes('transcriptions.create'),
    '/api/voice must transcribe through lib/speech/transcribe.ts'
  )
  assert.ok(voiceRoute.includes("from '@/lib/speech/transcribe'"))
  assert.ok(voiceRoute.includes("languageMode: 'profile'"))

  const adapter = readFileSync('lib/speech/transcribe.ts', 'utf8')
  assert.ok(adapter.includes("'whisper-1'"))
  assert.ok(adapter.includes('SPEECH_PROVIDER'))
  assert.ok(adapter.includes('openai'))

  for (const file of sourceFiles('app/exploration', ['.ts', '.tsx'])) {
    const source = readFileSync(file, 'utf8')
    assert.ok(
      !source.includes('SpeechRecognition'),
      `${file} must use the Whisper adapter, not browser Web Speech`
    )
  }

  const explorerVoiceSurfaces = [
    'app/exploration/[sessionId]/_components/SessionChat.tsx',
    'app/exploration/_components/ExplorerHome.tsx',
  ]
  for (const file of explorerVoiceSurfaces) {
    const source = readFileSync(file, 'utf8')
    assert.ok(
      source.includes("from '@/lib/speech/browser-record'"),
      `${file} records through the shared MediaRecorder helper`
    )
  }

  const recorder = readFileSync('lib/speech/browser-record.ts', 'utf8')
  assert.ok(recorder.includes("'/api/voice'"))
  assert.ok(recorder.includes('3 * 60 * 1000'), 'live mic keeps the 3 minute cap')
  assert.ok(recorder.includes('audio/webm'))
  assert.ok(recorder.includes('audio/mp4'))

  const clientExtract = readFileSync('lib/uploaded-document.ts', 'utf8')
  assert.ok(
    !clientExtract.includes('AUDIO_UPLOAD_PENDING_ERROR'),
    'audio no longer short-circuits with a pending error'
  )

  const serverExtract = readFileSync('lib/extract-expression-sample.ts', 'utf8')
  assert.ok(serverExtract.includes("from '@/lib/speech/transcribe'"))
  assert.ok(
    serverExtract.includes("languageMode: 'auto'"),
    'uploaded recordings are never pinned to the profile language'
  )
  assert.ok(!serverExtract.includes('AUDIO_UPLOAD_PENDING_ERROR'))

  const confirm = readFileSync('app/actions/capture-file.ts', 'utf8')
  assert.ok(confirm.includes("from '@/lib/capture/transcript-provenance'"))
  assert.ok(confirm.includes('recordUploadProvenance'))
  assert.ok(confirm.includes("from('idea_provenance')"))

  const messagesRoute = readFileSync('app/api/exploration/sessions/[id]/messages/route.ts', 'utf8')
  assert.ok(!messagesRoute.includes('capture-file'))
  assert.ok(!messagesRoute.includes('confirmFileCapture'))
  assert.ok(messagesRoute.includes('validateSendMessageRequest'))
  assert.ok(messagesRoute.includes('attachments: body.attachments'))

  const imageExtract = readFileSync('lib/extract-image-text.ts', 'utf8')
  assert.ok(imageExtract.includes("mode?: ImageExtractMode"))
  assert.ok(imageExtract.includes("'visual'"))
  assert.ok(imageExtract.includes('Look at this image carefully'))
  const pdfVision = readFileSync('lib/pdf-vision-extract.ts', 'utf8')
  assert.ok(pdfVision.includes("mode: 'ocr'"))
  const imageRoute = readFileSync('app/api/extract-expression-sample/route.ts', 'utf8')
  assert.ok(imageRoute.includes("mode: 'visual'") || imageRoute.includes("= 'visual'"))
  const explorerAgent = readFileSync('app/agents/explorer.ts', 'utf8')
  assert.ok(explorerAgent.includes('buildExplorerUserContent'))
  const explorerPrompt = readFileSync('app/agents/explorer-prompt.ts', 'utf8')
  assert.ok(explorerPrompt.includes('you can see those images'))
  const writingSamples = readFileSync('app/components/WritingSamplesUpload.tsx', 'utf8')
  assert.ok(writingSamples.includes("imageMode: 'ocr'"))
  const composer = readFileSync(
    'app/exploration/[sessionId]/_components/ExplorerComposer.tsx',
    'utf8'
  )
  assert.ok(composer.includes('encodeImageForVision'))
  assert.ok(composer.includes('Attach link'))
  assert.ok(composer.includes('Attach file'))
  assert.ok(composer.includes('UPLOADED_DOCUMENT_ACCEPT'))
  assert.ok(composer.includes('SessionMentionPopover'))
  assert.ok(composer.includes('isExtracting || (!value.trim()'))
  assert.ok(composer.includes('MessageAttachmentChips'))
  assert.ok(composer.includes('previewUrlForFile'))

  const home = readFileSync('app/exploration/_components/ExplorerHome.tsx', 'utf8')
  assert.ok(home.includes('Attach link'))
  assert.ok(home.includes('Attach file'))
  assert.ok(home.includes('UPLOADED_DOCUMENT_ACCEPT'))
  assert.ok(home.includes('SessionMentionPopover'))
  assert.ok(!home.includes('URL capture — coming soon'))
  assert.ok(home.includes('stashHomeTurnExtras'))
  assert.ok(home.includes('encodeImageForVision'))

  const bubble = readFileSync(
    'app/exploration/[sessionId]/_components/MessageBubble.tsx',
    'utf8'
  )
  assert.ok(bubble.includes('MessageAttachmentChips'))
  const chips = readFileSync('app/exploration/_components/MessageAttachmentChips.tsx', 'utf8')
  assert.ok(chips.includes('AttachmentLightbox'))
  const lightbox = readFileSync('app/exploration/_components/AttachmentLightbox.tsx', 'utf8')
  assert.ok(lightbox.includes("event.key === 'Escape'"))
  assert.ok(lightbox.includes('Scroll to zoom'))
  const sessionChat = readFileSync(
    'app/exploration/[sessionId]/_components/SessionChat.tsx',
    'utf8'
  )
  assert.ok(sessionChat.includes('toAttachmentReceipts'))
  assert.ok(sessionChat.includes('parseSessionAttachments(options.attachments)'))

  const dashboardCapture = readFileSync(
    'app/(main)/dashboard/_components/CaptureBar.tsx',
    'utf8'
  )
  assert.ok(!dashboardCapture.includes('/api/exploration/mentions'))

  console.log('✓ sources: voice route delegates, audio is server-side, confirm records speakers, composer attaches without minting')
}

function auditSendValidation() {
  const empty = validateSendMessageRequest({ content: '   ' })
  assert.equal(empty.ok, false)

  const regenerate = validateSendMessageRequest({ content: '', turn_action: 'regenerate' })
  assert.equal(regenerate.ok, true)

  const ideaId = '11111111-1111-4111-8111-111111111111'
  const attached = validateSendMessageRequest({
    content: '  ',
    attachments: [
      { kind: 'transcript', name: 'interview.vtt', text: 'Guest: the estimate was wrong.' },
      { kind: 'nope', name: 'x', text: 'ignored' },
    ],
    mentions: [
      { kind: 'idea', id: ideaId, name: 'pricing' },
      { kind: 'idea', id: 'not-a-uuid' },
      { kind: 'ghost', id: ideaId },
    ],
  })
  assert.equal(attached.ok, true)
  if (!attached.ok) return
  assert.equal(attached.request.content, '  ')
  assert.equal(attached.request.attachments?.length, 1)
  assert.equal(attached.request.mentions?.length, 1)
  assert.equal(attached.request.mentions?.[0].kind, 'idea')
  assert.equal(
    resolveTurnContent(attached.request.content, attached.request.attachments ?? []),
    ATTACHED_SOURCE_WORKING_LINE
  )
  assert.equal(attachmentKindFromFileName('talk.m4a'), 'audio_transcript')
  assert.equal(attachmentKindFromFileName('notes.vtt'), 'transcript')
  const instruction = buildAttachmentInstruction(parseSessionAttachments(attached.request.attachments))
  assert.ok(instruction.includes('ATTACHED EVIDENCE'))
  assert.ok(instruction.includes('not graph memory'))
  assert.ok(!parseSessionMentions([{ kind: 'session', id: 'abc' }]).length)
  assert.equal(isImageAttachment({ name: 'room.jpg' }), true)
  assert.equal(isImageAttachment({ name: 'notes.txt' }), false)
  const withPreview = parseSessionAttachments([
    {
      kind: 'document',
      name: 'room.jpg',
      text: 'a lamp and a desk',
      mime_type: 'image/jpeg',
      previewUrl: 'blob:http://localhost/preview',
    },
  ])
  assert.equal(withPreview[0]?.previewUrl, undefined)
  const receipts = toAttachmentReceipts([
    {
      kind: 'document',
      name: 'room.jpg',
      text: 'a lamp and a desk',
      mime_type: 'image/jpeg',
      previewUrl: 'blob:http://localhost/preview',
    },
  ])
  assert.equal(receipts[0]?.previewUrl, 'blob:http://localhost/preview')
  const baked = toAttachmentReceipts([
    {
      kind: 'document',
      name: 'room.jpg',
      text: 'a lamp and a desk',
      mime_type: 'image/jpeg',
      image_base64: `${'A'.repeat(40)}==`,
    },
  ])
  assert.ok(baked[0]?.previewUrl?.startsWith('data:image/jpeg;base64,'))
  const merged = mergeUserAttachmentReceipts(
    [{ role: 'user', turnNumber: 1, attachments: receipts }],
    [{ role: 'user', turnNumber: 1, content: 'hello' }]
  )
  assert.equal(merged[0]?.attachments?.[0]?.name, 'room.jpg')
  const mergedKeepPreview = mergeUserAttachmentReceipts(
    [{ role: 'user', turnNumber: 1, attachments: receipts }],
    [{
      role: 'user',
      turnNumber: 1,
      attachments: [{ kind: 'document' as const, name: 'room.jpg' }],
    }]
  )
  assert.equal(mergedKeepPreview[0]?.attachments?.[0]?.previewUrl, 'blob:http://localhost/preview')
  const visionPayload = parseSessionAttachments([
    {
      kind: 'document',
      name: 'room.jpg',
      text: 'Warm lamp light over a cluttered desk.',
      mime_type: 'image/jpeg',
      image_base64: `${'A'.repeat(40)}==`,
      previewUrl: 'blob:http://localhost/preview',
    },
  ])
  assert.ok(visionPayload[0]?.image_base64)
  assert.equal(visionPayload[0]?.previewUrl, undefined)
  const userContent = buildExplorerUserContent('look at this', visionPayload)
  assert.ok(Array.isArray(userContent))
  assert.equal(userContent[0]?.type, 'image')
  assert.equal(userContent[1]?.type, 'text')
  const visionInstruction = buildAttachmentInstruction(visionPayload)
  assert.ok(visionInstruction.includes('attached to this turn as vision'))
  console.log('✓ send: attachment-only turns are valid, malformed mentions drop, no mint path')
}

async function main() {
  auditCaptionParsing()
  await auditAcceptList()
  await auditLabelledTextExtraction()
  auditCaptureProvenance()
  await auditSpeechAdapter()
  await auditClientAudioUsesApi()
  await auditAudioTranscription()
  auditSendValidation()
  auditSources()
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
