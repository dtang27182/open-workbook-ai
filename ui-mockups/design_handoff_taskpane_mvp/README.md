# Handoff: Open Workbook AI task pane — Fluent-adjacent redesign (current feature set)

## Overview

A visual redesign of the Open Workbook AI Excel task pane. Scope is **only the features
the add-in ships today** — OpenRouter sign in/out, sheet-aware chat, clear chat, formula
inference, reviewable in-place edits (Accept/Reject on a `Diff N` copy), post-edit
analysis, and restore checkpoints. No new functionality is introduced. The redesign
replaces the Office Fabric defaults (`#0078D4`, 2px radii, uppercase role labels on every
bubble, bordered secondary buttons everywhere) with a calmer Fluent-adjacent system:
one accent blue, 4–6px radii, a clear message hierarchy, and a persistent worksheet-scope
strip so the user always knows which sheet is in context.

A second file in this bundle (`Task Pane Redesign (future features).dc.html`) documents
the planned-feature version — tabs, revision history, model/effort pickers, attachments,
multi-provider settings. **Do not implement it.** It is included only so the MVP work
does not paint those features into a corner.

## About the Design Files

The files in this bundle are **design references created in HTML** — prototypes showing
the intended look and behavior. They are not production code to copy directly. They are
authored as "Design Components" (`.dc.html`) and need `support.js` (included) to render;
open the `.dc.html` file in a browser to view all screens side by side.

The task is to **recreate these designs inside the existing add-in codebase** using its
established patterns: plain TypeScript + DOM, HTML fragment templates imported with
`?raw`, and per-page CSS files. Do not introduce a UI framework, and do not port the
inline styles from the prototypes — the codebase styles with CSS classes in
`src/taskpane/pages/**/**.css`, and this design should be expressed the same way.

## Fidelity

**High-fidelity.** Colors, typography, spacing, and radii below are final and exact.
Recreate the UI pixel-perfectly. Where a value is not stated, keep the current
implementation's value.

Design width: **350px** (the Excel task pane is user-resizable; everything must reflow
down to ~300px and up to ~500px — no fixed widths on content, `min-width: 0` on flex
children that hold text, and the transcript is the only scroll container).

---

## Design Tokens

### Color

| Token | Hex | Use |
| --- | --- | --- |
| accent | `#0F6CBD` | Primary buttons, links, cell references, focus |
| accent-hover | `#115EA3` | Primary button hover |
| accent-tint | `#EFF6FC` | User message background, cell-ref chip background |
| accent-tint-stroke | `#DCEAF7` | User message border |
| accent-stroke | `#C7DCF0` | Quiet accent button border (Restore) |
| ink | `#1B1B1B` | Body text, headings |
| ink-secondary | `#5C5C5C` | Supporting copy |
| ink-tertiary | `#616161` | Role labels, captions, timers, placeholder text |
| surface | `#FFFFFF` | Pane background |
| surface-alt | `#FAFAFA` | Composer bar, sheet strip, card headers |
| surface-bubble | `#F7F7F7` | Assistant message bubble |
| surface-hover | `#F5F5F5` | Neutral button hover |
| stroke | `#E3E3E3` | Card and control borders |
| stroke-subtle | `#ECECEC` / `#EFEFEF` / `#E8E8E8` | Bubble border, section dividers |
| stroke-control | `#D1D1D1` | Textbox and secondary button border |
| host-chrome | `#F5F5F5` bg, `#E3E3E3` border, `#242424` text | Excel's own task pane title bar (not ours — shown for context only) |
| success | `#0E7A0B` text, `#F1F8F1` bg, `#CFE8CF` border, `#0B5A0B` on-tint text | Accepted state, new values in diffs |
| danger | `#A4262C` | Removed values in diffs, negative deltas |
| warning | `#C29200` dot, `#FFF9EC` bg, `#F3E4C0` border, `#7A5A00` text | "Changes staged on Diff N" banner |
| disabled | `#C8C6C4` bg, `#FFFFFF` text | Disabled Send |

Contrast rule applied throughout: no label or caption text lighter than `#616161`
(5.9:1 on white). Do not reintroduce `#8A8886` for text.

### Typography

Stack: `"Segoe UI Variable Text", "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, sans-serif`
Mono stack (cell references, sheet names, timers): `Consolas, "Cascadia Mono", monospace`

