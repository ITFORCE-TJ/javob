---
name: frontend-ui-kit
description: Javob web app (Next.js app router + Tailwind 4) structure, design tokens and UI kit that match the approved prototype (dark ink sidebar, warm off-white ground, emerald = AI, amber = operator). Use for any page, component or styling work in apps/web.
---

# Frontend and UI kit

The approved design is the claude.ai canvas "Прототип Javob" (Редизайн v2): 8 screens -
Дашборд, Inbox, Каналы, AI и шаблоны, База знаний, Команда, Аналитика, Тариф и оплата - with
light and dark themes. Match it; do not invent a new look.

## Stack

Next.js 16 app router, React 19, Tailwind CSS 4 (CSS-first config in `src/app/globals.css`),
fonts Inter (text) + Onest (headings, numbers) via `next/font/google` with Cyrillic subsets.

```
src/app/(auth)/login        signed-out pages (login, register)
src/app/(app)/layout.tsx    signed-in shell: <Sidebar/> + main (max-w 1480px)
src/app/(app)/<screen>/     one folder per prototype screen
src/components/ui/          Button, Card, Pill, Field ... (the kit)
src/components/             Sidebar, PageHeader, ThemeToggle, icons, Logo
src/lib/api.ts              typed fetch for /api/v1, throws ApiError with our error codes
```

## Tokens (never hard-code hex in components)

Defined as CSS variables in `globals.css`, flipped by `.dark` on `<html>`, exposed to Tailwind
via `@theme inline`:

| Tailwind                                                       | Meaning                                   |
| -------------------------------------------------------------- | ----------------------------------------- |
| `bg-bg`                                                        | page ground (warm off-white / near-black) |
| `bg-panel`, `bg-panel-2`, `border-line`, `border-line-2`       | cards, table heads, borders               |
| `text-text`, `text-muted`                                      | main and secondary text (both pass 4.5:1) |
| `bg-btn text-btn-text`                                         | primary (ink) button                      |
| `bg-ai`, `bg-ai-soft`, `text-ai-ink`                           | **AI** state (emerald)                    |
| `bg-op`, `bg-op-soft`, `text-op-ink`                           | **operator** state (amber)                |
| `bg-bad`, `bg-bad-soft`                                        | errors, disconnected channel              |
| `bg-side*`, `text-side*`                                       | sidebar                                   |
| `rounded-card` (14px), `rounded-control` (10px), `shadow-card` | shapes                                    |
| `font-display`                                                 | Onest headings                            |

Emerald always means "AI is handling it", amber always means "needs/has an operator". Keep
that mapping in every new screen (pills, mode switch, inbox badges).

## Kit rules

- Buttons: `<Button variant="default|primary|ai|ghost|danger" icon?>`; 38px tall; icon-only
  buttons get `aria-label`.
- Status: `<Pill tone="ai|operator|bad|neutral" dot?>`.
- Inputs: `<Field label=...>` always with a visible label.
- Cards: `<Card>`; page title via `<PageHeader title subtitle actions>`.
- Icons: stroke SVGs in `components/icons.tsx` (24 grid, 1.8 stroke, round caps). No emoji.
- Channel colors: Telegram `#2AABEE`, WhatsApp `#25D366`, Instagram `#E1306C`, Messenger `#0866FF`.
- Copy is Russian (Tajik UI strings come later via i18n); write plain, short labels.
- Accessibility: real `<button>`/`<a>`/`<label>`, focus rings (`focus-visible:ring-ai/25`),
  touch targets >= 38px, pages usable at phone width (sidebar wraps above content).
- Prefer server components; add `'use client'` only for interactivity (theme toggle, inbox).
- Data: load signed-in data in server components with `serverApi()` (`lib/session.ts`), which
  sends the access token from the httpOnly cookie. Browser code never sees tokens; auth goes
  through the route handlers in `app/api/auth/*`, and `src/proxy.ts` refreshes the session and
  guards pages. The tenant is never passed from the client.
- Realtime (week 2): one Socket.IO client in a provider; events from `WS_EVENTS`.

## Screen notes from the prototype

- **Inbox**: three columns - conversation list with filters (all, AI, waiting for operator,
  mine), chat window, client card. Mode switch AI / Черновик / Оператор; AI draft card with
  Отправить / Изменить / Отклонить; banner "AI передал диалог" with the reason.
- **Каналы**: one card per channel with status (active, token error, not connected) and a
  connect wizard.
- **AI и шаблоны**: persona, model, confidence threshold slider (default 0.7), handoff
  keywords, working hours, quick-reply templates with ru/tg bodies.
- **Аналитика** (week 5, `/analytics`): period switch, KPI cards, daily bars (neutral / emerald /
  amber), channels, handoff reasons, operators, questions without an answer.
- **Команда** (week 5, `/team`): plan usage, assignment settings, members with online dot, load
  and availability, company data (CSV export, company deletion for the owner).
- Inbox week 5: queue filter, assignee control in the chat header, internal notes in the timeline,
  conversation tags, full customer card with merge, toasts + browser notifications.

## Checking your work

`pnpm --filter @javob/web build` must pass. For visual changes, run `pnpm dev`, open the page in
light and dark themes and at ~390px width, and compare with the prototype screen.
