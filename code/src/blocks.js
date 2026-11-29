// SPIKE Prime word blocks (SPIKE App 3 wording) for Blockly, with JavaScript (runs in the simulator)
// and SPIKE 3 Python generators.
import * as Blockly from "blockly/core";
import { javascriptGenerator as JS, Order } from "blockly/javascript";
import { pythonGenerator as PY, Order as PO } from "blockly/python";
import { HELP, GROUPS } from "./help.js";

export const COL = {
  motors: "#0090f5", movement: "#ff4ccd", light: "#9966ff", sound: "#cf63cf", events: "#ffbf00",
  control: "#ffab19", sensors: "#4cbfe6", operators: "#59c059", variables: "#ff8c1a",
};

// ---------------------------------------------------------------- ports (filled from the robot)
export const robotPorts = {}; // { A: "distance sensor", E: "medium motor", ... }
const KIND = { motor: /motor/, color: /colour/, distance: /distance/, force: /force/ };
export function portOptions(kind) {
  const all = ["A", "B", "C", "D", "E", "F"];
  const match = all.filter((p) => robotPorts[p] && KIND[kind] && KIND[kind].test(robotPorts[p]));
  const order = [...match, ...all.filter((p) => !match.includes(p))];
  return order.map((p) => [p, p]);
}
export function pairOptions() {
  const motors = ["A", "B", "C", "D", "E", "F"].filter((p) => /motor/.test(robotPorts[p] || ""));
  const pairs = [];
  if (motors.length >= 2) pairs.push(motors.slice(0, 2).join("+"), motors.slice(0, 2).reverse().join("+"));
  for (const p of ["A+B", "C+D", "E+F", "B+A", "D+C", "F+E", "A+E", "B+F"]) if (!pairs.includes(p)) pairs.push(p);
  return pairs.map((p) => [p, p]);
}
class FieldPort extends Blockly.FieldDropdown {
  constructor(kind) { super(() => portOptions(kind)); this.kind = kind; }
  static fromJson(o) { return new FieldPort(o.kind); }
}
class FieldPair extends Blockly.FieldDropdown {
  constructor() { super(() => pairOptions()); }
  static fromJson() { return new FieldPair(); }
}
Blockly.fieldRegistry.register("field_port", FieldPort);
Blockly.fieldRegistry.register("field_pair", FieldPair);

export const COLORS = [["⚫ black", "black"], ["🟣 magenta", "magenta"], ["🔵 blue", "blue"], ["🩵 azure", "azure"], ["🟢 green", "green"], ["🟡 yellow", "yellow"], ["🔴 red", "red"], ["⚪ white", "white"], ["⭕ no color", "none"]];
export const IMAGES = [["🙂 happy", "HAPPY"], ["🙁 sad", "SAD"], ["♥ heart", "HEART"], ["✔ yes", "YES"], ["✖ no", "NO"], ["⬆ arrow up", "ARROW_N"], ["➡ arrow right", "ARROW_E"], ["⬇ arrow down", "ARROW_S"], ["⬅ arrow left", "ARROW_W"], ["■ square", "SQUARE"], ["▲ triangle", "TRIANGLE"], ["😮 surprised", "SURPRISED"], ["🙃 silly", "SILLY"]];
const PORT = (kind) => ({ type: "field_port", name: "PORT", kind });
const NUM = (name) => ({ type: "input_value", name, check: ["Number", "String"] });
const BOOL = (name) => ({ type: "input_value", name, check: "Boolean" });
const DD = (name, options) => ({ type: "field_dropdown", name, options });
const UNITS_MOVE = [["cm", "cm"], ["in", "in"], ["rotations", "rotations"], ["degrees", "degrees"], ["seconds", "seconds"]];

