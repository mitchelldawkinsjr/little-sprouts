# Glossary

**Garden buddy** — the animal a learner picks on their profile: fox, bear, bunny,
frog, owl, or chick. Shown on the home screen and star garden, and it is the player
character in any game that has one (ADR 0001). Stored as `sprite` on the profile.
_Avoid:_ avatar, mascot, garden friend.

**Sidecar** — a game that runs in its own page inside an iframe and talks to the
app with `ask` / `pick` / `mark` messages (`lib/sidecar.js`, `lib/sidecar-guest.js`).

**Star shop** — where a learner spends learning stars on **gear** (flower, party hat,
sunglasses, gold crown) for their garden buddy (`logic/shop.mjs`, `app/shop.mjs`).
`stars` on the profile stays the lifetime total; the shop adds `spent`, `gear` (owned
ids), and `wearing`. Stars to spend = `stars - spent`. Every buddy renderer shows the
worn gear.

**Boss** — the creature a learner builds by picking a head, body, legs, color, eyes,
topper, and size. The same design can chase the garden buddy in Boss Chase or Ink Trail.
Saved in this browser as `sprouts-boss-v1` (`lib/boss-design.mjs`). It is never the player.

**Reward loop** — what a learner gets around a round besides learning stars
(`logic/rewards.mjs`, `app/rewards.mjs`): one bonus star for a **perfect round** (five or
more questions, all right on the first try), a **play streak** (days in a row with a game
started; a missed day restarts it at 1 with no penalty), **stickers** in the home
**sticker book**, the sprout's growth bar in the star garden, and three **mastery stars**
on each game card. Saved on the profile as `perfect`, `streak`, and `stickers`.
