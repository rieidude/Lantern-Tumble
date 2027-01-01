// Canvas previews for the DOM screens. Shop icons and the how-to diagram are
// drawn from the same baked Phaser textures the board uses, so the preview is
// the artwork the player actually gets.
import { ensurePandaTexture, ensureLanternTexture, ensureMatTexture } from "../render/textures.js";

function fitTexture(cx, scene, key, x, y, w, h) {
  if (!scene || !scene.textures || !key) return false;
  try {
    if (!scene.textures.exists(key)) return false;
    const tex = scene.textures.get(key);
    const src = tex && typeof tex.getSourceImage === "function" ? tex.getSourceImage() : null;
    if (!src || !src.width || !src.height) return false;
    const scale = Math.min(w / src.width, h / src.height);
    const dw = src.width * scale, dh = src.height * scale;
    cx.drawImage(src, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    return true;
  } catch (e) { return false; }
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function pandaKey(scene, save, procedural = false) {
  if (!scene) return null;
  const variant = (save && save.panda) || "classic";
  return ensurePandaTexture(scene, variant, "red", procedural);
}

/* ---- shop icon painters (drawn in a 76x58 CSS-px space) ---- */

function drawWhistle(cx) {
  cx.save();
  cx.translate(34, 29);
  cx.fillStyle = "#cfd8e8";
  cx.strokeStyle = "#3A2A20";
  cx.lineWidth = 2;
  cx.beginPath();
  cx.moveTo(-14, -5);
  cx.quadraticCurveTo(-14, -13, -4, -13);
  cx.lineTo(8, -13);
  cx.quadraticCurveTo(15, -13, 15, -6);
  cx.lineTo(15, 6);
  cx.quadraticCurveTo(15, 13, 8, 13);
  cx.lineTo(-4, 13);
  cx.quadraticCurveTo(-14, 13, -14, 6);
  cx.closePath();
  cx.fill();
  cx.stroke();
  cx.fillStyle = "#9aa6bd";
  cx.beginPath();
  cx.moveTo(-14, -8);
  cx.lineTo(-23, -4);
  cx.lineTo(-23, 4);
  cx.lineTo(-14, 8);
  cx.closePath();
  cx.fill();
  cx.stroke();
  cx.fillStyle = "#3A2A20";
  cx.beginPath();
  cx.arc(3, 0, 4.5, 0, Math.PI * 2);
  cx.fill();
  cx.strokeStyle = "#e0ae45";
  cx.lineWidth = 2.6;
  cx.beginPath();
  cx.arc(17, 0, 8, -0.85, 0.85);
  cx.stroke();
  cx.beginPath();
  cx.arc(17, 0, 13, -0.85, 0.85);
  cx.stroke();
  cx.restore();
}

function drawDirArrow(cx, x, y, dir, colour, size) {
  cx.save();
  cx.translate(x, y);
  cx.rotate(dir * Math.PI / 3);
  cx.fillStyle = colour;
  cx.strokeStyle = "#3A2A20";
  cx.lineWidth = 1.6;
  const s = size;
  cx.beginPath();
  cx.moveTo(s * 0.55, 0);
  cx.lineTo(s * 0.1, -s * 0.34);
  cx.lineTo(s * 0.1, -s * 0.14);
  cx.lineTo(-s * 0.5, -s * 0.14);
  cx.lineTo(-s * 0.5, s * 0.14);
  cx.lineTo(s * 0.1, s * 0.14);
  cx.lineTo(s * 0.1, s * 0.34);
  cx.closePath();
  cx.fill();
  cx.stroke();
  cx.restore();
}

function drawFallbackIcon(cx, entry) {
  cx.fillStyle = "rgba(255,207,110,.35)";
  cx.strokeStyle = "rgba(255,207,110,.6)";
  cx.lineWidth = 2;
  cx.beginPath();
  cx.arc(38, 29, 16, 0, Math.PI * 2);
  cx.fill();
  cx.stroke();
}

/* Draw one shop row preview. Returns false if the scene textures were not
   available yet (the screens module redraws when the scene is ready). */
export function drawShopPreview(canvas, entry, { save, scene } = {}) {
  if (!canvas || !entry) return false;
  const cx = canvas.getContext("2d");
  if (!cx) return false;
  const w = 76, h = 58;
  cx.clearRect(0, 0, w, h);
  const preview = entry.preview || entry;
  const kind = preview.kind || entry.group;
  const id = preview.id || entry.id;
  let ok = true;

  if (kind === "helper" && id === "whistle") {
    drawWhistle(cx);
    return true;
  }
  if (!scene) {
    drawFallbackIcon(cx, entry);
    return false;
  }
  try {
    if (kind === "helper" && id === "spare") {
      const pat = (save && save.pattern) || "plain";
      const key = ensureMatTexture(scene, pat);
      ok = fitTexture(cx, scene, key, 3, 10, 54, 38);
      cx.save();
      cx.translate(58, 14);
      cx.fillStyle = "#F7CE3E";
      cx.strokeStyle = "#3A2A20";
      cx.lineWidth = 2;
      cx.beginPath();
      cx.arc(0, 0, 10, 0, Math.PI * 2);
      cx.fill();
      cx.stroke();
      cx.fillStyle = "#3A2A20";
      cx.font = "bold 15px system-ui, sans-serif";
      cx.textAlign = "center";
      cx.textBaseline = "middle";
      cx.fillText("+", 0, 1);
      cx.restore();
    } else if (kind === "helper" && id === "hint") {
      const key = pandaKey(scene, save, false);
      ok = fitTexture(cx, scene, key, 1, 2, 48, 54);
      drawDirArrow(cx, 61, 33, 0, "#F7CE3E", 20);
    } else if (kind === "helper") {
      const key = pandaKey(scene, save, false);
      ok = fitTexture(cx, scene, key, 8, 3, 60, 52);
    } else if (kind === "panda") {
      const key = ensurePandaTexture(scene, id, "red", true);
      ok = fitTexture(cx, scene, key, 4, 2, 68, 54);
    } else if (kind === "shape") {
      const key = ensureLanternTexture(scene, id, "red", false, false);
      ok = fitTexture(cx, scene, key, 8, -2, 60, 62);
    } else if (kind === "pattern") {
      const key = ensureMatTexture(scene, id);
      ok = fitTexture(cx, scene, key, 4, 10, 68, 38);
    } else {
      ok = false;
    }
  } catch (e) {
    ok = false;
  }
  if (!ok) drawFallbackIcon(cx, entry);
  return ok;
}

/* ---- how-to diagram (660x250 canvas) ---- */

function drawFallbackPiece(cx, kind, x, y) {
  cx.save();
  if (kind === "lantern") {
    cx.fillStyle = "#E5432D";
    cx.strokeStyle = "#3A2A20";
    cx.lineWidth = 2;
    cx.beginPath();
    cx.ellipse(x, y, 17, 20, 0, 0, Math.PI * 2);
    cx.fill();
    cx.stroke();
  } else if (kind === "mat") {
    cx.fillStyle = "#D9B677";
    cx.strokeStyle = "#3A2A20";
    cx.lineWidth = 2;
    roundRect(cx, x - 44, y - 20, 88, 40, 10);
    cx.fill();
    cx.stroke();
  } else {
    cx.fillStyle = "#fff";
    cx.strokeStyle = "#3A2A20";
    cx.lineWidth = 2;
    cx.beginPath();
    cx.arc(x, y, 22, 0, Math.PI * 2);
    cx.fill();
    cx.stroke();
    cx.fillStyle = "#E5432D";
    cx.beginPath();
    cx.ellipse(x, y + 15, 22, 8, 0, 0, Math.PI * 2);
    cx.fill();
  }
  cx.restore();
}

export function drawHow(canvas, { save, scene } = {}) {
  if (!canvas) return false;
  const cx = canvas.getContext("2d");
  if (!cx) return false;
  const W = canvas.width, H = canvas.height;
  cx.clearRect(0, 0, W, H);
  /* background gradient */
  const g = cx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#1b2348");
  g.addColorStop(1, "#34406f");
  cx.fillStyle = g;
  cx.fillRect(0, 0, W, H);

  let textured = true;
  const lanternKey = scene ? ensureLanternTexture(scene, (save && save.shape) || "round", "red", false, false) : null;
  const panda = scene ? pandaKey(scene, save, false) : null;
  const matKey = scene ? ensureMatTexture(scene, (save && save.pattern) || "plain") : null;

  /* 1 - the river, and the one lantern that counts */
  cx.fillStyle = "#1F4B72";
  roundRect(cx, 14, 12, 238, 58, 10);
  cx.fill();
  cx.strokeStyle = "#8FC4E4";
  cx.lineWidth = 1.5;
  cx.stroke();
  if (!fitTexture(cx, scene, lanternKey, 30, 18, 44, 50)) { drawFallbackPiece(cx, "lantern", 52, 46); textured = false; }
  cx.fillStyle = "#F7CE3E";
  cx.font = "bold 9px system-ui, sans-serif";
  cx.textAlign = "center";
  cx.textBaseline = "top";
  cx.fillText("NEXT", 52, 16);
  cx.fillStyle = "rgba(255,255,255,.92)";
  cx.font = "bold 12px system-ui, sans-serif";
  cx.textAlign = "left";
  cx.textBaseline = "alphabetic";
  cx.fillText("the next lantern", 80, 42);
  cx.fillStyle = "rgba(255,255,255,.62)";
  cx.font = "11px system-ui, sans-serif";
  cx.fillText("only this one counts", 80, 58);

  /* 2 - match its colour */
  cx.strokeStyle = "#F7CE3E";
  cx.lineWidth = 2.5;
  cx.setLineDash([6, 5]);
  cx.beginPath();
  cx.moveTo(112, 76);
  cx.quadraticCurveTo(146, 112, 206, 126);
  cx.stroke();
  cx.setLineDash([]);
  cx.fillStyle = "#F7CE3E";
  cx.font = "bold 11px system-ui, sans-serif";
  cx.textAlign = "center";
  cx.fillText("same colour", 152, 104);

  /* 3 - the troupe and the way it tumbles */
  cx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 180 * (60 * i - 30);
    const px = 250 + 42 * Math.cos(a), py = 150 + 42 * Math.sin(a);
    if (i) cx.lineTo(px, py); else cx.moveTo(px, py);
  }
  cx.closePath();
  cx.fillStyle = "#578A5C";
  cx.fill();
  cx.strokeStyle = "rgba(10,18,42,.35)";
  cx.lineWidth = 1;
  cx.stroke();
  if (!fitTexture(cx, scene, panda, 202, 120, 56, 56)) { drawFallbackPiece(cx, "panda", 232, 148); textured = false; }
  drawDirArrow(cx, 252, 148, 0, "#E5432D", 42);
  cx.fillStyle = "#FBF1DC";
  cx.font = "bold 12px system-ui, sans-serif";
  cx.textAlign = "center";
  cx.fillText("tap the troupe", 250, 208);

  /* 4 - it rolls onto a mat */
  cx.strokeStyle = "#F7CE3E";
  cx.lineWidth = 3;
  cx.setLineDash([6, 4]);
  cx.beginPath();
  cx.moveTo(312, 150);
  cx.lineTo(398, 150);
  cx.stroke();
  cx.setLineDash([]);
  if (!fitTexture(cx, scene, matKey, 420, 132, 110, 50)) { drawFallbackPiece(cx, "mat", 474, 158); textured = false; }
  /* capacity dots: four dots, three filled */
  for (let i = 0; i < 4; i++) {
    const x = 474 + (i - 1.5) * 12, y = 150;
    cx.beginPath();
    cx.arc(x, y, 4.6, 0, Math.PI * 2);
    cx.fillStyle = i < 3 ? "#F7CE3E" : "rgba(58,42,32,.3)";
    cx.fill();
    cx.strokeStyle = "#3A2A20";
    cx.lineWidth = 1.2;
    cx.stroke();
  }
  cx.fillStyle = "#FBF1DC";
  cx.font = "bold 12px system-ui, sans-serif";
  cx.fillText("dots = capacity", 474, 208);
  cx.fillStyle = "rgba(255,255,255,.78)";
  cx.font = "12px system-ui, sans-serif";
  cx.fillText("the troupe parades off when the last dot fills", 474, 232);

  return textured;
}

/* ---- mascot portrait (title + win dialog) ---- */

export function drawMascot(canvas) {
  if (!canvas) return;
  const cx = canvas.getContext("2d");
  if (!cx) return;
  const W = canvas.width, H = canvas.height;
  cx.clearRect(0, 0, W, H);
  const s = Math.min(W, H) / 340;
  cx.save();
  cx.scale(s, s);
  const x = (W / s) / 2, y = (H / s) / 2;
  cx.translate(x, y);
  cx.scale(340 / 340, 340 / 340);
  const px = 0, py = 0;
  /* soft glow behind the panda */
  const glow = cx.createRadialGradient(px, py - 13, 18, px, py, 168);
  glow.addColorStop(0, "rgba(255,255,255,.28)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  cx.fillStyle = glow;
  cx.beginPath();
  cx.arc(px, py, 168, 0, Math.PI * 2);
  cx.fill();
  /* head + ears */
  cx.fillStyle = "#fff";
  cx.strokeStyle = "#2b2019";
  cx.lineWidth = 6;
  cx.beginPath();
  cx.ellipse(px, py - 8, 108, 102, 0, 0, Math.PI * 2);
  cx.fill();
  cx.stroke();
  cx.fillStyle = "#2b2019";
  for (const sx of [-1, 1]) {
    cx.beginPath();
    cx.ellipse(px + sx * 78, py - 88, 38, 30, sx * 0.5, 0, Math.PI * 2);
    cx.fill();
  }
  for (const sx of [-1, 1]) {
    cx.fillStyle = "#fff";
    cx.beginPath();
    cx.ellipse(px + sx * 78, py - 88, 20, 15, sx * 0.5, 0, Math.PI * 2);
    cx.fill();
  }
  /* eye patches */
  cx.fillStyle = "#2b2019";
  for (const sx of [-1, 1]) {
    cx.beginPath();
    cx.ellipse(px + sx * 42, py - 8, 16, 22, sx * 0.2, 0, Math.PI * 2);
    cx.fill();
  }
  cx.fillStyle = "#fff";
  for (const sx of [-1, 1]) {
    cx.beginPath();
    cx.arc(px + sx * 42 - sx * 4, py - 13, 5.5, 0, Math.PI * 2);
    cx.fill();
  }
  /* muzzle + nose + smile */
  cx.fillStyle = "#f6c9a0";
  cx.beginPath();
  cx.ellipse(px, py + 38, 34, 26, 0, 0, Math.PI * 2);
  cx.fill();
  cx.fillStyle = "#2b2019";
  cx.beginPath();
  cx.ellipse(px, py + 28, 12, 9, 0, 0, Math.PI * 2);
  cx.fill();
  cx.strokeStyle = "#2b2019";
  cx.lineWidth = 4;
  cx.lineCap = "round";
  cx.beginPath();
  cx.moveTo(px - 12, py + 42);
  cx.quadraticCurveTo(px, py + 50, px + 12, py + 42);
  cx.stroke();
  /* red scarf with a knot */
  cx.fillStyle = "#E5432D";
  cx.strokeStyle = "#3A2A20";
  cx.lineWidth = 4;
  cx.beginPath();
  roundRect(cx, px - 52, py + 56, 104, 24, 10);
  cx.fill();
  cx.stroke();
  cx.beginPath();
  cx.moveTo(px - 56, py + 64);
  cx.lineTo(px - 78, py + 76);
  cx.lineTo(px - 56, py + 86);
  cx.closePath();
  cx.fill();
  cx.stroke();
  cx.beginPath();
  cx.moveTo(px + 56, py + 64);
  cx.lineTo(px + 78, py + 76);
  cx.lineTo(px + 56, py + 86);
  cx.closePath();
  cx.fill();
  cx.stroke();
  cx.restore();
}
