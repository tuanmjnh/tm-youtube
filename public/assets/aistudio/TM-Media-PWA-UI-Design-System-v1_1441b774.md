# TM Media PWA — UI/UX Design System & Responsive Interface Specification

> **Document:** Companion UI/UX specification for `TM-Media-PWA-Architecture-v1.md`  
> **Version:** 1.0  
> **Status:** Implementation-ready design direction  
> **Stack:** Next.js App Router + React + TypeScript + Tailwind CSS + shadcn/ui  
> **Visual direction:** Linear-inspired, Flat Glassmorphism, Bento UI  
> **Theme modes:** Light / Dark / System  
> **Primary target:** Android-first PWA, with fully responsive desktop and tablet layouts

---

## 0. Instructions for the AI coding agent

Read both documents before implementation:

1. `TM-Media-PWA-Architecture-v1.md` — product boundaries, modules, runtime separation, storage, playback, download engine and roadmap.
2. `TM-Media-PWA-UI-Design-System-v1.md` — visual language, design tokens, shared components, navigation, responsive rules, interaction patterns and UI acceptance criteria.

Treat this document as the source of truth for visual consistency and interaction behavior. Treat the architecture document as the source of truth for domain behavior and technical boundaries.

### Non-negotiable implementation requirements

- Use **Next.js App Router, React, TypeScript, Tailwind CSS and shadcn/ui**. Keep strict TypeScript; do not introduce `any` for convenience.
- Use shadcn/ui as composable local components built on accessible primitives. Do not create a second design system beside it.
- Use **Lucide React** for icons. Do not mix icon libraries without a documented reason.
- Build shared components before duplicating page-specific controls.
- Every icon-only interactive control must have an accessible name. On desktop, provide a tooltip where it improves discoverability.
- Every dropdown, modal, slideover/sheet, drawer and popover must have a real trigger, keyboard behavior and correct focus handling.
- On mobile, use touch-friendly controls and mobile-appropriate overlays. Do not simply shrink the desktop layout.
- Provide **Light**, **Dark** and **System** theme options. Persist the selected preference and avoid a theme flash during hydration.
- Use the Flat Glassmorphism treatment selectively. Do not blur every card or put text on low-contrast transparent surfaces.
- Use Bento layouts to establish hierarchy, not to turn every data item into a separate card.
- YouTube stays a separate viewing area using the official player. Never show YouTube items in the Music background player or Downloader actions.
- Do not put player/audio/download runtime logic inside generic UI components. Components receive typed data and callbacks or consume a clearly defined feature store.
- Do not claim a download is running in the background merely because a PWA service worker exists. Reflect the actual job state persisted by the download engine.
- Do not ship placeholder buttons, inert actions, fake progress, or links that lead nowhere.

### Definition of done

A page is not complete until it has: loading, empty, error, success, disabled, and narrow-screen states; keyboard/focus behavior; Light/Dark/System verification; and at least one Playwright responsive test at mobile, tablet and desktop widths.

---

## 1. Product experience and visual principles

### 1.1 Product identity

TM Media is a focused media workspace with three clear destinations:

- **YouTube:** official embedded video viewing and discovery.
- **Music:** an independent audio library and player for permitted sources, user-owned files and podcasts.
- **Downloads:** a task manager for permitted direct media and supported providers.

The interface should feel calm, quick, precise and familiar, similar to a modern productivity product rather than a crowded video downloader site.

### 1.2 Design keywords

- Linear-inspired: restrained color, tight but comfortable spacing, strong typography hierarchy, purposeful dividers and efficient data density.
- Flat Glassmorphism: translucent layers, subtle backdrop blur, thin borders and soft depth used for floating surfaces and selected hero elements.
- Bento UI: a small number of intentional content zones with varied spans and clear hierarchy.
- Native-feeling PWA: persistent mini-player, bottom navigation on mobile, safe-area handling, touch targets and responsive sheets.
- Content-first: artwork, title, creator, duration, progress and status matter more than decorative gradients.

### 1.3 Visual hierarchy

Use this order consistently:

1. Page purpose and primary action.
2. Current media or current task.
3. Main content/list/grid.
4. Secondary actions and metadata.
5. Diagnostics and advanced settings.

Avoid displaying every available setting at once. Put infrequent actions in row action menus, advanced filters in a popover/sheet, and destructive actions behind confirmation.

### 1.4 Flat Glassmorphism rules

Glass is a surface treatment, not the whole design.

Use glass for:

- App header when it floats above scrolling content.
- Desktop mini-player or expanded player control dock.
- Mobile now-playing panel, bottom sheet and command palette backdrop.
- Selected Bento hero panel or image overlay where contrast is verified.
- Popovers, dropdown surfaces and modal backdrops.

Do not use glass for:

- Every content card in a long list.
- Dense tables or download queue rows.
- Body copy, form fields with low-contrast backgrounds, or status labels.
- YouTube Embedded Player container where it could obscure or interfere with player controls.

Recommended glass recipe:

- Background: theme surface color with approximately 76–90% opacity depending on context.
- Border: one-pixel semantic border with low visual emphasis.
- Blur: 12–20px on desktop floating surfaces; 8–14px on mobile; reduce to opaque surface when unsupported or when performance requires it.
- Shadow: broad and low-opacity, never a heavy black drop shadow.
- Text: always use the normal foreground token, not a faded translucent foreground.

Add an opaque fallback for `backdrop-filter` unsupported browsers and reduce blur on lower-powered devices. Do not use background blur as a substitute for contrast.

### 1.5 Bento UI rules

- Use a 12-column mental grid on wide desktop; 8 columns on tablet; 4 columns on phone.
- Use one large primary card/zone per page, followed by no more than 2–4 meaningful supporting zones in the first viewport.
- Keep card content aligned to a shared grid and spacing scale.
- Allow cards to span columns/rows, but do not make their dimensions arbitrary.
- Use consistent border radius, padding and heading placement.
- Do not nest multiple Bento cards inside each other without a clear reason.
- For data-heavy lists, switch to a list/table rather than a wall of cards.

---

## 2. Design system foundations

### 2.1 Theme architecture

Implement three user-selectable modes:

- `light`: always use Light tokens.
- `dark`: always use Dark tokens.
- `system`: follow `prefers-color-scheme` and update when the OS preference changes.

Persist the preference in local storage or the existing preferences database. Use `next-themes` with class-based theme switching, or an equivalent initialization approach that sets the class before the first client paint. Avoid hydration mismatch and theme flash.

Recommended theme contract:

