/**
 * Sidecar games boot in their own document and draw in an iframe.
 * Add a future game by appending one entry here. Its page can load
 * /lib/sidecar-guest.js and call SproutsSidecar.ready(), .progress(),
 * .finish(), or .quit(). A page without that script still plays:
 * the iframe finishing its load counts as ready.
 *
 * Messages are { source: 'sprouts-sidecar', type, ... }.
 * Host to guest: boot, ask, mark, config. Guest to host: ready, show, pick, slip, progress, finish, quit, need.
 * progress may include label and travel. The guest does not store learner profiles.
 *
 * Arcade play (a learner with Arcade play on in Parent corner) runs every game with an `arcade`
 * line and no questions. The line is the game's goal, shown and said at the start. How the game
 * hears about it (`arcadeVia`):
 *   (default)  the host posts { type: 'arcade' } when the game is ready
 *   'clear'    the host posts { type: 'clear' }: nothing left to ask (Backroad rally)
 *   'pictures' the game has no question-free mode of its own, so the host keeps sending rounds of
 *              pictures where every choice is right (Paint Sphere, Targets)
 * Quick Math is its own math missions and has no arcade line.
 *
 * Set `alone` to a short line when the game also has its own page.
 * The host shows Play on its own and opens `src` without the query.
 */

import { diagnostic } from './diagnostics.mjs';
import { bigGamesOn } from './big-games.mjs';

const SIDECAR_SOURCE = 'sprouts-sidecar';

