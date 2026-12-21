# SaidTwice design tokens

Use this system for every new screen, component and dialog. Reuse shared controls first. When a visual role is missing, add a semantic variable to [tokens.css](./tokens.css) and document its purpose here. Keep feature styles free of private palettes, font stacks and animation timings. The app bundles Caveat, Patrick Hand and the drawings locally.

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
| Map focus | Only the anchor uses `--map-focus-paper`, `--map-focus-ink` and `--map-focus-ring`. Show priority as a pin and colored lettering on dark paper. Inspecting a neighbor keeps the anchor and camera in place |
| Motion | Use `--motion-*` timing and easing in [motion.css](../motion.css). Animate decorative layers only. Honor reduced motion and the map pause control |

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
| Action within prose | `text-action` | `--button-text-font` |

Use `heading-actions` for a page toolbar. Match size within a group, including links. A button can grow for translated text. Use `--button-group-gap` and wrap groups before labels collide. Keep dialog layouts independent by targeting direct children. Rows, tabs, date cells and concept cards keep their own selection and content layout.

Short labels use Patrick Hand in English and the UI face in Chinese. Keep the lettering, border, radius, paper and shadows in [tokens.css](./tokens.css). Give icon-only controls an accessible name, hide decorative icons, set `aria-pressed` only on toggles and use native `disabled` while unavailable. Keep loading and retry feedback close to the triggering control. Focus and pressed styles preserve geometry. [motion.css](../motion.css) provides transitions and reduced motion.

## Where to change things

- [notebook.css](./notebook.css) styles the shell, common controls, title marks and dialogs. [feedback.css](./feedback.css) covers inline loading, empty states, recovery and errors. Preserve semantic roles, accessible names, keyboard focus and retry actions.
- [notepaper.css](../../../features/knowledge/notepaper.css) maps existing study depth to visuals. A lane identifies a theme, a pin and marker identify priority, and an outline identifies selection. Keep the pin outside the title ring. Preserve the original geometry and camera.
- Course folders use the same lane and wash pair as Today. Use `--type-folder-title` for the handwritten title and `--type-section` for Chinese. Reserve `--folder-selected` and `--folder-check` for the current course, with a visible text label.
- Features own layout, breakpoints and interaction. Keep decorative artwork out of hit testing. Keep body text, form controls and Chinese translations legible when handwriting fonts are unavailable.
- Use original SVG drawings in [art](./art). Keep symbols recognizable without color. Never put class content in assets or tokens.

After editing, run the frontend build and the synthetic browser checks in `qa/check_knowledge_atlas.cjs` and `qa/check_class_schedule.cjs` with Vite on port 5173. Check a bilingual map, long names, empty and failed requests, focus and reduced motion.
