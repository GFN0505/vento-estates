# Brand

Vento Living belongs to the Vento family and shares its look with Vento Real Estate, a separate product. Why we chose the name: [decision 0018](decisions/0018-name-and-brand.md).

Parts marked **later** describe screens that aren't built yet.

## Name

| Where | What to write |
|---|---|
| App stores, emails, page titles, sign-in codes, receipts from us | Vento Living |
| The guard app (later) | Vento Living Guard |
| Under the phone icon (later) | Vento Living, and Vento Guard for the guard app |
| Inside the logo only | Vento, beside LIVING |
| The other product | Vento Real Estate |

Keep the word "estate" for the places our customers manage. The name lives in `packages/config/src/brand.ts`. A test fails if text people read says "Vento" alone or uses the old name. When the guard app is built, allow "Vento Guard" there for its icon label only.

## Personality

Calm, dependable, warm and clear. Like a capable colleague, never a salesperson. Simple to use and beautifully made.

**Main line:** "The gate always works. You can see where your money goes."

## Logo

A violet V (`#6C63F5`) with a cyan dot (`#4CC9F0`) above its centre, then "Vento" in Geist semibold, a thin divider, and LIVING in small, spaced capitals. It is drawn in `packages/ui-web/src/logo.tsx`, and for phones in `packages/ui-mobile/src/logo.tsx`.

| Size of the mark | Line | Dot |
|---|---|---|
| Up to 24px | 3.4 | 2.6 |
| Up to 40px | 3 | 2.5 |
| Larger | 2.6 | 2.4 |

- The app icon is the mark on navy `#121A3F`. The guard app needs a clearly different icon (later).
- Never stretch, recolour, outline or add effects to the mark.

## Colours

The values in use are in `packages/ui-web/src/styles.css`. The phone apps have their own copy in `packages/config/src/colours.ts`, and a test fails if the two differ.

| Use | Light | Dark |
|---|---|---|
| Page background | `#F5F6FC` | `#0B0E1F` |
| Cards | `#FFFFFF` | `#141833` |
| Quiet areas | `#F0F1FA` | `#1B2047` |
| Borders | `#E3E5F3` | `#262B4A` |
| Edges of fields and choices | `#8489AD` | `#6A6FA3` |
| Main text | `#15172B` | `#F2F3FA` |
| Secondary text | `#686D94` | `#9499C2` |
| Buttons | `#5B5CE0` | `#5B5CE0` |
| Links | `#5B5CE0` | `#A5A6FB` |
| Brand: focus, selection, charts | `#7677FB` | `#8A8BFC` |
| Navy: sidebar, sign-in | `#121A3F` | `#0B0E1F` |

Never use the lighter brand violet for buttons. White text on it is hard to read. Don't put secondary text on a quiet area in light mode either, for the same reason.

### Status

| Colour | Main | Text on light | Text on dark | Meaning |
|---|---|---|---|---|
| Emerald | `#10B981` | `#047857` | `#34D399` | Paid, valid pass, token ready, fixed |
| Amber | `#F59E0B` | `#B45309` | `#FBBF24` | Due soon, pending, needs checking |
| Blue | `#3B82F6` | `#1D4ED8` | `#60A5FA` | In progress, scheduled |
| Rose | `#F43F5E` | `#BE123C` | `#FB7185` | Overdue, refused, failed, emergency |
| Slate | `#64748B` | `#475569` | `#94A3B8` | Draft, expired, inactive |

Colour shows status or action, never decoration. Always pair it with words, and an icon where it helps.

### Gate results (later)

The guard app fills the screen, so the answer is clear at arm's length. Each has its own sound and vibration.

- **Let in:** white on `#047857`, with a tick.
- **Check with resident:** white on `#B45309`, with a question mark.
- **Do not let in:** white on `#BE123C`, with a cross.

## Type

- **Geist** for headings and the wordmark. **Inter** for everything else, with equal-width digits. Both are bundled in the web sites. The resident app uses the phone's own font for now.
- Body text is 14px in the web admins, 16px in the resident app and at least 18px in the guard app, with much larger codes.
- Fields are 16px on phones in the web admins, because iPhones zoom in on anything smaller.
- Respect the phone's text size setting.

## Shape and layout

- Spacing: 4, 8, 12, 16, 24, 32 and 48px.
- Corners: 10px for cards, fields and buttons. Fully round for badges and avatars.
- Thin borders rather than heavy shadows. Lucide icons.
- Touch targets are at least 44px, and at least 56px in the guard app.
- One main action on each screen.
- Motion is 250ms or less and respects the reduced motion setting.
- The web sites open in light mode. People can choose dark mode or follow their device. The resident app follows the phone. The guard app also needs a quick switch for night shifts.

## Writing

The rules are in `.claude/skills/ux-writing/SKILL.md`.

| Situation | Example |
|---|---|
| Visitor arrived | "Tunde is at the main gate." |
| Payment made | "₦25,000 paid. Your receipt is ready." |
| Token delayed | "Payment received. We're still getting your token." |
| No passes yet | "No visitors expected. Create a pass to invite someone." |
| Guard offline | "You're offline. Last updated 10:42." |

## Estate branding (later)

Each estate may add its name and logo to the resident home screen, visitor pass, bills and receipts. App colours, buttons and gate results stay ours, so every estate stays readable and consistent.

## Illustration and photos

Show real Nigerian estates, homes and people with dignity and variety. Avoid generic foreign stock photos, cartoon guards, padlocks and images that rely on fear.
