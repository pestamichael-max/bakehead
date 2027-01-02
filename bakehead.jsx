// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Griswold & Hamilton Technologies LLC
import { useState, useEffect, useRef, useCallback } from "react";

/*
  BAKEHEAD — a bread-timing tool for baking under pressure, tuned for
  high altitude (5,280 ft by default, about a mile up) and a lidded
  enameled cast-iron Dutch oven or bread cloche.

  Constants live in a saved Setup (stages + calibration + altitude + vessel).
  Variables (today's temperature, where you are) get punched in fresh.

  Sources baked into the logic:
  - Ferment temp doubling (~15-18F / 8-10C): Sourdough Journey, Fresh Loaf, Weekend Bakery.
  - Altitude raises rise speed / lowers boiling point: CSU Extension, NMSU, USDA FSIS, King Arthur.
  - Boiling point drops ~1.9F/1000ft: USDA FSIS / Wikipedia.
  - Dutch oven: lid traps steam for spring, uncover to brown; ~20 lid-on / ~20 lid-off;
    preheat ~30-60 min OR enamel-safe cold start (~55 lid-on / 5-10 lid-off):
    The Perfect Loaf, King Arthur, Sourdough Journey, Fresh Loaf.
  - DDT water-temp formula: King Arthur Baking.
*/

// ---------- persistence (sanctioned window.storage, never localStorage) ----------
const KEY = "bakehead:v4";
async function loadState() {
  try {
    if (typeof window !== "undefined" && window.storage) {
      const r = await window.storage.get(KEY);
      if (r && r.value) return JSON.parse(r.value);
    }
  } catch (e) {}
  return null;
}
async function saveState(obj) {
  try {
    if (typeof window !== "undefined" && window.storage) {
      await window.storage.set(KEY, JSON.stringify(obj));
    }
  } catch (e) {}
}

// ---------- defaults ----------
const DEFAULT_STAGES = [
  { id: "preheat", name: "Preheat bread oven",  kind: "fixed",   minutes: 45, burnRisk: false, isPreheat: true },
  { id: "mix",     name: "Mix & autolyse",      kind: "fixed",   minutes: 25, burnRisk: false },
  { id: "bulk",    name: "Bulk fermentation",   kind: "ferment", minutes: 240, burnRisk: false },
  { id: "shape",   name: "Shape & bench rest",  kind: "fixed",   minutes: 30, burnRisk: false },
  { id: "proof",   name: "Final proof",         kind: "ferment", minutes: 75, burnRisk: false },
  { id: "bake",    name: "Bake",                kind: "fixed",   minutes: 60, burnRisk: true },
  { id: "cool",    name: "Cool",                kind: "fixed",   minutes: 30, burnRisk: false },
];

const DEFAULTS = {
  units: "F",
  refTemp: 75,            // calibration temp for the ferment durations above
  interval: 17,          // degrees per fermentation doubling
  curTemp: 70,           // today's dough/room temp (the daily variable)
  altitudeFt: 5280,      // about a mile up; change it in setup
  altFactor: 1.0,        // ferment multiplier for pressure; 1.0 if your base times are already local
  startMethod: "cold",   // 'preheat' (searing pot) | 'cold' (enamel-safe cold start)
  bakeCheckMin: 52,      // minutes into the bake to TAKE THE LID OFF; 0 = off
  quickCheckMin: 40,     // optional lid-off cue for the quick timer; 0 = off
  doneTargetSea: 207,    // lean-loaf internal target at sea level (capped by local boiling)
  bakeMinutes: 50,
  warnLeadMin: 5,
  stages: DEFAULT_STAGES,
  ddt: { target: 76, room: 70, flour: 70, preferment: 70, friction: 3, usePreferment: false },
};

// ---------- math ----------
const cToF = (c) => c * 9 / 5 + 32;
const fToC = (f) => (f - 32) * 5 / 9;
const SEA_BP_F = 212;
const BP_DROP_PER_FT = 1.9 / 1000;          // ~1.9F per 1000 ft
const localBoilF = (ft) => SEA_BP_F - BP_DROP_PER_FT * ft;   // ~202.0F at 5280 ft
const tempInUnits = (f, units) => units === "C" ? Math.round(fToC(f)) : Math.round(f);
function doneTargetF(altFt, seaTarget) {
  return Math.min(seaTarget, Math.round(localBoilF(altFt)) - 2);
}

function effectiveMinutes(stage, refTemp, curTemp, interval, altFactor) {
  if (stage.kind !== "ferment") return stage.minutes;
  const tempFactor = Math.pow(2, (refTemp - curTemp) / interval); // colder than ref -> longer
  const f = tempFactor * (altFactor || 1);
  return Math.max(1, Math.round(stage.minutes * f));
}

function ddtWaterTemp(d) {
  const M = d.usePreferment ? 4 : 3;
  let subtract = d.room + d.flour + d.friction;
  if (d.usePreferment) subtract += d.preferment;
  return Math.round(d.target * M - subtract);
}