// ---------------------------------------------------------------- block definitions
const defs = [];
function def(type, cat, message, args = [], o = {}) {
  defs.push({ type, cat, message, args, ...o });
}
// Motors
def("spike_motor_run_for", "motors", "%1 run %2 for %3 %4", [PORT("motor"), DD("DIR", [["↻ clockwise", "cw"], ["↺ counterclockwise", "ccw"]]), NUM("AMOUNT"), DD("UNIT", [["rotations", "rotations"], ["degrees", "degrees"], ["seconds", "seconds"]])], { shadows: { AMOUNT: 1 } });
def("spike_motor_goto", "motors", "%1 go %2 to position %3", [PORT("motor"), DD("DIR", [["shortest path", "shortest"], ["↻ clockwise", "cw"], ["↺ counterclockwise", "ccw"]]), NUM("POS")], { shadows: { POS: 0 } });
def("spike_motor_start", "motors", "%1 start motor %2", [PORT("motor"), DD("DIR", [["↻ clockwise", "cw"], ["↺ counterclockwise", "ccw"]])]);
def("spike_motor_stop", "motors", "%1 stop motor", [PORT("motor")]);
def("spike_motor_set_speed", "motors", "%1 set speed to %2 %%", [PORT("motor"), NUM("SPEED")], { shadows: { SPEED: 75 } });
def("spike_motor_position", "motors", "%1 position", [PORT("motor")], { output: "Number" });
def("spike_motor_speed", "motors", "%1 speed", [PORT("motor")], { output: "Number" });
// Movement
def("spike_move_for", "movement", "move %1 for %2 %3", [DD("DIR", [["⬆ forward", "fwd"], ["⬇ back", "back"]]), NUM("AMOUNT"), DD("UNIT", UNITS_MOVE)], { shadows: { AMOUNT: 10 } });
def("spike_move_steer_for", "movement", "move ↻ %1 for %2 %3", [NUM("STEER"), NUM("AMOUNT"), DD("UNIT", UNITS_MOVE)], { shadows: { STEER: 30, AMOUNT: 10 } });
def("spike_start_moving", "movement", "start moving %1", [DD("DIR", [["⬆ forward", "fwd"], ["⬇ back", "back"]])]);
def("spike_start_moving_steer", "movement", "start moving ↻ %1", [NUM("STEER")], { shadows: { STEER: 30 } });
def("spike_stop_moving", "movement", "stop moving");
def("spike_move_speed", "movement", "set movement speed to %1 %%", [NUM("SPEED")], { shadows: { SPEED: 50 } });
def("spike_move_pair", "movement", "set movement motors to %1", [{ type: "field_pair", name: "PAIR" }]);
def("spike_move_rotation", "movement", "set 1 motor rotation to %1 %2 moved", [NUM("DIST"), DD("UNIT", [["cm", "cm"], ["in", "in"]])], { shadows: { DIST: 17.5 } });
// Light
def("spike_light_image_for", "light", "turn on %1 for %2 seconds", [DD("IMAGE", IMAGES), NUM("SECS")], { shadows: { SECS: 2 } });
def("spike_light_image", "light", "turn on %1", [DD("IMAGE", IMAGES)]);
def("spike_light_write", "light", "write %1", [NUM("TEXT")], { shadows: { TEXT: "Hello" } });
def("spike_light_off", "light", "turn off pixels");
def("spike_light_brightness", "light", "set pixel brightness to %1 %%", [NUM("B")], { shadows: { B: 75 } });
def("spike_light_pixel", "light", "set pixel %1 , %2 to %3 %%", [NUM("X"), NUM("Y"), NUM("B")], { shadows: { X: 1, Y: 1, B: 100 } });
def("spike_center_light", "light", "set Center Button light to %1", [DD("COLOR", COLORS.filter(([, v]) => v !== "none" && v !== "black").concat([["off", "off"]]))]);
// Sound
def("spike_beep_for", "sound", "play beep %1 for %2 seconds", [NUM("NOTE"), NUM("SECS")], { shadows: { NOTE: 60, SECS: 0.2 } });
def("spike_beep_start", "sound", "start playing beep %1", [NUM("NOTE")], { shadows: { NOTE: 60 } });
def("spike_sound_stop", "sound", "stop all sounds");
// Events
def("spike_when_start", "events", "when program starts", [], { hat: true });
def("spike_when_color", "events", "when %1 is color %2", [PORT("color"), DD("COLOR", COLORS)], { hat: true });
def("spike_when_force", "events", "when %1 is %2", [PORT("force"), DD("STATE", [["pressed", "pressed"], ["hard-pressed", "hard"], ["released", "released"]])], { hat: true });
def("spike_when_distance", "events", "when %1 is %2 %3 %4", [PORT("distance"), DD("OP", [["closer than", "lt"], ["farther than", "gt"], ["exactly at", "eq"]]), NUM("VALUE"), DD("UNIT", [["cm", "cm"], ["%", "pct"], ["in", "in"]])], { hat: true, shadows: { VALUE: 15 } });
def("spike_when_timer", "events", "when timer > %1", [NUM("VALUE")], { hat: true, shadows: { VALUE: 5 } });
// Control
def("spike_wait", "control", "wait %1 seconds", [NUM("SECS")], { shadows: { SECS: 1 } });
def("spike_repeat", "control", "repeat %1 %2 %3", [NUM("TIMES"), { type: "input_dummy" }, { type: "input_statement", name: "DO" }], { shadows: { TIMES: 10 } });
def("spike_forever", "control", "forever %1 %2", [{ type: "input_dummy" }, { type: "input_statement", name: "DO" }], { last: true });
def("spike_if", "control", "if %1 then %2 %3", [BOOL("COND"), { type: "input_dummy" }, { type: "input_statement", name: "DO" }]);
def("spike_ifelse", "control", "if %1 then %2 %3 else %4 %5", [BOOL("COND"), { type: "input_dummy" }, { type: "input_statement", name: "DO" }, { type: "input_dummy" }, { type: "input_statement", name: "ELSE" }]);
def("spike_wait_until", "control", "wait until %1", [BOOL("COND")]);
def("spike_repeat_until", "control", "repeat until %1 %2 %3", [BOOL("COND"), { type: "input_dummy" }, { type: "input_statement", name: "DO" }]);
def("spike_stop", "control", "stop %1", [DD("WHAT", [["all", "all"], ["and exit program", "exit"], ["this stack", "stack"]])], { last: true });
// Sensors
def("spike_is_color", "sensors", "is %1 color %2 ?", [PORT("color"), DD("COLOR", COLORS)], { output: "Boolean" });
def("spike_color", "sensors", "%1 color", [PORT("color")], { output: "String" });
def("spike_reflected", "sensors", "%1 reflected light", [PORT("color")], { output: "Number" });
def("spike_is_reflected", "sensors", "is %1 reflected light %2 %3 % ?", [PORT("color"), DD("OP", [["<", "lt"], [">", "gt"], ["=", "eq"]]), NUM("VALUE")], { output: "Boolean", shadows: { VALUE: 50 } });
def("spike_is_force", "sensors", "is %1 %2 ?", [PORT("force"), DD("STATE", [["pressed", "pressed"], ["hard-pressed", "hard"], ["released", "released"]])], { output: "Boolean" });
def("spike_force", "sensors", "%1 pressure in %2", [PORT("force"), DD("UNIT", [["%", "pct"], ["newtons", "n"]])], { output: "Number" });
def("spike_is_distance", "sensors", "is %1 %2 %3 %4 ?", [PORT("distance"), DD("OP", [["closer than", "lt"], ["farther than", "gt"], ["exactly at", "eq"]]), NUM("VALUE"), DD("UNIT", [["cm", "cm"], ["%", "pct"], ["in", "in"]])], { output: "Boolean", shadows: { VALUE: 15 } });
def("spike_distance", "sensors", "%1 distance in %2", [PORT("distance"), DD("UNIT", [["cm", "cm"], ["%", "pct"], ["in", "in"]])], { output: "Number" });
def("spike_angle", "sensors", "%1 angle", [DD("AXIS", [["yaw", "yaw"], ["pitch", "pitch"], ["roll", "roll"]])], { output: "Number" });
def("spike_set_yaw", "sensors", "set yaw angle to 0");
def("spike_timer", "sensors", "timer", [], { output: "Number" });
def("spike_reset_timer", "sensors", "reset timer");
// Operators
for (const [t, sym] of [["add", "+"], ["sub", "-"], ["mul", "*"], ["div", "/"]]) def(`spike_op_${t}`, "operators", `%1 ${sym} %2`, [NUM("A"), NUM("B")], { output: "Number", shadows: { A: "", B: "" }, inline: true });
def("spike_op_random", "operators", "pick random %1 to %2", [NUM("A"), NUM("B")], { output: "Number", shadows: { A: 1, B: 10 } });
for (const [t, sym] of [["gt", ">"], ["lt", "<"], ["eq", "="]]) def(`spike_op_${t}`, "operators", `%1 ${sym} %2`, [NUM("A"), NUM("B")], { output: "Boolean", shadows: { A: "", B: 50 } });
def("spike_op_and", "operators", "%1 and %2", [BOOL("A"), BOOL("B")], { output: "Boolean" });
def("spike_op_or", "operators", "%1 or %2", [BOOL("A"), BOOL("B")], { output: "Boolean" });
def("spike_op_not", "operators", "not %1", [BOOL("A")], { output: "Boolean" });
def("spike_op_join", "operators", "join %1 %2", [NUM("A"), NUM("B")], { output: "String", shadows: { A: "apple ", B: "banana" } });
def("spike_op_mod", "operators", "%1 mod %2", [NUM("A"), NUM("B")], { output: "Number", shadows: { A: "", B: "" } });
def("spike_op_round", "operators", "round %1", [NUM("A")], { output: "Number", shadows: { A: "" } });
def("spike_op_math", "operators", "%1 of %2", [DD("FN", [["abs", "abs"], ["floor", "floor"], ["ceiling", "ceil"], ["sqrt", "sqrt"], ["sin", "sin"], ["cos", "cos"], ["tan", "tan"]]), NUM("A")], { output: "Number", shadows: { A: "" } });

