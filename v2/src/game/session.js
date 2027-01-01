// Game session state machine. No Phaser, no DOM: main.js wires it to the DOM
// HUD and GameScene listens for "level" / "move" / "reject" / "hover" events.
import { applyMove, cloneState, COLOURS } from "../engine/index.js";

export class Emitter {
  constructor() { this._listeners = new Map(); }
  on(type, fn) {
    let arr = this._listeners.get(type);
    if (!arr) this._listeners.set(type, (arr = []));
    arr.push(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    const arr = this._listeners.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  emit(type, payload) {
    const arr = this._listeners.get(type);
    if (!arr) return;
    for (const fn of arr.slice()) fn(payload);
  }
}

export function colourInfo(id) {
  return COLOURS.find(c => c.id === id) || COLOURS[0];
}

export class GameSession extends Emitter {
  constructor({ save = null } = {}) {
    super();
    this.save = save;
    this.level = 1;
    this.state = null;
    this.startState = null;
    this.solution = null;
    this.params = null;
    this.undoStack = [];
    this.history = [];
    this.moves = 0;
    this.animBusy = false;
    this.loading = true;
    this.hovered = null;
    this.focusId = null;
    this.pendingConfirm = null;
    this.levelSerial = 0;
  }

  get settings() { return (this.save && this.save.settings) || {}; }

  /* True when a player tap may start a move right now. */
  get canAct() {
    return !this.loading && !this.animBusy && !!this.state && this.state.status === "playing";
  }

  /* Troupe whose preview should be drawn: hovered wins over keyboard focus. */
  previewId() {
    return this.hovered != null ? this.hovered : this.focusId;
  }

  setLoading(v) {
    this.loading = !!v;
    this.emit("state");
  }

  load(gen, level) {
    this.level = level;
    this.startState = cloneState(gen.state);
    this.state = cloneState(gen.state);
    this.solution = gen.solution ? gen.solution.slice() : null;
    this.params = gen.params || null;
    this.undoStack = [];
    this.history = [];
    this.moves = 0;
    this.animBusy = false;
    this.loading = false;
    this.hovered = null;
    this.focusId = null;
    this.pendingConfirm = null;
    this.levelSerial++;
    this.emit("level", { level, gen });
    this.emit("state");
  }

  tryMove(troupeId) {
    if (!this.canAct) return { ok: false, reason: "busy" };
    const t = this.state.troupes.find(x => x.id === troupeId);
    if (!t) return { ok: false, reason: "invalid" };

    if (t.sleepy) {
      this.emit("reject", { troupeId, reason: "sleepy", events: [{ type: "sleepy", troupeId }] });
      return { ok: false, reason: "sleepy" };
    }

    /* Confirm mode: first tap arms the troupe, second tap on it sends it. */
    if (this.settings.confirm && this.pendingConfirm !== troupeId) {
      this.pendingConfirm = troupeId;
      this.emit("confirm", { troupeId });
      return { ok: false, reason: "confirm" };
    }
    this.pendingConfirm = null;

    const res = applyMove(this.state, troupeId);
    if (res.result === "blocked" || res.result === "noMat" || res.result === "sleepy" || res.result === "invalid") {
      this.emit("reject", { troupeId, reason: res.result, events: res.events });
      return { ok: false, reason: res.result };
    }

    const prev = this.state;
    this.undoStack.push(JSON.stringify(prev));
    this.state = res.state;              // state is already the post-move board
    this.moves++;
    this.history.push(troupeId);
    this.animBusy = true;                 // the scene animates prev → next
    this.hovered = null;
    this.focusId = null;
    this.emit("state");
    this.emit("move", { prev, next: res.state, events: res.events, result: res.result, troupeId });
    return { ok: true, result: res.result, events: res.events };
  }

  /* Called by the scene after the move choreography has finished. */
  finishMove() {
    if (!this.animBusy) return;
    this.animBusy = false;
    this.emit("state");
    if (this.state.status === "win") this.emit("win");
    else if (this.state.status === "stuck") this.emit("stuck");
  }

  undo() {
    if (this.animBusy || this.loading || !this.undoStack.length) return false;
    this.state = JSON.parse(this.undoStack.pop());
    this.history.pop();
    this.moves = Math.max(0, this.moves - 1);
    this.pendingConfirm = null;
    this.hovered = null;
    this.focusId = null;
    this.emit("undo");
    this.emit("state");
    return true;
  }

  restart() {
    if (this.animBusy || this.loading || !this.startState) return false;
    this.state = cloneState(this.startState);
    this.undoStack = [];
    this.history = [];
    this.moves = 0;
    this.pendingConfirm = null;
    this.hovered = null;
    this.focusId = null;
    this.emit("restart");
    this.emit("state");
    return true;
  }

  setHover(id) {
    const next = (this.canAct) ? id : null;
    if (this.hovered === next) return;
    this.hovered = next;
    this.emit("hover");
  }

  setFocus(id) {
    if (this.focusId === id) return;
    this.focusId = id;
    this.emit("hover");
  }

  /* Keyboard focus cycles through awake troupes in id order. */
  cycleFocus(dir = 1) {
    if (!this.state || this.loading || this.animBusy) return;
    const ids = this.state.troupes.filter(t => !t.sleepy).map(t => t.id).sort((a, b) => a - b);
    if (!ids.length) return;
    let idx = ids.indexOf(this.focusId);
    idx = idx < 0 ? (dir > 0 ? 0 : ids.length - 1) : (idx + dir + ids.length) % ids.length;
    this.focusId = ids[idx];
    this.hovered = null;
    this.emit("hover");
  }

  clearPreview() {
    this.pendingConfirm = null;
    const had = this.hovered != null || this.focusId != null;
    this.hovered = null;
    this.focusId = null;
    if (had) this.emit("hover");
  }
}