```ts
export type ThemePreference = "light" | "dark" | "system";

export interface AppearancePreferences {
  theme: ThemePreference;
  reducedMotion: "system" | "reduce" | "full";
  compactMode: boolean;
}
```

Use CSS custom properties as the source of truth. Components must not hard-code separate Light and Dark hex values.

### 2.2 Color tokens

Start with neutral surfaces and use one restrained brand accent. The exact brand accent can be tuned later, but status colors must remain semantic.

Required semantic tokens:

| Token | Purpose |
|---|---|
| `background` | Application canvas |
| `foreground` | Main text |
| `card` / `card-foreground` | Standard card surface and content |
| `popover` / `popover-foreground` | Menus, popovers, tooltips and floating content |
| `primary` / `primary-foreground` | Main CTA and selected states |
| `secondary` / `secondary-foreground` | Secondary surface and actions |
| `muted` / `muted-foreground` | Quiet surface and supporting text |
| `accent` / `accent-foreground` | Hover/active highlight |
| `destructive` / `destructive-foreground` | Destructive operations |
| `border` | Default separators and borders |
| `input` | Input border/surface |
| `ring` | Keyboard focus indicator |
| `success` | Completed/available state |
| `warning` | Needs attention/limited state |
| `info` | Informational state |
| `overlay` | Modal and drawer backdrop |
| `glass` | Floating transparent surface |
| `glass-border` | Glass surface outline |

Do not encode status with color alone. Always add text or an icon/label, such as “Completed”, “Paused” or “Needs attention”.

### 2.3 Suggested CSS variable structure

Map the shadcn/ui semantic tokens to CSS variables. The snippet below is a starting point, not a requirement to use these exact values.

```css
:root {
  color-scheme: light;
  --background: 0 0% 98%;
  --foreground: 224 18% 12%;
  --card: 0 0% 100%;
  --card-foreground: 224 18% 12%;
  --popover: 0 0% 100%;
  --popover-foreground: 224 18% 12%;
  --primary: 224 22% 18%;
  --primary-foreground: 0 0% 100%;
  --secondary: 220 14% 94%;
  --secondary-foreground: 224 18% 16%;
  --muted: 220 14% 95%;
  --muted-foreground: 220 8% 43%;
  --accent: 220 16% 92%;
  --accent-foreground: 224 18% 16%;
  --destructive: 0 72% 49%;
  --destructive-foreground: 0 0% 100%;
  --border: 220 12% 88%;
  --input: 220 12% 86%;
  --ring: 221 65% 54%;
  --radius: 0.8rem;
  --glass: 0 0% 100%;
  --glass-border: 220 12% 80%;
}

.dark {
  color-scheme: dark;
  --background: 224 18% 8%;
  --foreground: 220 14% 94%;
  --card: 224 16% 11%;
  --card-foreground: 220 14% 94%;
  --popover: 224 16% 12%;
  --popover-foreground: 220 14% 94%;
  --primary: 220 18% 92%;
  --primary-foreground: 224 18% 10%;
  --secondary: 224 12% 17%;
  --secondary-foreground: 220 14% 92%;
  --muted: 224 12% 15%;
  --muted-foreground: 220 8% 64%;
  --accent: 224 12% 19%;
  --accent-foreground: 220 14% 94%;
  --destructive: 0 62% 42%;
  --destructive-foreground: 0 0% 100%;
  --border: 224 10% 22%;
  --input: 224 10% 24%;
  --ring: 216 85% 68%;
  --glass: 224 16% 12%;
  --glass-border: 220 10% 30%;
}
```

If Tailwind CSS v4 is selected, expose these variables through the project's `@theme` configuration as appropriate. If Tailwind v3 is selected, map the same variables through `tailwind.config`. Do not mix v3 and v4 configuration conventions in one codebase. Check the installed shadcn/ui setup and generated component source before changing its expected token format.

### 2.4 Typography

Recommended stack:

- Primary: `Inter` or a system UI stack.
- Use `next/font` to self-host the chosen font where appropriate.
- Avoid loading several font families/weights.
- Keep body text around 14–16px on desktop and 14–16px on mobile.
- Page title: 24–32px responsive; section heading: 16–20px; card title: 14–16px; metadata: 12–13px.
- Use tabular numerals for duration, progress, file size and timestamps.
- Avoid all-caps labels except tiny, sparse section metadata.

### 2.5 Spacing, sizing and radius

Use a consistent 4px base spacing scale:

- `1`: 4px
- `2`: 8px
- `3`: 12px
- `4`: 16px
- `5`: 20px
- `6`: 24px
- `8`: 32px
- `10`: 40px
- `12`: 48px
- `16`: 64px

Suggested radii:

- Small control: 8px.
- Standard card: 12–16px.
- Large Bento/hero: 18–24px.
- Pill: full radius, used only for tags/chips and compact segmented controls.

Do not apply excessive pill rounding to every button, input and card. Keep the overall feel crisp and Linear-inspired.

### 2.6 Elevation and border strategy

- Default content surfaces: border first; minimal or no shadow.
- Hoverable cards: slight border/accent change, no large movement.
- Menus/popovers/dialogs: surface + shadow + border.
- Glass dock/player: glass surface + fine border + subtle shadow.
- Sticky headers: translucent surface and bottom border.

### 2.7 Motion

- Use short, purposeful transitions: 120–180ms for micro-interactions; 180–240ms for drawers/dialogs.
- Avoid spring/bounce effects on routine application controls.
- Animate opacity and small translate/scale only when it improves spatial understanding.
- Do not animate large background gradients continuously.
- Respect `prefers-reduced-motion` and the user preference. When reduced motion is enabled, remove non-essential movement and smooth scrolling.

---

## 3. Responsive layout system

### 3.1 Breakpoints

Use Tailwind's responsive system consistently. These are the design targets; use the project's actual breakpoint definitions if already established.

| Name | Target range | Layout behavior |
|---|---:|---|
| Mobile compact | below 360px | Single column, compact spacing, labels may wrap |
| Mobile | 360–639px | Bottom navigation, full-width content, bottom drawers |
| Large mobile | 640–767px | Wider cards, optional two-column compact grids |
| Tablet | 768–1023px | Collapsible rail or compact sidebar, 2-column content |
| Desktop | 1024–1439px | Full/collapsible sidebar, top header, main content |
| Wide desktop | 1440px and above | Wider Bento grid, optional right contextual panel |

Avoid device-specific user-agent branching. Use CSS layout/container queries and feature detection.

### 3.2 App shell by viewport

#### Mobile / Android PWA

