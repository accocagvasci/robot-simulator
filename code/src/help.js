// Plain-English help for every word block and colour group, with a small example program for each.
const num = (n) => ({ shadow: { type: "math_number", fields: { NUM: n } } });
const txt = (t) => ({ shadow: { type: "text", fields: { TEXT: t } } });
const B = (type, fields = {}, inputs = {}) => ({ type, fields, inputs });
const pair = () => B("spike_move_pair");
const rl = (op = "lt", v = 50) => ({ block: B("spike_is_reflected", { OP: op }, { VALUE: num(v) }) });
const dist = (v = 15) => ({ block: B("spike_is_distance", { OP: "lt", UNIT: "cm" }, { VALUE: num(v) }) });

export const GROUPS = {
  motors: ["Motors", "Turn ONE motor at a time — for arms, lifters, grabbers and spinners. Pick the motor's port (A–F) in each block."],
  movement: ["Movement", "Drive the robot. These blocks run the TWO driving motors together so the robot goes straight or turns. Start with 'set movement motors to'."],
  light: ["Light", "Show pictures, words and dots on the hub's 5 × 5 light matrix, and change the colour of the Center Button light."],
  sound: ["Sound", "Make the hub beep. Handy to hear when the robot reaches a step in your program."],
  events: ["Events", "Yellow hat blocks START a stack of blocks: when the program starts, or when a sensor sees something."],
  control: ["Control", "Wait, repeat and make decisions: wait, repeat, forever, if … then, wait until."],
  sensors: ["Sensors", "Read the colour, distance and force sensors, and the hub's own yaw angle and timer. Use them inside if, wait until and repeat until."],
  operators: ["Operators", "Maths and comparisons: + − × ÷, bigger than, smaller than, equals, and, or, not, random numbers and joining text."],
  variables: ["Variables", "Make a variable to remember a number while the program runs — like a score or a count."],
};