export const BLOCKS = defs;
for (const d of defs) {
  Blockly.Blocks[d.type] = {
    init() {
      const json = { message0: d.message, args0: d.args, colour: COL[d.cat], inputsInline: true, tooltip: "" };
      if (d.output) json.output = d.output;
      else { if (!d.hat) json.previousStatement = null; if (!d.last) json.nextStatement = null; }
      if (HELP[d.type]) json.tooltip = HELP[d.type][0] + "\n(Right-click → 'What does this block do?' for an example.)";
      this.jsonInit(json);
      if (d.hat) this.hat = "cap";
    },
  };
}

// toolbox XML-ish JSON with shadow values
function shadowFor(v) {
  if (v === "" || typeof v === "number") return { shadow: { type: "math_number", fields: { NUM: v === "" ? 0 : v } } };
  return { shadow: { type: "text", fields: { TEXT: v } } };
}
export function toolbox() {
  const cats = [["Motors", "motors"], ["Movement", "movement"], ["Light", "light"], ["Sound", "sound"], ["Events", "events"], ["Control", "control"], ["Sensors", "sensors"], ["Operators", "operators"]];
  // a short "what this group is for" at the top of each group, wrapped to fit the flyout
  const wrap = (t, n = 46) => { const out = []; let line = ""; for (const w of t.split(" ")) { if ((line + " " + w).trim().length > n) { out.push(line.trim()); line = w; } else line += " " + w; } if (line.trim()) out.push(line.trim()); return out; };
  const labels = (key) => wrap(GROUPS[key][1]).map((text) => ({ kind: "label", text, "web-class": "grouplabel" }));
  const contents = cats.map(([name, key]) => ({
    kind: "category", name, colour: COL[key],
    contents: [...labels(key), ...defs.filter((d) => d.cat === key).map((d) => {
      const inputs = {};
      for (const [k, v] of Object.entries(d.shadows || {})) inputs[k] = shadowFor(v);
      for (const a of d.args) if (a.type === "input_value" && !inputs[a.name] && a.check !== "Boolean") inputs[a.name] = shadowFor(0);
      return { kind: "block", type: d.type, inputs };
    })],
  }));
  contents.push({ kind: "category", name: "Variables", colour: COL.variables, custom: "VARIABLE" });
  return { kind: "categoryToolbox", contents };
}