- Top bar: app mark/title or current page title; search or page-specific action; avatar/settings menu as needed.
- Main content: single column, 16px outer gutter, content max width 100%.
- Bottom navigation: Home, YouTube, Music, Downloads, Library.
- Mini-player: sticky above bottom navigation while an app-owned audio track is playing.
- Full player: full-height mobile sheet/page with artwork, title, transport controls, progress, queue and source details.
- Sheets/drawers: use bottom Drawer for filters, queue, file details and quick settings.
- Use safe-area padding for top/bottom, including `env(safe-area-inset-bottom)`.
- Avoid important controls behind the home-indicator/navigation area.

#### Tablet

- Use a compact collapsible sidebar/rail on landscape widths when there is room.
- In portrait, use mobile navigation patterns or a rail + content only if comfortable.
- Content grid generally 2 columns; list/table can expand to full width.
- Mini-player should be a bottom dock; it should not cover primary content.
- Detail sheets can open from the right in landscape or bottom in portrait.

#### Desktop

- Left sidebar: 224–256px expanded, 64–76px collapsed.
- Top bar: 56–64px high, breadcrumb/page title, global search/command trigger, primary page action and profile/settings.
- Main content: max-width 1440px; center where appropriate; 24–32px outer gutter.
- Optional right detail panel: 280–360px for queue, selected download details or metadata, only where valuable.
- Player dock: full-width or content-aligned bottom dock, above browser viewport edge; avoid obstructing content.
- Use tooltips for collapsed sidebar icon-only navigation.

### 3.3 Navigation behavior

Desktop primary navigation:

- Home
- YouTube
- Music
- Downloads
- Library

Secondary navigation:

- Playlists
- Podcasts
- History
- Storage
- Providers
- Settings

On mobile, keep the five primary destinations in the bottom navigation. Secondary pages open from Library/More/Settings. Do not overcrowd the bottom navigation with every sub-route.

Navigation requirements:

- Clearly show active route and active section.
- Preserve the global audio player when navigating between routes.
- Keep YouTube watch state isolated in the YouTube route; do not transform it into an audio queue item.
- Avoid resetting a form, filter or current list selection when opening and closing a detail sheet.
- Use Next.js layouts to preserve long-lived shell state; use client providers only where browser interaction is required.

### 3.4 Safe-area and viewport behavior

Use dynamic viewport units such as `100dvh` with a sensible fallback, not only `100vh`, for full-screen player and drawer layouts. Add safe-area insets to mobile top/bottom docks. Test Chrome's standalone PWA display mode and normal browser tab mode separately.

Example:

```css
.app-viewport {
  min-height: 100vh;
  min-height: 100dvh;
}

.mobile-dock {
  padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
}
```

Do not assume PWA standalone mode has identical browser chrome or viewport sizing across Android manufacturers.

---

## 4. Shared component architecture

### 4.1 Component layering

Organize components into four layers:

1. **Design primitives:** buttons, inputs, badges, separators, skeletons, typography helpers.
2. **Shared composed UI:** icon buttons, action menus, dialogs, sheets, responsive containers, media artwork, empty states.
3. **Feature components:** music track row, YouTube video card, download queue item, playlist card, player controls.
4. **Page composition:** Home, YouTube, Music, Downloads, Library, Settings.

Feature components may compose design primitives but must not reimplement modal, tooltip, menu, theme or button semantics.

### 4.2 Suggested folder structure

```text
src/
  app/
    (app)/
      layout.tsx
      page.tsx
      youtube/
      music/
      downloads/
      library/
      settings/
    (public)/
    api/
    globals.css
    layout.tsx
  components/
    ui/                       # shadcn-generated primitives
    app-shell/
      app-shell.tsx
      desktop-sidebar.tsx
      mobile-bottom-nav.tsx
      tablet-navigation.tsx
      app-header.tsx
      page-container.tsx
      page-heading.tsx
    shared/
      icon-button.tsx
      tooltip-provider.tsx
      action-menu.tsx
      responsive-dialog.tsx
      responsive-sheet.tsx
      confirm-action-dialog.tsx
      empty-state.tsx
      error-state.tsx
      loading-skeleton.tsx
      status-badge.tsx
      section-header.tsx
      bento-grid.tsx
      glass-panel.tsx
      search-input.tsx
      filter-bar.tsx
      sort-menu.tsx
      artwork.tsx
      duration-label.tsx
      media-source-badge.tsx
      storage-meter.tsx
    media/
      global-audio-player.tsx
      mini-player.tsx
      full-player.tsx
      playback-progress.tsx
      queue-panel.tsx
      volume-control.tsx
    features/
      youtube/
      music/
      downloads/
      library/
    providers/
      theme-provider.tsx
      query-provider.tsx
      app-state-provider.tsx
  hooks/
    use-breakpoint.ts
    use-media-query.ts
    use-mounted.ts
    use-reduced-motion.ts
    use-online-status.ts
  lib/
    cn.ts
    formatters/
    accessibility/
    design-tokens.ts
  stores/
    ui-store.ts
    player-store.ts
    download-ui-store.ts
  styles/
    themes.css
```

Do not force this exact folder tree if the architecture document has already established a better domain structure. Keep one canonical location for each shared component.

### 4.3 Shared component API guidelines

- Prefer composition and slots over giant components with dozens of booleans.
- Use typed variants for size, tone, density and appearance.
- Use `className` only as an escape hatch; prefer explicit props for supported visual variants.
- Avoid generic `onAction(action: string)` when a discriminated union or typed callback is practical.
- Avoid creating wrappers that only rename a shadcn component without adding consistent behavior.
- A wrapper is justified when it adds repeated application behavior: tooltip, icon sizing, analytics-free callbacks, mobile adaptation, safe focus, standard title/description or standard status semantics.
- Keep `components/ui` close to generated shadcn source; place application-level abstractions in `components/shared`.

---

## 5. Shared interaction components

### 5.1 Buttons

Use the shadcn `Button` primitive and a small application variant set:

- `default`: primary action.
- `secondary`: alternate action.
- `outline`: neutral border action.
- `ghost`: low-emphasis action, including toolbar actions.
- `destructive`: delete/remove/irreversible action.
- `link`: inline navigation only.

Sizes:

- `xs`: dense desktop table/toolbar only; never use for primary mobile controls.
- `sm`: compact metadata actions.
- `default`: normal button.
- `lg`: prominent page CTA.
- `icon`: square icon-only control.

Rules:

- One visually dominant primary CTA per page region.
- Avoid two adjacent filled primary buttons unless one is a clear confirmation flow.
- Loading state includes spinner, disables repeated submission and preserves label width.
- Destructive action should not be represented by a red icon alone with no accessible name.
- Mobile touch target should be at least 44×44 CSS px for important controls, even if the visible icon is smaller.

### 5.2 Icon + tooltip pattern

Create a shared `IconButton` abstraction rather than hand-writing icon-only buttons throughout the app.

Expected behavior:

- Requires `aria-label` or `aria-labelledby`.
- Accepts a Lucide icon component, size, variant, disabled and tooltip text.
- Tooltip opens on pointer hover/focus on desktop and does not block click.
- On touch devices, the control must remain self-explanatory through accessible labels and surrounding context; do not rely on hover tooltips.
- Tooltips must not contain essential information unavailable elsewhere.
- Do not add tooltip to every text button; use it primarily for icon-only actions.
- Respect reduced motion and tooltip delay.

Illustrative API:

```tsx
<IconButton
  icon={MoreHorizontal}
  label="More actions"
  tooltip="More actions"
  variant="ghost"
  size="icon"
  onClick={openActions}
/>
```

Use `TooltipProvider` once near the app shell; do not create a separate provider for every row.

### 5.3 Dropdown actions

Use `DropdownMenu` for compact action sets attached to a button or row.

Common use cases:

- Three-dot item actions.
- Download item actions: pause, resume, retry, cancel, remove from list, show details.
- Track actions: add to queue, add to playlist, show source, remove from library.
- Playlist actions: rename, reorder, export, delete.
- User/theme menu.

Rules:

- Group related actions with separators and labels.
- Use a consistent action order: primary contextual action, organization actions, details, destructive actions at the bottom.
- Use `DropdownMenuCheckboxItem`/`RadioGroup` for toggles where appropriate; show checked state.
- Disabled actions must explain why when the reason is not obvious.
- Destructive actions must be clearly styled and may open an `AlertDialog` for irreversible deletion.
- Do not put a full settings form inside a dropdown; use a popover or sheet.
- Menus must be keyboard-operable and close after action unless the action requires continued interaction.

### 5.4 Modal / Dialog

Use `Dialog` for a focused task that needs a decision or a small amount of input.

Good use cases:

- Rename playlist.
- Confirm deleting a playlist or local record.
- Add a URL when the workflow needs more than one field.
- Edit metadata.
- Confirm clearing local history.

Avoid using a modal for:

- Long settings pages.
- Download details with many fields.
- Browsing a large playlist.
- Main audio player.

Dialog requirements:

- Every dialog must have a visible or screen-reader-only title and a description when useful.
- Initial focus goes to the first meaningful control or safe heading.
- Escape closes unless the current operation is destructive/in-progress and needs an explicit confirmation policy.
- On close, return focus to the trigger.
- Do not allow a dialog to disappear while an upload/export is still being confirmed without an appropriate warning.
- Use `AlertDialog` for destructive confirmation rather than a generic Dialog with ambiguous buttons.

### 5.5 Slideover / Sheet / Drawer

The app should support side panels on desktop and bottom drawers on mobile.

Use cases:

- Download details and logs.
- Queue and “Up next”.
- Filters and sorting.
- Media metadata.
- Provider capabilities and troubleshooting.
- Storage usage and file details.

Behavior:

- Desktop: `Sheet` from right; width around 360–480px, up to 560px for advanced details.
- Tablet: side sheet in landscape, bottom drawer in portrait when space is constrained.
- Mobile: `Drawer` from bottom; height based on content, maximum around 90dvh; long content scrolls inside the drawer.
- Include a title, concise description, close control and predictable focus management.
- Keep the background context visible where useful; use a backdrop strong enough to separate focus.
- Avoid nested modal layers. A sheet should not casually open another sheet.
- For mobile drawers with actions, keep the primary footer action sticky above the safe area.

### 5.6 Popover

Use `Popover` for short contextual controls that do not need a full page or sheet:

- Date/time not required; use format/quality selector.
- Filter chips and quick filter values.
- Sort order.
- Compact playback speed menu.
- Color or view preferences if the option count is small.

Rules:

- Open on click/tap, not hover-only.
- Must close on outside click and Escape.
- Position must handle viewport collision; test near screen edges.
- On mobile, if content is too large for a comfortable popover, use Drawer instead.
- Do not put huge lists or complex forms inside a tiny floating popover.

### 5.7 Tooltip vs Hover Card vs Popover

| User need | Component |
|---|---|
| Short label for an icon | Tooltip |
| Rich preview on hover/focus, desktop only | HoverCard |
| Click/tap to reveal a few controls | Popover |
| A list of actions | DropdownMenu |
| Focused form/decision | Dialog |
| Long contextual details | Sheet / Drawer |

Never make an essential action available only through hover.

### 5.8 Command palette

Use `Command` inside a `Dialog` for global quick navigation and actions.

Suggested shortcuts:

- `Ctrl/Cmd + K`: open command palette.
- Navigate to Home, YouTube, Music, Downloads, Library or Settings.
- Search local library items.
- Start a new permitted download by URL.
- Open current queue or current playback queue.

On Android, expose the same function from the search/command icon. Do not rely on hardware keyboard shortcuts.

### 5.9 Toast and notifications

Use Sonner or the notification component generated for the selected shadcn base. Do not combine multiple toast systems.

Use transient toast for:

- “Added to queue”.
- “Playlist renamed”.
- “Copied link”.
- “Saved to library”.

Use persistent inline status for:

- Download active/paused/failed.
- Storage almost full.
- Offline/no network.
- Unsupported source.
- Permission denied.

A toast must not be the only place where a permanent error or download failure is recorded.

### 5.10 Tooltip, menu and overlay layering

Set a documented z-index scale, for example:

| Layer | Z-index intent |
|---|---:|
| Page content | 0 |
| Sticky header | 20 |
| Player dock / bottom navigation | 30 |
| Popover / dropdown | 40 |
| Tooltip / hover card | 50 |
| Sheet / drawer | 60 |
| Dialog / alert dialog | 70 |
| Toast | 80 |

Use portals from the selected primitive library. Do not fix overlay bugs by setting arbitrary z-index values on individual screens.

---

## 6. Shared media UI components

### 6.1 Artwork component

Create one `Artwork` component for cover art, thumbnails and placeholders.

Props should cover:

- `src`, `alt`, `fallback`, `aspectRatio`, `size`, `rounded`, `priority`, `kind` (`audio`, `video`, `podcast`, `playlist`).
- A consistent placeholder for missing artwork.
- Lazy loading for offscreen items.
- A stable aspect ratio to prevent layout shift.
- An optional overlay slot for duration or play affordance.

