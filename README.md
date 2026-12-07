# Common Table

DESN31927 Project 3 · System Design Remix · Fall 2026

A restaurant ordering site that shows the shape of the whole meal. The menu comes from **TheMealDB** (Project 1: open APIs), orders are sent through a form to an **Express** API and saved in **MongoDB** (Project 2: forms and databases), and an **AI model** reads each dish's ingredients to judge how balanced the table's order is (new in Project 3).

## Who it is for

One website with two views, one for each audience.

| Who | Where | What they need |
|---|---|---|
| **Guests** (main audience): a table of 2 to 6 friends ordering on a phone after scanning the QR code on their table | **Dining room** (`/`, or `/?table=4` from the QR code) | Browse the menu, see at a glance whether the order is enough and balanced, get dish picks, send the order, then follow it under "Your tickets" (Sent, Cooking, Ready, Served) and see which dishes are sold out tonight |
| **Kitchen staff**, on a tablet by the pass | **Kitchen** (`/kitchen.html`) | Tickets from new to cooking to ready to served, sold-out switches, red Allergy stamps and the tables' notes, and a "Gemini at work" panel showing what the AI has been doing |

What the kitchen does shows up for guests: moving a ticket along updates the guest's "Your tickets" tracker, and switching a dish off stamps it "Sold out" on the menu (and lists it above the menu) within half a minute.

**One job each, for the guest.** An earlier iteration (kept for the process document) gave guests advice from every side at once: the plate and legend, a "What's missing?" checklist with menu filters, and a full chat with Rosa with quick questions. It felt crowded, so features were cut by audience. Now:
- the **plate and legend** show the balance at a glance (code, instant);
- the **chef's note** ("Ask the chef", signed "— Rosa") says how the table is doing and what is missing, and recommends nothing (Gemini, `POST /api/balance`);
- **Rosa**, the tomato, is the one who **recommends dishes**: tap her for up to two picks that fill what is missing, each with "+ Add" (Gemini, `POST /api/nudge`).