const SIDECARS = [
  {
    id: 'rally',
    // Big games: hidden and never saved in an installed app unless a parent turns them on (lib/big-games.mjs).
    big: true,
    arcade: 'Drive the backroad to the finish.',
    arcadeVia: 'clear',
    title: 'Backroad rally',
    blurb: 'Spell a word you hear, match, or answer a math fact. A right answer turbos the car.',
    icon: '🏎',
    tint: '#efe6d4',
    tag: 'DRIVE',
    shelf: 'power-play',
    src: 'sidecars/rally/index.html?v=low-end1-tablet1',
    alone: 'Pick a car and a road on that page.',
    howTo: 'Pick a car and a road. Questions are spread along the stage. Five right answers, and you can drive the rest of the way to the finish. A longer round asks up to eight.'
  },
  {
    id: 'flight',
    arcade: 'Fly the glider.',
    title: 'Sky flight',
    blurb: 'Steer through the gate with the right answer. A wrong gate turns the plane back.',
    icon: '✈',
    tint: '#d7ebf5',
    tag: 'FLY',
    shelf: 'drive-fly-aim',
    src: 'sidecars/flight/index.html?v=low-end1-tablet1',
    alone: 'The bush plane flies on its own, through sample gates.',
    howTo: 'The bush plane holds its height. Steer left or right through the gate with the right answer. A wrong gate slows the plane and turns it back. Those same gates stay until you fly through the right one. After five right answers, you get two minutes of free flight over the hills. The plane keeps flying where you look. Forward flies faster, back flies backward, and the side buttons slide. Hitting the ground ends the flight.'
  },
  {
    id: 'bike',
    arcade: 'Ride the dirt bike.',
    title: 'Dirt ride',
    blurb: 'Lean back, jump the ramps, and land the dirt bike. A right answer says good.',
    icon: '🏍',
    tint: '#f3e2c4',
    tag: 'RIDE',
    shelf: 'drive-fly-aim',
    src: 'sidecars/bike/index.html?v=ball3-tablet1-bike1-turn1',
    // Start pauses, X starts the level again.
    pad: { keys: { start: 'KeyP', x: 'KeyR' } },
    alone: 'A level menu, four trails, and stars are on that page.',
    howTo: 'Hold the gas and the bike pulls away. Lean back to lift the front wheel, and lean forward to bring the nose down. Lean back with the gas on to ride a wheelie, and lean in the air off a ramp to do a backflip or a front flip; land on both wheels for bonus points. A question comes after a longer stretch of trail. A right answer says good, and the ride continues. A wrong answer speeds the bike up and tips it hard either way. Lean quick to save the crash. On Level 1 a tip-over bounces back onto the wheels instead of crashing.'
  },
  {
    id: 'walk',
    arcade: 'Walk the meadow.',
    title: 'Garden walk',
    blurb: 'Walk your garden buddy to the picture that matches.',
    icon: '🌱',
    tint: '#e4f2df',
    tag: 'WALK',
    shelf: 'run-jump-dodge',
    src: 'sidecars/walk/index.html?v=ball3-tablet1-fit1',
    alone: 'The meadow is on that page, and your buddy can walk.',
    howTo: 'Hold left or right and walk past the other pictures. Let go on the one that matches, or tap it and your buddy walks to it. The right picture finishes the question. A wrong picture sends your buddy back. Words, numbers, shapes, and colors take turns.'
  },
  {
    id: 'paint',
    arcade: 'Paint the shell! Every side is a good side.',
    arcadeVia: 'pictures',
    title: 'Paint sphere',
    blurb: 'Look inside the shell, then paint the half with the right answer.',
    icon: '🎨',
    tint: '#f8e2d4',
    tag: 'PAINT',
    shelf: 'power-play',
    src: 'sidecars/paint/index.html?v=ball3-tablet1-card1',
    alone: 'Play, a friend, and room mode are on that page.',
    howTo: 'A math question from this learner’s profile appears, and the two answers float on either half of the shell. Look for five seconds, then paint for ten. Only paint on the right answer counts. Click the picture to look around. The train on the middle circle sets you down beside the track.'
  },
  {
    id: 'gulp',
    arcade: 'Swallow what fits. Clear the city or grow big before the clock runs out.',
    title: 'Garden gulp',
    blurb: 'You are a hole in a busy city. Gulp the right answers to grow, then swallow the streets.',
    icon: '🕳',
    tint: '#e6f0d8',
    tag: 'GULP',
    shelf: 'drive-fly-aim',
    src: 'sidecars/gulp/index.html?v=ball3-tablet1',
    alone: 'Play, a friend, and room mode are on that page.',
    howTo: 'Drag, use the arrows, or a controller to move your hole through city blocks. A question from this learner’s profile floats at the top, with answer bubbles around you. Gulp a right answer to grow fast, and gulp its other copies for more. A wrong bubble shrinks you a little, and the question stays. Swallow cones and people, then cars, shops, and towers. Biggest hole after two minutes wins. Arcade play skips the questions. Play with a friend uses the same room link as Paint Sphere.'
  },
  {
    id: 'roll',
    arcade: 'Roll the marble to the star.',
    title: 'Marble box',
    blurb: 'Tilt the wooden box and roll the marble into the pocket with the right answer.',
    icon: '🔮',
    tint: '#f1e2cc',
    tag: 'ROLL',
    shelf: 'drive-fly-aim',
    src: 'sidecars/roll/index.html?v=arcade1-tablet1',
    alone: 'Five sample mazes are on that page.',
    howTo: 'A question from this learner’s profile floats at the top, and each answer sits by a pocket in the maze. Drag anywhere, use the arrows, or a controller to tilt the box. On a phone, tap Tilt and tip the phone. Roll the marble into the pocket with the right answer. A wrong pocket closes, and the marble rolls back to the start. Each question is a new maze.'
  },
  {
    id: 'grass',
    arcade: 'Run to the star sign.',
    title: 'Grass maze',
    blurb: 'Run your garden buddy through a maze of tall grass to the sign with the right answer.',
    icon: '🌾',
    tint: '#dcefc8',
    tag: 'GRASS',
    shelf: 'run-jump-dodge',
    src: 'sidecars/grass/index.html?v=dock1',
    alone: 'Five sample mazes are on that page.',
    howTo: 'A question from this learner’s profile floats at the top, and each answer is on a sign at the end of a grass path. Drag anywhere, use the arrows, or a controller to run. Tap Map to see the whole maze. On a controller, the left stick or d-pad runs and A shows the map. Run to the sign with the right answer. A wrong sign fades, and you keep looking. Each question is a new maze.'
  },
  {
    id: 'dash',
    arcade: 'Run from the caterpillar.',
    title: 'Garden dash',
    blurb: 'Run from the hungry caterpillar. Jump to catch the right answer and zoom ahead.',
    icon: '🥕',
    tint: '#f4e6cf',
    tag: 'RUN',
    shelf: 'run-jump-dodge',
    src: 'sidecars/dash/index.html?v=dash5-tablet1',
    alone: 'Endless run is on that page too.',
    howTo: 'Seen from the side, your garden buddy runs on top of a little round garden while a hungry caterpillar follows, and the run gets faster and faster. Tap, space, the up arrow, or A to jump. Jump the rocks, logs, and flower pots, and jump to grab carrots, which push the caterpillar back. A question from this learner’s profile shows at the top, and its answers float past at jump height. Jump to catch the right one to zoom ahead. A wrong one slows you down and leaves the next row. Miss the right one, and the row comes round again. If the caterpillar catches up, it munches your buddy; tap to jump back in with the same question. Arcade play is endless run with no questions, until the caterpillar catches you.'
  },
  {
    id: 'pinecone-trail',
    arcade: 'Roll as far as you can. Dodge pines and hop over logs.',
    banks: true,
    title: 'Pinecone Trail',
    blurb: 'Roll your garden buddy across a tiny forest globe, dodge pines, and hop over logs.',
    icon: '🌲',
    tint: '#dcebd5',
    tag: 'ROLL',
    shelf: 'run-jump-dodge',
    src: 'sidecars/pinecone-trail/index.html?v=1-tablet1',
    pad: { keys: { a: 'Space', rt: 'Space', start: 'KeyP' } },
    alone: 'An endless run with a local best distance is on that page.',
    howTo: 'Switch lanes with the arrows, A and D, the controller stick or d-pad, or the on-screen arrows. Press Space, controller A, or Jump to hop a fallen log. Switch lanes to avoid tall pines. In Learning play, each checkpoint pauses the run for a question. A right answer gives a trail shield and restores a heart. Clear the checkpoints to earn learning stars. Arcade play has no questions or learning stars. Roll as far as you can on three hearts.'
  },
  {
    id: 'pebble',
    arcade: 'Roll through the pines and dodge trees.',
    banks: true,
    title: 'Pebble roll',
    blurb: 'Roll your garden buddy across a little forest planet. Dodge trees and charge a shield at checkpoints.',
    icon: '🪨',
    tint: '#dceee2',
    tag: 'ROLL',
    shelf: 'run-jump-dodge',
    src: 'sidecars/pebble/index.html?v=4-tablet1',
    pad: { keys: { a: 'Space', rt: 'Space', start: 'KeyP' } },
    alone: 'Roll through the pines without questions on that page.',
    howTo: 'Roll your garden buddy over a tiny forest planet. Hop left or right to change lanes, or jump over a tree with Space or Up. Tap left or right twice to cross two lanes with the keyboard or touchscreen. On a controller, you can hold the stick or D-pad to cross both lanes. A jumps and Start pauses on a controller. In learning play, a right answer at a checkpoint charges a shield that blocks one bump. A two-second countdown gives you time to get ready before you roll again. Three unshielded bumps end a learning run. Arcade Play has no questions and the first bump ends the run.'
  },
  {
    id: 'boss',
    arcade: 'Swim away from the boss.',
    title: 'Boss chase',
    blurb: 'Build a boss (caterpillar, spider, shark, squid, gator, octopus, or a mix), then swim away from it.',
    icon: '🐛',
    tint: '#d3eef2',
    tag: 'SWIM',
    shelf: 'run-jump-dodge',
    src: 'sidecars/boss/index.html?v=shared2-tablet1',
    alone: 'The boss builder and endless swim are on that page too.',
    howTo: 'First build a boss: tap a ready-made caterpillar, spider, shark, squid, gator, or octopus, or mix your own head, body, legs, color, eyes, topper, and size. Then, seen from the side under water, your garden buddy swims away while the boss follows your path. Drag, move the mouse, or use the up and down arrows to swim. Further right (or the right arrow) swims faster and pulls away from the boss; further left is slower and easier to steer. A question from this learner’s profile shows at the top, and its answers float in as bubbles. Swim into the right one to zoom ahead. A wrong one lets the boss closer, and the question stays. Tap jellyfish, puffers, and crates, or press A, to set them off: the boss bumps into them and falls back. Rocks bump anyone, bubble vents give a boost, and shells push the boss back. Play: answer every question and you get away. If the boss catches you, it chomps, and you tap to swim on with the same question. Endless: questions keep coming, and the game ends when the boss catches you. Arcade play is endless with no questions.'
  },
  {
    id: 'moon-swing',
    title: 'Moonlight Swing',
    blurb: 'Skate a glowing rink with your garden buddy on a stretchy leash. Hop and spin for gems and floating answers, then outjump the boss.',
    icon: '🌙',
    tint: '#dbe7f8',
    tag: 'SWING',
    shelf: 'run-jump-dodge',
    src: 'sidecars/moon-swing/index.html?v=2',
    arcade: 'Skate and spin for gems, dodge obstacles, and unlock three difficulty modes without questions.',
    pad: { move: 'arrows', menuOpen: '#pause', menuBack: '[data-pad-back]', keys: { a: 'Space' } },
    alone: 'Play Arcade or practice sample questions on your own.',
    howTo: 'Choose a difficulty at the top. Beat Easy to unlock Harder, then clear Harder to meet the boss. Your buddy skates on a stretchy leash. Point the mouse where it should go, or slide the leash with the arrows, WASD, or controller stick. Click, Space, or controller A to hop; the faster you skate, the more it spins and the higher it goes. On a touchscreen use the left stick and tap Jump. Gold gems earn points, and airborne gems are worth two. In Learning Play, collect the floating right answer to charge a shield and keep going. In Arcade Play, hit the point goal. Dodge the rose obstacles and jump over the boss’s warning ring.'
  },
  {
    id: 'garden-tag',
    title: 'Garden tag',
    blurb: 'Play tag in a 3D garden with another garden buddy. Climb the logs, open gift boxes for power-ups, and pass the bee.',
    icon: '🐝',
    tint: '#dff3d2',
    tag: 'TAG',
    shelf: 'run-jump-dodge',
    src: 'sidecars/garden-tag/index.html?v=gift3',
    arcade: 'Play timed tag against a buddy, or two players on one keyboard. Gift boxes ask simple practice questions.',
    banks: true,
    pad: { move: 'arrows', menuOpen: '#pause', menuBack: '[data-pad-back]', keys: { a: 'Space' } },
    alone: 'Play tag on your own or with two players on one keyboard, with simple practice questions in the gift boxes.',
    howTo: 'Pick a garden at the top: Easy, Harder, or Very tough. The other buddy gets faster in each one. Whoever has the bee buzzing over their head is it. Touch the other buddy to pass the bee along; the new one who is it waits a moment before chasing. The camera follows behind your buddy. Run with the arrows, WASD, or controller stick, and jump with Space or A. Drag the mouse to look around. Climb the logs one step at a time, and bounce on the red mushrooms to get up high. On a touchscreen slide the left stick to run and tap the jump button. Gift boxes on the logs hold power-ups, shown above each box: speed, a bubble that blocks one tag, super jump, freeze the other buddy, and the bee magnet (if you are it, the bee flies to the other buddy; if you are running, the chaser slows down). Touching a box pauses the game for a question: in learning play it is this learner’s own question, and in Arcade a simple counting, color, or shape question. Answer it right to open the box; a wrong answer greys out and the question stays. Boxes come back a few seconds later with a new power. Whoever is not it when the 60 seconds run out gets away. In Arcade play on a keyboard, Two players splits the screen: player 1 uses WASD and Space, player 2 the arrows and Enter.'
  },
  {
    id: 'car-ball',
    title: 'Boost ball',
    blurb: 'Pick a Mega Ramp car, drive into a giant ball, and push it into the goal. Boost, jump, flip, and blast!',
    icon: '⚽',
    tint: '#dbeafe',
    tag: 'GOAL',
    shelf: 'drive-fly-aim',
    // Boost ball reads every controller itself (lib/pad.js leaves car-ball alone): the triggers drive and the stick steers.
    src: 'sidecars/car-ball/index.html?v=5',
    arcade: 'Play a car soccer match against a buddy, or a friend on another device. Each kickoff against a buddy asks a simple practice question for a super kick.',
    banks: true,
    alone: 'Play a car soccer match against a buddy, with a simple practice question before each kickoff.',
    howTo: 'Pick one of the Mega Ramp cars, then drive into the big ball and push it into the orange goal. Pick Easy, Harder, or Very tough at the top; the rival car gets quicker in each one. Drive with WASD or the arrows, jump with Space, flip with F, and hold Shift to boost. Boost never runs out. Boost drives the car forward by itself. On a controller, RT drives, LT backs up, the stick steers, A jumps, X flips, and B or RB boosts. On a touchscreen, push the left stick up to drive and steer, and tap the big buttons to jump, flip, and boost; the gas pedal ⛽ sits right beside boost 🔥, so one thumb between them presses both. Buttons in the menu changes which controller button does what and moves the screen buttons. Jump, then jump again or flip with a direction held to dash that way; flipping into the ball hits it extra hard. Every goal sets off a blast that throws both cars back. C, Y, or the Ball cam button keeps the ball on screen. Before a kickoff a question comes up: answer it right for a super kick. A match lasts two minutes; a tie goes to overtime, and the next goal wins. Tap Play with a friend to play a friend on another device, online with a room code or on the same Wi-Fi; friend matches have no questions. Start pauses.'
  },
  {
    id: 'garden-brawl',
    title: 'Garden brawl',
    blurb: 'Bop another garden buddy off a floating tree stump. Special moves, falling power-up gifts, and best-of-three rounds, alone or with a friend.',
    icon: '🥊',
    tint: '#fde2cf',
    tag: 'BRAWL',
    shelf: 'run-jump-dodge',
    // The brawl reads every controller itself (lib/pad.js leaves garden-brawl alone), so two players can each hold one.
    src: 'sidecars/garden-brawl/index.html?v=6',
    arcade: 'Brawl a buddy, a friend on the same screen, or a friend on another device. Falling gifts ask simple practice questions.',
    banks: true,
    alone: 'Brawl on your own or with a friend on the same screen, with simple practice questions in the gift boxes.',
    howTo: 'Bop the other buddy off the stump! Pick Easy, Harder, or Very tough at the top. Each win in a row makes the other buddy a little tougher, and three wins in a row move you up a level. Move with the arrows or the stick. Jump with Space or A, up to three times. Bop with J or X. Super move with K or Y. Hold I, LB, or LT for a shield, and dodge with L, B, RB, or RT. Buttons in the menu changes which controller button does what and moves the screen buttons. On a touchscreen, slide on the left and tap the big buttons; hold 🛡️ for the shield. The more bonks a buddy has, the farther it flies. Fall short of the stump? Hold toward it to grab the edge. Gifts fall from the sky with power-ups: big, speed, bubble, star, feather, honey, spicy seeds, freeze touch, whirlwind, and a 1-Up. Answer a question right to open one. Two lives a round, and two rounds win. Tap Play with a friend to brawl a friend on another device, online with a room code or on the same Wi-Fi; friend brawls have no questions. In Arcade, Two players puts a friend on the same screen: player 1 uses WASD, F, G, R, and H, player 2 the arrows, Period, Slash, M, and Comma, or two controllers, one each. Start pauses.'
  },
  {
    id: 'sprout-slam',
    title: 'Sprout slam',
    blurb: 'One-on-one garden hoops. Big jumping dunks, swishing jump shots, turbo, a hot streak, and a super slam that can’t miss, alone or with a friend.',
    icon: '🏀',
    tint: '#ffe3c2',
    tag: 'HOOPS',
    shelf: 'run-jump-dodge',
    // Sprout slam reads every controller itself (lib/pad.js leaves sprout-slam alone), so two players can each hold one.
    src: 'sidecars/sprout-slam/index.html?v=5',
    arcade: 'Play one-on-one hoops against a buddy, a friend on the same screen, or a friend on another device. Golden seeds ask simple practice questions.',
    banks: true,
    alone: 'Play hoops on your own or with a friend on the same screen, with simple practice questions in the golden seeds.',
    howTo: 'Score more baskets than the other buddy in 60 seconds! Pick Easy, Harder, or Very tough at the top, or play the Tournament: three games in a row. Each win in a row makes the other buddy a little tougher, and three wins in a row move you up a level. Move with the arrows or the stick. Hold Shoot (J or X) to jump, and let go at the top of the jump for a perfect shot; a quick tap is a good shot too. Close to the hoop, Shoot dunks. Without the ball, Shoot steals it. Jump with Space or A to block. Hold Turbo (L, B, RB, or RT) to run fast and jump high. Make three baskets in a row and your buddy is in bloom for a while: free turbo, longer dunks, and hotter shots, until the other buddy scores. A golden seed sometimes floats onto the court: grab it and answer a question right to fill your star bar, then press Super (K or Y) for a sky slam that can’t miss. On a touchscreen, slide on the left and use the big buttons: 🏀 shoot, ⬆️ jump, 💨 turbo, ⭐ super. Shots from behind the far line score 3. Buttons in the menu changes which controller button does what and moves the screen buttons. Tie at the end? Next basket wins. Tap Play with a friend to play a friend on another device, online with a room code or on the same Wi-Fi; friend games have no questions. In Arcade, Two players puts a friend on the same screen: player 1 uses A and D, W, F, G, and H, player 2 the arrows, Up, Period, Slash, and Comma, or two controllers, one each. Start pauses.'
  },
  {
    id: 'sprout-bowl',
    title: 'Sprout Bowl',
    blurb: 'Garden football against the Beetles. Pick a play, throw to the open sprout, spin past tacklers, then chase the Beetles down on defense.',
    icon: '🏈',
    tint: '#dff0c8',
    tag: 'FOOTBALL',
    shelf: 'run-jump-dodge',
    src: 'sidecars/sprout-bowl/index.html?v=2',
    arcade: 'Play a full game of garden football against the Beetles, or a friend on another device. Each Sprouts drive against the Beetles starts with a simple practice question for the golden ball.',
    banks: true,
    // The stick or d-pad steers, A throws to the most open receiver, X, Y, and RB throw to receivers 1, 2, and 3. Start pauses.
    pad: { move: 'arrows', menuOpen: '#pause', menuBack: '[data-pad-back]', keys: { a: 'Space', rt: 'Space', x: 'Digit1', y: 'Digit2', rb: 'Digit3' } },
    alone: 'Play a full game against the Beetles, with a simple practice question before each Sprouts drive.',
    howTo: 'Play a full football game against the Beetles: two halves of two minutes each. On offense, pick one of three plays; each card shows the routes. On fourth down you can punt, and close to their end you can kick a field goal. After the hike, tap a receiver to throw to them, press 1, 2, or 3, or press Space for the most open one. A green ring means wide open, yellow means close, and red means covered. After the catch, drag left or right or hold the arrow keys to dodge. Break a tackle and your runner spins or jukes past. Gain 10 yards in four tries for a first down. On defense, pick Stick tight, Blitz, or Stop the bomb, then tap, drag, or use the arrows to move your gold YOU sprout. Run into the beetle quarterback for a sack, stay close to a receiver to knock the pass away or catch it yourself, and run into the beetle with the ball to tackle. Catch a pass and run it back: all the way is a pick six. Before each Sprouts drive a question comes up. Answer it right for the golden ball: your next pass is a sure catch. On a controller, the stick or d-pad moves, A throws to the most open receiver and presses buttons, X, Y, and RB throw to receivers 1, 2, and 3, and Start pauses. P or Escape pauses on a keyboard. At the end, a You vs Beetles card shows both teams’ stats. Tap Play with a friend to play a friend on another device, online with a room code or on the same Wi-Fi: you play the Sprouts, your friend plays the Beetles and picks their plays and defenses, and friend games have no questions.'
  },
  {
    id: 'sprout-crush',
    title: 'Sprout Crush',
    blurb: 'Swap garden pieces to line up three of a kind. Make sprinklers, seed bursts and rainbow seeds, and grow your garden level by level.',
    icon: '🍓',
    tint: '#ffe0e6',
    tag: 'MATCH 3',
    shelf: 'calm-create',
    src: 'sidecars/sprout-crush/index.html?v=2',
    arcade: 'Swap garden pieces to line up three of a kind, level by level. A simple practice question before each level gives a rainbow seed.',
    banks: true,
    // The stick or d-pad moves the cursor, A picks up a piece and the next push swaps it, X shows a hint. Start pauses.
    pad: { move: 'arrows', menuOpen: '#pause', menuBack: '[data-pad-back]', keys: { a: 'Space', rt: 'Space', x: 'KeyH' } },
    alone: 'Grow your garden level by level, with a simple practice question before each level.',
    howTo: 'Swap two garden pieces that sit next to each other to line up three or more of a kind: strawberries, blueberries, sunflowers, pea pods, carrots and grapes. Slide a piece onto its neighbor, or tap one piece and then the one next to it. A swap that lines nothing up slides back and costs no move. Lined-up pieces pop, new ones drop in from the top, and new lines pop too. Four in a line makes a sprinkler that waters its whole row or column. An L or T makes a seed burst that clears the pieces around it. Five in a line makes a rainbow seed: swap it with any piece to clear every piece of that kind. Swap two powers together for a big blast. Each level has a few moves and a goal at the top, like pick 12 strawberries or reach 2,500 points. Moves left over give more stars. Before each level, answer a question right to start with a rainbow seed. Out of moves? Answer a question for the watering can: 5 more moves, twice a level. On a keyboard or controller, move the cursor with the arrows, the stick or the d-pad, press Space or A to pick up a piece, then push toward the piece to swap with. H or X shows a hint. P, Escape or Start pauses.'
  },
  {
    id: 'sprout-scamper',
    title: 'Sprout Scamper',
    blurb: 'Run up the garden path! Build the boss that chases you, hop the pots, slide under the vines, and dash through the gate with the right answer.',
    icon: '🌻',
    tint: '#dff3c8',
    tag: 'RUN',
    shelf: 'run-jump-dodge',
    src: 'sidecars/sprout-scamper/index.html?v=3',
    arcade: 'Run as far as you can. Hop, slide, and catch the dewdrops.',
    banks: true,
    // Left and right change lanes, up or A hops, down or X slides. Start pauses.
    pad: { move: 'arrows', menuOpen: '#pause', menuBack: '[data-pad-back]', keys: { a: 'Space', rt: 'Space', x: 'KeyS' } },
    alone: 'An endless run with garden goals, with or without practice questions.',
    howTo: 'Your garden buddy runs up a path with three lanes. On a phone or tablet, swipe anywhere on the garden: left or right to change lanes, up to hop, and down to slide. One swipe is one move, and one finger can make two by turning, like right and then up. On a keyboard use the arrows and Space. On a controller use the stick, A to hop, and X to slide. Hop over pots and pumpkins, slide under vine arches, go round the hay, and run up the yellow ramps onto the planter boxes. Catch dewdrops, and grab bees, a bubble, a dandelion puff, or sunshine for a power-up. In Learning play the path clears and flower gates come up, one answer to a lane. Your buddy waits until a lane is picked. The right gate gives a power-up and a heart; a wrong one costs nothing and the other gates come again. The higher your points, the faster you run. Tap Build your boss before a run to pick the boss that chases you; it is the same boss as in the other boss games. A bump brings it closer, and after three bumps it catches your buddy and munches. Arcade play has no questions.'
  },
  {
    id: 'ink-trail',
    arcade: 'Draw a trail and see how far your buddy can run.',
    title: 'Ink Trail',
    blurb: 'Draw a glowing path for your garden buddy and outrun the boss you built and its friends.',
    icon: '🖋️',
    tint: '#d4eef0',
    tag: 'DRAW',
    shelf: 'run-jump-dodge',
    src: 'sidecars/ink-trail/index.html?v=6-tablet1',
    pad: { keys: { a: 'Space', rt: 'Space', start: 'KeyP' } },
    alone: 'Try sample questions or draw an endless trail on that page.',
    howTo: 'On a touchscreen, touch anywhere on the floor to bring up the pen stick. Slide to steer and let go to stop adding ink. You can also draw right on the 3D floor with a mouse or stylus, or use the arrows, controller stick, or D-pad. Hold Space or controller A to keep drawing in the last direction. Only your garden buddy follows the ink. Your custom boss starts behind you and two more cut across the floor from opposite sides. Watch the arrows by the boss icons and draw your next turn away from danger. Dodge purple puddles and collect golden drops to stay ahead. Right answers give you a golden ink boost. Wrong answers briefly make the pen wobble and skip, then you get another try at the same question. Any boss that reaches you can chomp! In learning play you can keep going from there. In question-free Arcade play, you start a new run.'
  },
  {
    id: 'cabin',
    arcade: 'Keep the cabin cozy.',
    banks: true,
    title: 'Cabin camp',
    blurb: 'Keep your cozy cabin tidy at dusk. A raccoon family wanders in for snacks, and your watering can sends them home giggling.',
    icon: '🏕',
    tint: '#dbe8dc',
    tag: 'CAMP',
    shelf: 'drive-fly-aim',
    src: 'sidecars/cabin/index.html?v=group1-tablet1',
    alone: 'The title screen, best night, and settings are on that page.',
    howTo: 'You are the garden buddy in a cozy cabin at dusk, with a watering can. Raccoons come in from the yard looking for snacks. Walk with the left stick or WASD, aim with the mouse or right stick, and hold the right trigger, A, or the mouse button to sprinkle. A sprinkle sends a raccoon home giggling; they never get hurt. Raccoons that reach you take a heart, and hearts come back slowly. After each round, pick one treat for the cabin. A question from this learner’s profile comes between rounds, with the run frozen while it is read. A wrong answer leaves the same question up. Press Y or Hear it again to hear it once more. B or Start pauses. Tap Friend to keep one cabin cozy with up to three players. The raccoons are shared, questions stay with each player, and a buddy out of hearts naps while someone else is still awake. The cabin can also be played on its own, with a title screen, settings, and a best night saved in this browser.'
  },
  {
    id: 'paint-rivals',
    arcade: 'Splat your rival out. Most splats in three minutes wins.',
    banks: true,
    title: 'Paint Rivals',
    blurb: 'A one-on-one paint duel in a hollow world, with a blaster, a scatter, and paint bombs.',
    icon: '🎯',
    tint: '#dfe3f0',
    tag: 'DUEL',
    shelf: 'power-play',
    src: 'sidecars/paint/rivals.html?v=arena7-card1',
    alone: 'The duel plays on that page too, with the built-in sums.',
    howTo: 'A one-on-one paint duel against a bot in a walled arena, after the arena game Undersphere. Mouse or right stick looks; hold click or RT to paint; hold right click or LT to aim. Pick a loadout first: All-rounder (blaster, scatter, bombs), Sharpshooter (a scoped sniper, a three-shot burst gun, bounce bombs), Heavy (a spin-up sprayer, scatter, bombs), or Trickster (a charge bow, burst gun, bounce bombs). Keys 1, 2, 3, the mouse wheel, or Y switch weapons; bombs and the bow draw while held and fire on release. R or X reloads. WASD or the left stick runs, Shift or LB sprints, Space or A jumps, and C, Ctrl, or B slides; running uses stamina. Paint fills your rival’s meter; a full meter splats them out, and the meter drains back when nobody is hit. Hide behind crates, walls, and pillars: the bot only sees what is in front of it. Green jump pads launch you onto the towers; green arrows give a speed boost and blue drops wash paint off. Aim assist slows and follows the crosshair on your rival. Most splats when the three-minute clock runs out wins. A question from this learner’s profile comes at the start, at a gold power orb, and when you get splatted. A right answer gives a power-up: Rapid paint, Big splash, or a Shield. A wrong answer just means no power-up, and the question comes back later. Arcade play has no questions; power orbs hand out power-ups.'
  },
  {
    id: 'glow',
    arcade: 'Draw a path to the star.',
    title: 'Light lines',
    blurb: 'Draw glowing lines on a dark board and roll a ball down them to the right answer.',
    icon: '💡',
    tint: '#d9dcf2',
    tag: 'GLOW',
    shelf: 'drive-fly-aim',
    src: 'sidecars/glow/index.html?v=arcade1-tablet1-fit1',
    alone: 'Five sample boards are on that page.',
    howTo: 'The board is dark. A question from this learner’s profile floats at the top, and each answer sits in a pocket along the bottom. Draw lines with a finger or the mouse: they glow, light up the board, and show hidden walls. White is a ramp, green speeds the ball up, blue bounces, and yellow slows it down. Red lines are danger: touching one costs a heart. Ink runs out, so plan a path, then tap Drop. A wrong pocket closes, and you can fix your lines and drop again. On a controller, A drops, B undoes, and the bumpers change color.'
  },
  {
    id: 'range',
    arcade: 'Paint any board you like.',
    arcadeVia: 'pictures',
    title: 'Targets',
    blurb: 'Stand at the counter or walk the plaza, and paint the board with the right answer.',
    icon: '🎯',
    tint: '#f6e4d8',
    tag: 'PAINT',
    shelf: 'drive-fly-aim',
    src: 'sidecars/range/index.html?v=targets1-tablet1',
    alone: 'Two sample questions are on that page, in Stand or Walk.',
    howTo: 'Pick Stand or Walk with the button in the corner. Stand: paint from the counter. Walk: walk the plaza and find the boards; the little map shows where they stand. Drag or use the arrows to look around, then press Paint, or tap a board to paint it. The right board finishes the question. A wrong board greys out, and you paint another one. Spelling puts up letter boards: paint them in order, or type them. The paint launcher waits while the question is read.'
  },
  {
    id: 'blocks',
    arcade: 'Build in the meadow.',
    title: 'Block meadow',
    blurb: 'Walk a big block world. Find gift boxes, answer, and build with the blocks you win.',
    icon: '🧱',
    tint: '#e2efd6',
    tag: 'BUILD',
    shelf: 'power-play',
    src: 'sidecars/blocks/index.html?v=wake1',
    alone: 'The meadow, building, and sample gift boxes are on that page.',
    howTo: 'Walk anywhere in the meadow. Follow the arrow to the glowing gift box and open it for a question from this learner’s profile. A right answer earns a learning star, a new color of block, and a prize. Prizes take turns: a build kit (a little house, stairs, a bridge, or a tree) that goes down with one tap, then a power-up (a lantern that keeps the night bugs away, super jump, or super speed). A wrong answer greys out, and you pick again. Tap a block to build on it, or pick the shovel and tap to dig it out. Windows and doors are in the block bar from the start. Tapping a door opens or shuts it, and you can walk through an open one. After five right answers, every block is yours for free build. Press I’m done building to finish. The world is saved in this browser. After a while the light fades to night, and a big caterpillar and a big spider come out. They can grab you, but not inside a house: a roof overhead and walls on every side keep you safe until morning. Press Friend to open a Free Build room for up to four. Share an invite link or connect on the same Wi-Fi. Everyone builds in the host’s meadow. On a controller, the left stick walks, the right stick looks, A builds or digs, X jumps, the shoulders change the block, and the left trigger switches build and dig.'
  },
  {
    id: 'quickmath',
    title: 'Quick Math',
    blurb: 'Three-minute multiplication, division, and word-problem missions.',
    icon: '⚡',
    tint: '#e8eefc',
    tag: 'MATH',
    shelf: 'words-numbers',
    src: 'sidecars/quick-math/index.html?v=1-tablet1',
    // All buttons: the d-pad walks the missions and the answers, and A presses the one lit up.
    pad: { menu: '[data-level], [data-choice]:not([disabled]), [data-again], .secondary-action[data-home], .back-button, [data-finish]' },
    alone: 'Pick a mission and race the clock on that page.',
    howTo: 'Pick a mission. Answer as many as you can in three minutes. Four choices each time. Finish early or wait for the timer.'
  },
  {
    id: 'skybound',
    arcade: 'Climb to the portal.',
    title: 'Skybound climb',
    blurb: 'Jump the floating pads. Checkpoints ask a question before you climb on.',
    icon: '☁',
    tint: '#d9e4f8',
    tag: 'CLIMB',
    shelf: 'power-play',
    src: 'sidecars/skybound/index.html?v=worlds1-tablet1',
    alone: 'Three worlds and crystals are on that page.',
    howTo: 'Jump from pad to pad. Checkpoints ask this learner’s questions until the set is done, then the climb goes on. Reach the portal to finish the world and earn the stars. Each new world is harder. Arcade play skips the questions.'
  },
  {
    id: 'fishing',
    big: true,
    arcade: 'Fish the island.',
    banks: true,
    needs: 'webgpu',
    title: 'Tidewater fishing',
    blurb: 'Fish the island from the pier or the boat. When a fish bites, answer to hook it.',
    icon: '🐟',
    tint: '#d4ecec',
    tag: 'FISH',
    shelf: 'power-play',
    src: 'sidecars/field-guide-fishing/tidewater-coast.html?v=tide2-tablet1',
    // Left stick walks, right stick looks, A (or RT) casts, strikes, and reels, LT reels an empty line,
    // X boards the boat and talks, Y takes out the rod, LB opens the cooler, RB runs.
    pad: { move: 'wasd', look: 'move', lookOn: '#app canvas', keys: { a: 'Mouse0', rt: 'Mouse0', lt: 'Mouse2', x: 'KeyE', y: 'KeyR', lb: 'KeyI', rb: 'ShiftLeft' } },
    alone: 'Tidewater on its own: no questions, sell your catch to Joe before dark.',
    howTo: 'Walk to the water or the pier and take out the rod. Hold to wind up, and let go to cast. When a fish takes the bait, a question comes up: answer it right to hook the fish. Then hold to reel it in, and let go when the line gets tight so it does not snap. A wrong answer leaves the same question up, so try another one. Your stars add up as you answer. Keep fishing as long as you like.'
  },
  {
    id: 'inkwave',
    arcade: 'Paint the plaza with your team.',
    banks: true,
    title: 'Inkwave',
    blurb: 'Paint the plaza with your team in a four-on-four ink battle. Questions charge your super ink.',
    icon: '🖌',
    tint: '#d9e8ee',
    tag: 'INK',
    shelf: 'power-play',
    // The match reads the controller itself (lib/pad.js leaves turf-riot alone): left stick moves, right stick looks.
    src: 'sidecars/paint-the-plan/turf-riot.html?sprouts=1&v=ink4-tablet1',
    alone: 'The full INKWAVE menus, maps, and settings are on that page.',
    howTo: 'Your team paints the plaza while the other team paints it their color. Move with WASD or the left stick, look with the mouse or the right stick, and shoot ink with the mouse button or the right trigger. Every so often a Super ink question comes up: a right answer fills your special and your ink. If you get splatted, answer a question to jump back in, charged up. A wrong answer leaves the same question up, so try another one. The team with the most paint when the clock runs out wins, and your stars add up as you answer. With a mouse, click the game once and the mouse aims. On a phone or tablet, the left thumb moves, the right thumb looks around and sprays ink, and the big buttons paint, jump, swim, and fire your special. Tap Friend to play a friend head to head: send them the link, and you each lead one team, with bots filling the rest.'
  },
  {
    id: 'station',
    arcade: 'Help the town.',
    banks: true,
    title: 'Sakura town helper',
    blurb: 'Run errands for the people of a little train town. Answer at the shop to buy what they need.',
    icon: '🚉',
    tint: '#f6e1e8',
    tag: 'HELP',
    shelf: 'power-play',
    src: 'sidecars/station-scout/index.html?v=group1-tablet1',
    // Left stick walks (A walks forward too), right stick looks around, X jumps, a shoulder runs.
    pad: { keys: { x: 'Space', rb: 'ShiftLeft', lb: 'ShiftLeft' }, look: 'drag', lookOn: 'canvas' },
    alone: 'The town on its own: errands with no questions, and free walking.',
    howTo: 'Someone in town needs something: the café worker wants flowers, the station master wants sweets, the girl at the crossing needs a bike bell. Walk to the shop, go in through its door, and step into the glowing ring at the counter to answer a question and buy it. Then bring it to them, wherever they are in town. The banner says where to go; little explorers always get an arrow, and anyone can tap Show me the way. A wrong answer leaves the same question up, so try another one. Three cats hide around town: find one for a bonus question. Help five people to finish. Use Friends to explore the town with up to four players while each keeps their own errands. Walk with WASD, the arrows, the left stick, or the arrow buttons; look with the mouse or the right stick; Shift or a shoulder button runs.'
  },
  {
    id: 'deliveries',
    arcade: 'Grow the sky garden.',
    banks: true,
    title: 'Cloudkeep sky garden',
    blurb: 'Fly a little airship and catch sky creatures. When a question comes up, catch the creature carrying the right answer.',
    icon: '🎈',
    tint: '#dcebf6',
    tag: 'FLY',
    shelf: 'power-play',
    src: 'sidecars/sky-deliveries/index.html?v=catch4-tablet1',
    // Left stick flies and strafes, right stick steers the view, A scatters seeds, X captures, a shoulder boosts, Y recenters.
    pad: { move: 'wasd', keys: { a: 'Space', rt: 'Space', x: 'KeyQ', rb: 'ShiftLeft', lb: 'ShiftLeft', y: 'KeyC' }, look: 'drag', lookOn: '#world' },
    alone: 'Cloudkeep on its own: no questions, the same floating gardens.',
    howTo: 'Fly your little airship through the clouds. Scatter seeds and the sky creatures come close; hold capture near one to catch it for sky coins. When a question comes up, each answer floats on a label over a different kind of sky creature: fly into the one with the right answer, or hold capture near it, and the airship reels it in for double sky coins. Catching a wrong one crosses that answer off, and the question stays until you catch the right one. Then fly free for a bit before the next question. Spend sky coins in Upgrades to restore the floating sanctuary. Your stars add up as you answer. Fly with WASD or the left stick, steer the view by dragging or with the right stick, Space or A scatters seeds, hold Q or X to catch, Shift or a shoulder button boosts. On a phone or tablet, the left thumb is a joystick that flies (push a little to go slow), and dragging the sky on the right steers.'
  },

  {
    id: 'canyon-pods',
    title: 'Canyon Pods',
    blurb: 'Race your garden buddy against three other buddies in twin-engine pods through a 3D desert canyon.',
    icon: '🏁',
    tint: '#ffecd7',
    tag: 'RACE',
    shelf: 'drive-fly-aim',
    src: 'sidecars/canyon-pods/index.html?v=4-tablet1-cheer1',
    arcade: 'Race the canyon without questions. The gates charge your boost.',
    banks: true,
    pad: { move: 'arrows', menuOpen: '#pause', menuBack: '[data-pad-back]', keys: { a: 'Space', x: 'KeyS', rt: 'Space' } },
    alone: 'Race two laps against three rivals without questions.',
    howTo: 'Pick a pod and race two laps with your garden buddy. The pod moves forward on its own. Hold left or right to steer, down or X to brake, and Space, A, or the right trigger to boost. On a touchscreen, use the joystick to steer and the Brake and Boost buttons. In Learning Play, glowing gates pause the race for a question. A correct answer charges a boost and a shield, then you get two seconds to get ready. In Arcade Play, gates charge boosts without questions or stars. Choose Play with a friend to race two laps with up to three friends. Computer racers fill any empty spots.'
  },
  {
    id: 'sketchbook',
    arcade: 'Explore the playground.',
    banks: true,
    title: 'Sketchbook Mega Ramp',
    blurb: 'Drive down the Mega Ramp, then explore the playground and light beacons.',
    icon: '🧭',
    tint: '#e2efd2',
    tag: 'EXPLORE',
    shelf: 'power-play',
    src: 'sidecars/sketchbook/index.html?v=garage-sculpted1',
    pad: { move: 'wasd', look: 'move', lookOn: '#canvas', menuOpen: '#trail-menu', menuBack: '[data-trail-back], [data-k="cancel"], [data-id="cancel"], [data-id="later"]',
      keys: { a: 'Space', x: 'KeyF', y: 'KeyX', rb: 'ShiftLeft', lb: 'KeyQ', lt: 'KeyE', rt: 'KeyB', ls: 'KeyG', rs: 'KeyV' } },
    alone: 'The same playground, vehicles, and starting places without questions.',
    howTo: 'Start in the car on top of the Mega Ramp. Hold W or the on-screen Gas button, or push the Move stick forward, to drive down. Tap Starting places on the game screen to pick a new spot without losing lit beacons. Walk with WASD, the left stick, or the on-screen Move stick. Drag or use the right stick to look. Press Space or A to jump and F or X to enter or leave a vehicle. Press Start for the trail menu. Follow the arrow to five beacons spread across the playground. Answer at each beacon to light it and reveal the next one. Wrong answers stay up until you try again. Choose Finish trail to bank any learning stars not already saved. Arcade play has the whole playground and its starting places with no questions or learning stars. Choose Play with a friend in the trail menu to share an invite or join over the same Wi-Fi. Arcade Play supports up to four, and Learning Play keeps two-player rooms.'
  }
];