// ---------------------------------------------------------------- JavaScript (runs in the simulator)
const v = (b, n, o = Order.NONE) => JS.valueToCode(b, n, o) || "0";
const q = (s) => JSON.stringify(s);
const st = (b, n) => JS.statementToCode(b, n);
const G = {
  spike_motor_run_for: (b) => `await api.motorRunFor(${q(b.getFieldValue("PORT"))}, ${q(b.getFieldValue("DIR"))}, ${v(b, "AMOUNT")}, ${q(b.getFieldValue("UNIT"))});\n`,
  spike_motor_goto: (b) => `await api.motorGoTo(${q(b.getFieldValue("PORT"))}, ${q(b.getFieldValue("DIR"))}, ${v(b, "POS")});\n`,
  spike_motor_start: (b) => `api.motorStart(${q(b.getFieldValue("PORT"))}, ${q(b.getFieldValue("DIR"))});\n`,
  spike_motor_stop: (b) => `api.motorStop(${q(b.getFieldValue("PORT"))});\n`,
  spike_motor_set_speed: (b) => `api.motorSetSpeed(${q(b.getFieldValue("PORT"))}, ${v(b, "SPEED")});\n`,
  spike_motor_position: (b) => [`api.motorPosition(${q(b.getFieldValue("PORT"))})`, Order.FUNCTION_CALL],
  spike_motor_speed: (b) => [`api.motorSpeed(${q(b.getFieldValue("PORT"))})`, Order.FUNCTION_CALL],
  spike_move_for: (b) => `await api.moveFor(${b.getFieldValue("DIR") === "back" ? -1 : 1}, 0, ${v(b, "AMOUNT")}, ${q(b.getFieldValue("UNIT"))});\n`,
  spike_move_steer_for: (b) => `await api.moveFor(1, ${v(b, "STEER")}, ${v(b, "AMOUNT")}, ${q(b.getFieldValue("UNIT"))});\n`,
  spike_start_moving: (b) => `api.startMoving(${b.getFieldValue("DIR") === "back" ? -1 : 1}, 0);\n`,
  spike_start_moving_steer: (b) => `api.startMoving(1, ${v(b, "STEER")});\n`,
  spike_stop_moving: () => `api.stopMoving();\n`,
  spike_move_speed: (b) => `api.setMoveSpeed(${v(b, "SPEED")});\n`,
  spike_move_pair: (b) => `api.setMovePair(${q(b.getFieldValue("PAIR"))});\n`,
  spike_move_rotation: (b) => `api.setRotation(${v(b, "DIST")}, ${q(b.getFieldValue("UNIT"))});\n`,
  spike_light_image_for: (b) => `await api.image(${q(b.getFieldValue("IMAGE"))}, ${v(b, "SECS")});\n`,
  spike_light_image: (b) => `api.image(${q(b.getFieldValue("IMAGE"))});\n`,
  spike_light_write: (b) => `api.write(${v(b, "TEXT")});\n`,
  spike_light_off: () => `api.pixelsOff();\n`,
  spike_light_brightness: (b) => `api.brightness(${v(b, "B")});\n`,
  spike_light_pixel: (b) => `api.pixel(${v(b, "X")}, ${v(b, "Y")}, ${v(b, "B")});\n`,
  spike_center_light: (b) => `api.centerLight(${q(b.getFieldValue("COLOR"))});\n`,
  spike_beep_for: (b) => `await api.beep(${v(b, "NOTE")}, ${v(b, "SECS")});\n`,
  spike_beep_start: (b) => `api.beep(${v(b, "NOTE")}, null);\n`,
  spike_sound_stop: () => `api.soundStop();\n`,
  spike_wait: (b) => `await api.wait(${v(b, "SECS")});\n`,
  spike_repeat: (b) => `for (let i${b.id.replace(/\W/g, "")} = 0, n = Math.round(${v(b, "TIMES")}); i${b.id.replace(/\W/g, "")} < n; i${b.id.replace(/\W/g, "")}++) {\n${st(b, "DO")}  await api.loop();\n}\n`,
  spike_forever: (b) => `while (true) {\n${st(b, "DO")}  await api.loop();\n}\n`,
  spike_if: (b) => `if (${v(b, "COND") === "0" ? "false" : v(b, "COND")}) {\n${st(b, "DO")}}\n`,
  spike_ifelse: (b) => `if (${v(b, "COND") === "0" ? "false" : v(b, "COND")}) {\n${st(b, "DO")}} else {\n${st(b, "ELSE")}}\n`,
  spike_wait_until: (b) => `await api.waitUntil(() => ${v(b, "COND") === "0" ? "false" : v(b, "COND")});\n`,
  spike_repeat_until: (b) => `while (!(${v(b, "COND") === "0" ? "false" : v(b, "COND")})) {\n${st(b, "DO")}  await api.loop();\n}\n`,
  spike_stop: (b) => b.getFieldValue("WHAT") === "stack" ? `return;\n` : `api.stopAll(${q(b.getFieldValue("WHAT"))});\n`,
  spike_is_color: (b) => [`(api.color(${q(b.getFieldValue("PORT"))}) === ${q(b.getFieldValue("COLOR"))})`, Order.EQUALITY],
  spike_color: (b) => [`api.color(${q(b.getFieldValue("PORT"))})`, Order.FUNCTION_CALL],
  spike_reflected: (b) => [`api.reflected(${q(b.getFieldValue("PORT"))})`, Order.FUNCTION_CALL],
  spike_is_reflected: (b) => [`api.compare(api.reflected(${q(b.getFieldValue("PORT"))}), ${q(b.getFieldValue("OP"))}, ${v(b, "VALUE")})`, Order.FUNCTION_CALL],
  spike_is_force: (b) => [`api.isForce(${q(b.getFieldValue("PORT"))}, ${q(b.getFieldValue("STATE"))})`, Order.FUNCTION_CALL],
  spike_force: (b) => [`api.force(${q(b.getFieldValue("PORT"))}, ${q(b.getFieldValue("UNIT"))})`, Order.FUNCTION_CALL],
  spike_is_distance: (b) => [`api.compare(api.distance(${q(b.getFieldValue("PORT"))}, ${q(b.getFieldValue("UNIT"))}), ${q(b.getFieldValue("OP"))}, ${v(b, "VALUE")}, true)`, Order.FUNCTION_CALL],
  spike_distance: (b) => [`api.distance(${q(b.getFieldValue("PORT"))}, ${q(b.getFieldValue("UNIT"))})`, Order.FUNCTION_CALL],
  spike_angle: (b) => [`api.angle(${q(b.getFieldValue("AXIS"))})`, Order.FUNCTION_CALL],
  spike_set_yaw: () => `api.setYaw();\n`,
  spike_timer: () => [`api.timer()`, Order.FUNCTION_CALL],
  spike_reset_timer: () => `api.resetTimer();\n`,
  spike_op_add: (b) => [`(Number(${v(b, "A", Order.ADDITION)}) + Number(${v(b, "B", Order.ADDITION)}))`, Order.ADDITION],
  spike_op_sub: (b) => [`(${v(b, "A", Order.SUBTRACTION)} - ${v(b, "B", Order.SUBTRACTION)})`, Order.SUBTRACTION],
  spike_op_mul: (b) => [`(${v(b, "A", Order.MULTIPLICATION)} * ${v(b, "B", Order.MULTIPLICATION)})`, Order.MULTIPLICATION],
  spike_op_div: (b) => [`(${v(b, "A", Order.DIVISION)} / ${v(b, "B", Order.DIVISION)})`, Order.DIVISION],
  spike_op_random: (b) => [`api.random(${v(b, "A")}, ${v(b, "B")})`, Order.FUNCTION_CALL],
  spike_op_gt: (b) => [`(Number(${v(b, "A")}) > Number(${v(b, "B")}))`, Order.RELATIONAL],
  spike_op_lt: (b) => [`(Number(${v(b, "A")}) < Number(${v(b, "B")}))`, Order.RELATIONAL],
  spike_op_eq: (b) => [`api.equal(${v(b, "A")}, ${v(b, "B")})`, Order.FUNCTION_CALL],
  spike_op_and: (b) => [`(${v(b, "A", Order.LOGICAL_AND) === "0" ? "false" : v(b, "A", Order.LOGICAL_AND)} && ${v(b, "B", Order.LOGICAL_AND) === "0" ? "false" : v(b, "B", Order.LOGICAL_AND)})`, Order.LOGICAL_AND],
  spike_op_or: (b) => [`(${v(b, "A", Order.LOGICAL_OR) === "0" ? "false" : v(b, "A", Order.LOGICAL_OR)} || ${v(b, "B", Order.LOGICAL_OR) === "0" ? "false" : v(b, "B", Order.LOGICAL_OR)})`, Order.LOGICAL_OR],
  spike_op_not: (b) => [`!(${v(b, "A") === "0" ? "false" : v(b, "A")})`, Order.LOGICAL_NOT],
  spike_op_join: (b) => [`(String(${v(b, "A")}) + String(${v(b, "B")}))`, Order.ADDITION],
  spike_op_mod: (b) => [`api.mod(${v(b, "A")}, ${v(b, "B")})`, Order.FUNCTION_CALL],
  spike_op_round: (b) => [`Math.round(${v(b, "A")})`, Order.FUNCTION_CALL],
  spike_op_math: (b) => [`api.math(${q(b.getFieldValue("FN"))}, ${v(b, "A")})`, Order.FUNCTION_CALL],
};
for (const [k, f] of Object.entries(G)) JS.forBlock[k] = f;
// statements check for Stop between blocks
JS.STATEMENT_PREFIX = "api.check();\n";