Do not add a play overlay to every artwork by default. It should be shown only for playable media cards and be keyboard accessible.

### 6.2 Media metadata

Shared primitives:

- `MediaTitle`: truncates safely and provides full name to assistive technology; optionally a title attribute for desktop.
- `MediaSubtitle`: creator, source, album or channel.
- `DurationLabel`: tabular numerals.
- `MediaSourceBadge`: displays source/provider type, not an inferred rights claim.
- `MediaStatusBadge`: playing, queued, downloaded, failed, unavailable.

Use line clamping sparingly. On mobile, preserve enough title text to identify the item.

### 6.3 Media cards

Common `MediaCard` should support a few explicit display modes:

- `grid`: artwork above title; for browsing.
- `horizontal`: artwork left, metadata/actions right; for search results and small screens.
- `compact`: dense list/queue preview.

Do not create a super-generic card with many interdependent booleans. Use composition or dedicated wrappers: `TrackCard`, `VideoCard`, `PlaylistCard`, `PodcastCard`.

### 6.4 Media row / list item

Standard row anatomy:

1. Optional drag handle or selection checkbox.
2. Artwork or file-type icon.
3. Title and secondary metadata.
4. Duration/size/status.
5. One context-specific quick action.
6. More-actions menu.

On small screens, hide non-essential metadata and keep the title/primary action. Do not horizontally overflow the viewport.

### 6.5 Skeleton and empty states

Skeleton dimensions must match the final component to reduce layout shifts. Do not animate skeletons indefinitely for very slow network; consider static skeleton or a clear timeout message.

Each empty state should answer:

- What is empty?
- Why might it be empty?
- What can the user do next?

Example: empty downloads → “No downloads yet” + “Paste a media URL to check supported options”. Do not suggest downloading unsupported or restricted content.

---

## 7. App shell and page design

### 7.1 Global shell

Desktop shell:

```text
┌─────────────────────────────────────────────────────────────────┐
│ Sidebar      │ Header / Search / User / Primary action           │
│              ├───────────────────────────────────────────────────┤
│ Home         │                                                   │
│ YouTube      │ Page content (Bento / list / player)              │
│ Music        │                                                   │
│ Downloads    │                                                   │
│ Library      │                                                   │
│              │                                                   │
├──────────────┴───────────────────────────────────────────────────┤
│ Optional persistent player dock                                  │
└─────────────────────────────────────────────────────────────────┘
```

Mobile shell:

```text
┌──────────────────────────────┐
│ Page header / search/action  │
├──────────────────────────────┤
│                              │
│ Page content                 │
│                              │
│                              │
├──────────────────────────────┤
│ Mini-player (when active)    │
├──────────────────────────────┤
│ Home YouTube Music DL Library│
└──────────────────────────────┘
```

Header should not grow into a second navigation menu. Put secondary functions in the page action menu or settings.

### 7.2 Home page

Purpose: provide useful entry points and current activity, not become an analytics dashboard.

Recommended zones:

- Welcome/page title and one primary input/action: paste a permitted media URL or search within the active area.
- Continue listening: compact horizontal track card / player card.
- Recently played: small track list.
- Recent downloads: 2–4 recent job rows with status.
- YouTube shortcuts: recent watch links, not a duplicate video extraction surface.
- Storage summary: used/available estimate and a shortcut to storage management.

Responsive layout:

- Desktop: 12-column Bento grid with one wide primary zone and 2–3 supporting cards.
- Tablet: 2 columns.
- Mobile: vertical cards; avoid a miniature multi-column dashboard.

Do not render empty Bento zones when the user has not used a feature. Replace with a useful onboarding state or hide the section.

### 7.3 YouTube page and watch page

YouTube page:

- Search input with clear loading and empty states.
- Video cards with thumbnail, title, channel, duration and permitted metadata.
- Search results use a dense list on mobile and grid/list choice on larger screens.
- Filter controls use popover or mobile drawer.

Watch page:

- Official YouTube embedded player in its own responsive aspect-ratio container.
- Title, channel and permitted metadata.
- App-local “Save to watch later”/collection action only where policy permits.
- Related videos remain YouTube links/cards.
- Do not show music-only playback controls, audio-only toggle, downloader button, or background playback UI on this page.
- Do not use a floating glass layer over the official player controls.

### 7.4 Music home

Purpose: make listening fast and keep playback persistent.

Recommended zones:

- “Continue listening” hero with current track/episode.
- Recently played list.
- Your playlists.
- Podcasts/feeds if enabled.
- Local audio/import entry point.
- Queue shortcut.

Main action: play/resume or open the current queue. Do not make “download” the dominant action in the Music home.

### 7.5 Full-screen Now Playing

Mobile design:

- Artwork occupies about 34–45% of available height depending on orientation.
- Title and creator are prominent and readable.
- Progress slider has a large touchable track and explicit elapsed/remaining time.
- Controls: previous, play/pause, next; shuffle/repeat in secondary row.
- Queue button opens a bottom drawer.
- More menu contains source info, add to playlist, sleep timer if implemented, and permitted file/library actions.
- Background may use a blurred artwork tint, but maintain foreground contrast and reduce GPU-heavy effects.
- Include audio route/device state only when reliable and supported; never render fake Bluetooth status.

Desktop player dock:

- Left: artwork + track/source.
- Center: transport controls + progress.
- Right: queue, output/volume, more actions.
- Ensure compact mode fits common laptop widths without clipping.

Do not show Now Playing for YouTube Embedded Player content.

### 7.6 Downloads page

Purpose: task management and file lifecycle.

Top section:

- Page title.
- Add URL primary action.
- Optional global search/filter.
- Storage summary.

Summary strip:

- Active.
- Queued.
- Completed.
- Failed/needs attention.

Main view:

- List/table on desktop.
- Compact task rows on mobile.
- Each task shows title/source, format/quality, progress, downloaded/total bytes if known, speed/ETA if reliable, state and actions.
- Progress indicator must use actual transfer data; indeterminate progress if total size is unknown.
- Paused, waiting, extracting, downloading, merging, completed, failed, cancelled and interrupted are distinct states.
- Job detail opens in a desktop Sheet or mobile Drawer.
- Logs/technical details are secondary and can be collapsed.

Actions:

- Pause/resume only where engine supports it.
- Cancel.
- Retry.
- Export/save file.
- Remove record (does not necessarily delete file unless the confirmation explicitly says so).
- Delete local file (separate destructive action with clear file impact).

