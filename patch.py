#!/usr/bin/env python3
# Rewire the UI layer of index.html: the JS referenced IDs that do not exist
# in the markup, so boot() threw before any handler attached. Rewrites those
# functions to use the real markup IDs and adds the missing tooltip overlay.
import re, sys

src = open("index.html", encoding="utf-8").read()
orig = src

def repl(old, new, count=1):
    global src
    assert src.count(old) >= 1, "NOT FOUND: " + old[:90]
    src = src.replace(old, new, count)

def replace_fn(name, new_body):
    global src
    pat = re.compile(r"(?:async )?function " + name + r"\([^)]*\)\{.*?(?=\n(?:async )?function |\n/\* ============|\ndocument\.addEventListener\(\"DOMContentLoaded\")", re.S)
    m = pat.search(src)
    assert m, "function not found: " + name
    src = src[:m.start()] + new_body + src[m.end():]

# ---------- markup additions ----------
src = re.sub(r'(<canvas id="game")', r'\1 tabindex="0" aria-label="Meadow board. Use arrow keys to choose a troupe, press Enter to send it."', src, count=1)
assert 'id="tipDlg"' not in src
src = src.replace('<div class="overlay" id="resetDlg">',
    '<div class="overlay" id="tipDlg"><div class="dialog"><h2 id="tipTitle"></h2><p id="tipText"></p>'
    '<button class="btn primary" id="tipOk">Got it</button></div></div>\n'
    '<div class="overlay" id="resetDlg">', 1)
repl(' rocks:{title:"Rocks"', ' trio:{title:"Trios",text:"A trio troupe carries six lanterns. Send it when three lanterns of its colour are waiting in a river.",icon:"Trio"},\n rocks:{title:"Rocks"')

# ---------- surgical ID fixes ----------
repl('document.getElementById("live")', 'document.getElementById("ariaLive")')
repl('const wrap=document.getElementById("stage");', 'const wrap=document.getElementById("stageWrap");')
repl('document.getElementById("installBtn")', 'document.getElementById("btnInstall")')
repl('document.getElementById("iosTip")', 'document.getElementById("iosHint")')
repl('document.getElementById("updateBtn")', 'document.getElementById("btnUpdate")')
repl('if(id!=="screen-game")stopLoop()', 'if(id!=="gameScreen")stopLoop()')
repl('document.getElementById("levelName").textContent=(mode==="nightly"?"Nightly Lantern":(mode==="endless"?"Endless "+level:"Level "+level))+" \u00b7 "+(PLACES[Math.floor((level-1)/10)]||PLACES[0]);',
     'const lt=document.getElementById("levelTitle");if(lt)lt.textContent=(mode==="nightly"?"Nightly Lantern":(mode==="endless"?"Endless "+level:"Level "+level))+" \u00b7 "+(PLACES[Math.floor((level-1)/10)]||PLACES[0]);'
     'const lh=document.getElementById("levelHintText");if(lh)lh.textContent=level===1?"Tap a troupe to send it down its path. Match its colour at the river.":"";')
repl('document.getElementById("screen-game").classList.add("active");document.getElementById("screen-title").classList.remove("active");document.getElementById("screen-map").classList.remove("active");',
     'showScreen("gameScreen");')
repl('resizeCanvas();startLoop();renderHelpers();checkTooltips();announce("Level "+level)}',
     'resizeCanvas();startLoop();renderHelpers();checkTooltips();announce("Level "+level);canvas.focus()}')