| Role | Size / line-height / weight |
| --- | --- |
| Auth heading ("Choose an AI provider") | 18px / 1.3 / 600, `letter-spacing: -.01em` |
| Pane title ("Open Workbook AI") | 14px / normal / 600, `letter-spacing: -.01em` |
| Message body | 13.5px / 1.5 (user bubble 1.45) / 400 |
| Composer text + placeholder | 13px / 18px / 400 |
| Buttons — primary, footer | 13px / 600 |
| Buttons — header, secondary | 12px / 600 |
| Role label (ASSISTANT) | 11px / 700, `text-transform: uppercase`, `letter-spacing: .08em` |
| Captions, sheet strip, timers | 11.5px / 400 (mono where noted) |
| Cell reference chip | 11.5px mono / 700 |

### Spacing, radius, elevation

- Pane padding: `12px` horizontal throughout; transcript `14px 12px`.
- Gaps: `14px` between transcript entries, `8px` inside a message group, `6px` between
  stacked controls.
- Radius: `4px` buttons and textbox-adjacent controls; `6px` cards, composer field,
  status strips; message bubbles `8px` with a `3px` corner on the speaker side
  (user `8px 8px 3px 8px`, assistant `8px 8px 8px 3px`).
- No drop shadows inside the pane. (The prototype's frame shadow is presentation only.)

---

## Screens / Views

The prototype file contains six frames, ids `m1`–`m6`.

### m1 — Signed out

**Purpose:** connect an AI provider before chat is available.
Replaces `src/taskpane/pages/openrouter-auth/openrouter-auth-page.html`.

Vertical stack, `padding: 20px 16px`:
1. App mark, 32×32, 6px radius, `margin-bottom: 14px`.
2. `h2` "Choose an AI provider" — 18px/600, `margin: 0 0 6px`.
3. Body copy, 13.5px/1.5 `#5C5C5C`, `margin: 0 0 16px`:
   "Sign in with a provider so this add-in can use models through your own account. Your key is stored on this device only."
4. Full-width primary button "Sign in with OpenRouter" — `padding: 9px 12px`, 13.5px/600,
   white on `#0F6CBD`, 4px radius; hover `#115EA3`.
5. Disclosure card, `margin-top: 14px`, `padding: 10px 12px`, `#FAFAFA` on `#EDEDED`,
   6px radius, 12px/1.5 `#5C5C5C`:
   "Requests send the active worksheet's used range and your message to OpenRouter. Don't use workbooks you aren't permitted to share."
6. `margin-top: auto` footer, 12px `#616161`: "Prerelease · sideloaded build".

Existing status (`#openrouter-auth-status`) and error (`#openrouter-auth-error`) elements
keep their behavior; render the error at 12px in `#A4262C` directly under the button.

### m2 — Chat, empty

**Purpose:** the resting state after sign-in.
Replaces `src/taskpane/pages/chat/chat-page.html` + the header built in
`chat-window-dom.ts::createInitialDom`.

Structure top to bottom (all `flex: 0 0 auto` except the transcript):

1. **App header** — `padding: 10px 12px`, bottom border `#EFEFEF`.
   App mark 20×20 (4px radius) · title "Open Workbook AI" (14px/600, `flex: 1; min-width: 0`) ·
   "Sign out" button, right: `padding: 5px 10px`, 12px/600, `#1B1B1B` on white,
   1px `#D1D1D1`, 4px radius, hover `#F5F5F5`, `white-space: nowrap`.
   (This replaces today's `Sign Out` in `.chat-heading` and the "OpenRouter linked" line —
   connection state is implied by the presence of Sign out.)
2. **Worksheet strip** — `padding: 7px 12px`, `#FAFAFA`, bottom border `#EFEFEF`.
   Left: active sheet name, 11.5px mono `#616161`, ellipsised (`overflow: hidden;
   text-overflow: ellipsis; white-space: nowrap`). Bind to the active worksheet name;
   update on `Office` sheet-activated. Right: "Clear chat" — 11.5px/600 `#5C5C5C`,
   transparent background and border, 4px radius; hover `#F0F0F0` with `#E3E3E3` border.
   (This is `#chat-clear`, moved out of the transcript header.)
3. **Transcript** — `flex: 1 1 auto; min-height: 0; overflow-y: auto`, `padding: 14px 12px`,
   `gap: 14px`, `aria-live="polite"`. Empty state is one assistant entry:
   role label "ASSISTANT" + bubble reading
   "Ask me to analyze the data, update the model, or model a new scenario."
   No example-prompt buttons.
4. **Composer** — `padding: 10px 12px 11px`, `#FAFAFA`, top border `#E8E8E8`,
   `align-items: flex-end`, `gap: 8px`.
   Textarea: `flex: 1`, white, 1px `#D1D1D1`, 6px radius, `padding: 8px 10px`,
   13px/18px, placeholder "Ask about the active worksheet" in `#616161`.
   Keep the existing auto-expand behavior from `chat-input.ts` (min height 34px,
   grow to half the panel height, then scroll).
   Send: `padding: 9px 14px`, 13px/600, white on `#0F6CBD`, 4px radius; hover `#115EA3`;
   disabled `#C8C6C4` with no hover.

**Message rendering** (`createChatMessage` in `chat-window-dom.ts`):

- Assistant: a group of `role label` + bubble. Label 11px/700 uppercase `#616161`,
  text "Assistant" (not "SYSTEM"). Bubble: `align-self: flex-start`, `max-width: 92%`,
  `#F7F7F7` on `#ECECEC`, radius `8px 8px 8px 3px`, `padding: 8px 10px` (10px when the
  body is multi-block markdown), 13.5px/1.5 `#1B1B1B`, `text-wrap: pretty`.
  Markdown stays as today (marked + DOMPurify); inside the bubble use
  `p, ul, ol, pre { margin: 0 0 8px }`, first child `margin-top: 0`, last child
  `margin-bottom: 0`.
- User: no role label. `align-self: flex-end`, `max-width: 86%`, `#EFF6FC` on `#DCEAF7`,
  radius `8px 8px 3px 8px`, `padding: 8px 10px`, 13.5px/1.45, `white-space: pre-wrap`.
- Inline code / cell references: 11.5–12.5px mono, `#0F6CBD` on `#EFF6FC`, 3px radius,
  `padding: 1px 5px`, weight 700.

### m3 — Formula inference, working

**Purpose:** streaming/working state during the pre-processing pass.

- **Working chip** replaces the current pulsing-dot row: its own element above the
  streamed message, `padding: 8px 10px`, `#FAFAFA` on `#E3E3E3`, 6px radius,
  `display: flex; gap: 8px; align-items: center`.
  7px `#0F6CBD` dot pulsing (`@keyframes`: `0%,100% { opacity:.3; transform: scale(.7) }
  50% { opacity:1; transform: scale(1) }`, `1s ease-in-out infinite`) ·
  label 12.5px/600 `#1B1B1B` (e.g. "Inferring formulas…") ·
  elapsed timer, right, 11px mono `#616161`. Respect `prefers-reduced-motion` by holding
  the dot at full opacity.
- **Streamed body** renders in the standard assistant bubble as it arrives.
- **Confidence** renders as a label + three 16×4px `#0E7A0B` bars + word, 12px, rather
  than the current bold "**Confidence:** high" line. Fill one bar for low, two for
  medium, three for high.
- **Inference plan** renders each range as a card instead of nested bullets:
  1px `#E8E8E8`, 6px radius, `padding: 8px 9px`, `gap: 6px` between cards.
  Card = cell-ref chip + name (12.5px/600) on one baseline row, description
  12.5px/1.45 `#5C5C5C`, then a mono 11px `#616161` line
  "sources C6:AL7 · evidence C8, F8, AL8". These cards sit **outside** the bubble in the
  prototype's markup order but read as one assistant turn; either is acceptable as long
  as a card is never nested inside a bubble.
- While a workflow is running the composer is disabled: field shows "Working…" in
  `#616161`, Send is `#C8C6C4`.

### m4 — Diff review (pending)

**Purpose:** approve or discard the staged edit.

- **Warning strip** replaces the worksheet strip while a diff is pending:
  `padding: 7px 12px`, `#FFF9EC` on `#F3E4C0`, 11.5px `#7A5A00`, 6px `#C29200` dot,
  text "Changes staged on `Diff 2` — original untouched" (sheet name in mono).
- The assistant message describes the edit in prose and points at the highlighted cells.
  **Do not render a cell-by-cell diff table in chat** — the changes are already visible
  and highlighted on the diff sheet.
- **Action bar** replaces the composer while pending (this is the current
  `diff_review` transcript divider, moved): top border `#E8E8E8`, white,
  `padding: 10px 12px`, `gap: 8px`. "Accept" — `flex: 1`, primary. "Reject" — `flex: 1`,
  neutral (`#1B1B1B` on white, 1px `#D1D1D1`, hover `#F5F5F5`). Both 13px/600, 4px radius.
  Disable both while the accept/reject workflow runs (current `disabled` flag).

### m5 — Accepted, post-edit analysis

- **Confirmation strip** in the transcript flow (not the header): `padding: 7px 10px`,
  `#F1F8F1` on `#CFE8CF`, 6px radius, 12px `#0B5A0B`, 14px `#0E7A0B` check disc,
  "Changes applied to `Forecast_v3` · diff sheet removed".
- The post-edit analysis arrives as a normal assistant bubble. Baseline→updated figures
  render as label / old / arrow / new rows: label `flex: 1` 12.5px `#5C5C5C`, values mono,
  new value 700 and colored `#A4262C` when worse, `#1B1B1B` when unchanged,
  `#0E7A0B` when better.
- **Restore divider** (existing `chat-restore-divider`): 1px `#E3E3E3` rule, then caption
  11px `#616161` ("Edit applied · 2:28 PM"), then the Restore button —
  `padding: 3px 8px`, 11.5px/600 `#0F6CBD` on white, 1px `#C7DCF0`, 4px radius,
  hover `#EFF6FC`. Same disabled semantics as today.

### m6 — Rejected

- Neutral strip, same geometry as m5's: `#FAFAFA` on `#E3E3E3`, 12px `#5C5C5C`,
  14px `#C8C6C4` disc with `✕`, "Changes rejected · `Forecast_v3` unchanged".
- Follow-up assistant bubble suggesting how to retry. No restore point is created.
- Composer returns to its normal enabled state.

---

## Interactions & Behavior

Behavior is unchanged from the current implementation; only presentation moves.

- **Sign in** → PKCE popup (`openrouter-auth-dialog`), on success swap the auth view for
  the chat view. **Sign out** → clear the stored key, return to m1.
- **Clear chat** → reset transcript and chat state; the empty state (m2) returns.
- **Submit** (Send or Enter; Shift+Enter newlines — keep `chat-input.ts` behavior) →
  disable composer, show working chip, stream the response into a bubble.
- **Formula inference** runs on the first request per worksheet per session, then the
  original request continues after accept/reject.
- **Accept** → write to the original sheet, delete the diff, run post-edit analysis,
  push a restore point (m5). **Reject** → delete the diff, leave the sheet untouched (m6).
- **Restore** → write back the saved worksheet and chat state; buttons on all restore
  dividers are disabled while any workflow runs.
- Transcript auto-scrolls to bottom on render (current behavior).
- Hover states are listed per component above; every interactive element needs a visible
  focus ring — use `outline: 2px solid #0F6CBD; outline-offset: 1px`.
- Reduced motion: hold the working dot static.

## State Management

No new state. Existing `ChatWorkflowStateVals` and the transcript entry kinds
(`message`, `working`, `restore`, `diff_review`) cover every screen here:

- `m2` = empty transcript · `m3` = `working` entry present · `m4` = `pending_edit` with a
  `diff_review` entry · `m5` = post-accept, `restore` entry appended · `m6` = post-reject.
- Two presentational additions, both derived, not stored: the active worksheet name in the
  strip, and the elapsed timer on the working chip.
- The role label change (`SYSTEM` → `Assistant`) is display-only; the transcript source
  type stays `"system"`.

## Assets

- `assets/icon-32.png` — the add-in icon from the repo (`assets/icon-32.png`), used as the
  20×20 app mark in the header and 32×32 on the auth screen. Already in the codebase; no
  new assets are introduced.
- No icon font, no SVG icon set. The MVP screens use no icons beyond the app mark.

## Files

In this bundle:

- `Task Pane MVP (Fluent-adjacent).dc.html` — **the design to implement** (frames m1–m6).
- `Task Pane Redesign (future features).dc.html` — reference only; planned features.
- `support.js` — runtime needed to open the `.dc.html` files in a browser.
- `assets/icon-32.png`.
- `screenshots/` — one 2× PNG per screen (`m1-signed-out`, `m2-chat-empty`,
  `m3-inference-working`, `m4-diff-review-pending`, `m5-accepted`, `m6-rejected`),
  each the full 350×640 pane. Use them for visual comparison; the HTML files are
  authoritative for measurements.

Target files in the add-in codebase:

| Design | Implement in |
| --- | --- |
| m1 | `src/taskpane/pages/openrouter-auth/openrouter-auth-page.html` + `.css` |
| m2 header, worksheet strip, composer | `src/taskpane/pages/chat/chat-page.html`, `chat-page.css`, `chat-window/dom/chat-window-dom.ts` (`createInitialDom`) |
| Message bubbles, working chip | `chat-window/dom/chat-window-dom.ts` (`createChatMessage`, `createWorkingMessage`) + `chat-page.css` |
| m4 action bar, m5 restore divider | `chat-window/dom/chat-window-dom.ts` (`createDiffReviewDivider`, `createRestoreDivider`) |
| Shared button/token styles | `src/taskpane/taskpane.css` |

Note: `.btn`, `.btn-secondary`, and `.btn-compact` in `taskpane.css` currently encode the
old blue and 2px radii and are used by every page. Update those three classes to the
tokens above rather than adding parallel classes, and drop `text-align: left` from `.btn`.