function fmtClock(ms) {
  if (ms < 0) ms = 0;
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
function fmtMins(min) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}
function wallClock(msFromNow) {
  const d = new Date(Date.now() + Math.max(0, msFromNow));
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12; if (h === 0) h = 12;
  return `${h}:${m} ${ap}`;
}

// ---------- audio (created on a user gesture) ----------
function useBeeper() {
  const ctxRef = useRef(null);
  const ensure = useCallback(() => {
    try {
      if (!ctxRef.current) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ctxRef.current = new AC();
      }
      if (ctxRef.current && ctxRef.current.state === "suspended") ctxRef.current.resume();
    } catch (e) {}
    return ctxRef.current;
  }, []);
  const tone = useCallback((freq, start, dur, gain = 0.18) => {
    const ctx = ctxRef.current; if (!ctx) return;
    const t0 = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }, []);
  const beepDone = useCallback(() => { ensure(); tone(660, 0, 0.18); tone(880, 0.2, 0.22); }, [ensure, tone]);
  const beepWarn = useCallback(() => { ensure(); tone(520, 0, 0.12); tone(520, 0.18, 0.12); tone(520, 0.36, 0.16); }, [ensure, tone]);
  const alarm = useCallback(() => {
    ensure();
    tone(880, 0, 0.14, 0.22); tone(740, 0.18, 0.14, 0.22);
    tone(880, 0.36, 0.14, 0.22); tone(740, 0.54, 0.18, 0.22);
  }, [ensure, tone]);
  return { ensure, beepDone, beepWarn, alarm };
}

// ---------- countdown core (signature element) ----------
function Core({ remainingMs, totalMs, burnRisk, finished, label, sub }) {
  const frac = totalMs > 0 ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;
  const elapsedFrac = 1 - frac;
  let stroke = "var(--proof)";
  let glow = 0;
  if (burnRisk) {
    glow = 0.25 + elapsedFrac * 0.75;
    stroke = elapsedFrac < 0.66 ? "var(--ember)" : "var(--char)";
  }
  const danger = finished || (burnRisk && frac <= 0.12);
  const R = 120, C = 2 * Math.PI * R;
  const off = C * (1 - frac);
  return (
    <div className={`core ${danger ? "core--danger" : ""}`} style={{ "--glow": glow }}>
      <svg viewBox="0 0 280 280" className="core__ring" aria-hidden="true">
        <circle cx="140" cy="140" r={R} className="core__track" />
        <circle cx="140" cy="140" r={R} className="core__prog"
          style={{ stroke, strokeDasharray: C, strokeDashoffset: off }} />
      </svg>
      <div className="core__inner">
        <div className="core__time num">{fmtClock(remainingMs)}</div>
        <div className="core__label">{label}</div>
        {sub ? <div className="core__sub">{sub}</div> : null}
      </div>
    </div>
  );
}