repl('canvas.addEventListener("pointerdown",e=>{AudioSys.init();', 'canvas.addEventListener("pointerdown",e=>{if(!G.state)return;AudioSys.init();')
repl('canvas.addEventListener("pointerup",e=>{', 'canvas.addEventListener("pointerup",e=>{if(!G.state)return;')
repl('canvas.addEventListener("pointermove",e=>{', 'canvas.addEventListener("pointermove",e=>{if(!G.state)return;')
repl('canvas.addEventListener("keydown",e=>{', 'canvas.addEventListener("keydown",e=>{if(!G.state)return;')
repl('document.addEventListener("keydown",e=>{if(e.key==="u"||e.key==="U")doUndo();if(e.key==="h"||e.key==="H")useHint();if(e.key==="Escape"){hidePause();hideWin();hideStuck()}});',
     'document.addEventListener("keydown",e=>{const gameActive=document.getElementById("gameScreen").classList.contains("active");'
     'if(e.key==="Escape"){const wasPaused=document.getElementById("pauseDlg").classList.contains("show");hidePause();hideWin();hideStuck();hideTooltip();if(gameActive&&G.state&&!wasPaused)showPause();return}'
     'if(!gameActive||!G.state)return;if(e.key==="u"||e.key==="U")doUndo();if(e.key==="h"||e.key==="H")useHint()});')

# ---------- full function rewrites (real IDs) ----------
replace_fn("renderHelpers", '''function renderHelpers(){
 const set=(id,n)=>{const el=document.getElementById(id);if(el)el.textContent=n};
 set("undoCount",G.undoStack.length);set("spareCount",SAVE.helpers.spare);set("whistleCount",SAVE.helpers.whistle);set("hintCount",SAVE.helpers.hint);
 set("bambooTop",SAVE.bamboo);set("bambooMap",SAVE.bamboo);set("bambooGame",SAVE.bamboo);
 const starsEl=document.getElementById("starsGame");if(starsEl)starsEl.textContent="\u2605 "+Object.values(SAVE.stars).reduce((a,b)=>a+(b||0),0)}''')
replace_fn("showWin", '''function showWin(stars,reward){
 const d=document.getElementById("winDlg");if(!d)return;d.classList.add("show");
 document.getElementById("winStars").textContent="\u2605".repeat(stars)+"\u2606".repeat(3-stars);
 document.getElementById("winText").textContent="+"+reward+" bamboo for a lovely clear.";
 const hero=document.getElementById("winHero");if(hero){hero.classList.remove("hop");void hero.offsetWidth;hero.classList.add("hop")}}''')
replace_fn("hideWin", 'function hideWin(){const d=document.getElementById("winDlg");if(d)d.classList.remove("show")}')
replace_fn("showStuck", 'function showStuck(){const d=document.getElementById("stuckDlg");if(!d)return;d.classList.remove("hidden");d.classList.add("show");const sb=document.getElementById("stuckSpare");if(sb)sb.style.display=(G.spareUsed||G.state.mats.length>=5)?"none":""}')
replace_fn("hideStuck", 'function hideStuck(){const d=document.getElementById("stuckDlg");if(d)d.classList.remove("show")}')
replace_fn("showTooltip", '''function showTooltip(kind){const t=TIPS[kind];if(!t)return;const d=document.getElementById("tipDlg");if(!d)return;
 document.getElementById("tipTitle").textContent=t.title;document.getElementById("tipText").textContent=t.text;d.classList.add("show")}''')
replace_fn("hideTooltip", 'function hideTooltip(){const d=document.getElementById("tipDlg");if(d)d.classList.remove("show")}')
replace_fn("showPause", '''function showPause(){const d=document.getElementById("pauseDlg");if(!d)return;
 const info=document.getElementById("pauseInfo");if(info)info.textContent=(G.mode==="nightly"?"Nightly Lantern":(G.mode==="endless"?"Endless "+G.level:"Level "+G.level))+" \u00b7 "+G.moves+" moves";
 d.classList.add("show")}''')