const HATS = ["spike_when_start", "spike_when_color", "spike_when_force", "spike_when_distance", "spike_when_timer"];
/** Build the runnable program: { starts: [async fn], events: [{ cond, body }] } source text */
export function toJS(ws) {
  JS.init(ws);
  const parts = [];
  for (const top of ws.getTopBlocks(true)) {
    if (!HATS.includes(top.type)) continue;
    const body = JS.blockToCode(top.getNextBlock() || null) || "";
    const fn = `async () => {\n${typeof body === "string" ? body : ""}}`;
    const p = (n) => q(top.getFieldValue(n));
    let cond = null;
    if (top.type === "spike_when_color") cond = `() => api.color(${p("PORT")}) === ${p("COLOR")}`;
    if (top.type === "spike_when_force") cond = `() => api.isForce(${p("PORT")}, ${p("STATE")})`;
    if (top.type === "spike_when_distance") cond = `() => api.compare(api.distance(${p("PORT")}, ${p("UNIT")}), ${p("OP")}, ${v(top, "VALUE")}, true)`;
    if (top.type === "spike_when_timer") cond = `() => api.timer() > ${v(top, "VALUE")}`;
    parts.push(cond ? `program.events.push({ cond: ${cond}, body: ${fn} });` : `program.starts.push(${fn});`);
  }
  const vars = ws.getAllVariables().map((x) => JS.getVariableName(x.getId()));
  return `${vars.length ? `let ${vars.map((x) => `${x} = 0`).join(", ")};\n` : ""}const program = { starts: [], events: [] };\n${parts.join("\n")}\nreturn program;`;
}

