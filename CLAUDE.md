# CLAUDE.md

LoanSaathi: Next.js 15 App Router, React 19, TypeScript 5 (TS 7 breaks `next.config.ts` loading). Plain CSS port of the Tether design system in `app/globals.css`. Read README.md for the architecture.

## UI rules

- Icons: Rune Icons only (`runeicons`). Add names to `scripts/build-icons.mjs`, run `npm run icons`, use `<Icon name=... />`.
- Never use a sparkles icon, anywhere.
- Avatars: Inkfolk only (styles `folk` or `ink`, seeded by the user or lead ID). Never initials, never a letter in a circle. If Inkfolk cannot be reached, show no avatar.
- Use Tether classes (`.btn`, `.inp`, `.seg`, `.badge`, `.alert`, `.card`, `.stat`) before writing new CSS.

## Agent rules (do not weaken)

- The model never states a number no tool returned. `lib/guard.ts` enforces it; keep it in the loop.
- Discounts above `PRODUCT.maxDiscountBps` are escalated, never granted (`lib/tools.ts`).
- Opt-out stops every follow-up immediately.
- Model and email keys are BYOK via `/setup` only. Do not read them from env.

## Code style

- Comments are rare. Only where the code cannot explain itself.
- `npx tsc --noEmit` must stay clean.

## Git

- No Claude attribution lines in commit messages.