const built = new Set();
let gpuCheck = null;
/** True when this device can draw with WebGPU (an adapter, not just the API). Asked once. */
export function webgpuReady() {
  gpuCheck ||= Promise.resolve()
    .then(() => globalThis.navigator?.gpu?.requestAdapter?.())
    .then(adapter => !!adapter, () => false);
  return gpuCheck;
}

/** Sidecars that play without questions in arcade play. */
export function sidecarArcadeIds() {
  return SIDECARS.filter(game => game.arcade).map(game => game.id);
}

export function sidecarGame(id) {
  return SIDECARS.find(game => game.id === id) || null;
}

/**
 * Mission games (`lesson: true`) run their own Discover / Practice / Challenge missions instead of
 * the learner's question list. The host sends `lesson-config` (stage, level 0–2, buddy, sound), and
 * the game sends `finish` with detail `lesson:<attempts>:<firstRight>` when the child saves.
 */
export function sidecarIsLesson(id) {
  return !!sidecarGame(id)?.lesson;
}

/** `lesson:<attempts>:<firstRight>` → how many stars the mission earns and how many were first tries. */
export function lessonResult(detail, mission = 0) {
  const m = /^lesson:(\d+):(\d+)$/.exec(String(detail || ''));
  if (!m) return null;
  const attempts = Math.max(1, Math.min(20, +m[1]));
  const right = Math.max(0, Math.min(attempts, +m[2]));
  // A mission is worth more than one question: 3 stars for Discover, 4 for Practice, 5 for Challenge.
  const stars = 3 + Math.max(0, Math.min(2, mission | 0));
  return { stars, firstRight: Math.round(stars * right / attempts) };
}