Avoid misleading actions: OPFS-stored media is private to the app origin; provide an explicit Export/Save to device action.

### 7.7 Library page

Tabs or sub-navigation:

- Audio.
- Video/files.
- Playlists.
- History.
- Podcasts/feeds (if enabled).

Responsive display:

- Desktop: table/list with sort, filter, multi-select and contextual panel.
- Tablet: 2-column media cards or compact rows.
- Mobile: horizontal artwork rows and bottom-sheet bulk actions.

Do not overload the Library with remote YouTube metadata that is not actually stored as a downloadable local media file. Clearly distinguish “saved link” from “local file”.

### 7.8 Settings page

Use a left settings navigation on desktop and grouped sections on mobile.

Sections:

- Appearance: Light / Dark / System, density, reduce motion.
- Playback: autoplay behavior for permitted sources, audio quality preferences, resume behavior, sleep timer if implemented.
- Downloads: default destination, concurrency, storage threshold, resume behavior, provider toggles.
- Storage: IndexedDB/OPFS usage estimate, export, cleanup, permissions.
- Providers: enabled/disabled, supported capabilities, policy note, diagnostics.
- PWA: install instructions, standalone status, update status, notification permission where applicable.
- Privacy and about.

Do not put cookie export, secret keys or authentication data in visible local logs. Treat credentials as sensitive and avoid persisting them unless there is a clear supported purpose and secure storage model.

---

## 8. Component inventory and shadcn/ui mapping

Choose one shadcn/ui base (Radix or Base UI) and keep the project consistent. This specification assumes the familiar Radix-based component API. If the current shadcn installer selects Base UI, adapt APIs while preserving the interaction and accessibility contract; do not mix both implementations casually.

| App need | shadcn/ui primitive / component | Application-level component |
|---|---|---|
| Primary/secondary action | Button | `AppButton` only if app-specific behavior is needed |
| Icon-only action | Button + Tooltip | `IconButton` |
| Page navigation | Sidebar, Tabs, Breadcrumb | `AppSidebar`, `MobileBottomNav` |
| Item actions | DropdownMenu | `ActionMenu` |
| Context actions | ContextMenu | `MediaContextMenu` |
| Focused form | Dialog | `ResponsiveDialog` if mobile behavior differs |
| Destructive confirmation | AlertDialog | `ConfirmActionDialog` |
| Desktop slideover | Sheet | `DetailSheet` |
| Mobile bottom panel | Drawer | `ResponsiveDrawer` |
| Small quick controls | Popover | `FilterPopover`, `SortPopover` |
| Rich hover preview | HoverCard | `MediaPreviewCard` (optional) |
| Global command | Command + Dialog | `CommandPalette` |
| Form validation | Field, Label, Input, Select, Switch | `FormField` patterns |
| Feedback | Sonner | `AppToaster` |
| Progress | Progress, Slider | `DownloadProgress`, `PlaybackProgress` |
| Loading | Skeleton, Spinner | `MediaCardSkeleton`, `QueueSkeleton` |
| Empty state | Empty | `EmptyState` |
| Grouping | Card, Separator | `BentoPanel`, `SectionCard` |
| Long list | ScrollArea only when needed | Virtualized list when performance requires |
| Selection | Checkbox, ToggleGroup | `BulkSelectionToolbar` |
| Search | Input, Command, Combobox | `GlobalSearch`, `ProviderSearch` |
| Theme | DropdownMenu, RadioGroup | `ThemeSwitcher` |

Use shadcn documentation and generated source as the implementation reference. Required accessibility details include titles for Dialog/Sheet/Drawer, managed focus, keyboard navigation and appropriate labels.

### 8.1 Shared components that should exist once

Minimum reusable inventory:

- `AppShell`
- `AppHeader`
- `DesktopSidebar`
- `MobileBottomNav`
- `PageContainer`
- `PageHeading`
- `SectionHeading`
- `BentoGrid` / `BentoPanel`
- `GlassPanel`
- `IconButton`
- `ActionMenu`
- `ResponsiveDialog`
- `DetailSheet`
- `ResponsiveDrawer`
- `ConfirmActionDialog`
- `ThemeSwitcher`
- `GlobalSearch` / `CommandPalette`
- `Artwork`
- `MediaTitle` / `MediaSubtitle`
- `MediaSourceBadge`
- `StatusBadge`
- `ProgressWithLabel`
- `EmptyState`
- `ErrorState`
- `LoadingSkeleton`
- `StorageMeter`
- `OfflineIndicator`
- `InstallPwaPrompt`

Create a component gallery or `/dev/ui` route during development to preview variants, states, Light/Dark modes and responsive behavior.

---

## 9. State and interaction contracts

### 9.1 UI state vs domain state

Keep transient UI state separate from durable domain state.

UI state examples:

- Sidebar collapsed/expanded.
- Active dialog/sheet.
- Popover open state.
- Selected table rows.
- Temporary filters and sort menu state.
- Current layout mode.

Domain state examples:

- Current audio track and playback queue.
- Download job status and progress.
- Local file records.
- Playlists and history.
- User appearance preferences.

Persist domain state in the architecture's IndexedDB/Dexie model where appropriate. Persist small preferences as agreed; do not persist every popover state.

### 9.2 Global player contract

The global Music player state should be available across routes and must not be destroyed by route navigation.

UI components should consume a typed view model such as:

```ts
export interface PlayerViewState {
  currentItem: {
    id: string;
    title: string;
    creator?: string;
    artworkUrl?: string;
    duration?: number;
    sourceLabel: string;
  } | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number | null;
  canPrevious: boolean;
  canNext: boolean;
  repeatMode: "off" | "one" | "all";
  shuffle: boolean;
}
```

The playback engine owns actual media element state. The player store is a normalized UI/domain projection, not a replacement for the media element.

### 9.3 Download row contract

A download row should render from a typed job status and capabilities. Do not infer which actions are possible from a string label.

```ts
export type DownloadJobStatus =
  | "queued"
  | "resolving"
  | "downloading"
  | "paused"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled"
  | "interrupted";

export interface DownloadJobCapabilities {
  canPause: boolean;
  canResume: boolean;
  canCancel: boolean;
  canRetry: boolean;
  canExport: boolean;
  canDeleteFile: boolean;
}
```

Only show enabled actions that the active provider/transfer engine actually supports.

### 9.4 Overlay state management