replace_fn("hidePause", 'function hidePause(){const d=document.getElementById("pauseDlg");if(d)d.classList.remove("show")}')
replace_fn("showShop", '''let shopReturn="titleScreen";
function showShop(){
 shopReturn=G.state?"gameScreen":"titleScreen";
 showScreen("shopScreen");
 document.getElementById("bambooShop").textContent=SAVE.bamboo;
 const makeRow=(parent,name,desc,cost,owned,equipped,onClick)=>{
  const row=document.createElement("div");row.className="shopItem";
  row.innerHTML="<span><strong>"+name+"</strong><br><small>"+desc+"</small></span>";
  const b=document.createElement("button");b.className="btn small";
  b.textContent=equipped?"Equipped":(owned?"Equip":cost+" 🎋");b.disabled=equipped;
  b.onclick=onClick;row.appendChild(b);parent.appendChild(row)};
 const buy=(cost,fn)=>()=>{if(SAVE.bamboo>=cost){SAVE.bamboo-=cost;fn();saveSave();showShop();renderHelpers()}else announce("Not enough bamboo")};
 const helpers=document.getElementById("shopHelpers");helpers.innerHTML="";
 makeRow(helpers,"Spare mat","Add a fifth mat for the rest of this level.",40,false,false,buy(40,()=>SAVE.helpers.spare++));
 makeRow(helpers,"Whistle","Wake a sleepy troupe.",50,false,false,buy(50,()=>SAVE.helpers.whistle++));
 makeRow(helpers,"Hint","Reveal one good move.",40,false,false,buy(40,()=>SAVE.helpers.hint++));
 const shapes=document.getElementById("shopShapes");shapes.innerHTML="";
 SHAPES.forEach(sh=>{const owned=SAVE.ownedShapes.includes(sh.id);makeRow(shapes,sh.name+" lanterns","Lantern shape for every troupe.",sh.cost,owned,SAVE.shape===sh.id,()=>{if(!owned)buy(sh.cost,()=>{SAVE.ownedShapes.push(sh.id);SAVE.shape=sh.id})();else{SAVE.shape=sh.id;saveSave();showShop();renderHelpers()}})});
 const patterns=document.getElementById("shopPatterns");patterns.innerHTML="";
 PATTERNS.forEach(p=>{const owned=SAVE.ownedPatterns.includes(p.id);makeRow(patterns,p.name+" mats","Weave pattern for your tea mats.",p.cost,owned,SAVE.pattern===p.id,()=>{if(!owned)buy(p.cost,()=>{SAVE.ownedPatterns.push(p.id);SAVE.pattern=p.id})();else{SAVE.pattern=p.id;saveSave();showShop();renderHelpers()}})});
}''')
replace_fn("showSettings", '''function showSettings(){
 showScreen("settingsScreen");
 const set=(id,v)=>{const el=document.getElementById(id);if(el)el.checked=v};
 set("setMusic",SAVE.settings.music);set("setSound",SAVE.settings.sound);set("setVibe",SAVE.settings.vibrate);set("setConfirm",SAVE.settings.confirm);set("setSymbols",SAVE.settings.largeSym);set("setReduced",SAVE.settings.reduced)}''')