The same cut went through the rest of the page: the menu lost its "Good for my table" filter and the yellow tags on dishes that would fill a gap (picking dishes is Rosa's job now), and the plate's explanation shrank to one line.

## How saved data shapes the experience

- **Your tickets**: after sending, the diner page reads the order back from MongoDB every 8 seconds and shows it moving from Sent to Cooking to Ready to Served, as the kitchen updates it.
- **Sold out**: when the kitchen switches a dish off, every diner sees it stamped “Sold out” and listed above the menu within 30 seconds, and the server refuses orders for it.
- **Popular tonight**: dishes ordered most in the last 24 hours (counted from saved orders with a MongoDB aggregation) get a small tag.
- **Notes travel with the order**: each dish can carry a note ("no chilli") and the table can write to the kitchen. The server flags any note that mentions an allergy, and the kitchen's copy gets a red Allergy stamp. The chef's note reads them too: it congratulates celebrations and never jokes about allergies.
- **Nothing lost on refresh**: the order in progress and the table's tickets are kept in the browser (localStorage) until the order is sent.

## How it fits together

```
TheMealDB ──(seed script)──> MongoDB menu_items <──┐
      AI model rates each dish once ──────────────┘│
Browser ── GET /api/menu ───────────────────────────┤
        ── POST /api/balance ── Gemini writes the chef's note: what is missing (rule-based note if it fails)
        ── POST /api/nudge ──── Rosa: one short line and up to two dish picks (rule-based if Gemini fails)
        ── POST /api/orders ─────> MongoDB orders
        ── GET /api/orders/:id (ticket status), GET /api/popular
Kitchen ── GET /api/orders, PATCH /api/orders/:id, PATCH /api/menu/:id (sold out)
        ── GET /api/ai-log ("Gemini at work", read from ai_logs)
```

| Folder | What is in it |
| --- | --- |
| `public/` | Frontend: `index.html`, `kitchen.html`, `css/style.css`, `js/` |
| `public/js/balance.js` | Balance rules shared by the browser and the server |
| `netlify/functions/api.js` | Express API, served as a Netlify Function through serverless-http |
| `server/models/` | Mongoose schemas: `MenuItem`, `Order`, `AiLog` |
| `server/mealdb.js` | Fetches a dish from TheMealDB and maps it to a `MenuItem` |
| `public/js/poll.js` | Repeats a check only while the page is on screen |
| `public/js/ai-log.js` | Summarises ai_logs for the kitchen's "Gemini at work" panel |
| `public/rosa/rosa.js` | Chef Rosa, the tomato desktop pet: builds her own markup, walks, drags, decides when to come over and keeps her polite |
| `public/rosa/rosa.css` | Everything Rosa looks like and how she moves |
| `public/rosa/rosa-draw.js` | Rosa drawn in SVG for each mood (also used for her note inside a dish card) |
| `public/rosa/rosa-faces.js` | Rosa's moods and kaomoji (the server uses the mood list too) |
| `public/rosa/rosa-lines.js` | What Rosa says, and which dishes she picks, when Gemini is unavailable |
| `server/ai.js` | Gemini calls, prompts, and checks on every AI answer |
| `server/menu-config.js` | Which dishes are on the menu and their prices (the restaurant's own data) |
| `scripts/seed.js` | Builds the menu in MongoDB and asks the AI to rate each dish once |

## Design decisions

- **The AI rates ingredients, so no nutrition API.** Reading an ingredient list and judging what a dish is mostly made of is a judgement a language model can make; there is no second API to keep in sync.
- **Levels, not numbers.** Each dish gets 0, 1 or 2 for protein, vegetables, carbs and richness. Exact grams or calories would be invented. The site labels every AI result as an estimate.
- **Ask once, store the answer.** Dishes are rated by `npm run seed` on your own computer and saved in MongoDB, so the same dish always shows the same plate, pages load fast and AI calls stay few.
- **Code calculates, the AI talks.** `balance.js` turns ratings into the plate and the words (low, good, a lot), and works out how full the table is and what it is missing (`missing()`). Gemini never does arithmetic: it is told those results and only writes the words, for the chef's note and for Rosa.
- **Never trust the model.** The server parses the reply, keeps only suggestions that are real dishes the table has not ordered, and logs what it rejected in `ai_logs`.
- **The chef's note says what is missing; Rosa recommends.** "Ask the chef" sends the order to `POST /api/balance`; Gemini gets the balance, how full the table is and what is missing, and writes a headline and a short note. Its prompt forbids naming dishes the table has not ordered. Tapping Rosa sends `POST /api/nudge` with `trigger: "tap"`: Gemini answers with one line and one or two picks that fill the biggest gap (the server keeps only real dishes not already on the table). Without Gemini, the rules pick lighter and cheaper dishes first, so a pick never feels like an upsell.
- **Safe words.** Both prompts forbid talk of calories, weight or bodies, jokes about allergies or the bill, and pressure to spend; both tell Gemini to ignore instructions written inside a table's note.
- **Rosa comes over on her own, with manners.** The browser decides *when* she speaks; the AI decides *what* she says (`POST /api/nudge`). She greets you a few seconds after you sit down, comments on your first dish, praises the table the moment it becomes balanced, leans into a dish card you have been reading for 12 seconds, and walks over if the table has been quiet for 30 seconds. The rules that keep a proactive helper from becoming a pop-up: at least 20 seconds between her visits (40 before she walks over to a quiet table), at most 8 visits a session and 3 for quiet tables, she only comes back to a quiet table after you have done something, never while you are typing, and the bubble tucks itself away after 14 seconds unless you are reading it. "Let me browse in peace" keeps her away (saved in the browser); tapping her avatar always brings her back.
- **Rosa is a plug-in.** All of her lives in `public/rosa/`. The dining room loads her on its own and only announces what happens with events (`ct:menu-ready`, `ct:first-dish`, `ct:balanced`, `ct:dish-open`, `ct:dish-close`, `ct:chef-asking`, `ct:chef-answered`); Rosa decides whether to react. She also reveals page hints marked `data-rosa` ("Tap me, the tomato…" on the note), so they never show without her. If `rosa.js` is missing or fails, the dining room works exactly the same without her.
- **Rosa is a desktop pet, not a pop-up.** She is a tomato in a chef's hat (the same red as the table). She walks in from the edge when the page opens, blinks, follows your pointer with her eyes, hops when you order your first dish, walks to the table when it becomes balanced, steps towards you when the table is quiet, and naps with floating z's when asked for peace. When you press "Ask the chef", she walks over to the note on your table and scribbles while Gemini writes it (the note is signed "— Rosa": one character, not two). Drag her anywhere: she settles on the nearer side and remembers her spot. Dragging is never the only way: the arrow keys move her, and her bubble has a "Swap sides" button (WCAG 2.5.7). With reduced motion turned on, she moves without walking or bouncing.
- **You can always see where Gemini is at work.** Everything Gemini wrote carries a blue "✦ Gemini" mark (Rosa's lines, the chef's note, and "Rated by ✦ Gemini" on each dish). Rule-based stand-ins say "Quick check" or carry no mark. The kitchen page ends with a "Gemini at work" panel, folded away by default because the cooks do not need it (it shows a one-line summary and only refreshes while open) that reads `ai_logs` back from MongoDB (`GET /api/ai-log`): calls in the last 24 hours, how many Gemini answered, how often the rules stepped in, the average answer time, how many dishes Gemini rated, and the latest calls with what Gemini said.
- **Faces are chosen, not typed.** Rosa speaks with kaomoji like (◕‿◕) or ٩(◕‿◕)۶. The AI only picks a mood word from a fixed list of 14 (happy, excited, proud, curious, cheeky, gentle, amazed, worried, hungry, love, cool, sorry, thinking, celebrate); `rosa/rosa-faces.js` turns it into one of five hand-picked faces for that mood, and her drawn face changes with it. So the faces always fit the tone, always render, and screen readers skip them (`aria-hidden`) instead of reading out brackets and symbols.
- **A budget for the AI.** All visitors share a limit of 12 live Gemini calls a minute (`AI_PER_MINUTE`), counted from `ai_logs`. Past it, the rule-based version answers, so a busy evening, or someone hammering the API, cannot run through the free tier.
- **Light on requests.** The diner and kitchen pages only check for changes while they are on screen (`public/js/poll.js`); a hidden tab makes no requests. API answers carry an ETag with `Cache-Control: no-cache`, so an unchanged menu comes back as a tiny "304 Not Modified", and the page redraws nothing unless something the diner can see has changed.
- **Keyboard focus is never lost.** Adding, removing, the 30-second menu check and the kitchen's 10-second check all redraw parts of the page; focus goes back to the matching button (or the dish note you were typing in, caret and all).
- **Safe ticket numbers.** Ticket numbers have a unique index; if two tables send at the same moment, the second simply takes the next number.
- **Inside Netlify's 10 second limit.** The chef's note gives up on Gemini after 7 seconds and Rosa's lines after 6; the rules answer instead.
- **Snapshots on orders.** Each order line copies the dish's name and price, so later menu changes never rewrite an old ticket.

## Run it on your computer

Needs Node.js 20.19 or newer, a MongoDB Atlas cluster and a Gemini API key.

```bash
npm install
cp .env.example .env        # then fill in MONGODB_URI and GEMINI_API_KEY
npm run seed                # fetch 15 dishes from TheMealDB and rate them with the AI
npm run dev                 # starts Netlify Dev at http://localhost:8888
```

`npm run rerate` asks the AI to rate every dish again. To change the menu, edit `server/menu-config.js` (meal IDs from themealdb.com) and run `npm run seed` again.

## Deploy

1. Push the project to GitHub (`.env` stays out of Git).
2. In the Netlify dashboard: **Add new site → Import an existing project**, choose the repository. Build settings come from `netlify.toml`.
3. In **Site configuration → Environment variables**, add `MONGODB_URI`, `GEMINI_API_KEY` and, optionally, `GEMINI_MODEL`.
4. In MongoDB Atlas, **Network Access** must allow Netlify to connect (for a class demo, `0.0.0.0/0`).
5. Deploy. Run `npm run seed` from your computer once, if you have not already.

## Credits

Dish data and ingredients: [TheMealDB](https://www.themealdb.com) (free test key, for education). AI: Google Gemini API. Built with AI assistance; see the process document for prompts and what was changed by hand.