- Let shadcn primitives own focus trap, portal and escape handling.
- Use controlled state only when the parent needs to open/close or coordinate the overlay.
- Avoid a global “all overlays” store unless there is a real coordination need.
- Prevent accidental overlay stacking (e.g. open modal -> open modal -> open drawer).
- Keep one primary modal layer at a time, except for the standard alert-confirmation-on-dialog pattern where the primitive can handle it safely.

---

## 10. Responsive behavior details

### 10.1 Grid and list adaptation

| Component | Mobile | Tablet | Desktop |
|---|---|---|---|
| Media grid | 2 columns when cards are compact; otherwise 1 | 2–3 columns | 3–5 columns based on width |
| Media list | Horizontal rows | Rows or 2-column cards | Table/list with metadata columns |
| Download queue | Stacked row with progress | Dense row | Table with columns and side details |
| Sidebar | Bottom navigation | Compact rail or bottom navigation | Collapsible sidebar |
| Filters | Drawer | Popover or side sheet | Popover/toolbar |
| Details | Bottom Drawer | Responsive Sheet | Right Sheet |
| Player | Mini-player + full player route/sheet | Dock + expandable panel | Persistent dock + queue panel |
| Settings | Grouped cards | Two columns | Settings nav + content |

### 10.2 Touch and pointer behavior

- Primary touch target: at least 44×44 CSS px; use larger targets for main playback actions.
- Add spacing between destructive actions and common actions.
- Do not rely on drag-and-drop as the only way to reorder tracks; provide Move up/down or accessible reorder controls.
- On touch screens, use click/tap to open menus and popovers. Do not implement hover-only affordances.
- Support long-press/context menu only as an enhancement, never as the only way to access actions.
- Avoid horizontal hover animation or card lift on touch.

### 10.3 Keyboard and accessibility

- All actions work with keyboard.
- Visible focus indicator uses `ring` token and is not removed.
- Tooltips do not replace accessible names.
- Menus use arrow-key navigation and Escape behavior from the primitive.
- Sliders support keyboard adjustments and have labels/values announced accessibly.
- Status updates (download completed/failed, track changed) are announced through appropriate live regions without announcing every progress tick.
- Use semantic headings in order; do not use a styled generic `div` in place of headings.
- Maintain at least WCAG AA contrast for normal text; verify translucent glass against actual backgrounds.
- Provide text alternatives for meaningful artwork; decorative artwork may use empty alt text.
- Ensure dialogs have accessible titles and descriptions; focus returns to the trigger.

### 10.4 Reduced motion and performance

- Honor `prefers-reduced-motion`.
- Do not animate large artwork blur continuously while music plays.
- Keep sticky player/header layers low in count to avoid GPU compositing overload.
- Use `content-visibility` or list virtualization only when measured to be useful.
- Lazy-load artwork and heavy feature modules.
- Do not load FFmpeg/Pyodide in the global app shell or every route.
- Keep mobile first content interactive before non-critical artwork has all loaded.

---

## 11. Loading, errors, empty and offline states

### 11.1 Global network state

Show a discreet offline/online indicator. Do not show a full-page error merely because the network is temporarily unavailable when local Library and player controls can still work.

### 11.2 Feature-specific states

YouTube:

- API key not configured.
- Quota/authorization error.
- Search loading/empty.
- Player blocked or unavailable.
- Network offline.

Music:

- No tracks in library.
- Source unavailable/expired.
- Unsupported audio format.
- Playback interrupted.
- Browser denied autoplay until user gesture.

Downloads:

- Extracting metadata.
- Source unsupported.
- CORS blocked.
- Provider policy/capability restriction.
- Unknown total size.
- Insufficient storage.
- Interrupted by browser/OS.
- Resume not supported.
- Export permission denied.

All states must use plain language and offer a safe next step. Avoid exposing raw stack traces by default. Technical diagnostics can be expanded in a detail panel.

### 11.3 PWA install/update states

- Provide an install prompt only when the browser reports that installation is available.
- Otherwise provide platform-appropriate instructions rather than a fake Install button.
- Detect standalone display mode and show the correct app state.
- For available updates, show a non-disruptive update notice. Do not reload the app in the middle of playback or an active transfer without preserving state and warning the user.

---

## 12. Theme switching and persistence implementation

### 12.1 ThemeSwitcher UI

Provide one consistent control, ideally in the user/settings menu and on Settings → Appearance:

- Light
- Dark
- System

Use icons such as Sun, Moon and Monitor from Lucide. Show the selected state with a checkmark/radio indicator. Do not create three large theme cards in the global header.

### 12.2 Theme behavior

- Default preference: `system`.
- Persist explicit user choice.
- If `system`, reflect current OS preference immediately.
- Prevent a visible flash from the wrong theme.
- Use `color-scheme` so native form controls and scrollbars follow the theme where appropriate.
- Ensure artwork and embedded YouTube player remain visually correct in both themes.

### 12.3 Theme QA matrix

Every route must be checked in:

- Light.
- Dark.
- System resolving to Light.
- System resolving to Dark.

Also test changing System preference while the app is open.

---

## 13. Suggested implementation sequence

### UI Phase A — Design system bootstrap

1. Confirm Tailwind version and shadcn/ui base (Radix or Base UI) before installing components.
2. Configure CSS variables and Light/Dark/System theme behavior.
3. Add typography, spacing, radii, motion and z-index tokens.
4. Install/generate the required shadcn primitives.
5. Add Lucide React and Sonner (or the selected shadcn-compatible toast primitive).
6. Create `/dev/ui` gallery with primitive variants and responsive states.

**Acceptance criteria:** theme switching is stable; no hydration flash; buttons, inputs, cards, menus, dialog, drawer, sheet, popover, tooltip and toast work using keyboard and touch.

### UI Phase B — Responsive app shell

1. Build desktop sidebar, header and content layout.
2. Build tablet compact navigation behavior.
3. Build Android bottom navigation and safe-area handling.
4. Add persistent Music mini-player slot.
5. Create responsive page container and Bento grid primitives.

**Acceptance criteria:** navigation remains stable at 320px, 360px, 390px, 768px, 1024px, 1280px and 1440px; no horizontal page overflow; player dock does not cover page actions.

### UI Phase C — Shared media component set

1. Artwork and media metadata.
2. Media cards and rows.
3. IconButton, ActionMenu, status badges and progress.
4. Empty/error/loading states.
5. ResponsiveDialog, DetailSheet and ResponsiveDrawer.

**Acceptance criteria:** Music, YouTube and Downloads reuse the same primitives without losing feature-specific semantics.

### UI Phase D — Build pages in product order