replace_fn("drawMap", '''function drawMap(){
 document.getElementById("bambooMap").textContent=SAVE.bamboo;
 const el=document.getElementById("placeList");el.innerHTML="";
 PLACES.forEach((place,pi)=>{
  const head=document.createElement("h3");head.textContent=place;el.appendChild(head);
  const grid=document.createElement("div");grid.className="mapGrid";
  for(let i=pi*10+1;i<=pi*10+10;i++){
   const b=document.createElement("button");const stars=SAVE.stars[i]||0;
   b.className="node"+(stars?" done":"")+(i>SAVE.unlocked?" locked":"")+(G.state&&G.level===i?" current":"");
   b.innerHTML=i+"<span class=\\"st\\">"+"\u2605".repeat(stars)+"</span>";
   b.disabled=i>SAVE.unlocked;
   b.onclick=()=>loadLevel(i,"journey");
   grid.appendChild(b)}
  el.appendChild(grid)});
}''')
replace_fn("boot", '''function boot(){
 loadSave();AudioSys.ctx=null;
 const heroImg=new Image();heroImg.onload=()=>{HERO_LOADED=true;const h=document.getElementById("heroImg");if(h)h.src="hero.png";const w=document.getElementById("winHero");if(w)w.src="hero.png"};heroImg.onerror=()=>{HERO_LOADED=false};heroImg.src="hero.png";
 const sb=document.getElementById("streakBadge");if(sb)sb.textContent="Streak: "+(SAVE.streak||0)+" days";
 const endlessBtn=document.getElementById("btnEndless");
 if(endlessBtn){const unlocked=SAVE.unlocked>10;endlessBtn.disabled=!unlocked;endlessBtn.title=unlocked?"Endless mode":"Reach level 11 to unlock Endless"}
 const on=(id,fn)=>{const el=document.getElementById(id);if(el)el.onclick=fn};
 on("btnPlay",()=>{AudioSys.init();const c=SAVE.current;loadLevel(c&&c.level?c.level:1,c&&c.mode?c.mode:"journey")});
 on("btnNightly",()=>{AudioSys.init();loadLevel(dailyNumber(),"nightly")});
 on("btnEndless",()=>{AudioSys.init();loadLevel(21+SAVE.endlessBest,"endless")});
 on("btnMap",()=>{drawMap();showScreen("mapScreen")});
 on("btnShop",()=>showShop());
 on("btnSettings",()=>showSettings());
 on("btnHow",()=>showScreen("howScreen"));
 on("howBack",()=>{if(G.state){showScreen("gameScreen");startLoop()}else showScreen("titleScreen")});
 on("btnPause",()=>showPause());
 on("pauseResume",()=>hidePause());
 on("pauseRestart",()=>{hidePause();loadLevel(G.level,G.mode)});
 on("pauseHow",()=>showScreen("howScreen"));
 on("pauseQuit",()=>{hidePause();showScreen("titleScreen")});
 on("btnRestart",()=>loadLevel(G.level,G.mode));
 on("hUndo",()=>doUndo());on("hSpare",()=>useSpareMat());on("hWhistle",()=>useWhistle());on("hHint",()=>useHint());
 on("winNext",()=>{hideWin();if(G.mode==="journey")loadLevel(Math.min(100,G.level+1),"journey");else if(G.mode==="endless")loadLevel(G.level+1,"endless");else showScreen("titleScreen")});
 on("winMap",()=>{hideWin();drawMap();showScreen("mapScreen")});
 on("winReplay",()=>{hideWin();loadLevel(G.level,G.mode)});
 on("winQuit",()=>{hideWin();showScreen("titleScreen")});
 on("stuckUndo",()=>{hideStuck();doUndo()});on("stuckSpare",()=>{hideStuck();useSpareMat()});on("stuckRestart",()=>{hideStuck();loadLevel(G.level,G.mode)});on("stuckClose",()=>hideStuck());
 on("resetYes",()=>{localStorage.removeItem(SAVE_KEY);location.reload()});on("resetNo",()=>hideReset());on("btnReset",()=>showReset());on("setBack",()=>showScreen("titleScreen"));
 on("mapBack",()=>showScreen("titleScreen"));on("shopBack",()=>{showScreen(shopReturn);if(shopReturn==="gameScreen"){resizeCanvas();startLoop()}});on("tipOk",()=>hideTooltip());
 const setBind=(id,key)=>{const el=document.getElementById(id);if(el)el.onchange=()=>{SAVE.settings[key]=el.checked;saveSave()}};
 setBind("setMusic","music");setBind("setSound","sound");setBind("setVibe","vibrate");setBind("setConfirm","confirm");setBind("setSymbols","largeSym");setBind("setReduced","reduced");
 renderHelpers();
 if(new URLSearchParams(location.search).get("test")==="1")runTests();
}''')

open("index.html", "w", encoding="utf-8").write(src)
print("patched OK", len(orig), "->", len(src))