// [what it does, example blocks under 'when program starts' (or a whole stack for hats), tip]
export const HELP = {
  spike_motor_run_for: ["Turns one motor clockwise or counterclockwise for a number of rotations, degrees or seconds, then stops.", [B("spike_motor_run_for", { DIR: "cw", UNIT: "rotations" }, { AMOUNT: num(1) }), B("spike_motor_run_for", { DIR: "ccw", UNIT: "rotations" }, { AMOUNT: num(1) })], "1 rotation = 360 degrees."],
  spike_motor_goto: ["Turns one motor until its pointer is at a position from −180 to 180 degrees.", [B("spike_motor_goto", { DIR: "shortest" }, { POS: num(0) })], "Great for putting an arm back to its starting place."],
  spike_motor_start: ["Starts one motor turning and keeps it going until you stop it.", [B("spike_motor_start", { DIR: "cw" }), B("spike_wait", {}, { SECS: num(2) }), B("spike_motor_stop")]],
  spike_motor_stop: ["Stops one motor.", [B("spike_motor_start", { DIR: "cw" }), B("spike_wait", {}, { SECS: num(1) }), B("spike_motor_stop")]],
  spike_motor_set_speed: ["Sets how fast that motor turns in the motor blocks after it (0–100 %).", [B("spike_motor_set_speed", {}, { SPEED: num(30) }), B("spike_motor_run_for", { DIR: "cw", UNIT: "rotations" }, { AMOUNT: num(1) })]],
  spike_motor_position: ["Reports where the motor's pointer is, from −180 to 180 degrees.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_motor_position") } })]],
  spike_motor_speed: ["Reports how fast the motor is turning right now, in %.", [B("spike_motor_start", { DIR: "cw" }), B("spike_wait", {}, { SECS: num(1) }), B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_motor_speed") } })]],
  spike_move_for: ["Drives the robot forward or back for a distance (cm, inches, rotations, degrees) or for a number of seconds, then stops.", [pair(), B("spike_move_for", { DIR: "fwd", UNIT: "cm" }, { AMOUNT: num(20) }), B("spike_move_for", { DIR: "back", UNIT: "cm" }, { AMOUNT: num(20) })], "Drive the same distance back to get home."],
  spike_move_steer_for: ["Drives while steering. 0 = straight, 50 = one wheel stops (turn round it), 100 = spin on the spot. Negative numbers steer the other way.", [pair(), B("spike_move_steer_for", { UNIT: "cm" }, { STEER: num(100), AMOUNT: num(10) })], "Steering 100 for 6.5 cm turns the Driving Base about a quarter turn (90°). Change the distance until your robot turns exactly right."],
  spike_start_moving: ["Starts driving and keeps going until 'stop moving'. Use it with 'wait until' and a sensor.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: dist(10) }), B("spike_stop_moving")]],
  spike_start_moving_steer: ["Starts driving while steering and keeps going until 'stop moving'.", [pair(), B("spike_start_moving_steer", {}, { STEER: num(30) }), B("spike_wait", {}, { SECS: num(3) }), B("spike_stop_moving")]],
  spike_stop_moving: ["Stops both driving motors.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait", {}, { SECS: num(2) }), B("spike_stop_moving")]],
  spike_move_speed: ["Sets how fast the movement blocks drive (0–100 %). Slower is more exact.", [pair(), B("spike_move_speed", {}, { SPEED: num(25) }), B("spike_move_for", { DIR: "fwd", UNIT: "cm" }, { AMOUNT: num(20) })]],
  spike_move_pair: ["Tells the robot which two motors drive the wheels: the LEFT motor first, then the RIGHT. Put it at the start of every driving program.", [pair(), B("spike_move_for", { DIR: "fwd", UNIT: "cm" }, { AMOUNT: num(10) })], "If the robot drives backwards, swap the two letters."],
  spike_move_rotation: ["Tells the robot how far it goes when a wheel turns once. 17.5 cm suits the big 56 mm wheels.", [pair(), B("spike_move_rotation", { UNIT: "cm" }, { DIST: num(17.5) }), B("spike_move_for", { DIR: "fwd", UNIT: "cm" }, { AMOUNT: num(30) })]],
  spike_light_image_for: ["Shows a picture on the light matrix for some seconds, then turns it off.", [B("spike_light_image_for", { IMAGE: "HEART" }, { SECS: num(2) })]],
  spike_light_image: ["Shows a picture on the light matrix and leaves it on.", [B("spike_light_image", { IMAGE: "HAPPY" })]],
  spike_light_write: ["Scrolls letters and numbers across the light matrix.", [B("spike_light_write", {}, { TEXT: txt("Hi") })], "Put a sensor block inside to show a reading."],
  spike_light_off: ["Turns all the lights on the matrix off.", [B("spike_light_image", { IMAGE: "HAPPY" }), B("spike_wait", {}, { SECS: num(1) }), B("spike_light_off")]],
  spike_light_brightness: ["Sets how bright the matrix lights are (0–100 %).", [B("spike_light_brightness", {}, { B: num(30) }), B("spike_light_image", { IMAGE: "SQUARE" })]],
  spike_light_pixel: ["Turns on one light. Columns and rows go from 1 to 5.", [B("spike_light_pixel", {}, { X: num(3), Y: num(3), B: num(100) })]],
  spike_center_light: ["Changes the colour of the light round the hub's Center Button.", [B("spike_center_light", { COLOR: "green" })]],
  spike_beep_for: ["Plays a beep for some seconds. 60 is middle C; bigger numbers are higher notes.", [B("spike_beep_for", {}, { NOTE: num(60), SECS: num(0.2) }), B("spike_beep_for", {}, { NOTE: num(64), SECS: num(0.2) }), B("spike_beep_for", {}, { NOTE: num(67), SECS: num(0.4) })]],
  spike_beep_start: ["Starts a beep that keeps going until 'stop all sounds'.", [B("spike_beep_start", {}, { NOTE: num(72) }), B("spike_wait", {}, { SECS: num(0.5) }), B("spike_sound_stop")]],
  spike_sound_stop: ["Stops any beep that is playing.", [B("spike_beep_start", {}, { NOTE: num(72) }), B("spike_wait", {}, { SECS: num(0.5) }), B("spike_sound_stop")]],
  spike_when_start: ["Runs the blocks under it when you press Run. Every program needs one.", [B("spike_light_image", { IMAGE: "HAPPY" })]],
  spike_when_color: ["Runs the blocks under it each time the colour sensor sees that colour.", { hat: B("spike_when_color", { COLOR: "red" }), body: [B("spike_beep_for", {}, { NOTE: num(72), SECS: num(0.2) })] }, "Use it next to a 'when program starts' stack that drives the robot."],
  spike_when_force: ["Runs the blocks under it each time the force sensor is pressed (or released).", { hat: B("spike_when_force", { STATE: "pressed" }), body: [B("spike_light_image", { IMAGE: "SURPRISED" })] }],
  spike_when_distance: ["Runs the blocks under it when something comes closer than (or goes farther than) a distance.", { hat: B("spike_when_distance", { OP: "lt", UNIT: "cm" }, { VALUE: num(10) }), body: [B("spike_stop_moving"), B("spike_light_image", { IMAGE: "NO" })] }],
  spike_when_timer: ["Runs the blocks under it once the timer passes a number of seconds.", { hat: B("spike_when_timer", {}, { VALUE: num(5) }), body: [B("spike_stop_moving")] }],
  spike_wait: ["Waits for some seconds before the next block. Whatever is running keeps running.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait", {}, { SECS: num(1.5) }), B("spike_stop_moving")]],
  spike_repeat: ["Runs the blocks inside it a number of times.", [pair(), B("spike_repeat", {}, { TIMES: num(4), DO: { block: { ...B("spike_move_for", { DIR: "fwd", UNIT: "cm" }, { AMOUNT: num(20) }), next: { block: B("spike_move_steer_for", { UNIT: "cm" }, { STEER: num(100), AMOUNT: num(6.5) }) } } } })], "This drives a square: 4 sides, 4 quarter turns. On the Driving Base a spin of 6.5 cm is about a quarter turn — change it if your robot turns too far or not far enough."],
  spike_forever: ["Runs the blocks inside it again and again until you press Stop.", [pair(), B("spike_forever", {}, { DO: { block: { ...B("spike_ifelse", {}, { COND: rl("lt", 50), DO: { block: B("spike_start_moving_steer", {}, { STEER: num(40) }) }, ELSE: { block: B("spike_start_moving_steer", {}, { STEER: num(-40) }) } }) } } })], "This is a line follower: steer one way on the line, the other way off it."],
  spike_if: ["Runs the blocks inside only if the question in the hexagon is true.", [B("spike_forever", {}, { DO: { block: B("spike_if", {}, { COND: dist(10), DO: { block: B("spike_beep_for", {}, { NOTE: num(72), SECS: num(0.1) }) } }) } })]],
  spike_ifelse: ["If the question is true, runs the top blocks; if not, runs the blocks under 'else'.", [B("spike_forever", {}, { DO: { block: B("spike_ifelse", {}, { COND: rl("lt", 50), DO: { block: B("spike_center_light", { COLOR: "red" }) }, ELSE: { block: B("spike_center_light", { COLOR: "green" }) } }) } })]],
  spike_wait_until: ["Waits until the question becomes true, then goes on. Perfect with 'start moving'.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: rl("lt", 50) }), B("spike_stop_moving")], "This drives until the colour sensor reaches a black line."],
  spike_repeat_until: ["Repeats the blocks inside until the question becomes true.", [pair(), B("spike_repeat_until", {}, { COND: dist(10), DO: { block: B("spike_move_for", { DIR: "fwd", UNIT: "cm" }, { AMOUNT: num(5) }) } })]],
  spike_stop: ["Stops the program (or just this stack of blocks).", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait", {}, { SECS: num(2) }), B("spike_stop", { WHAT: "all" })]],
  spike_is_color: ["Asks: is the colour sensor seeing this colour? Answers true or false.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: { block: B("spike_is_color", { COLOR: "black" }) } }), B("spike_stop_moving")]],
  spike_color: ["Reports the colour the colour sensor sees.", [B("spike_forever", {}, { DO: { block: B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_color") } }) } })]],
  spike_reflected: ["Reports how much light bounces back to the colour sensor: about 100 % on white, under 15 % on black.", [B("spike_forever", {}, { DO: { block: B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_reflected") } }) } })], "Halfway between white and black (about 50) is a good number for line following."],
  spike_is_reflected: ["Asks: is the reflected light smaller than (or bigger than) a number? Answers true or false.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: rl("lt", 50) }), B("spike_stop_moving")]],
  spike_is_force: ["Asks: is the force sensor's button pressed? Answers true or false.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: { block: B("spike_is_force", { STATE: "pressed" }) } }), B("spike_stop_moving")], "This drives until the bumper hits something."],
  spike_force: ["Reports how hard the force sensor is pressed, in % or newtons.", [B("spike_forever", {}, { DO: { block: B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_force", { UNIT: "pct" }) } }) } })]],
  spike_is_distance: ["Asks: is something closer than (or farther than) a distance from the distance sensor? Answers true or false.", [pair(), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: dist(10) }), B("spike_stop_moving")], "This stops 10 cm before a wall."],
  spike_distance: ["Reports how far away the nearest thing in front of the distance sensor is.", [B("spike_forever", {}, { DO: { block: B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_distance", { UNIT: "cm" }) } }) } })]],
  spike_angle: ["Reports the hub's angle. Yaw = how far the robot has turned (right is positive).", [pair(), B("spike_set_yaw"), B("spike_start_moving_steer", {}, { STEER: num(100) }), B("spike_wait_until", {}, { COND: { block: B("spike_op_gt", {}, { A: { ...num(0), block: B("spike_angle", { AXIS: "yaw" }) }, B: num(90) }) } }), B("spike_stop_moving")], "This turns right until the robot has turned 90°."],
  spike_set_yaw: ["Sets the yaw angle back to 0, so you can measure the next turn from here.", [B("spike_set_yaw")]],
  spike_timer: ["Reports the seconds since the program started (or since 'reset timer').", [pair(), B("spike_reset_timer"), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: { block: B("spike_op_gt", {}, { A: { ...num(0), block: B("spike_timer") }, B: num(3) }) } }), B("spike_stop_moving")]],
  spike_reset_timer: ["Sets the timer back to 0.", [B("spike_reset_timer")]],
  spike_op_add: ["Adds two numbers.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_add", {}, { A: num(2), B: num(3) }) } })]],
  spike_op_sub: ["Takes the second number away from the first.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_sub", {}, { A: num(10), B: num(4) }) } })]],
  spike_op_mul: ["Multiplies two numbers.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_mul", {}, { A: num(6), B: num(7) }) } })]],
  spike_op_div: ["Divides the first number by the second.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_div", {}, { A: num(20), B: num(4) }) } })]],
  spike_op_random: ["Picks a random whole number between the two numbers.", [B("spike_move_pair"), B("spike_move_steer_for", { UNIT: "cm" }, { STEER: { ...num(0), block: B("spike_op_random", {}, { A: num(-100), B: num(100) }) }, AMOUNT: num(10) })], "Random turns make a wandering robot."],
  spike_op_gt: ["Asks: is the first number bigger than the second? Answers true or false.", [B("spike_forever", {}, { DO: { block: B("spike_if", {}, { COND: { block: B("spike_op_gt", {}, { A: { ...num(0), block: B("spike_reflected") }, B: num(80) }) }, DO: { block: B("spike_beep_for", {}, { NOTE: num(72), SECS: num(0.1) }) } }) } })]],
  spike_op_lt: ["Asks: is the first number smaller than the second? Answers true or false.", [B("spike_forever", {}, { DO: { block: B("spike_if", {}, { COND: { block: B("spike_op_lt", {}, { A: { ...num(0), block: B("spike_reflected") }, B: num(20) }) }, DO: { block: B("spike_beep_for", {}, { NOTE: num(60), SECS: num(0.1) }) } }) } })]],
  spike_op_eq: ["Asks: are the two the same? Answers true or false.", [B("spike_if", {}, { COND: { block: B("spike_op_eq", {}, { A: { ...num(0), block: B("spike_op_random", {}, { A: num(1), B: num(2) }) }, B: num(1) }) }, DO: { block: B("spike_light_image", { IMAGE: "YES" }) } })]],
  spike_op_and: ["True only if BOTH questions are true.", [B("spike_move_pair"), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: { block: B("spike_op_or", {}, { A: rl("lt", 30), B: dist(10) }) } }), B("spike_stop_moving")], "The example uses 'or'; 'and' works the same way but needs both."],
  spike_op_or: ["True if EITHER question is true.", [B("spike_move_pair"), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: { block: B("spike_op_or", {}, { A: rl("lt", 30), B: dist(10) }) } }), B("spike_stop_moving")], "Stops at a black line OR before a wall — whichever comes first."],
  spike_op_not: ["Turns true into false and false into true.", [B("spike_move_pair"), B("spike_start_moving", { DIR: "fwd" }), B("spike_wait_until", {}, { COND: { block: B("spike_op_not", {}, { A: { block: B("spike_is_color", { COLOR: "white" }) } }) } }), B("spike_stop_moving")], "Drives until it sees anything that isn't white."],
  spike_op_join: ["Joins two pieces of text together.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_join", {}, { A: txt("Hi "), B: txt("Sam") }) } })]],
  spike_op_mod: ["The remainder after dividing (7 mod 3 = 1). Useful for 'every 2nd time'.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_mod", {}, { A: num(7), B: num(3) }) } })]],
  spike_op_round: ["Rounds a number to the nearest whole number.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_round", {}, { A: num(3.7) }) } })]],
  spike_op_math: ["Does a maths function on a number: abs, floor, ceiling, square root, sin, cos, tan.", [B("spike_light_write", {}, { TEXT: { ...txt(""), block: B("spike_op_math", { FN: "abs" }, { A: num(-5) }) } })]],
};

/** Serialised program for a block's example (a 'when program starts' stack unless the example is a hat). */
export function exampleProgram(type) {
  const h = HELP[type]; if (!h) return null;
  const chain = (list) => { let next = null; for (const b of [...list].reverse()) { const c = JSON.parse(JSON.stringify(b)); if (next) c.next = { block: next }; next = c; } return next; };
  let top;
  if (Array.isArray(h[1])) top = { type: "spike_when_start", next: h[1].length ? { block: chain(h[1]) } : undefined };
  else { top = JSON.parse(JSON.stringify(h[1].hat)); top.next = { block: chain(h[1].body) }; }
  top.x = 20; top.y = 20;
  return { blocks: { languageVersion: 0, blocks: [top] } };
}