/** Which mission (0 Discover, 1 Practice, 2 Challenge) fits this learner. A level set for the game in
 *  Parent corner picks it directly; otherwise the grade picks it and the overall level nudges it. */
export function lessonMission(stage, level, gameLevel) {
  if (gameLevel) return Math.max(0, Math.min(2, (gameLevel | 0) - 1));
  const base = /^(preschool|kindergarten)$/.test(stage || '') ? 0 : /^(grade1|grade2)$/.test(stage || '') ? 1 : /^(grade3|grade4)$/.test(stage || '') ? 2 : 0;
  return Math.max(0, Math.min(2, base + ((level | 0) || 2) - 2));
}

/** The game’s own page, when `alone` is set. Href is `src` with the cache query removed. */
/** The controller map for the game playing in a frame, from the frame's address. See lib/pad-core.mjs. */
export function padMapFor(href) {
  let path = '';
  try { path = new URL(href, location.href).pathname; } catch { return null; }
  const game = SIDECARS.find(g => path.endsWith('/' + String(g.src).split('?')[0]));
  return game?.pad || null;
}

export function sidecarAlone(game) {
  if (!game || typeof game.alone !== 'string' || !game.alone.trim() || !game.src) return null;
  return {
    title: game.title,
    note: game.alone.trim(),
    href: String(game.src).split('?')[0]
  };
}