// ---------------------------------------------------------------- SPIKE 3 Python
const pv = (b, n, o = PO.NONE) => PY.valueToCode(b, n, o) || "0";
const pst = (b, n) => PY.statementToCode(b, n) || PY.INDENT + "pass\n";
const pp = (b) => `port.${b.getFieldValue("PORT")}`;
const used = new Set();
const use = (m) => used.add(m);
const MAXV = 1110; // deg/s at 100 % (Medium Motor)
const pct2v = (s) => (/^-?\d+(\.\d+)?$/.test(s) ? String(Math.round(Number(s) * MAXV / 100)) : `int(${s} * ${MAXV / 100})`);
const dist2deg = (amount, unit) => ({ cm: `int(${amount} / cm_per_rotation * 360)`, in: `int(${amount} * 2.54 / cm_per_rotation * 360)`, rotations: `int(${amount} * 360)`, degrees: `int(${amount})` }[unit]);
const PG = {
  spike_motor_run_for: (b) => { use("motor"); const dir = b.getFieldValue("DIR") === "ccw" ? "-" : ""; const u = b.getFieldValue("UNIT"), a = pv(b, "AMOUNT");
    return u === "seconds" ? `await motor.run_for_time(${pp(b)}, int(${a} * 1000), ${dir}motor_speed["${b.getFieldValue("PORT")}"])\n`
      : `await motor.run_for_degrees(${pp(b)}, ${u === "rotations" ? `int(${a} * 360)` : `int(${a})`}, ${dir}motor_speed["${b.getFieldValue("PORT")}"])\n`; },
  spike_motor_goto: (b) => { use("motor"); return `await motor.run_to_absolute_position(${pp(b)}, int(${pv(b, "POS")}), motor_speed["${b.getFieldValue("PORT")}"], direction=motor.${{ shortest: "SHORTEST_PATH", cw: "CLOCKWISE", ccw: "COUNTERCLOCKWISE" }[b.getFieldValue("DIR")]})\n`; },
  spike_motor_start: (b) => { use("motor"); return `motor.run(${pp(b)}, ${b.getFieldValue("DIR") === "ccw" ? "-" : ""}motor_speed["${b.getFieldValue("PORT")}"])\n`; },
  spike_motor_stop: (b) => { use("motor"); return `motor.stop(${pp(b)})\n`; },
  spike_motor_set_speed: (b) => `motor_speed["${b.getFieldValue("PORT")}"] = ${pct2v(pv(b, "SPEED"))}\n`,
  spike_motor_position: (b) => { use("motor"); return [`motor.relative_position(${pp(b)})`, PO.FUNCTION_CALL]; },
  spike_motor_speed: (b) => { use("motor"); return [`motor.velocity(${pp(b)})`, PO.FUNCTION_CALL]; },
  spike_move_for: (b) => { use("motor_pair"); const back = b.getFieldValue("DIR") === "back" ? "-" : ""; const u = b.getFieldValue("UNIT"), a = pv(b, "AMOUNT");
    return u === "seconds" ? `await motor_pair.move_for_time(motor_pair.PAIR_1, int(${a} * 1000), 0, velocity=${back}move_speed)\n`
      : `await motor_pair.move_for_degrees(motor_pair.PAIR_1, ${dist2deg(a, u)}, 0, velocity=${back}move_speed)\n`; },
  spike_move_steer_for: (b) => { use("motor_pair"); const u = b.getFieldValue("UNIT"), a = pv(b, "AMOUNT");
    return u === "seconds" ? `await motor_pair.move_for_time(motor_pair.PAIR_1, int(${a} * 1000), int(${pv(b, "STEER")}), velocity=move_speed)\n`
      : `await motor_pair.move_for_degrees(motor_pair.PAIR_1, ${dist2deg(a, u)}, int(${pv(b, "STEER")}), velocity=move_speed)\n`; },
  spike_start_moving: (b) => { use("motor_pair"); return `motor_pair.move(motor_pair.PAIR_1, 0, velocity=${b.getFieldValue("DIR") === "back" ? "-" : ""}move_speed)\n`; },
  spike_start_moving_steer: (b) => { use("motor_pair"); return `motor_pair.move(motor_pair.PAIR_1, int(${pv(b, "STEER")}), velocity=move_speed)\n`; },
  spike_stop_moving: () => { use("motor_pair"); return `motor_pair.stop(motor_pair.PAIR_1)\n`; },
  spike_move_speed: (b) => `move_speed = ${pct2v(pv(b, "SPEED"))}\n`,
  spike_move_pair: (b) => { use("motor_pair"); const [l, r] = b.getFieldValue("PAIR").split("+"); return `motor_pair.pair(motor_pair.PAIR_1, port.${l}, port.${r})\n`; },
  spike_move_rotation: (b) => `cm_per_rotation = ${b.getFieldValue("UNIT") === "in" ? `${pv(b, "DIST")} * 2.54` : pv(b, "DIST")}\n`,
  spike_light_image_for: (b) => { use("light_matrix"); return `light_matrix.show_image(light_matrix.IMAGE_${b.getFieldValue("IMAGE")})\nawait runloop.sleep_ms(int(${pv(b, "SECS")} * 1000))\nlight_matrix.clear()\n`; },
  spike_light_image: (b) => { use("light_matrix"); return `light_matrix.show_image(light_matrix.IMAGE_${b.getFieldValue("IMAGE")})\n`; },
  spike_light_write: (b) => { use("light_matrix"); return `light_matrix.write(str(${pv(b, "TEXT")}))\n`; },
  spike_light_off: () => { use("light_matrix"); return `light_matrix.clear()\n`; },
  spike_light_brightness: (b) => `pixel_brightness = int(${pv(b, "B")})\n`,
  spike_light_pixel: (b) => { use("light_matrix"); return `light_matrix.set_pixel(int(${pv(b, "X")}) - 1, int(${pv(b, "Y")}) - 1, int(${pv(b, "B")}))\n`; },
  spike_center_light: (b) => { use("light"); use("color"); const c = b.getFieldValue("COLOR"); return c === "off" ? `light.color(light.POWER, color.BLACK)\n` : `light.color(light.POWER, color.${c.toUpperCase()})\n`; },
  spike_beep_for: (b) => { use("sound"); return `await sound.beep(int(440 * 2 ** ((${pv(b, "NOTE")} - 69) / 12)), int(${pv(b, "SECS")} * 1000), 100)\n`; },
  spike_beep_start: (b) => { use("sound"); return `sound.beep(int(440 * 2 ** ((${pv(b, "NOTE")} - 69) / 12)), 60000, 100)\n`; },
  spike_sound_stop: () => { use("sound"); return `sound.stop()\n`; },
  spike_wait: (b) => `await runloop.sleep_ms(int(${pv(b, "SECS")} * 1000))\n`,
  spike_repeat: (b) => `for _ in range(int(${pv(b, "TIMES")})):\n${pst(b, "DO")}`,
  spike_forever: (b) => `while True:\n${pst(b, "DO")}`,
  spike_if: (b) => `if ${pv(b, "COND") === "0" ? "False" : pv(b, "COND")}:\n${pst(b, "DO")}`,
  spike_ifelse: (b) => `if ${pv(b, "COND") === "0" ? "False" : pv(b, "COND")}:\n${pst(b, "DO")}else:\n${pst(b, "ELSE")}`,
  spike_wait_until: (b) => `await runloop.until(lambda: ${pv(b, "COND") === "0" ? "False" : pv(b, "COND")})\n`,
  spike_repeat_until: (b) => `while not (${pv(b, "COND") === "0" ? "False" : pv(b, "COND")}):\n${pst(b, "DO")}`,
  spike_stop: (b) => (b.getFieldValue("WHAT") === "stack" ? "return\n" : "raise SystemExit\n"),
  spike_is_color: (b) => { use("color_sensor"); use("color"); return [`color_sensor.color(${pp(b)}) == color.${b.getFieldValue("COLOR") === "none" ? "UNKNOWN" : b.getFieldValue("COLOR").toUpperCase()}`, PO.RELATIONAL]; },
  spike_color: (b) => { use("color_sensor"); return [`color_sensor.color(${pp(b)})`, PO.FUNCTION_CALL]; },
  spike_reflected: (b) => { use("color_sensor"); return [`color_sensor.reflection(${pp(b)})`, PO.FUNCTION_CALL]; },
  spike_is_reflected: (b) => { use("color_sensor"); return [`color_sensor.reflection(${pp(b)}) ${{ lt: "<", gt: ">", eq: "==" }[b.getFieldValue("OP")]} ${pv(b, "VALUE")}`, PO.RELATIONAL]; },
  spike_is_force: (b) => { use("force_sensor"); const s = b.getFieldValue("STATE"); return [s === "released" ? `not force_sensor.pressed(${pp(b)})` : s === "hard" ? `force_sensor.force(${pp(b)}) > 90` : `force_sensor.pressed(${pp(b)})`, PO.LOGICAL_NOT]; },
  spike_force: (b) => { use("force_sensor"); return [b.getFieldValue("UNIT") === "n" ? `force_sensor.force(${pp(b)}) / 10` : `force_sensor.force(${pp(b)})`, PO.MULTIPLICATIVE]; },
  spike_is_distance: (b) => { use("distance_sensor"); const u = b.getFieldValue("UNIT"); const mm = { cm: `${pv(b, "VALUE")} * 10`, in: `${pv(b, "VALUE")} * 25.4`, pct: `${pv(b, "VALUE")} * 20` }[u];
    return [`-1 < distance_sensor.distance(${pp(b)}) ${{ lt: "<", gt: ">", eq: "==" }[b.getFieldValue("OP")]} ${mm}`, PO.RELATIONAL]; },
  spike_distance: (b) => { use("distance_sensor"); const u = b.getFieldValue("UNIT"); return [`distance_sensor.distance(${pp(b)})${{ cm: " / 10", in: " / 25.4", pct: " / 20" }[u]}`, PO.MULTIPLICATIVE]; },
  spike_angle: (b) => { use("motion_sensor"); return [`motion_sensor.tilt_angles()[${{ yaw: 0, pitch: 1, roll: 2 }[b.getFieldValue("AXIS")]}] / 10`, PO.MULTIPLICATIVE]; },
  spike_set_yaw: () => { use("motion_sensor"); return `motion_sensor.reset_yaw(0)\n`; },
  spike_timer: () => { use("time"); return [`time.ticks_diff(time.ticks_ms(), timer_start) / 1000`, PO.MULTIPLICATIVE]; },
  spike_reset_timer: () => { use("time"); return `timer_start = time.ticks_ms()\n`; },
  spike_op_add: (b) => [`${pv(b, "A", PO.ADDITIVE)} + ${pv(b, "B", PO.ADDITIVE)}`, PO.ADDITIVE],
  spike_op_sub: (b) => [`${pv(b, "A", PO.ADDITIVE)} - ${pv(b, "B", PO.ADDITIVE)}`, PO.ADDITIVE],
  spike_op_mul: (b) => [`${pv(b, "A", PO.MULTIPLICATIVE)} * ${pv(b, "B", PO.MULTIPLICATIVE)}`, PO.MULTIPLICATIVE],
  spike_op_div: (b) => [`${pv(b, "A", PO.MULTIPLICATIVE)} / ${pv(b, "B", PO.MULTIPLICATIVE)}`, PO.MULTIPLICATIVE],
  spike_op_random: (b) => { use("random"); return [`random.randint(${pv(b, "A")}, ${pv(b, "B")})`, PO.FUNCTION_CALL]; },
  spike_op_gt: (b) => [`${pv(b, "A", PO.RELATIONAL)} > ${pv(b, "B", PO.RELATIONAL)}`, PO.RELATIONAL],
  spike_op_lt: (b) => [`${pv(b, "A", PO.RELATIONAL)} < ${pv(b, "B", PO.RELATIONAL)}`, PO.RELATIONAL],
  spike_op_eq: (b) => [`${pv(b, "A", PO.RELATIONAL)} == ${pv(b, "B", PO.RELATIONAL)}`, PO.RELATIONAL],
  spike_op_and: (b) => [`${pv(b, "A", PO.LOGICAL_AND)} and ${pv(b, "B", PO.LOGICAL_AND)}`, PO.LOGICAL_AND],
  spike_op_or: (b) => [`${pv(b, "A", PO.LOGICAL_OR)} or ${pv(b, "B", PO.LOGICAL_OR)}`, PO.LOGICAL_OR],
  spike_op_not: (b) => [`not ${pv(b, "A", PO.LOGICAL_NOT)}`, PO.LOGICAL_NOT],
  spike_op_join: (b) => [`str(${pv(b, "A")}) + str(${pv(b, "B")})`, PO.ADDITIVE],
  spike_op_mod: (b) => [`${pv(b, "A", PO.MULTIPLICATIVE)} % ${pv(b, "B", PO.MULTIPLICATIVE)}`, PO.MULTIPLICATIVE],
  spike_op_round: (b) => [`round(${pv(b, "A")})`, PO.FUNCTION_CALL],
  spike_op_math: (b) => { const f = b.getFieldValue("FN"); if (f === "abs") return [`abs(${pv(b, "A")})`, PO.FUNCTION_CALL]; use("math"); return [`math.${f}(${["sin", "cos", "tan"].includes(f) ? `math.radians(${pv(b, "A")})` : pv(b, "A")})`, PO.FUNCTION_CALL]; },
};
for (const [k, f] of Object.entries(PG)) PY.forBlock[k] = f;
PY.INDENT = "    ";

