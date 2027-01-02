// Gameplay domain constants shared by the rules engine, generator, solver and UI.
// Ported unchanged from the legacy index.html "CONFIG" layer (HANDOFF.md §4, §5).
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

export const COLOURS = [
  { id: "red", hex: "#E5432D", sym: "flame", name: "Red" },
  { id: "orange", hex: "#F58A1F", sym: "sun", name: "Orange" },
  { id: "yellow", hex: "#F7CE3E", sym: "star", name: "Yellow" },
  { id: "green", hex: "#3FAE5A", sym: "leaf", name: "Green" },
  { id: "teal", hex: "#17A7B0", sym: "wave", name: "Teal" },
  { id: "blue", hex: "#3B6FE0", sym: "drop", name: "Blue" },
  { id: "purple", hex: "#8E54D1", sym: "moon", name: "Purple" },
  { id: "pink", hex: "#F07BB0", sym: "blossom", name: "Pink" },
  /* Two more hue families (DIFFICULTY_200_PLAN.md §4). The symbol is the real
     channel for colour-blind players, so each one gets its own shape. */
  { id: "acorn", hex: "#9A6A3C", sym: "acorn", name: "Brown" },
  { id: "shell", hex: "#E8D3A8", sym: "shell", name: "Sand" },
];

/* How many journey levels there are. Everything that used to stop at 100
   (save clamps, the frontier, the reward curve, the map) follows this. */
export const MAX_LEVEL = 200;

export const CAP = { 1: 2, 2: 4, 3: 6 };

export const PLACES = [
  "Bamboo Hollow", "Misty Terraces", "Plum Orchard", "Stone Garden",
  "Reed Marsh", "Moonlit Pines", "Hot Springs", "Cloud Steps",
  "Snow Lantern Pass", "Summit Festival",
  "Firefly Meadow", "Copper Cliffs", "Jade Waterfall", "Lantern Village",
  "Windbell Heath", "Amber Caverns", "Tidepool Shore", "Foxfire Hollow",
  "Starlight Bridge", "Celestial Spires",
];

/* Shop prices are in COINS. Bamboo is the level reward; coins are bought
   with it at 10:1, so the whole catalogue costs far more than one playthrough
   earns - you cannot simply buy everything on the way through. */
export const SHAPES = [{ id: "round", name: "Round lantern", cost: 0 }, { id: "petal", name: "Petal lantern", cost: 22 }, { id: "diamond", name: "Diamond lantern", cost: 26 }, { id: "moon", name: "Crescent lantern", cost: 30 }, { id: "fish", name: "Fish lantern", cost: 35 }, { id: "star", name: "Star lantern", cost: 40 }];

export const PATTERNS = [{ id: "plain", name: "Plain weave", cost: 0 }, { id: "check", name: "Checker weave", cost: 18 }, { id: "ring", name: "Ring weave", cost: 22 }, { id: "stripe", name: "Stripe weave", cost: 26 }, { id: "dot", name: "Dot weave", cost: 30 }, { id: "gold", name: "Gold weave", cost: 35 }];

/* Panda designs: the base panda is procedural, a variant adds an accessory. */
export const PANDAS = [{ id: "classic", name: "Classic panda", cost: 0 }, { id: "bamboo", name: "Bamboo hat panda", cost: 30 }, { id: "bow", name: "Bow panda", cost: 35 }, { id: "star", name: "Star badge panda", cost: 40 }, { id: "lantern", name: "Lantern charm panda", cost: 45 }];