export function sidecarRows() {
  return SIDECARS.map(game => [game.id, game.title, game.blurb, game.icon, game.tint, game.tag]);
}

export function sidecarIsBuilt(id) {
  return built.has(id);
}

// Offline: the saved files, and the build list as of the last finished save (null without one).
let savedSet = null;
function savedFiles() {
  return savedSet ||= (async () => {
    const keys = new Set();
    let list = null;
    let stamps = null;
    for (const name of await globalThis.caches.keys()) {
      if (!name.startsWith('sprouts-offline-')) continue;
      const cache = await globalThis.caches.open(name);
      for (const req of await cache.keys()) keys.add(new URL(req.url).pathname);
      try {
        list ||= (await (await cache.match('/__offline-files.json'))?.json()) || null;
        stamps ||= (await (await cache.match('/__offline-stamps.json'))?.json()) || null;
      } catch { /* no list yet */ }
    }
    return { keys, list, stamps };
  })();
}

/**
 * True when the offline cache holds this page and every file the build ships in its folder,
 * so a game half saved (still downloading, or cut short) does not show a tile that cannot load.
 */
export async function savedOffline(src, files = savedFiles()) {
  try {
    const { keys, list, stamps } = await files;
    const page = new URL(src, globalThis.location?.href).pathname;
    if (!keys.has(page)) return false;
    if (!list) return true;
    if (!Object.hasOwn(list, `.${page}`)) return false;
    const dir = `.${page.slice(0, page.lastIndexOf('/') + 1)}`;
    return Object.keys(list).every(path => !path.startsWith(dir) || (
      keys.has(path.slice(1)) && (!stamps || !Object.hasOwn(stamps, path) || stamps[path] === list[path])
    ));
  } catch {
    return false;
  }
}