export function toPython(ws, defaults) {
  used.clear(); use("runloop");
  PY.init(ws);
  const funcs = [], events = [];
  let n = 0;
  const userVars = ws.getAllVariables().map((x) => PY.getVariableName(x.getId()));
  const globalsLine = `    global ${["move_speed", "cm_per_rotation", "timer_start", "pixel_brightness", ...userVars].join(", ")}\n`;
  for (const top of ws.getTopBlocks(true)) {
    if (!HATS.includes(top.type)) continue;
    const next = top.getNextBlock();
    const body = (next ? PY.blockToCode(next) : "") || "";
    const ind = PY.prefixLines(body, PY.INDENT) || `${PY.INDENT}pass\n`;
    const name = top.type === "spike_when_start" ? `main${n ? n + 1 : ""}` : `when_${top.type.replace("spike_when_", "")}_${++n}`;
    if (top.type === "spike_when_start") { funcs.push(`async def ${name}():\n${globalsLine}${ind}`); events.push(`${name}()`); n++; continue; }
    // event hats: wait for the condition, run, wait for it to end, repeat
    let cond = "False";
    const P = `port.${top.getFieldValue("PORT")}`;
    if (top.type === "spike_when_color") { use("color_sensor"); use("color"); cond = `color_sensor.color(${P}) == color.${top.getFieldValue("COLOR") === "none" ? "UNKNOWN" : top.getFieldValue("COLOR").toUpperCase()}`; }
    if (top.type === "spike_when_force") { use("force_sensor"); cond = top.getFieldValue("STATE") === "released" ? `not force_sensor.pressed(${P})` : `force_sensor.pressed(${P})`; }
    if (top.type === "spike_when_distance") { use("distance_sensor"); const u = top.getFieldValue("UNIT"), val = pv(top, "VALUE"); cond = `-1 < distance_sensor.distance(${P}) ${{ lt: "<", gt: ">", eq: "==" }[top.getFieldValue("OP")]} ${{ cm: `${val} * 10`, in: `${val} * 25.4`, pct: `${val} * 20` }[u]}`; }
    if (top.type === "spike_when_timer") { use("time"); cond = `time.ticks_diff(time.ticks_ms(), timer_start) / 1000 > ${pv(top, "VALUE")}`; }
    funcs.push(`async def ${name}():\n${globalsLine}    while True:\n        await runloop.until(lambda: ${cond})\n${PY.prefixLines(ind, PY.INDENT)}        await runloop.until(lambda: not (${cond}))\n`);
    events.push(`${name}()`);
  }
  const hub = ["port", ...["light_matrix", "sound", "motion_sensor", "light"].filter((m) => used.has(m))];
  const mods = ["runloop", "motor_pair", "motor", "color_sensor", "distance_sensor", "force_sensor", "color", "time", "random", "math"].filter((m) => used.has(m) || m === "runloop");
  if (!mods.includes("motor_pair")) mods.splice(1, 0, "motor_pair");
  const vars = ws.getAllVariables().map((x) => PY.getVariableName(x.getId()));
  const [l, r] = (defaults.pair || "A+B").split("+");
  const head = [
    "# SPIKE Prime Python (SPIKE App 3) — made from your word blocks",
    `from hub import ${hub.join(", ")}`,
    `import ${mods.join(", ")}`,
    "",
    `motor_pair.pair(motor_pair.PAIR_1, port.${l}, port.${r})`,
    `move_speed = ${Math.round(50 * MAXV / 100)}  # 50 % of full speed, in degrees per second`,
    "cm_per_rotation = 17.5",
    `motor_speed = {${["A", "B", "C", "D", "E", "F"].map((p) => `"${p}": ${Math.round(75 * MAXV / 100)}`).join(", ")}}  # 75 %`,
    ...(used.has("time") ? ["timer_start = time.ticks_ms()"] : ["timer_start = 0"]),
    "pixel_brightness = 100",
    ...vars.map((x) => `${x} = 0`),
    "",
  ];
  if (!funcs.length) return head.join("\n") + "# Add a 'when program starts' block to begin.\n";
  return head.join("\n") + funcs.join("\n") + `\nrunloop.run(${events.join(", ")})\n`;
}
