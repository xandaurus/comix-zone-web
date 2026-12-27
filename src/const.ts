/** PAL Mega Drive simulation rate for this EU -50 cartridge. */
export const SIM_HZ = 50;
export const SIM_DT = 1 / SIM_HZ;
export const VIEW_W = 320;
export const VIEW_H = 224;
export const HUD_H = 36;

/**
 * Gameplay constants in panel pixels per 50 Hz tick.
 * Tuned to the Mega Drive feel: short hop, committed attacks, panel-locked camera.
 */
export const PHYS = {
  walk: 1.35,
  run: 2.55,
  crouchWalk: 0.7,
  jumpVy: -5.35,
  gravity: 0.32,
  maxFall: 6.2,
  airControl: 0.85,
  friction: 0.72,
  punchReach: 28,
  kickReach: 34,
  hurtInvuln: 40,
  planeCost: 3,
  maxHealth: 32,
};

export const ANIM = {
  idle: [173, 174, 175, 176],
  walk: [177, 178, 179, 180, 181, 182, 183, 184],
  run: [185, 186, 187, 188, 189, 190],
  crouch: [70, 71, 72],
  punch1: [49, 50, 51],
  punch2: [52, 53],
  punch3: [55, 56, 57],
  kick: [100, 101, 102, 103, 104],
  lowKick: [73, 74, 75],
  jump: [6, 7, 8, 10, 12],
  jumpKick: [232, 233, 234, 235],
  block: [58, 59],
  uppercut: [208, 209, 210, 211, 212],
  sweep: [112, 113, 114],
  ram: [224, 225, 226, 227],
  hurt: [266, 267, 268],
  down: [109, 110, 116],
  plane: [117, 118],
  paper: [592, 593, 594, 595, 596],
  arrive: [198, 199, 200, 201, 202, 203, 204, 205],
  vault: [242, 243, 244, 245, 246, 247, 248, 249, 250],
  arrowRight: 1074,
  arrowDown: 1073,
  hand: [1001, 1002, 1003, 1004, 1005, 1006, 1007],
  portrait: 1046,
  itemSlot: 1049,
  sfx: [1016, 1017, 1019, 1021, 1023],
  mutantWalk: [615, 616, 617, 618, 619, 620],
  mutantAttack: [621, 622, 623, 624],
  mutantHurt: [625, 626, 627],
  mutantFall: [628, 630, 631, 632],
  gravisWalk: [660, 661, 662, 663, 664, 665],
  gravisAttack: [645, 646, 647, 648],
  gravisHurt: [650, 651],
  gravisFall: [652, 653, 654, 655],
  strigilWalk: [512, 513, 514, 515, 516, 517, 518, 519],
  strigilAttack: [520, 521, 522, 523, 524, 525],
  strigilHurt: [527],
  strigilFall: [528, 529, 530, 531, 532],
  crate: 1088,
  barrel: 1087,
};

export type ItemId = "roadkill" | "dynamite" | "knife" | "tea" | "fist";

export const ITEM_FRAME: Record<ItemId, number> = {
  roadkill: 614,
  dynamite: 1078,
  knife: 1068,
  tea: 1067,
  fist: 1066,
};

export const ITEM_NAME: Record<ItemId, string> = {
  roadkill: "Roadkill",
  dynamite: "Динамит",
  knife: "Нож",
  tea: "Холодный чай",
  fist: "Сила кулака",
};