/** The deployed site ships one catalog. Plain static hosts retain the old HEAD fallback. */
export async function findBuiltSidecars() {
  savedSet = null;
  let catalog = null;
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 1500);
  const online = globalThis.navigator?.onLine !== false;
  if (online) {
    try {
      const res = await fetch('./sidecars.json', { cache: 'no-cache', signal: timeout.signal });
      const pages = res.ok && await res.json();
      if (Array.isArray(pages) && pages.every(p => typeof p === 'string')) catalog = new Set(pages);
    } catch { /* an old/static host or intermittent connection */ }
  }
  clearTimeout(timer);
  if (!catalog && online) diagnostic('catalog_fallback');

  const entries = await Promise.all(SIDECARS.map(async game => {
    const page = game.src.split('?')[0];
    // Backroad rally and Tidewater only where Big games are on (off in an installed app until a parent turns them on).
    if (game.big && !bigGamesOn()) return null;
    // Tidewater draws with WebGPU only. Offline it shows when this device can run it and the Full pack saved it.
    if (game.needs === 'webgpu' && !await webgpuReady()) return null;
    if (online && catalog) return catalog.has(page) ? game.id : null;
    if (online && !timeout.signal.aborted) {
      const probe = new AbortController();
      const stop = setTimeout(() => probe.abort(), 1500);
      try {
        const res = await fetch(game.src, { method: 'HEAD', cache: 'no-store', signal: probe.signal });
        if (res.ok) return game.id;
      } catch { /* try saved assets below */ }
      finally { clearTimeout(stop); }
    }
    return await savedOffline(game.src) ? game.id : null;
  }));
  built.clear();
  entries.filter(Boolean).forEach(id => built.add(id));
  return [...built];
}

