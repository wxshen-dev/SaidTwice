# SaidTwice design tokens

Every new or modified page, component, panel and dialog follows this hand-drawn system. Start with [buttons](#buttons), [controls and lists](#form-controls-tabs-and-list-rows), [layers and feedback](#layers-and-information), [reading controls](#paper-type-and-reading-controls) and [scenes](#scene-components). Apply the [sliding rules](#sliding-content) to every opening and closing path.

For a substantial redesign or refactor, [capture the baseline before the first edit](#review-major-ui-changes).

## Design token rules

1. Reuse the shared component and its states first. Extend its variants centrally when necessary. Keep the paper texture, retraced edges, lettering, icon strokes and focus treatment consistent. The app bundles Caveat, Patrick Hand and the drawings locally.
2. Choose a token by purpose. For example, use `var(--field-edge)` for a field outline even if another ink color looks identical today. If a role is missing, add it to [tokens.css](./tokens.css), reuse an existing base value where possible and document the role here. Component dimensions and durations in this guide describe current defaults. Always reference the token in code.
3. Apply the same rule in CSS, JSX, inline styles, SVG and script-driven motion. Avoid literal visual values, private palettes, asset URLs, custom timing curves and `transition: all` in features. Keep breakpoints, available space, drawing coordinates, zoom and path order in the feature. A computed style may select a semantic token or supply geometry.
4. Check hover, press, visible keyboard focus, selected, disabled, loading, empty, error and retry states as applicable. Preserve control geometry and full-name access across languages. Keep feedback as accessible text next to its control.

| Intent | Use |
| --- | --- |
| Workspace, navigation, sheets | `--bg`, `--sidebar`, `--paper`, `--paper-shade`, `--board` |
| Body, secondary text, actions | `--ink`, `--muted`, `--action`, `--action-hover`, `--focus` |
| Reading and writing | `--font-ui`, `--font-cn`, `--type-body`, `--leading` |
| Handwriting | `--type-page` and `--type-detail` for headings, `--type-section`, `--type-label` and `--type-lane` for short names |
| Rhythm and depth | `--space-1` through `--space-6`, `--control-height`, `--corner-*`, `--shadow-*` |
| Paper and stationery | `--grain`, `--holes`, `--margin`, `--ruling`, `--fold`, `--tape`, `--clip`, `--loop` |
| Selection and feedback | `--selected`, `--highlight-active`, `--ring-ink`, `--success`, `--warning`, `--error` |
| Map grouping | Pair `--lane-*` with its `--wash-*` for a column title and a light tint |
| Study priority | Pair `--highlight-exam` and `--highlight-core` text strokes with `--pin-exam` and `--pin-core`. Priority alone keeps the paper at `--map-note` |
| Map and concept focus | Use `--map-grid-paper` for both backgrounds. Resolve it on the map surface so the dots and paper follow the active light or dark palette. |
| Map focus | Only the anchor uses `--map-focus-paper`, `--map-focus-ink` and `--map-focus-ring`. Show priority as a pin and colored lettering on dark paper. Inspecting a neighbor keeps the anchor and camera in place |
| Motion | Use [motion.css](../motion.css) for two-way sliding. Honor reduced motion and the map pause control. Keep unrelated layout stable. |

### Type, lines and list labels

- Use `--leading-single` for single-line exam numbers, including the line-height portion of a `font` shorthand. The second ink pass on `paper-count` uses `--count-retrace-opacity` independently of field edges.
- Use `--weight-body` for ordinary text, `--weight-medium` or `--weight-accent` for secondary emphasis, `--weight-emphasis` or `--weight-strong` for controls and selected text, and `--weight-heading` or `--weight-brand` for headings and the brand. This includes `font` shorthand. Prefer an existing composite type token.
- Use existing divider and control tokens first. For custom ink and dashed rules, use `--stroke-fine`, `--stroke-medium` or `--stroke-heavy`. Reuse `--control-focus-ring` and its offset. Map, date and tight controls have dedicated `--focus-ring-*` roles. Use `--focus-inset*` in clipped rows, `--focus-tight` or `--focus-wide` elsewhere. Keep system colors in forced-color styles.
- For adjacent titles use [listTitles](../FullName.tsx) to surface the difference before the common label. Keep full source titles, search and the detail entry. Check similar prefixes and suffixes with identical metadata.

## Buttons

[buttons.css](./buttons.css) owns action styles. Use the same class on a native button, a navigation link or the label for a file input. Use a real link for navigation and give non-submit buttons inside forms `type="button"`.

| Use | Classes | Design tokens |
| --- | --- | --- |
| Ordinary action | `button` | `--button-height` (36px), `--button-font`, `--button-padding` |
| Main action in a group | `button primary` | `--button-primary`, `--button-primary-hover` |
| Secondary tools and dismissals | `button quiet`, `button icon-only quiet` | `--button-icon`, `--button-gap` |
| Inline disclosure beside a short label | `button compact icon-only quiet` | Match the label line and `--button-height` to `--button-inline-icon-height` (24px) |
| Destructive action | `button danger` | `--button-danger` and a specific verb |
| Dense controls and prominent starts | `button compact`, `button large` | `--button-compact-height` (30px), `--button-large-height` (44px) |
| Map tools | `button quiet map-tool` with `icon-only` where needed | `--map-tool-size` and the local map foreground, rule and focus ring |
| Classroom timestamps and slide sources | `text-action class-locator` or `button quiet icon-only class-locator` | `--class-locator-size` and `--class-locator-line` |
| Action within prose | `text-action` | `--button-text-font` |

Use `heading-actions` for a page toolbar. Match size within a group, including links. A button can grow for translated text. Use `--button-group-gap` and wrap groups before labels collide. Keep dialog layouts independent by targeting direct children. Rows, tabs, date cells and concept cards keep their own selection and content layout.

Short labels use Patrick Hand in English and the UI face in Chinese. Keep the lettering, border, radius, paper and shadows in [tokens.css](./tokens.css). Give icon-only controls an accessible name, hide decorative icons, set `aria-pressed` only on toggles and use native `disabled` while unavailable. Keep loading and retry feedback close to the triggering control. Focus and pressed styles preserve geometry. [motion.css](../motion.css) provides transitions and reduced motion.

## Form controls, tabs and list rows

[Fields.tsx](./Fields.tsx) and [Tabs.tsx](./Tabs.tsx) provide the React controls. [controls.css](./controls.css) defines their appearance and states. Change the shared values in [tokens.css](./tokens.css). Feature CSS places the frame in a grid or toolbar and sets the available width, height constraints and scroll area.

| Use | Component or class | Shared roles |
| --- | --- | --- |
| Text, dates and numbers | `Input` | `--field-font`, `--field-face`, `--field-edge`, `--field-space` |
| Search | `SearchField` with an accessible name | `--field-search`, `--field-icon` |
| Single selection | `Select` with native `option` children | `--field-chevron`, `--field-menu-*` |
| Multiline writing | `TextArea` with `rows` | `--field-writing`, `--field-lines`, `--field-rule` |
| Multiple and single choice | Labeled native `input type="checkbox"` or `input type="radio"` | `--choice-*` |
| Continuous or stepped value | Labeled native `input type="range"` with min, max and step | `--range-*` for track, thumb, feedback and disabled states. Keep native forced colors and keyboard behavior. Use `--field-count-width` for adjacent short numeric fields |
| View switch or tab panels | `Tabs` with buttons | `--tab-height`, `--tab-font`, `--tab-highlight`, `--tab-stroke` |
| Rows of results or selectable sources | `list-row` on one item or `row-list` on the parent of buttons or labels | `--row-height`, `--row-line`, `--row-selected`, `--row-highlight` |

- Use 36px controls by default. Set `--field-height` to `var(--field-compact-height)` (30px) or `var(--field-large-height)` (44px) on the containing toolbar to match the buttons there. Target `.ink-field`, `.field-input`, `.field-search`, `.field-select` or `.field-note` for layout. Native props, labels, refs, constraints, names and events stay on the editable element.
- [FieldEdge.tsx](./FieldEdge.tsx) draws the outline, shadow and short retraced strokes at the actual frame size. The decoration ignores pointer events. Keep it outside the scrolling text. For an existing searchable picker, use `field-trigger` with `<FieldEdge shape="select" />` and keep the picker’s focus return behavior. Ordinary selects use the browser's picker with enhanced styling where supported.
- Use native disabled and required states. Associate a field error with `aria-invalid` and `aria-describedby`. The error stroke and keyboard focus ring can appear together. Group exclusive options with a shared name and a visible legend or labeled radiogroup. Preserve file input and range behavior.
- Put `aria-pressed` on view filters. Use `role="tablist"`, `role="tab"`, `aria-selected` and one focusable selected tab for tab panels. Left, Right, Home and End navigate enabled choices. Keep the selected item visible in a scrollable strip.
- Keep row geometry stable when selection changes. Use `aria-current`, `aria-pressed` or checked inputs for selection. Add `row-marked` to reserve a trailing check when there is no other status icon. Use `aria-pressed` or `aria-current` on every marked row, including the false state. Specialized calendar cells, folders, map nodes and exam cards retain their content layout.
- Put `row-title` on the inline text inside a wrapping label. Keep line clamping, flex and grid layout on the parent. Text marker gradients use `box-decoration-break: clone` so each visible line gets its own stroke. Check a short last line, a clamped title and a selection change. The stroke must end with the text and leave metadata clear.

For enhanced native selects (`appearance: base-select`), fit the label to the content box. Subtract both `--stroke-fine` borders from the local `--field-height`. Keep the platform fallback's native line height.

## Layers and information

Use the shared components below with the existing buttons and controls. [components.css](./components.css) owns the paper edge, tape, clip, marker strokes and interaction states. Change their semantic values in [tokens.css](./tokens.css). Keep page-specific geometry, content and data handling in the feature.

| Need | Shared entry point | Tokens |
| --- | --- | --- |
| Page title, course and actions | [PageHeading](../PageHeading.tsx) uses [FullName](../FullName.tsx) for the course. Use its `PageHeader` wrapper for a custom toolbar such as Today. | `--heading-*`, `--identity-height` |
| Language preference | [LanguageModes](../Language.tsx) shows the same three choices everywhere. Use `compact` in narrow toolbars and keep the existing saved preference. | `--language-*` |
| Dialog or side sheet | Use [StudyDialog](../StudyInputs.tsx) for standard content. For custom layouts mount [PaperLayer](./PaperLayer.tsx) while open, with an accessible name and `onDismiss`. Use `kind="sheet"` for side panels. | `--layer-*`, `--sheet-*` |
| Explicit confirmation | [useConfirmation](./Confirmation.tsx) provides a named action and a focused Cancel button. Use `useConfirmSend` for a study request. | `--layer-confirm-width`, button roles |
| Floating menu or full name | [PaperPopover](./PaperPopover.tsx) with [usePicker](../usePicker.ts) for menus. Use `variant="name"` for a full label. | `--menu-*` |
| Status, number or filter | [Badge](./Information.tsx) with a short text label, `paper-count` for counts and `filter-tag` with `aria-pressed` for toggle filters. | `--badge-*`, `--count-*`, `--tag-*` |
| Local feedback | [Feedback](./Information.tsx) with `loading`, `warning`, `success` or `error`. Errors use an alert, other updates use a status. Keep recovery actions beside the affected content. | `--feedback-*` |
| Empty content | [EmptyState](./Information.tsx) with `page`, `search` or `inline`. Offer the most relevant next step, such as clearing a filter. | `--empty-*` |

Use `FullName compact` in a selected title, file summary or citation. Set `as` to `h2` or `h3` for a heading. Supply the original in `name` and the existing semantic short name in `display` when available. `titleParts` preserves identifying endings in constrained spaces. Keep the full text available through the information button. Avoid mounting a resize observer per list row.

Set `data-initial-focus` on the intended starting control when needed. Allow Escape to dismiss the top layer and retain the trigger for focus restoration. Keep full names accessible by keyboard, pointer and touch. Use `moveMenuFocus` for arrow navigation in custom menus.

Wait for explicit approval before running an action, e.g. `if (!(await ask(question))) return;`. Include the provider, data scope and potential quota use in each send request. Cancel, Escape and leaving the calling view must never authorize it.

## Paper, type and reading controls

[details.css](./details.css) applies shared detail styles. Use the following roles from [tokens.css](./tokens.css).

| Intent | Shared roles and behavior |
| --- | --- |
| Paper and depth | Use `--surface-paper`, `--surface-bound`, `--surface-loose`, `--surface-ruled`, `--surface-note` or `--surface-muted` for a complete background. Match elevation to paper, note, menu, sheet or modal. Use `--surface-divider` and `--surface-dashed` for rules. Map highlights resolve the current theme and lane on each mark. |
| Type and spacing | Use `--type-micro` and `--type-caption` for supporting text, `--type-control` and `--type-body` for everyday copy, `--type-reading` for longer passages. Use `--number-style` for stable counts. Keep to the four-pixel `--space-*` scale, with half steps in dense rows. Feature CSS owns responsive layout and canvas geometry. |
| Icons | Use the Lucide classes `icon-fine`, `icon-inline`, `icon-tool`, `icon-prominent`, `icon-title` and `icon-illustration`. Buttons own their icon size. Keep an accessible label on the control and hide redundant artwork. |
| Progress | [ProgressMeter](./Reading.tsx) takes a real value, total and accessible label. Use `compact` next to a count. Keep the count and meaningful stage text. When totals are unavailable use loading feedback. |
| Priority | [StarRating](./Reading.tsx) shows the existing scale. Recap uses three places. Knowledge uses the evidence level and outlines unverified references. Always provide an accessible explanation or equivalent nearby text. Stars never derive mastery or change the underlying record. |
| Pages and scrolling | [Pager](./Reading.tsx) takes an item offset, a limit and either a total or a batch length with a continuation flag. Only known totals can expose direct page jumps. Keep controls outside keyed content, retain focus and preserve reading position on return. Use `--scroll-*` in bounded panes. |

Use `--leading-display`, `--type-heading-leading`, `--leading-subheading`, `--leading-label`, `--leading-copy` and `--leading` for the type hierarchy. Reading text uses `--type-reading-leading` or `--leading-passage`. Keep `--tracking-*` and `--art-*` in the token sheet. Resolve map strokes, shadows and tool colors at the lane or surface where the palette is known. The map computes the order of the flow, while `--motion-map-step` and `--motion-map-stagger` set its rhythm.

## Scene components

Use [scenes.css](./scenes.css) with the scene roles in [tokens.css](./tokens.css). Put decorative drawings on an empty, aria-hidden `.scene-art` span with a `data-art` value of `campus`, `library`, `book`, `desk` or `clock`. Each drawing has a reserved aspect ratio. The page decides how much space is available. Text, evidence, grades and user controls stay in HTML.

| Scene | Shared roles and behavior |
| --- | --- |
| Today | Use the agenda paper, handwritten date and scene ring. Read the date from the local schedule. Open details on request. |
| Courses | Use the course dot, tab cut and folder face with the same course colors as Today. The active course keeps the check and label. |
| Materials | Use the purpose guide, selected row, ruled material paper and library drawing for a file summary. Keep an explicit open action. |
| Knowledge | Map lanes resolve the wash locally. Notes share tape, paper, pen and shadow. Only the focus anchor gets dark paper. Selection, review depth and connections are separate. Keep full titles available from the reader. |
| Office Hours | Use the desk drawing, composer, draft and answer surfaces. Keep authorization text and evidence controls next to the question. |
| Live Classroom | Use the scene ring for the selected week, class highlights, transcript ruling and tabular clock. Caption changes keep the visible transcript anchored. |
| Practice | Use punched quiz paper. The selected answer uses a filled circle. Grade separately with a check or cross and accessible feedback. Reserve the mark width before answering. |
| Exam Prep | Use the booklet, clock drawing, timer digits, current question, flag and score roles. Keep narrow layouts readable and preserve existing save and recovery behavior. |

## Sliding content

**Every supported way out must slide the content back to its origin.** List the exits before implementing the control. Include the trigger, close icon, Cancel, Back, Escape, outside press, backdrop, selection, citation, history switch, successful save and in-app navigation wherever supported. A fade alone, an arrow rotating over disappearing content or an exit on the close icon alone fails this rule.

### Choose the shared component

| Surface | Implementation and behavior |
| --- | --- |
| Materials → By purpose | [SlideRegion](./SlideRegion.tsx) measures the actual content height. Keep the wrapper and children mounted. Match `aria-expanded` to `open` and `aria-controls` to the region ID. The arrow, lower edge and next group move together. This single navigation level is the only inline branch. Use a bounded list, paging or a separate reader for growing content. |
| Captions and citations | Use `SlideRegion` for a translated line and [SlideSlot](./SlideRegion.tsx) for an optional citation. Pass `null` **inside** the slot to remove it. Keep the transcript anchored and the editor focused. |
| Reader or nested detail | Keep [SlidePane](./SlidePane.tsx) mounted and pass `null` as its child to close. Retain the content and its original edge during exit. Use a side edge on desktop and a vertical offset where the narrow layout calls for it. Back returns one level and restores the selected row and scroll position. |
| Menus and full names | Use [PaperPopover](./PaperPopover.tsx) or `FullName`. Preserve native light dismissal, Escape, arrow navigation where supported and the platform picker fallback. Keep the host mounted through the CSS exit. For floating selection actions use `data-slide-menu` with [useSlideContent](./useSlideContent.ts) as in [Explanation](../../../features/lens/Explanation.tsx). |
| Sheets and dialogs | Use [StudyDialog](../StudyInputs.tsx) with `kind="sheet"` for editing, history or source sheets. Use [PaperLayer](./PaperLayer.tsx) for custom layouts and [useConfirmation](./Confirmation.tsx) for confirmations. Keep the modal focus boundary active until exit completes. |
| Classroom focus and full-width reading | Keep navigation and underlying columns mounted. Move occupied space and visible content together in both directions. Preserve the transcript line, filters, selection, scroll and map camera where applicable. |
| Page changes | [usePageTurn](../usePageTurn.ts) supplies `motion-forward` and `motion-back` for keyed content. Keep navigation and toolbars stable. Finish any open layer's exit before replacing its page. |

### Close once, then replace the content

1. For `StudyDialog`, pass the parent's final cleanup to `onClose`. The dialog handles its close icon, Escape and backdrop internally. For additional actions, create `const layer = useLayerClose(onClose)` and pass `ref={layer.ref}` to the dialog. Wire a footer Cancel button to `layer.close`. Passing `layer.close` as the dialog's own `onClose` would request a second dismissal.
2. For a custom `PaperLayer`, share `layer.ref` and route `onDismiss` and close controls to `layer.close`. Apply the same busy guard to each. A backdrop dismissal requires both press and release outside. Escape acts on the topmost layer. A nested Back action closes only the detail. See [OfficeSheets](../../../features/lens/OfficeSheets.tsx).
3. Use [`layer.finish(action)`](../dismiss.ts) when a choice or successful save would remove or replace the layer. The callback owns the final state change, including closing the parent when needed. Start the authorized save promptly, keep it open while busy and retain input for retry on failure. See [AutoSync](../../../features/settings/AutoSync.tsx). For a same-tab link inside a layer use [LayerLink](./LayerLink.tsx). Preserve modified clicks.
4. Keep outgoing content visible through the actual CSS transition or animation. Prevent repeated activation. Closing local panes and slots become inert. Restore focus to the trigger or the next intended control, such as the question field after citing a passage. Never clear content, flip `hidden`, force `display: none`, change a parent key or navigate early. Never time cleanup with a fixed delay.

Use the transitions in [motion.css](../motion.css) under `prefers-reduced-motion: no-preference`. Both directions use `--motion-disclosure-timing` (currently 280 ms), via `--motion-pane-transition` or `--motion-menu-transition` where appropriate. Centered dialogs move down and fade on exit with `--motion-exit` (currently 150 ms). A reversible control must continue from its present position. Reduced motion completes the same action immediately, including when the preference changes mid-exit.

### Exit and focus checks

- Use `picker.close(action)` for a choice. For native popover navigation call `afterPopoverExit` after hiding the menu. Retain layout, texture and results until the exit finishes. A rapid reopen must cancel stale cleanup. Never bind the outgoing surface's appearance solely to `:popover-open`.
- A centered layer reverses the current opacity and translation with `--motion-dialog-in` and `--motion-dialog-out`. Keep the layer below a sliding detail inert while outgoing content is still present. Test pointer and touch inside the covered area.
- Pass the same saving state to `StudyDialog` and its form. Keep pending inputs read-only, prevent duplicate submission and allow retry on failure. Check visible keyboard focus through clipped toolbars and zoomed canvases in both directions.

## Where to change things

- [notebook.css](./notebook.css) styles the shell, common controls and title marks. [feedback.css](./feedback.css) covers inline loading, empty states, recovery and errors. Preserve semantic roles, accessible names, keyboard focus and retry actions.
- [notepaper.css](../../../features/knowledge/notepaper.css) maps existing study depth to visuals. A lane identifies a theme, a pin and marker identify priority, and an outline identifies selection. Keep the pin outside the title ring. Preserve the original geometry and camera.
- Course folders use the same lane and wash pair as Today. Use `--type-folder-title` for the handwritten title and `--type-section` for Chinese. Reserve `--folder-selected` and `--folder-check` for the current course, with a visible text label.
- Features own layout, breakpoints and interaction. Keep decorative artwork out of hit testing. Keep body text, form controls and Chinese translations legible when handwriting fonts are unavailable.
- Use original SVG drawings in [art](./art). Keep symbols recognizable without color. Never put class content in assets or tokens.

## Review major UI changes

Use `$ui-consistency` for every substantial UI redesign or refactor. This includes a full page, a multi-page flow, or a change to shared controls, typography, theme or motion that affects multiple consumers. A single shared file can qualify. Read the skill's `references/changes.md` and run these commands from the repository root in PowerShell 7.

### Before the first edit

Capture the current working tree, including existing uncommitted changes. Keep the printed review directory outside the repository for this task's snapshot, evidence and reports. Record the revision, scope and any exclusions. Preserve the original snapshot throughout the task.

```powershell
$codexDir = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME ".codex" }
$scanner = Join-Path $codexDir "skills/ui-consistency/scripts/ui_changes.py"
$review = Join-Path ([IO.Path]::GetTempPath()) ("ui-review-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $review | Out-Null
Write-Output $review
python -B $scanner frontend/src --snapshot > "$review/before.json"
if ($LASTEXITCODE -ne 0) { throw "UI baseline blocked" }
```

### After the final edit

Run the actual comparison against that snapshot with the same source root and settings. Reuse `$scanner` and `$review` from above. If the shell changed, restore their paths without taking a new baseline. Inspect `changes.json` and run the [project checks](#verify-changes), including the Token check and browser verification of affected states and [slide exits](#sliding-content).

```powershell
python -B $scanner frontend/src --before "$review/before.json" --json > "$review/changes.json"
if ($LASTEXITCODE -ne 0) { throw "UI scan blocked" }
```

Compare the scanned files with the actual edits. Check CSS, JSX, inline styles, scripts and SVG for local overrides, literal font sizes, weights and line heights (including `font` shorthand), colors, spacing and timing. Trace bypassed shared controls and changed tokens to their consumers, including unchanged files. Separate layout geometry and justified exceptions from confirmed violations.

### Deliver two reports and stop

1. **UI 一致性分析报告** — Record the baseline, commands, coverage counts, gaps and evidence. Separate new, retained and removed findings. Give file locations, affected consumers and the expected shared source. Distinguish static findings from browser results.
2. **修改实施方案** — Use the same issue IDs. Propose optional batches, affected files, dependencies, risks, rollback and acceptance checks. Mark the plan **仅供选择，尚未执行**. If there are no actionable findings, still deliver both reports and state why no changes are proposed.

Mark missing baselines, unrun scans and gaps in required coverage as **BLOCKED**. Report the reason and any partial evidence. A clean scan alone cannot establish a pass. Never reconstruct a missing baseline from the finished work.

The review is read-only. Stop after reporting. Do not automatically apply findings or change tests or baselines to obtain a pass. Only implement the issues or batches the user explicitly authorizes.

## Verify changes

- Run [`node qa/check_design_tokens.cjs`](../../../../../qa/check_design_tokens.cjs) from the repository root. It checks selected CSS declarations. Inspect changed JSX, SVG, style props, script timings and actual component reuse separately. Check affected consumers of any shared change.
- In a browser, test each supported exit on desktop and mobile with motion enabled. Capture intermediate geometry or a recording in both directions. Check a quick reversal, repeated Escape, nested return, save failure and retry, final focus and scroll. Repeat with reduced motion. Static screenshots of endpoints alone cannot establish a smooth exit.
- Run `npm run build` in `frontend` and the relevant synthetic browser checks with Vite on port 5173. Include `qa/check_knowledge_atlas.cjs` and `qa/check_class_schedule.cjs` for the shared system, plus `qa/check_office_hours.cjs` and `qa/check_courses.cjs` for layer exits and focus. Check a bilingual map, long names, empty and failed requests.