export default function Bakehead() {
  const [st, setSt] = useState(DEFAULTS);
  const [loaded, setLoaded] = useState(false);
  const [mode, setMode] = useState("bake");
  const [editing, setEditing] = useState(false);
  const [showDDT, setShowDDT] = useState(false);

  // timer runtime
  const [activeId, setActiveId] = useState(null);
  const [running, setRunning] = useState(false);
  const [remainingMs, setRemainingMs] = useState(0);
  const [totalMs, setTotalMs] = useState(0);
  const [finished, setFinished] = useState(false);
  const [checkBanner, setCheckBanner] = useState("");
  const endRef = useRef(0);
  const totalRef = useRef(0);
  const warnedRef = useRef(false);
  const checkRef = useRef({ min: 0, label: "" });
  const checkFiredRef = useRef(false);
  const bannerTimer = useRef(null);
  const wakeRef = useRef(null);
  const beep = useBeeper();

  useEffect(() => {
    let alive = true;
    loadState().then((s) => {
      if (alive && s) setSt((prev) => ({ ...prev, ...s, ddt: { ...prev.ddt, ...(s.ddt || {}) } }));
      if (alive) setLoaded(true);
    });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const { units, refTemp, interval, curTemp, altitudeFt, altFactor, startMethod,
      bakeCheckMin, quickCheckMin, doneTargetSea, bakeMinutes, warnLeadMin, stages, ddt } = st;
    saveState({ units, refTemp, interval, curTemp, altitudeFt, altFactor, startMethod,
      bakeCheckMin, quickCheckMin, doneTargetSea, bakeMinutes, warnLeadMin, stages, ddt });
  }, [st, loaded]);

  const activeStage = st.stages.find((s) => s.id === activeId) || null;
  const burnRisk = activeId === "quick" || (activeStage && activeStage.burnRisk);
  const deg = st.units === "F" ? "°F" : "°C";
  const boil = tempInUnits(localBoilF(st.altitudeFt), st.units);
  const done = tempInUnits(doneTargetF(st.altitudeFt, st.doneTargetSea), st.units);
  const startLabel = st.startMethod === "cold" ? "cold start" : "preheated pot";
  const visibleStages = st.startMethod === "cold" ? st.stages.filter((s) => !s.isPreheat) : st.stages;

  const requestWake = useCallback(async () => {
    try { if (navigator.wakeLock && !wakeRef.current) wakeRef.current = await navigator.wakeLock.request("screen"); }
    catch (e) {}
  }, []);
  const releaseWake = useCallback(async () => {
    try { if (wakeRef.current) { await wakeRef.current.release(); wakeRef.current = null; } } catch (e) {}
  }, []);

  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const rem = endRef.current - Date.now();
      setRemainingMs(rem);
      const lead = st.warnLeadMin * 60 * 1000;
      if (burnRisk && !warnedRef.current && rem <= lead && rem > 0) { warnedRef.current = true; beep.beepWarn(); }
      const cm = checkRef.current.min;
      if (cm > 0 && !checkFiredRef.current) {
        const elapsedMin = (totalRef.current - rem) / 60000;
        if (elapsedMin >= cm) {
          checkFiredRef.current = true;
          beep.beepWarn();
          setCheckBanner(checkRef.current.label);
          if (bannerTimer.current) clearTimeout(bannerTimer.current);
          bannerTimer.current = setTimeout(() => setCheckBanner(""), 16000);
        }
      }
      if (rem <= 0) { setRemainingMs(0); setRunning(false); setFinished(true); beep.alarm(); }
    };
    tick();
    const iv = setInterval(tick, 250);
    return () => clearInterval(iv);
  }, [running, burnRisk, st.warnLeadMin, beep]);

  useEffect(() => {
    if (!(finished && burnRisk)) return;
    const iv = setInterval(() => beep.alarm(), 1700);
    return () => clearInterval(iv);
  }, [finished, burnRisk, beep]);

  useEffect(() => { if (!running && !finished) releaseWake(); }, [running, finished, releaseWake]);

  const start = (id, ms, opts = {}) => {
    beep.ensure();
    requestWake();
    warnedRef.current = false;
    checkFiredRef.current = false;
    setCheckBanner("");
    checkRef.current = { min: opts.checkMin || 0, label: opts.checkLabel || "Take the lid off" };
    endRef.current = Date.now() + ms;
    totalRef.current = ms;
    setActiveId(id);
    setTotalMs(ms);
    setRemainingMs(ms);
    setFinished(false);
    setRunning(true);
  };
  const pause = () => { setRemainingMs(endRef.current - Date.now()); setRunning(false); };
  const resume = () => { beep.ensure(); requestWake(); endRef.current = Date.now() + remainingMs; setRunning(true); };
  const reset = () => {
    setRunning(false); setFinished(false); setActiveId(null);
    setRemainingMs(0); setTotalMs(0); setCheckBanner(""); checkFiredRef.current = false; releaseWake();
  };
  const bump = (deltaMin) => {
    const d = deltaMin * 60 * 1000;
    if (running) { endRef.current += d; setRemainingMs(endRef.current - Date.now()); }
    else { setRemainingMs((r) => Math.max(0, r + d)); }
    totalRef.current = Math.max(60000, totalRef.current + d);
    setTotalMs((t) => Math.max(60000, t + d));
    if (deltaMin > 0) warnedRef.current = false;
  };

  const switchUnits = (u) => {
    if (u === st.units) return;
    setSt((p) => {
      const conv = u === "C" ? fToC : cToF;
      const convDelta = (d) => Math.round((u === "C" ? d * 5 / 9 : d * 9 / 5) * 10) / 10;
      return {
        ...p, units: u,
        refTemp: Math.round(conv(p.refTemp)),
        curTemp: Math.round(conv(p.curTemp)),
        interval: convDelta(p.interval),
        ddt: {
          ...p.ddt,
          target: Math.round(conv(p.ddt.target)), room: Math.round(conv(p.ddt.room)),
          flour: Math.round(conv(p.ddt.flour)), preferment: Math.round(conv(p.ddt.preferment)),
          friction: convDelta(p.ddt.friction),
        },
      };
    });
  };

  const setStartMethod = (m) => setSt((p) => {
    const bakeMin = m === "cold" ? 60 : 40;
    const lidOff = m === "cold" ? 52 : 20;
    return {
      ...p, startMethod: m, bakeCheckMin: lidOff,
      stages: p.stages.map((s) => s.id === "bake" ? { ...s, minutes: bakeMin } : s),
    };
  });

  return (
    <div className="bh">
      <style>{CSS}</style>

      <header className="bh__head">
        <div className="bh__brand num">BAKEHEAD</div>
        <div className="bh__tag">Hold the constants. Punch in the chaos. Don't burn it.</div>
      </header>

      <div className="tabs" role="tablist">
        <button className={`tab ${mode === "bake" ? "tab--on" : ""}`} onClick={() => setMode("bake")}>Bake timer</button>
        <button className={`tab ${mode === "along" ? "tab--on" : ""}`} onClick={() => setMode("along")}>Bake-along</button>
      </div>

      {/* ---------------- QUICK BAKE ---------------- */}
      {mode === "bake" && (
        <section className="panel">
          {activeId === "quick" ? (
            <>
              <Core remainingMs={remainingMs} totalMs={totalMs} burnRisk finished={finished}
                label={finished ? "PULL IT NOW" : remainingMs <= st.warnLeadMin * 60000 ? "pull it soon" : "in the oven"}
                sub={!finished && running ? `out around ${wallClock(remainingMs)}` : finished ? "alarm on — tap stop" : null} />
              {checkBanner && <div className="banner">🥖 {checkBanner}</div>}
              <div className="bumps">
                <button className="chip" onClick={() => bump(-5)}>−5</button>
                <button className="chip" onClick={() => bump(-1)}>−1</button>
                <button className="chip" onClick={() => bump(1)}>+1</button>
                <button className="chip" onClick={() => bump(5)}>+5</button>
              </div>
              <div className="controls">
                {finished ? (
                  <button className="btn btn--char" onClick={reset}>Stop alarm — I pulled it</button>
                ) : running ? (
                  <button className="btn" onClick={pause}>Pause</button>
                ) : (
                  <button className="btn btn--ember" onClick={resume}>Resume</button>
                )}
                {!finished && <button className="btn btn--ghost" onClick={reset}>Reset</button>}
              </div>
            </>
          ) : (
            <div className="setter">
              <div className="setter__lead">How long in the oven?</div>
              <div className="bigfield">
                <Stepper value={st.bakeMinutes} min={1} max={300} step={1}
                  onChange={(v) => setSt((p) => ({ ...p, bakeMinutes: v }))} suffix="min" />
              </div>
              <label className="warnrow">
                <span>Warn me</span>
                <Stepper small value={st.warnLeadMin} min={0} max={30} step={1}
                  onChange={(v) => setSt((p) => ({ ...p, warnLeadMin: v }))} suffix="min early" />
              </label>
              <label className="warnrow">
                <span>Lid off at</span>
                <Stepper small value={st.quickCheckMin} min={0} max={60} step={1}
                  onChange={(v) => setSt((p) => ({ ...p, quickCheckMin: v }))} suffix={st.quickCheckMin ? "min in" : "off"} />
              </label>
              <button className="btn btn--ember btn--wide"
                onClick={() => start("quick", st.bakeMinutes * 60000, { checkMin: st.quickCheckMin, checkLabel: "Take the lid off" })}>
                Start bake
              </button>
              <p className="hint">Dial heats up as time runs out and alarms early and again at zero. Lid on for the steam phase, then it nudges you to uncover for browning — set the lid-off minute.</p>
            </div>
          )}
        </section>
      )}

      {/* ---------------- BAKE-ALONG ---------------- */}
      {mode === "along" && (
        <section className="panel">
          <div className="tempbar">
            <div className="tempbar__main">
              <span className="eyebrow">Today's dough/room temp</span>
              <Stepper value={st.curTemp} min={st.units === "F" ? 40 : 4} max={st.units === "F" ? 110 : 43} step={1}
                onChange={(v) => setSt((p) => ({ ...p, curTemp: v }))} suffix={deg} />
            </div>
            <div className="units">
              <button className={`u ${st.units === "F" ? "u--on" : ""}`} onClick={() => switchUnits("F")}>°F</button>
              <button className={`u ${st.units === "C" ? "u--on" : ""}`} onClick={() => switchUnits("C")}>°C</button>
            </div>
          </div>

          <div className="calib">
            {st.altitudeFt.toLocaleString()} ft · oven boils ~{boil}{deg} · {startLabel} · calibrated {st.refTemp}{deg}
            {st.altFactor !== 1 ? ` · ferment ×${st.altFactor}` : ""}
            <button className="link" onClick={() => setEditing((e) => !e)}>{editing ? "done" : "setup"}</button>
          </div>

          {editing && (
            <div className="setupcard">
              <div className="setupcard__grid">
                <Field label={`Calibrated at ${deg}`} value={st.refTemp}
                  onChange={(v) => setSt((p) => ({ ...p, refTemp: v }))} />
                <Field label={`Doubles per ${deg}`} value={st.interval}
                  onChange={(v) => setSt((p) => ({ ...p, interval: v }))} />
                <Field label="Altitude (ft)" value={st.altitudeFt} step={10}
                  onChange={(v) => setSt((p) => ({ ...p, altitudeFt: v }))} />
                <Field label="Ferment ×factor" value={st.altFactor} step={0.05}
                  onChange={(v) => setSt((p) => ({ ...p, altFactor: Math.max(0.2, Math.min(1.5, v)) }))} />
              </div>
              <p className="hint hint--left">
                If your stage times come from your own bakes at this altitude, leave the factor at 1.0 — altitude is
                already in your numbers. If they're from a sea-level recipe, dough rises far faster up high
                (roughly ⅓–½ the time); tap below.
              </p>
              <button className="ghostlink" onClick={() => setSt((p) => ({ ...p, altFactor: 0.5 }))}>
                assume sea-level recipe → ×0.5
              </button>

              <div className="surface">
                <span className="surface__l">Vessel start</span>
                <div className="surface__opts">
                  {[["preheat", "Preheated"], ["cold", "Cold start"]].map(([m, lbl]) => (
                    <button key={m} className={`sbtn ${st.startMethod === m ? "sbtn--on" : ""}`} onClick={() => setStartMethod(m)}>{lbl}</button>
                  ))}
                </div>
              </div>
              <p className="hint hint--left">
                Enameled cast iron is oven-safe to ~500°F but dislikes thermal shock; some makers warn against
                preheating it empty. Preheated = searing pot, best spring (~45 min preheat, then 20 lid-on /
                20 lid-off). Cold start = dough into a cold pot into a cold oven, no preheat, enamel-safe
                (~50 lid-on / 5–10 lid-off).
              </p>

              <label className="warnrow warnrow--left">
                <span>Take lid off at</span>
                <Stepper small value={st.bakeCheckMin} min={0} max={120} step={1}
                  onChange={(v) => setSt((p) => ({ ...p, bakeCheckMin: v }))} suffix={st.bakeCheckMin ? "min in" : "off"} />
              </label>
              <p className="hint hint--left">
                Lid on traps the dough's steam for spring; lid off browns the crust — that uncovering is the
                one time-sensitive move, so the bake alarms you to do it. If the bottom over-darkens, lift the
                loaf out onto the rack for the last few minutes. Pull at ~{done}{deg} internal (a moist crumb
                can't pass the ~{boil}{deg} your water boils at, at this altitude).
              </p>

              <div className="setupcard__stages">
                {visibleStages.map((s) => (
                  <label key={s.id} className="stagerow">
                    <span>{s.name}</span>
                    <Stepper small value={s.minutes} min={1} max={1440} step={5}
                      onChange={(v) => setSt((p) => ({ ...p, stages: p.stages.map((x) => x.id === s.id ? { ...x, minutes: v } : x) }))}
                      suffix="min" />
                  </label>
                ))}
              </div>
            </div>
          )}

          {activeStage && (
            <>
              <Core remainingMs={remainingMs} totalMs={totalMs} burnRisk={!!activeStage.burnRisk} finished={finished}
                label={finished ? (activeStage.burnRisk ? "PULL IT NOW" : `${activeStage.name} done`) : activeStage.name}
                sub={!finished && running
                  ? (activeStage.burnRisk ? `out ~${wallClock(remainingMs)} · pull at ${done}${deg}` : `done around ${wallClock(remainingMs)}`)
                  : finished ? "tap a stage to continue" : null} />
              {checkBanner && <div className="banner">🥖 {checkBanner}</div>}
              <div className="bumps">
                <button className="chip" onClick={() => bump(-5)}>−5</button>
                <button className="chip" onClick={() => bump(-1)}>−1</button>
                <button className="chip" onClick={() => bump(1)}>+1</button>
                <button className="chip" onClick={() => bump(5)}>+5</button>
              </div>
              <div className="controls">
                {finished ? (
                  <button className={`btn ${activeStage.burnRisk ? "btn--char" : "btn--ember"}`} onClick={reset}>
                    {activeStage.burnRisk ? "Stop alarm" : "Clear"}
                  </button>
                ) : running ? (
                  <button className="btn" onClick={pause}>Pause</button>
                ) : (
                  <button className="btn btn--ember" onClick={resume}>Resume</button>
                )}
                {!finished && <button className="btn btn--ghost" onClick={reset}>Back to plan</button>}
              </div>
            </>
          )}

          {!activeStage && !editing && (
            <ol className="plan">
              {visibleStages.map((s, i) => {
                const eff = effectiveMinutes(s, st.refTemp, st.curTemp, st.interval, st.altFactor);
                const scaled = s.kind === "ferment" && eff !== s.minutes;
                return (
                  <li key={s.id} className="row">
                    <span className="row__n num">{String(i + 1).padStart(2, "0")}</span>
                    <span className="row__body">
                      <span className="row__name">
                        {s.name}
                        {s.isPreheat && <span className="tagpre">preheat</span>}
                        {s.burnRisk && <span className="tagburn">lid + burn</span>}
                        {s.kind === "ferment" && <span className="tagferm">temp-scaled</span>}
                      </span>
                      <span className="row__time num">
                        {fmtMins(eff)}
                        {scaled && <span className="row__base">base {fmtMins(s.minutes)}</span>}
                        {s.burnRisk && st.bakeCheckMin > 0 && <span className="row__base">lid off {st.bakeCheckMin}m</span>}
                        {s.burnRisk && <span className="row__base">pull {done}{deg}</span>}
                      </span>
                    </span>
                    <button className="row__go"
                      onClick={() => start(s.id, eff * 60000, s.id === "bake"
                        ? { checkMin: st.bakeCheckMin, checkLabel: "Take the lid off" } : {})}>
                      start
                    </button>
                  </li>
                );
              })}
            </ol>
          )}

          {!activeStage && (
            <div className="ddt">
              <button className="ddt__toggle" onClick={() => setShowDDT((v) => !v)}>
                {showDDT ? "▾" : "▸"} Water temp calculator <span className="ddt__why">dial out the chaos at the source</span>
              </button>
              {showDDT && (
                <div className="ddt__body">
                  <div className="ddt__grid">
                    <Field label={`Target dough ${deg}`} value={st.ddt.target}
                      onChange={(v) => setSt((p) => ({ ...p, ddt: { ...p.ddt, target: v } }))} />
                    <Field label={`Room ${deg}`} value={st.ddt.room}
                      onChange={(v) => setSt((p) => ({ ...p, ddt: { ...p.ddt, room: v } }))} />
                    <Field label={`Flour ${deg}`} value={st.ddt.flour}
                      onChange={(v) => setSt((p) => ({ ...p, ddt: { ...p.ddt, flour: v } }))} />
                    <Field label={`Friction ${deg}`} value={st.ddt.friction}
                      onChange={(v) => setSt((p) => ({ ...p, ddt: { ...p.ddt, friction: v } }))} />
                    {st.ddt.usePreferment && (
                      <Field label={`Preferment ${deg}`} value={st.ddt.preferment}
                        onChange={(v) => setSt((p) => ({ ...p, ddt: { ...p.ddt, preferment: v } }))} />
                    )}
                  </div>
                  <label className="ddt__check">
                    <input type="checkbox" checked={st.ddt.usePreferment}
                      onChange={(e) => setSt((p) => ({ ...p, ddt: { ...p.ddt, usePreferment: e.target.checked } }))} />
                    Using a starter / preferment (×4)
                  </label>
                  <div className="ddt__out"><span>Use water at</span><strong className="num">{ddtWaterTemp(st.ddt)}{deg}</strong></div>
                  <p className="hint">Up high, aim a touch cooler to slow the fast altitude rise. Hand-kneading friction ≈ 0–4°F. Watch the dough, not the clock.</p>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <footer className="bh__foot">
        Ferment = base × 2^((ref − today)/interval) × altitude factor (Sourdough Journey, Fresh Loaf).
        Altitude rise + boiling point: CSU Extension, NMSU, USDA FSIS. Dutch oven — lid traps steam for
        spring, uncover to brown; preheat or cold-start (The Perfect Loaf, King Arthur, Sourdough Journey). DDT: King Arthur.
        <span className="bh__foot2">Keep the screen on while a timer runs — background tabs throttle alarms.</span>
      </footer>
    </div>
  );
}

function Stepper({ value, onChange, min, max, step = 1, suffix, small }) {
  const set = (v) => onChange(Math.min(max, Math.max(min, Math.round(v * 100) / 100)));
  return (
    <div className={`stepper ${small ? "stepper--sm" : ""}`}>
      <button className="stepper__b" onClick={() => set(value - step)} aria-label="decrease">−</button>
      <span className="stepper__v num">{value}{suffix ? <em>{suffix}</em> : null}</span>
      <button className="stepper__b" onClick={() => set(value + step)} aria-label="increase">+</button>
    </div>
  );
}
function Field({ label, value, onChange, step = 1 }) {
  return (
    <label className="field">
      <span className="field__l">{label}</span>
      <input className="field__i num" type="number" step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Azeret+Mono:wght@500;600;700&family=Familjen+Grotesk:wght@400;500;600;700&display=swap');

.bh{
  --crust:#160F0B; --crumb:#241A13; --raise:#2E2118; --line:#3a2c20;
  --ember:#FF6A1A; --proof:#E8B84B; --char:#E5331F; --flour:#F3E9DC; --ash:#9A8B7C;
  font-family:'Familjen Grotesk',system-ui,sans-serif;
  background:radial-gradient(120% 80% at 50% -10%, #2a1d13 0%, var(--crust) 55%), var(--crust);
  color:var(--flour); min-height:100vh; margin:0; padding:22px 16px 40px;
  max-width:520px; margin-left:auto; margin-right:auto; -webkit-font-smoothing:antialiased;
}
.num{ font-family:'Azeret Mono',ui-monospace,monospace; font-variant-numeric:tabular-nums; }
.bh__head{ text-align:center; margin-bottom:18px; }
.bh__brand{ font-weight:700; letter-spacing:.22em; font-size:15px; color:var(--proof); text-shadow:0 0 18px rgba(232,184,75,.25); }
.bh__tag{ color:var(--ash); font-size:13.5px; margin-top:6px; }
.tabs{ display:flex; gap:6px; background:var(--crumb); border:1px solid var(--line); border-radius:14px; padding:5px; margin-bottom:18px; }
.tab{ flex:1; appearance:none; border:0; background:transparent; color:var(--ash); font:600 14.5px 'Familjen Grotesk',sans-serif; padding:11px; border-radius:10px; cursor:pointer; transition:.18s; }
.tab--on{ background:var(--raise); color:var(--flour); box-shadow:inset 0 0 0 1px var(--line); }
.panel{ display:flex; flex-direction:column; align-items:center; gap:16px; }

.core{ position:relative; width:280px; height:280px; margin:6px 0 2px; filter:drop-shadow(0 0 calc(28px * var(--glow,0)) rgba(255,106,26,.55)); }
.core__ring{ width:100%; height:100%; transform:rotate(-90deg); }
.core__track{ fill:none; stroke:#3a2b1f; stroke-width:14; }
.core__prog{ fill:none; stroke-width:14; stroke-linecap:round; transition:stroke-dashoffset .25s linear, stroke .4s ease; }
.core__inner{ position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; }
.core__time{ font-size:54px; font-weight:700; line-height:1; }
.core__label{ font-size:14px; color:var(--ash); text-transform:uppercase; letter-spacing:.16em; }
.core__sub{ font-size:13px; color:var(--proof); text-align:center; }
.core--danger .core__time{ color:var(--char); }
.core--danger{ animation:flash 1s steps(1,end) infinite; }
@keyframes flash{ 50%{ filter:drop-shadow(0 0 34px rgba(229,51,31,.85)); } }
@media (prefers-reduced-motion: reduce){ .core--danger{ animation:none; } }

.banner{ width:100%; box-sizing:border-box; background:rgba(255,106,26,.14); border:1px solid var(--ember);
  color:var(--proof); border-radius:11px; padding:11px 14px; text-align:center; font-weight:600; font-size:14.5px; }

.bumps{ display:flex; gap:8px; }
.chip{ appearance:none; border:1px solid var(--line); background:var(--crumb); color:var(--flour); font:600 15px 'Azeret Mono',monospace; min-width:54px; padding:9px 0; border-radius:11px; cursor:pointer; }
.chip:active{ background:var(--raise); }
.controls{ display:flex; gap:10px; width:100%; }
.btn{ flex:1; appearance:none; border:1px solid var(--line); background:var(--raise); color:var(--flour); font:600 16px 'Familjen Grotesk',sans-serif; padding:14px; border-radius:13px; cursor:pointer; transition:.15s; }
.btn--wide{ width:100%; }
.btn--ember{ background:linear-gradient(180deg,#ff7d33,var(--ember)); border-color:#ff7d33; color:#1a0d04; }
.btn--char{ background:var(--char); border-color:#ff5440; color:#fff; }
.btn--ghost{ background:transparent; flex:0 0 auto; padding-left:18px; padding-right:18px; color:var(--ash); }
.btn:active{ transform:translateY(1px); }

.setter{ width:100%; display:flex; flex-direction:column; align-items:center; gap:16px; padding-top:8px; }
.setter__lead{ font-size:16px; color:var(--flour); }
.bigfield .stepper__v{ font-size:40px; }
.warnrow{ display:flex; align-items:center; gap:12px; color:var(--ash); font-size:14px; }
.warnrow--left{ width:100%; justify-content:space-between; }
.hint{ color:var(--ash); font-size:12.5px; text-align:center; line-height:1.55; max-width:42ch; margin:2px 0 0; }
.hint--left{ text-align:left; max-width:none; }

.stepper{ display:inline-flex; align-items:center; gap:14px; }
.stepper__b{ appearance:none; width:42px; height:42px; border-radius:12px; border:1px solid var(--line); background:var(--crumb); color:var(--flour); font-size:22px; line-height:1; cursor:pointer; }
.stepper__b:active{ background:var(--raise); }
.stepper__v{ font-size:28px; font-weight:600; min-width:84px; text-align:center; }
.stepper__v em{ font-style:normal; font-size:13px; color:var(--ash); margin-left:5px; }
.stepper--sm .stepper__b{ width:32px; height:32px; font-size:18px; border-radius:9px; }
.stepper--sm .stepper__v{ font-size:18px; min-width:auto; }
.stepper--sm .stepper__v em{ font-size:11px; }

.tempbar{ width:100%; box-sizing:border-box; display:flex; justify-content:space-between; align-items:flex-end; background:var(--crumb); border:1px solid var(--line); border-radius:14px; padding:14px 16px; }
.eyebrow{ display:block; font-size:11px; text-transform:uppercase; letter-spacing:.14em; color:var(--ash); margin-bottom:8px; }
.units{ display:flex; gap:4px; background:var(--crust); border:1px solid var(--line); border-radius:10px; padding:3px; }
.u{ appearance:none; border:0; background:transparent; color:var(--ash); font:600 13px 'Familjen Grotesk',sans-serif; padding:7px 10px; border-radius:7px; cursor:pointer; }
.u--on{ background:var(--raise); color:var(--flour); }
.calib{ width:100%; box-sizing:border-box; font-size:12px; color:var(--ash); margin:-2px 2px 2px; line-height:1.5; }
.link{ appearance:none; border:0; background:none; color:var(--proof); font:inherit; cursor:pointer; margin-left:8px; text-decoration:underline; }

.setupcard{ width:100%; box-sizing:border-box; background:var(--crumb); border:1px solid var(--line); border-radius:13px; padding:15px; }
.setupcard__grid{ display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.ghostlink{ appearance:none; border:1px dashed var(--line); background:transparent; color:var(--proof); font:600 13px 'Familjen Grotesk',sans-serif; padding:8px 12px; border-radius:9px; cursor:pointer; margin:8px 0 4px; }
.surface{ display:flex; align-items:center; justify-content:space-between; margin:12px 0 4px; }
.surface__l{ font-size:13.5px; color:var(--ash); }
.surface__opts{ display:flex; gap:4px; background:var(--crust); border:1px solid var(--line); border-radius:10px; padding:3px; }
.sbtn{ appearance:none; border:0; background:transparent; color:var(--ash); font:600 13px 'Familjen Grotesk',sans-serif; padding:7px 11px; border-radius:7px; cursor:pointer; }
.sbtn--on{ background:var(--raise); color:var(--flour); }
.setupcard__stages{ margin-top:12px; border-top:1px solid var(--line); padding-top:10px; display:flex; flex-direction:column; gap:6px; }
.stagerow{ display:flex; align-items:center; justify-content:space-between; font-size:13.5px; color:var(--flour); }

.plan{ width:100%; list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:8px; }
.row{ display:flex; align-items:center; gap:12px; background:var(--crumb); border:1px solid var(--line); border-radius:13px; padding:13px 14px; }
.row__n{ font-size:14px; color:var(--ember); font-weight:600; opacity:.8; }
.row__body{ flex:1; display:flex; flex-direction:column; gap:5px; }
.row__name{ font-size:15.5px; font-weight:500; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.tagburn{ font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:var(--char); border:1px solid var(--char); border-radius:6px; padding:2px 6px; }
.tagferm{ font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:var(--proof); border:1px solid #6a5526; border-radius:6px; padding:2px 6px; }
.tagpre{ font-size:10px; text-transform:uppercase; letter-spacing:.08em; color:var(--ember); border:1px solid #6a4326; border-radius:6px; padding:2px 6px; }
.row__time{ font-size:15px; color:var(--flour); display:flex; align-items:baseline; gap:10px; flex-wrap:wrap; }
.row__base{ font-size:11.5px; color:var(--ash); }
.row__go{ appearance:none; border:1px solid #ff7d33; background:linear-gradient(180deg,#ff7d33,var(--ember)); color:#1a0d04; font:600 13px 'Familjen Grotesk',sans-serif; padding:9px 16px; border-radius:10px; cursor:pointer; }
.row__go:active{ transform:translateY(1px); }

.ddt{ width:100%; box-sizing:border-box; margin-top:4px; border:1px solid var(--line); border-radius:13px; overflow:hidden; }
.ddt__toggle{ width:100%; text-align:left; appearance:none; border:0; background:var(--crumb); color:var(--flour); font:600 14.5px 'Familjen Grotesk',sans-serif; padding:13px 14px; cursor:pointer; }
.ddt__why{ color:var(--ash); font-weight:400; font-size:12.5px; margin-left:6px; }
.ddt__body{ padding:14px; background:var(--crust); border-top:1px solid var(--line); }
.ddt__grid{ display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.field{ display:flex; flex-direction:column; gap:5px; }
.field__l{ font-size:11.5px; color:var(--ash); }
.field__i{ background:var(--crumb); border:1px solid var(--line); border-radius:9px; color:var(--flour); font-size:16px; padding:9px 11px; width:100%; box-sizing:border-box; }
.ddt__check{ display:flex; align-items:center; gap:8px; font-size:13.5px; color:var(--ash); margin:12px 0 8px; }
.ddt__out{ display:flex; align-items:baseline; justify-content:space-between; background:var(--crumb); border:1px solid var(--line); border-radius:11px; padding:12px 16px; }
.ddt__out span{ color:var(--ash); font-size:14px; }
.ddt__out strong{ font-size:30px; color:var(--proof); }

.bh__foot{ margin-top:26px; color:#6f6052; font-size:11px; line-height:1.6; text-align:center; }
.bh__foot2{ display:block; margin-top:6px; color:#856f5c; }
`;