let active = null;

export function stopSidecar() {
  active?.destroy();
  active = null;
}

export function postSidecar(message) {
  const frame = active?.frame;
  if (!message || !frame || active.dead || !frame.contentWindow) return;
  let origin = location.origin;
  try { origin = new URL(frame.src, location.href).origin; } catch { /* keep this page */ }
  frame.contentWindow.postMessage({ source: SIDECAR_SOURCE, ...message }, origin);
}

export function mountSidecar(root, spec, { onReady, onReload, onProgress, onFinish, onQuit, onPick, onSlip, onShow, onReplay, onNeed, onSay, onHush } = {}) {
  stopSidecar();
  let readyTimer;
  const session = {
    dead: false,
    destroy() {
      if (this.dead) return;
      this.dead = true;
      clearTimeout(readyTimer);
      window.removeEventListener('message', onMessage);
      if (frame) {
        frame.src = 'about:blank';
        frame.remove();
      }
      if (active === this) active = null;
    }
  };
  active = session;
  let frame = null;
  let announced = false;
  const started = performance.now();
  const ready = () => {
    if (announced || session.dead) return;
    announced = true;
    clearTimeout(readyTimer);
    diagnostic('sidecar_ready', Math.min(300000, Math.round(performance.now() - started)));
    onReady?.();
  };
  const onMessage = event => {
    if (session.dead || !frame || event.source !== frame.contentWindow) return;
    const data = event.data;
    if (!data || data.source !== SIDECAR_SOURCE) return;
    if (data.type === 'ready') ready();
    else if (data.type === 'progress') onProgress?.(data);
    else if (data.type === 'finish') onFinish?.(data.detail || '');
    else if (data.type === 'quit') onQuit?.();
    else if (data.type === 'pick') onPick?.(data);
    else if (data.type === 'slip') onSlip?.();
    else if (data.type === 'show') onShow?.(data);
    else if (data.type === 'replay') onReplay?.();
    else if (data.type === 'need') onNeed?.(data);
    // A mission game asks again for its settings once its panel is up (it may have missed the first send).
    else if (data.type === 'lesson-config-request') onNeed?.({ ...data, lesson: true });
    else if (data.type === 'say' && typeof data.text === 'string') onSay?.(data.text);
    else if (data.type === 'hush') onHush?.(!!data.on, frame);
  };
  window.addEventListener('message', onMessage);

  const missing = () => {
    if (session.dead) return;
    session.destroy();
    diagnostic('sidecar_failed');
    root.innerHTML = navigator.onLine
      ? '<p class="sidecar-missing">This game could not load. Go back and try it again.</p>'
      : '<p class="sidecar-missing">This game is not saved on this device yet.</p>';
  };
  const guest = new URL(spec.src, location.href);
  // The production catalog already checked the page. Let the iframe do the only GET.
  // Offline, check Cache Storage first to avoid an iframe network error.
  const available = navigator.onLine
    ? Promise.resolve(built.has(spec.id))
    : savedOffline(spec.src);
  available.then(ok => {
    if (session.dead) return;
    if (!ok) { missing(); return; }
    frame = document.createElement('iframe');
    frame.className = 'sidecar-frame';
    frame.title = spec.title;
    // Camera and microphone: Play with a friend without internet scans a code or listens for the chirp.
    frame.setAttribute('allow', 'autoplay; fullscreen; gamepad; camera; microphone');
    if (guest.origin !== location.origin) frame.setAttribute('credentialless', '');
    frame.addEventListener('load', () => {
      if (session.dead || !frame.src || frame.src === 'about:blank') return;
      try {
        frame.contentWindow?.postMessage({ source: SIDECAR_SOURCE, type: 'boot', game: spec.id }, guest.origin);
      } catch { /* the guest can ignore boot */ }
      // A game that reloads its own page (Skybound's next world) starts fresh and needs its setup again.
      if (announced) onReload?.();
      ready();
    });
    frame.addEventListener('error', missing);
    session.frame = frame;
    readyTimer = setTimeout(missing, 30000);
    frame.src = spec.src;
    root.appendChild(frame);
  }).catch(() => missing());

  return session;
}
