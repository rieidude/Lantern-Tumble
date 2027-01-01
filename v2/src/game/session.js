// Game session state machine. No Phaser, no DOM: main.js wires it to the DOM
// HUD and GameScene listens for "level" / "move" / "reject" / "hover" /
// "whistle" / "hint" events. Save persistence goes through the optional
// persist(save) callback so this stays usable in unit tests.
import {
  applyMove, cloneState, COLOURS, stateKey, movableIds,
  addSpareMat, askHint, restartCharge,
} from "../engine/index.js";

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
  constructor({ save = null, persist = null, askHintFn = null } = {}) {
    super();
    this.save = save;
    this.persist = typeof persist === "function" ? persist : null;
    this.askHintFn = askHintFn || askHint;
    this.level = 1;
    this.mode = "journey";
    this.state = null;
    this.startState = null;
    this.solution = null;
    this.params = null;
    this.undoStack = [];
    this.history = [];
    this.moves = 0;
    this.helpersUsed = 0;
    this.spareUsed = false;
    this.hinting = false;
    this.animBusy = false;
    this.loading = true;
    this.hovered = null;
    this.focusId = null;
    this.pendingConfirm = null;
    this.levelSerial = 0;
    this.hintTimer = null;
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

  clearHintTimer() {
    if (this.hintTimer) {
      clearTimeout(this.hintTimer);
      this.hintTimer = null;
    }
  }

  saveNow() {
    if (this.persist && this.save) this.persist(this.save);
  }

  /* Only the journey owns the saved position (HANDOFF.md §11, §13d). */
  persistJourney() {
    if (this.mode !== "journey" || !this.save) return;
    this.save.current = { mode: "journey", level: this.level, moves: this.history.slice() };
    this.saveNow();
  }

  snapshotForUndo(state) {
    return JSON.stringify({
      state,
      moves: this.moves,
      history: this.history.slice(),
    });
  }

  /* Load a generated level. Saved moves are replayed for a matching
     save.current (resume), unless fresh is true - restarting must drop the
     saved moves instead of replaying them (HANDOFF.md §13a #22). */
  load(gen, level, opts = {}) {
    const mode = opts.mode || "journey";
    const fresh = !!opts.fresh;
    this.clearHintTimer();
    this.level = level;
    this.mode = mode;
    this.startState = cloneState(gen.state);
    this.solution = gen.solution ? gen.solution.slice() : null;
    this.params = gen.params || null;
    this.undoStack = [];
    this.history = [];
    this.moves = 0;
    this.helpersUsed = 0;
    this.spareUsed = false;
    this.hinting = false;
    this.animBusy = false;
    this.loading = false;
    this.hovered = null;
    this.focusId = null;
    this.pendingConfirm = null;

    const saved = this.save && this.save.current &&
      this.save.current.mode === mode && this.save.current.level === level
      ? this.save.current : null;

    let state = cloneState(gen.state);
    if (fresh) {
      if (saved) {
        saved.moves = [];
        this.saveNow();
      }
    } else if (saved && Array.isArray(saved.moves) && saved.moves.length) {
      for (const id of saved.moves) {
        const before = state;
        const r = applyMove(state, id);
        const okResult = r.result === "playing" || r.result === "win" || r.result === "stuck";
        if (!okResult) break;
        this.undoStack.push(JSON.stringify({
          state: before,
          moves: this.history.length,
          history: this.history.slice(),
        }));
        this.history.push(id);
        state = r.state;
        if (r.result !== "playing") break;
      }
      this.moves = this.history.length;
    }
    this.state = state;
    this.levelSerial++;
    this.emit("level", { level, gen, mode });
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

    this.clearHintTimer();
    const prev = this.state;
    this.undoStack.push(this.snapshotForUndo(prev));
    this.state = res.state;              // state is already the post-move board
    this.moves++;
    this.history.push(troupeId);
    this.persistJourney();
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
    else this.emit("settled");
  }

  /* Called by the scene after the whistle wake animation has finished. */
  finishWhistle() {
    if (!this.animBusy) return;
    this.animBusy = false;
    this.emit("state");
    if (this.state.status === "win") this.emit("win");
    else if (this.state.status === "stuck") this.emit("stuck");
    else this.emit("settled");
  }

  undo() {
    if (this.animBusy || this.loading || !this.undoStack.length) return false;
    this.clearHintTimer();
    const raw = this.undoStack.pop();
    const snap = JSON.parse(raw);
    if (snap && snap.state) {
      this.state = snap.state;
      this.moves = snap.moves;
      this.history = Array.isArray(snap.history) ? snap.history.slice() : [];
    } else {
      /* backwards compatibility with bare state snapshots */
      this.state = snap;
      this.history.pop();
      this.moves = Math.max(0, this.moves - 1);
    }
    this.pendingConfirm = null;
    this.hovered = null;
    this.focusId = null;
    this.persistJourney();
    this.emit("undo");
    this.emit("state");
    return true;
  }

  /* Direct fresh reset of the current level (the UI's Restart button goes
     through main.js -> requestRestart -> loadLevel fresh so the coin charge
     and saved-move clearing follow the legacy flow). */
  restart() {
    if (this.animBusy || this.loading || !this.startState) return false;
    this.clearHintTimer();
    this.state = cloneState(this.startState);
    this.undoStack = [];
    this.history = [];
    this.moves = 0;
    this.helpersUsed = 0;
    this.spareUsed = false;
    this.hinting = false;
    this.pendingConfirm = null;
    this.hovered = null;
    this.focusId = null;
    this.persistJourney();
    this.emit("restart");
    this.emit("state");
    return true;
  }

  /* ======================= helpers ======================= */

  restartCost() {
    if (this.loading || !this.state) return 0;
    return restartCharge(this.save || { stars: {} }, {
      mode: this.mode, level: this.level, moves: this.moves,
    });
  }

  canUseSpareMat() {
    if (!this.state) return false;
    const paramsMats = (this.params && this.params.mats) || 4;
    return !this.spareUsed && this.state.mats.length <= paramsMats;
  }

  useSpareMat() {
    if (this.loading || this.animBusy || !this.state) return { ok: false, reason: "busy" };
    if (!this.canUseSpareMat()) {
      this.emit("helper", { kind: "spare", ok: false, reason: "used" });
      return { ok: false, reason: "used" };
    }
    if (!this.save || !this.save.helpers || this.save.helpers.spare <= 0) {
      this.emit("helper", { kind: "spare", ok: false, reason: "empty" });
      return { ok: false, reason: "empty" };
    }
    this.save.helpers.spare--;
    this.spareUsed = true;
    this.state = addSpareMat(cloneState(this.state));
    this.helpersUsed++;
    this.pendingConfirm = null;
    this.saveNow();
    const matIndex = this.state.mats.length - 1;
    this.emit("helper", { kind: "spare", ok: true, matIndex });
    this.emit("state");
    return { ok: true, matIndex, helpersUsed: this.helpersUsed };
  }

  useWhistle() {
    if (this.loading || this.animBusy || !this.state) return { ok: false, reason: "busy" };
    if (!this.save || !this.save.helpers || this.save.helpers.whistle <= 0) {
      this.emit("helper", { kind: "whistle", ok: false, reason: "empty" });
      return { ok: false, reason: "empty" };
    }
    const sleepers = this.state.troupes.filter(t => t.sleepy);
    if (!sleepers.length) {
      this.emit("helper", { kind: "whistle", ok: false, reason: "none" });
      return { ok: false, reason: "none" };
    }
    this.save.helpers.whistle--;
    this.helpersUsed++;
    this.clearHintTimer();
    const prev = this.state;
    this.undoStack.push(this.snapshotForUndo(prev));
    const next = cloneState(prev);
    for (const t of next.troupes) t.sleepy = false;
    this.state = next;
    this.animBusy = true;
    this.pendingConfirm = null;
    this.hovered = null;
    this.focusId = null;
    this.saveNow();
    const ids = sleepers.map(t => t.id);
    this.emit("helper", { kind: "whistle", ok: true, sleepers: ids.length });
    this.emit("whistle", { prev, next, sleepers: ids });
    return { ok: true, sleepers: ids.length };
  }

  /* Exact hint for a state that followed the generated solution, by replaying
     startState + solution[0..history.length] and comparing state keys. */
  solutionHint() {
    if (!this.solution || !this.startState || !this.state) return null;
    const idx = this.history.length;
    if (idx >= this.solution.length) return null;
    let s = cloneState(this.startState);
    for (let i = 0; i < idx; i++) {
      const r = applyMove(s, this.solution[i]);
      if (r.result !== "playing" && r.result !== "win" && r.result !== "stuck") return null;
      s = r.state;
    }
    if (stateKey(s) !== stateKey(this.state)) return null;
    return this.solution[idx];
  }

  flashHint(id, ms = 3000) {
    this.clearHintTimer();
    this.focusId = id;
    this.hovered = id;
    this.emit("hover");
    this.emit("hint", { troupeId: id });
    const serial = this.levelSerial;
    this.hintTimer = setTimeout(() => {
      this.hintTimer = null;
      if (this.levelSerial !== serial) return;
      if (this.focusId === id) {
        this.focusId = null;
        this.hovered = null;
        this.emit("hover");
      }
    }, ms);
  }

  async useHint() {
    if (this.loading || this.animBusy || !this.state) return { ok: false, reason: "busy" };
    if (this.hinting) return { ok: false, reason: "busy" };
    if (!this.save || !this.save.helpers || this.save.helpers.hint <= 0) {
      this.emit("helper", { kind: "hint", ok: false, reason: "empty" });
      return { ok: false, reason: "empty" };
    }
    const before = this.save.helpers.hint;
    const serial = this.levelSerial;
    const exact = this.solutionHint();
    if (exact != null) {
      this.save.helpers.hint--;
      this.helpersUsed++;
      this.saveNow();
      this.emit("helper", { kind: "hint", ok: true, exact: true });
      this.flashHint(exact);
      return { ok: true, hint: exact, exact: true };
    }

    this.save.helpers.hint--;
    this.saveNow();
    this.hinting = true;
    this.emit("helper", { kind: "hint", pending: true });
    let r = null;
    try { r = await this.askHintFn(cloneState(this.state)); } catch (e) { r = { ok: false }; }
    this.hinting = false;
    if (this.levelSerial !== serial || !this.state) {
      this.save.helpers.hint = Math.max(this.save.helpers.hint, before);
      this.saveNow();
      return { ok: false, reason: "stale" };
    }
    if (r && r.ok && r.hint != null) {
      this.helpersUsed++;
      this.saveNow();
      this.emit("helper", { kind: "hint", ok: true, exact: false });
      this.flashHint(r.hint);
      return { ok: true, hint: r.hint, exact: false };
    }
    this.save.helpers.hint = before;
    this.saveNow();
    const m = movableIds(this.state);
    if (m.length) {
      this.emit("helper", { kind: "hint", ok: true, fallback: true });
      this.flashHint(m[0]);
      return { ok: true, hint: m[0], fallback: true, refunded: true };
    }
    this.emit("helper", { kind: "hint", ok: false, reason: "stuck" });
    return { ok: false, reason: "stuck", refunded: true };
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
