# Routes and Actions

## App Routes

- `/` -> marketing homepage (`app/page.tsx`)
- `/login` -> login UI and server action (`app/actions/auth.ts`)
- `/signup` -> signup UI and server action (`app/actions/auth.ts`)
- `/onboarding` -> legacy 3-step onboarding page (`app/onboarding/page.tsx`)
- `/onboarding/welcome` -> entry onboarding route used by `proxy.ts` redirect
- `/onboarding/voice` -> thought prompts that calibrate how you think
- `/onboarding/preferences` -> profile preferences and profile creation
- `/dashboard` -> main workspace (capture + developments + all ideas)
- `/graph` -> corpus map (typed vs implied links; hover/select labels)
- `/settings` -> voice samples and thinker preference management

## Proxy/Middleware Behavior

Defined in `proxy.ts`:

- Unauthenticated users are redirected from `/dashboard`, `/graph`, `/onboarding`, `/settings` to `/login`.
- Authenticated users visiting `/login` or `/signup` are redirected to `/dashboard`.
- Authenticated users visiting `/dashboard` without a `user_profiles` row are redirected to `/onboarding/welcome`.
- Fail-open behavior: if the profile check query throws, request is allowed through.

## Server Actions

### Auth (`app/actions/auth.ts`)

- `login`  
  Signs in with email/password; redirects to `/dashboard` on success.
- `signup`  
  Signs up with email/password; handles duplicate-account branches; redirects to `/login` with confirmation message.
- `logout`  
  Signs out and redirects to `/login`.

### Ideas (`app/actions/ideas.ts`)

- `captureIdea`  
  - requires authenticated user
  - inserts row into `ideas` with `status='raw'`
  - creates OpenAI embedding (`text-embedding-3-small`)
  - writes embedding to `ideas.embedding`
  - calls `tagIdea` to create similarity edges
  - updates status to `connecting`
  - runs connector for the current user/idea
  - conditionally calls `/api/agents/developer` when either:
    - `strongInsights.length > 0`, or
    - `avg_strength >= 0.4`
  - revalidates `/dashboard` and `/graph`

### Profile/Onboarding (`app/actions/profile.ts`, `app/actions/onboarding.ts`)

- `createUserProfile`  
  Inserts into `user_profiles`; sets `fingerprint_status='processing'` only when voice samples are provided at creation.
- `updateUserPreferences`  
  Upserts preference fields on `user_profiles`.
- `submitExpressionSamples`  
  Appends new samples to existing `user_profiles.expression_samples`, sets `fingerprint_status='processing'`, and invokes edge function `analyze-expression-style` (fire-and-forget).
- `clearExpressionSamples`  
  Clears sample array and resets `fingerprint_status='none'`.
- `getUserProfile`  
  Fetches authenticated user profile.
- `completeOnboarding`  
  Upserts `writer_profiles` row and returns success state.

### Settings/Session (`app/actions/settings.ts`, `app/actions/session.ts`)

- `saveExpressionSamples`  
  Updates `writer_profiles.expression_samples`; revalidates `/settings`.
- `saveAllSettings`  
  Upserts `writer_profiles` and `user_profiles` in parallel.
- `trackVisit`  
  Upserts `user_sessions.last_visited_at` (used for dashboard “since last visit” banner).

## API Routes

### Agent routes

- `POST /api/agents/connector`  
  - requires `x-cron-secret === CRON_SECRET`
  - iterates distinct users from `ideas`
  - runs connector per user
  - returns per-user processed counts + skipped parse counts
  - returns `503` if any user fails

- `POST /api/agents/developer`  
  - requires `x-cron-secret === CRON_SECRET`
  - supports optional body `{ idea_id }` for targeted run
  - when no `idea_id`, runs all users found in `ideas`
  - returns `503` on partial failures

### Capture/search/support routes

- `POST /api/capture/url`  
  - authenticated route
  - fetches webpage (10s timeout), strips HTML, asks Anthropic to extract 3-5 ideas
  - inserts each idea into `ideas` with `source_url`
  - embeds each extracted idea and runs `tagIdea`
  - returns `{ count }` of captured ideas

- `POST /api/voice`  
  - authenticated route
  - receives audio file
  - transcribes with OpenAI Whisper (`whisper-1`)
  - returns `{ text }`

- `GET /api/search?q=`  
  - authenticated route
  - embeds query via OpenAI
  - uses `find_similar_ideas` RPC for semantic retrieval
  - returns top matches

- `GET /api/notifications`  
  - authenticated route
  - returns latest 20 notifications
  - marks unread notifications as read in same request