1. Home.
2. Music and full player.
3. Downloads and job details.
4. Library.
5. YouTube search and watch page.
6. Settings and PWA screens.

This order prioritizes testing the app's independent audio and download user experience while keeping YouTube as a separate module.

### UI Phase E — Polish and verification

1. Test mobile portrait/landscape and tablet orientation.
2. Test Light/Dark/System.
3. Test touch hit areas and keyboard access.
4. Test screen reader labels for icon-only controls and overlays.
5. Test slow network, offline shell, empty and failed states.
6. Audit bundle size and lazy loading of Pyodide/FFmpeg.
7. Review actual Android installation and standalone-mode layout.

---

## 14. Testing checklist and acceptance matrix

### 14.1 Viewport matrix

Automate screenshot and interaction checks at minimum:

| Profile | Viewport |
|---|---:|
| Small Android | 320×640 |
| Common Android | 360×800 |
| Large Android | 412×915 |
| Tablet portrait | 768×1024 |
| Tablet landscape | 1024×768 |
| Laptop | 1366×768 |
| Desktop | 1440×900 |
| Wide desktop | 1920×1080 |

The exact viewport does not represent every physical device. Also test on a real Android device in installed PWA mode.

### 14.2 Interaction matrix

- IconButton has label and tooltip on desktop.
- IconButton works without tooltip on touch.
- Dropdown actions are keyboard and touch operable.
- Dialog opens, validates, submits, closes and restores focus.
- AlertDialog clearly identifies destructive consequences.
- Desktop Sheet and mobile Drawer show equivalent details/actions.
- Popover flips or repositions near viewport edges.
- Escape/outside click behavior is consistent.
- Multiple overlays do not produce broken focus or scroll locking.
- Toasts do not cover primary mobile player controls.

### 14.3 Theme matrix

- Light/Dark/System on every route.
- Menus, popovers, sheets, dialogs, tooltip and toasts use the correct tokens.
- Glass surfaces maintain text contrast against every content background.
- Player artwork overlays and progress slider remain visible.

### 14.4 Functional UI matrix

- Player mini-state remains after route navigation.
- YouTube page never shows the Music player for YouTube media.
- Download progress reflects actual engine events, not timers.
- Paused/failed/interrupted jobs have appropriate action capabilities.
- Export distinguishes OPFS file from device Downloads.
- Empty Library and empty Downloads have useful CTAs.
- Offline mode does not hide locally available content.
- Install/update prompt is shown only when supported by browser state.

### 14.5 Accessibility checklist

- [ ] Logical heading hierarchy.
- [ ] All icon-only buttons have accessible names.
- [ ] Buttons and form fields have visible focus.
- [ ] Contrast meets WCAG AA for text and controls.
- [ ] Dialog/Sheet/Drawer have accessible titles.
- [ ] Focus is trapped when appropriate and restored on close.
- [ ] All menus and popovers can be opened and operated without a mouse.
- [ ] Progress and status announcements are not overly chatty.
- [ ] Reduced motion is respected.
- [ ] Touch targets are large enough and actions are not hover-only.

---

## 15. Engineering guardrails

1. **No global client bundle bloat:** Pyodide, yt-dlp-wasm, FFmpeg.wasm and HLS/DASH tooling must be lazy-loaded by the relevant feature.
2. **No duplicated design primitives:** use the shared component layer for menus, dialogs, icon buttons, empty states, badges and media artwork.
3. **No hard-coded colors in feature components:** use semantic CSS variables/Tailwind tokens.
4. **No uncontrolled modal sprawl:** use a consistent overlay system and correct primitive for the task.
5. **No tooltip-dependent mobile UX:** labels and context must be sufficient without hover.
6. **No fake visual status:** the UI must display states supplied by the playback/transfer domain services.
7. **No hidden horizontal overflow:** test narrow screens and long titles/provider names.
8. **No desktop-only interactions:** drag/drop and hover are enhancements, never the only path.
9. **No player coupling to route lifetime:** Music player belongs in persistent app shell state; YouTube player remains in its own viewing route/module.
10. **No unsafe media actions:** only expose actions permitted by the source/provider capability and policy decision.
11. **No storing large downloads in localStorage or React state:** use OPFS/streaming and keep only metadata in IndexedDB.
12. **No unnecessary glass effects:** prefer flat bordered surfaces for long lists and settings.

---

## 16. Reference documentation

Use current official documentation during implementation because package APIs and shadcn installation options can change.

- Next.js App Router: <https://nextjs.org/docs/app>
- Next.js Server and Client Components: <https://nextjs.org/docs/app/getting-started/server-and-client-components>
- Next.js layouts and pages: <https://nextjs.org/docs/app/getting-started/layouts-and-pages>
- shadcn/ui: <https://ui.shadcn.com/docs>
- shadcn/ui component list: <https://ui.shadcn.com/docs/components>
- shadcn/ui installation: <https://ui.shadcn.com/docs/installation/next>
- Radix UI primitives: <https://www.radix-ui.com/primitives>
- Radix Dropdown Menu: <https://www.radix-ui.com/primitives/docs/components/dropdown-menu>
- Tailwind CSS responsive design: <https://tailwindcss.com/docs/responsive-design>
- Tailwind CSS dark mode: <https://tailwindcss.com/docs/dark-mode>
- Lucide React: <https://lucide.dev/guide/packages/lucide-react>
- Sonner: <https://sonner.emilkowal.ski/>
- WAI-ARIA Authoring Practices: <https://www.w3.org/WAI/ARIA/apg/>

When APIs differ from the implementation examples, prefer the current official documentation and generated shadcn component source. Record meaningful deviations in the project's `docs/decisions/` folder.

---

## 17. Final implementation directive

Build TM Media's UI as a **single coherent design system** with feature-specific composition:

- Linear-inspired restraint for navigation, text and dense task lists.
- Flat Glassmorphism for selected floating surfaces and player docks.
- Bento UI for home/discovery summaries, not every page.
- Light/Dark/System with semantic CSS tokens.
- Responsive desktop sidebar, tablet compact navigation and Android bottom navigation.
- Shared, accessible IconButton + Tooltip, ActionMenu, Dialog, AlertDialog, Sheet, Drawer, Popover, CommandPalette, Toast, Artwork, MediaCard, MediaRow, StatusBadge, EmptyState and Progress components.
- One persistent Music player; a separate official YouTube viewer; one domain-driven Downloads UI.

Implement in phases, test on a real Android device, and do not move to advanced visual polish until responsive structure, accessibility, state accuracy and player/navigation behavior are correct.
