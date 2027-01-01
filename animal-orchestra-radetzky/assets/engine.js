/* ==========================================================================
   동물 오케스트라 · 라데츠키 행진곡 — Web Audio engine & stage controller
   Real recorded instrument samples (UIowa MIS + VSCO 2, CC0) play the score.
   Piece: Johann Strauss I — Radetzky March, Op. 228 (Vienna, 1848, public domain)
   after the composer's own Haslinger first edition (CC0 transcription), transposed
   down a whole tone to C major (Trio: G major), 4/4 march bars at ♩ = 120:
   fanfare intro → 1st theme A → 2nd theme B → Trio → finale A′ (90 s, 45 bars).
   ========================================================================== */
(function () {
  'use strict';

  // ---------------------------------------------------------------- constants
  const BPM = 120;
  const BEAT = 60 / BPM;           // 0.5 s (one quarter note; 1 app bar = one 4/4 measure)
  const BAR = BEAT * 4;            // 2.0 s (4 beats = one 4/4 measure of the edition)
  const TOTAL_BARS = 45;
  const TOTAL_BEATS = 180;         // 45 bars × 4 beats = 90.0 s
  const DURATION = TOTAL_BEATS * BEAT; // 90.0 s
  const FINAL_BEAT = 168;          // the edition's closing bar (three C-major chord blows, beats 168–170)
  const CHEER_BEAT = 168 + 0.62;   // banner + confetti 0.31 s after the final chord
  // progressive joining (in 4-beat bars, in the same order as always):
  // 큰북 0 · 스네어 0.25 (beat 1) · 셰이커+실로폰 0.5 (beat 2) · 하프 1 (beat 4) ·
  // 피아노 2 (beat 8) · 콘트라베이스 3 (beat 12) · 첼로 4 (beat 16, 1주제) ·
  // 트럼펫 5 (beat 20) · 플루트 6 (beat 24) · 바이올린 7 (beat 28)
  const ENTRANCE_BAR = [0, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 7];

  const INST = [
    { name: '큰북',        en: 'Bass Drum',     animal: '거북이',       asset: '01_bassdrum' },
    { name: '스네어 드럼', en: 'Snare Drum',    animal: '토끼',         asset: '02_snare' },
    { name: '셰이커',      en: 'Shaker',        animal: '원숭이',       asset: '03_shaker' },
    { name: '하프',        en: 'Harp',          animal: '펭귄',         asset: '04_harp' },
    { name: '피아노',      en: 'Piano',         animal: '아기 돼지',     asset: '05_piano' },
    { name: '콘트라베이스', en: 'Double Bass',   animal: '당나귀',       asset: '06_bass' },
    { name: '첼로',        en: 'Cello',         animal: '사자',         asset: '07_cello' },
    { name: '트럼펫',      en: 'Trumpet',       animal: '곰',           asset: '08_trumpet' },
    { name: '플루트',      en: 'Flute',         animal: '고양이',       asset: '09_flute' },
    { name: '바이올린',    en: 'Violins',       animal: '늑대 & 캥거루', asset: '10_violins' }
  ];

  // channel balance trims (static gain per instrument)
  // v3: real recorded samples replace the synthesized voices (see SAMPLE_* below).
  // Trims are calibrated so every solo instrument lands in a similar RMS window.
  // v2 (real Haslinger score): measured per-section solo RMS — melody leaders flute .055–.067 /
  // piano .046–.059 / violin .039–.059, bass warm .055–.061 (trim 1.78 → 1.38, −2.2 dB so the
  // tune stays in front), trumpet .014–.020 (−7.96 dB, festive without overpowering).
  // Free-play resets the piano (1.08 → 1.00), bass (1.38 → 1.00) and violin (0.98 → 1.00) trims
  // in setupFreeGraph so its 도~솔 taps keep the balanced v4.2 loudness.
  const CHANNEL_TRIM = [1.00, 1.00, 1.00, 1.00, 1.08, 1.38, 1.00, 0.40, 1.00, 0.98];
  const MASTER_VOL = 0.45;
  const LIMITER_CEIL = 0.845;

  // v4: gentle warm EQ on the violin channel only, so the violins sing inside the
  // ensemble instead of poking out — tames the sharp ~3 kHz bow edge (peaking −3 dB)
  // and adds a soft warm roll-off above ~5 kHz. Applied to every graph (live, free-play,
  // offline) so measurements and playback stay in agreement.
  const CHANNEL_EQ = {
    // v4.3: gentle upper-harmonic warmth on the contrabass (~180–320 Hz) so the bass line
    // reads on phone speakers without muddying the low end
    5: [
      { type: 'peaking', f: 250, Q: 0.75, gain: 2.0 }
    ],
    9: [
      { type: 'peaking', f: 3100, Q: 0.90, gain: -3.5 },
      { type: 'lowpass',  f: 4800, Q: 0.50 }
    ]
  };

  // ---------------------------------------------------------- v3 real samples
  // University of Iowa Musical Instrument Samples (Lawrence Fritts — free, no
  // restrictions) for violin, cello, double bass, flute, trumpet, piano and
  // xylophone; VSCO 2 Community Edition (CC0) for harp, bass drum, snare,
  // shaker (tambourine shake) and crash cymbal. Files are trimmed mono MP3s in
  // assets/samples/. m = MIDI note, d = clip seconds, f0 = measured fundamental
  // (0 = unpitched/nominal), ls/le = loop window inside the clip (seconds).
  // v3.1: violin arco clips are rebuilt from the UIowa MIS raw takes so the bow starts at
  // the loud, full-bodied part of the stroke (the raw swell takes ~0.7-1.9 s to reach level,
  // which made every 1-beat violin note near-silent). Each clip is an overlap-added tile
  // chain; ls..le is exactly one tile, so the Web Audio loop point is phase-continuous.
  const SAMPLES = {
    vn_d4: { m: 62, d: 0.81, f0: 295.0, ls: 0.52, le: 0.78 },
    vn_a4: { m: 69, d: 0.81, f0: 441.6, ls: 0.52, le: 0.78 },
    vn_d5: { m: 74, d: 0.81, f0: 589.3, ls: 0.52, le: 0.78 },
    vn_g5: { m: 79, d: 0.81, f0: 791.3, ls: 0.52, le: 0.78 },
    vn_c6: { m: 84, d: 0.435, f0: 1029.9, ls: 0.27, le: 0.405 },
    vn_g6: { m: 91, d: 0.51, f0: 1546.0, ls: 0.32, le: 0.48 },
    vn_p_d4: { m: 62, d: 0.70, f0: 293.6, ls: 0.39, le: 0.63 },
    vn_p_a4: { m: 69, d: 0.20, f0: 444.1, ls: 0.00, le: 0.00 },
    vc_c3: { m: 48, d: 2.00, f0: 135.2, ls: 0.84, le: 1.72 },
    vc_g3: { m: 55, d: 2.00, f0: 201.3, ls: 0.84, le: 1.72 },
    vc_c4: { m: 60, d: 2.00, f0: 258.2, ls: 0.84, le: 1.72 },
    vc_g4: { m: 67, d: 2.00, f0: 390.1, ls: 0.84, le: 1.72 },
    vc_p_d3: { m: 50, d: 0.80, f0: 146.4, ls: 0.44, le: 0.72 },
    vc_p_g3: { m: 55, d: 0.43, f0: 0.0, ls: 0.24, le: 0.39 },
    vc_p_c4: { m: 60, d: 0.61, f0: 264.8, ls: 0.33, le: 0.55 },
    // v4.3 FIX: the UIowa 'Bass.arco.ff.sulE.C3' clip actually sounds A2 (~110 Hz), not C3
    // (130.8 Hz). The old f0 133.1 was a harmonic-fit error, so the C3 / D3 bass notes came
    // out ~3 semitones flat. Measured fundamental in the used window (0.15–0.7 s): 109.95 Hz.
    vb_c3: { m: 48, d: 2.00, f0: 109.95, ls: 0.84, le: 1.72 },
    vb_g3: { m: 55, d: 1.64, f0: 197.7, ls: 0.69, le: 1.41 },
    vb_c4: { m: 60, d: 1.54, f0: 266.3, ls: 0.65, le: 1.33 },
    vb_d4: { m: 62, d: 2.00, f0: 286.6, ls: 0.84, le: 1.72 },
    vb_p_c3: { m: 48, d: 0.86, f0: 126.5, ls: 0.47, le: 0.78 },
    vb_p_g3: { m: 55, d: 0.79, f0: 197.7, ls: 0.43, le: 0.71 },
    vb_p_c4: { m: 60, d: 0.85, f0: 261.4, ls: 0.47, le: 0.76 },
    fl_c6: { m: 84, d: 1.80, f0: 1070.1, ls: 0.76, le: 1.55 },
    fl_g6: { m: 91, d: 1.80, f0: 1614.5, ls: 0.76, le: 1.55 },
    fl_b6: { m: 95, d: 1.80, f0: 2029.2, ls: 0.76, le: 1.55 },
    tp_d4: { m: 62, d: 1.80, f0: 294.6, ls: 0.76, le: 1.55 },
    tp_a4: { m: 69, d: 1.80, f0: 441.3, ls: 0.76, le: 1.55 },
    tp_e5: { m: 76, d: 1.80, f0: 667.9, ls: 0.76, le: 1.55 },
    tp_b5: { m: 83, d: 1.80, f0: 1002.8, ls: 0.76, le: 1.55 },
    pn_c3: { m: 48, d: 2.40, f0: 131.0, ls: 1.32, le: 2.16 },
    pn_g3: { m: 55, d: 2.40, f0: 196.7, ls: 1.32, le: 2.16 },
    pn_c4: { m: 60, d: 2.40, f0: 262.4, ls: 1.32, le: 2.16 },
    pn_g4: { m: 67, d: 2.40, f0: 393.6, ls: 1.32, le: 2.16 },
    pn_c5: { m: 72, d: 2.23, f0: 525.7, ls: 1.23, le: 2.00 },
    pn_c6: { m: 84, d: 1.92, f0: 1052.5, ls: 1.05, le: 1.72 },
    hp_c3: { m: 48, d: 2.20, f0: 130.6, ls: 1.21, le: 1.98 },
    hp_g3: { m: 55, d: 2.20, f0: 195.0, ls: 1.21, le: 1.98 },
    hp_d4: { m: 62, d: 2.20, f0: 291.5, ls: 1.21, le: 1.98 },
    hp_a4: { m: 69, d: 1.31, f0: 437.6, ls: 0.72, le: 1.18 },
    hp_e5: { m: 76, d: 2.20, f0: 654.9, ls: 1.21, le: 1.98 },
    hp_b5: { m: 83, d: 1.08, f0: 982.9, ls: 0.59, le: 0.97 },
    hp_d6: { m: 86, d: 0.77, f0: 1169.2, ls: 0.42, le: 0.69 },
    xy_c5: { m: 72, d: 0.43, f0: 526.3, ls: 0.24, le: 0.39 },
    xy_c6: { m: 84, d: 0.28, f0: 1053.6, ls: 0.15, le: 0.25 },
    xy_c7: { m: 96, d: 0.14, f0: 2105.5, ls: 0.00, le: 0.00 },
    bd1: { m: 0, d: 0.84, f0: 0.0, ls: 0.00, le: 0.00 },
    bd2: { m: 0, d: 0.84, f0: 0.0, ls: 0.00, le: 0.00 },
    sn1: { m: 0, d: 0.27, f0: 0.0, ls: 0.00, le: 0.00 },
    sh1: { m: 0, d: 0.32, f0: 0.0, ls: 0.00, le: 0.00 },
    cy1: { m: 0, d: 1.45, f0: 0.0, ls: 0.00, le: 0.00 }
  };
  const SAMPLE_POOLS = {
    violin: ['vn_d4', 'vn_a4', 'vn_d5', 'vn_g5', 'vn_c6', 'vn_g6'],
    violinPizz: ['vn_p_d4', 'vn_p_a4'],
    cello: ['vc_c3', 'vc_g3', 'vc_c4', 'vc_g4'],
    celloPizz: ['vc_p_d3', 'vc_p_g3', 'vc_p_c4'],
    bass: ['vb_c3', 'vb_g3', 'vb_c4', 'vb_d4'],
    bassPizz: ['vb_p_c3', 'vb_p_g3', 'vb_p_c4'],
    flute: ['fl_c6', 'fl_g6', 'fl_b6'],
    trumpet: ['tp_d4', 'tp_a4', 'tp_e5', 'tp_b5'],
    piano: ['pn_c3', 'pn_g3', 'pn_c4', 'pn_g4', 'pn_c5', 'pn_c6'],
    harp: ['hp_c3', 'hp_g3', 'hp_d4', 'hp_a4', 'hp_e5', 'hp_b5', 'hp_d6'],
    xylo: ['xy_c5', 'xy_c6', 'xy_c7']
  };
  // per-instrument sample gain (after CHANNEL_TRIM) — tuned by solo RMS
  // v3.1 balance: trumpet tucked down (measured in CHANNEL_TRIM above); flute & violin lifted
  // so they are the two clearest, loudest singing voices on a phone speaker (300 Hz–4 kHz).
  // v3.3: flute and violin eased down ~1.7 dB (×0.82) — just a touch softer, still prominent.
  const SAMPLE_GAIN = {
    kick: 0.66, crash: 0.34, snare: 1.00, shaker: 0.58, xylo: 0.62,
    harp: 1.02, piano: 0.86, bassArco: 1.10, bassPizz: 1.10, celloArco: 1.30,
    celloPizz: 1.20, trumpet: 1.15, trumpetStab: 1.05, flute: 1.85, fluteBody: 0.86,
    // v4: violin eased a further ~1.4 dB (1.48 → 1.26) and its soft pad layer (0.70 → 0.60)
    // so it sits warmly alongside flute / cello / piano instead of on top of them.
    violin: 1.26, violinPad: 0.60, violinPizz: 1.25
  };

  let sampleRawPromise = null;
  let sampleRawMap = null;
  const sampleDecoded = new Map();   // sampleRate -> { key: AudioBuffer }
  const samplePending = new Map();   // sampleRate -> Promise

  function b64ToBuffer(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }

  // Samples travel inside assets/samples-data.js (window.__AO_SAMPLE_DATA) so the
  // page never needs a network fetch. If a clip is missing there, try the
  // relative file path; if that also fails the clip falls back to the synth.
  function loadRawSamples() {
    if (sampleRawPromise) return sampleRawPromise;
    sampleRawPromise = (async () => {
      const keys = Object.keys(SAMPLES);
      const out = {};
      const missing = [];
      const data = (typeof window !== 'undefined' && window.__AO_SAMPLE_DATA) || null;
      if (data) {
        for (const k of keys) {
          try { out[k] = data[k] ? b64ToBuffer(data[k]) : null; } catch (e) { out[k] = null; }
          if (!out[k]) missing.push(k);
        }
        try { window.__AO_SAMPLE_DATA = null; } catch (e) {}
      } else {
        for (const k of keys) missing.push(k);
      }
      if (missing.length) {
        await Promise.all(missing.map(async (k) => {
          try {
            const r = await fetch('assets/samples/' + k + '.mp3');
            if (!r.ok) throw new Error('http ' + r.status);
            out[k] = await r.arrayBuffer();
          } catch (e) { out[k] = null; }
        }));
      }
      sampleRawMap = out;
      return out;
    })();
    return sampleRawPromise;
  }

  async function ensureSampleBuffers(ctx) {
    const sr = ctx.sampleRate;
    if (sampleDecoded.has(sr)) return sampleDecoded.get(sr);
    if (samplePending.has(sr)) return samplePending.get(sr);
    const job = (async () => {
      let raw = null;
      try { raw = await loadRawSamples(); } catch (e) { raw = null; }
      const map = {};
      if (raw) {
        const keys = Object.keys(raw).filter((k) => raw[k]);
        await Promise.all(keys.map(async (k) => {
          try {
            const ab = raw[k].slice(0);
            const buf = await new Promise((res, rej) => {
              const p = ctx.decodeAudioData(ab, res, rej);
              if (p && p.catch) p.catch(rej);
            });
            if (buf) map[k] = buf;
          } catch (e) { /* this clip falls back to the synth voice */ }
        }));
      }
      sampleDecoded.set(sr, map);
      return map;
    })();
    samplePending.set(sr, job);
    return job;
  }

  // ---------------------------------------------------------- music notation
  // RADETZKY MARCH, Op. 228 — Johann Strauss I (Vienna, 1848 · CC0 transcription)
  // Note-for-note after the composer's own piano edition (Vienna, Tobias Haslinger's
  // Witwe & Sohn, 1848 — plate T. H. 10,996, scanned at IMSLP 322630). The Noctave
  // edition (noctavepiano.com, CC0 1.0) enters that first edition without changing a
  // note; every measure below is transposed down a whole tone (D major → C major; the
  // Trio's A major → G major) so the children's 도·레·미·파·솔 bar sits in C major.
  // The edition prints 4/4 (one 4/4 measure = two 2/4 march bars). Here 1 beat = one
  // quarter note = 0.5 s at ♩= 120, and 1 app bar = 4 beats = one 4/4 measure = 2.0 s:
  //   bars  0– 3  beat   0– 16  팡파르         (M1–M4: 6 chord blows → fanfare call → V pickup)
  //   bars  4–19  beat  16– 80  1주제 A        (M5–M20, 16 bars · C major)
  //   bars 20–26  beat  80–108  2주제 B        (M21 pickup + M22–M28, 7 bars · C major)
  //   bars 27–34  beat 108–140  트리오          (M74 pickup + M75–M82, 8 bars · G major, with trill)
  //   bars 35–42  beat 140–172  피날레 A′       (M13–M20 again, tutti · C major)
  //   beat 168 the edition's three closing chord blows · 172–180 "bravo!" coda → 90.0 s
  const SEC_A = 16, SEC_B = 80, SEC_TRIO = 108, SEC_FIN = 140, SEC_CODA = 168;

  const PC = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
  function nn(s) {
    const m = /^([A-G][#b]?)(-?\d)$/.exec(s);
    if (!m) throw new Error('bad note ' + s);
    return 12 * (parseInt(m[2], 10) + 1) + PC[m[1]];
  }

  // Chord shapes (MIDI) — all transposed down a whole tone from the Haslinger edition.
  //   bass  = the printed left-hand bass note (double bass "oom" on beats 1 & 3)
  //   alt   = its march answer (beat 2 & 4)
  //   triad = piano "pah" chord · cello = two warm harmony notes · arp = harp broken chord
  const CH = {
    // ---- C major: 1주제 (M5–M20), 2주제 (M22–M28), 피날레 ----
    C:    { bass: 48, alt: 55, triad: [64, 67, 72], cello: [55, 64], arp: [48, 55, 64, 72] },
    Ce:   { bass: 52, alt: 55, triad: [64, 67, 72], cello: [55, 64], arp: [52, 55, 64, 72] },
    Cg:   { bass: 43, alt: 48, triad: [64, 67, 72], cello: [55, 64], arp: [55, 64, 67, 72] },
    G:    { bass: 43, alt: 50, triad: [62, 67, 71], cello: [59, 62], arp: [55, 62, 67, 71] },
    Gd:   { bass: 50, alt: 55, triad: [62, 67, 71], cello: [59, 62], arp: [50, 55, 62, 67] },
    Gb:   { bass: 47, alt: 50, triad: [62, 67, 71], cello: [59, 62], arp: [47, 55, 62, 67] },
    G7:   { bass: 43, alt: 50, triad: [59, 62, 65], cello: [59, 65], arp: [55, 59, 62, 65] },
    G7b:  { bass: 47, alt: 50, triad: [59, 62, 65], cello: [59, 65], arp: [47, 55, 59, 65] },
    G7f:  { bass: 53, alt: 55, triad: [59, 62, 65], cello: [59, 65], arp: [53, 59, 62, 65] },
    D7:   { bass: 50, alt: 57, triad: [66, 69, 72], cello: [54, 60], arp: [50, 54, 57, 60] },
    D:    { bass: 50, alt: 54, triad: [66, 69, 74], cello: [54, 62], arp: [50, 54, 57, 62] },
    F:    { bass: 53, alt: 60, triad: [65, 69, 72], cello: [57, 60], arp: [53, 60, 65, 69] },
    Fa:   { bass: 45, alt: 48, triad: [65, 69, 72], cello: [57, 60], arp: [48, 53, 60, 65] },
    Fc:   { bass: 48, alt: 53, triad: [65, 69, 72], cello: [57, 60], arp: [48, 53, 60, 65] },
    // ---- G major: 트리오 (M75–M82) — the trio's D7 keeps the printed F# bass / D answer ----
    T_D7: { bass: 54, alt: 50, triad: [66, 69, 72], cello: [54, 60], arp: [54, 57, 60, 62] },
    T_G:  { bass: 43, alt: 50, triad: [62, 67, 71], cello: [59, 62], arp: [55, 62, 67, 71] },
    T_Gd: { bass: 50, alt: 55, triad: [62, 67, 71], cello: [59, 62], arp: [50, 55, 62, 67] }
  };

  // The melodies: one entry per 4/4 measure, every note
  //   [note name (already transposed), position in beats 0–4, length in beats, grace note, ornament]
  // copied from the Haslinger edition (grace notes included: "the grace notes before the
  // F sharp are played just before the beat, very quickly" — Haslinger writes them before
  // every turn on the 3rd degree, transposed here to E with its F / D# neighbours).

  // 1주제 A — M5–M20, D major → C major (16 bars · L.H. chords in CH_A)
  //   미 … 파–미–레# | 미 … 파–미–레# / 미–레–도 / 미–라–솔 / 파–라–솔 / 미–라–솔 / 레–시–도–라 / 시–솔–파#–솔–라–솔–파 …
  const MEL_A = [
    [['E5', 0, 0.5], ['E5', 1, 0.5, 'F5'], ['D#5', 1.5, 0.5], ['E5', 2, 0.5], ['E5', 3, 0.5, 'F5'], ['D#5', 3.5, 0.5]],  // M5
    [['E5', 0, 0.5], ['D5', 1, 0.5], ['C5', 2, 0.5], ['E5', 3, 0.5, 'F5'], ['D#5', 3.5, 0.5]],                          // M6
    [['E5', 0, 0.5], ['E5', 1, 0.5, 'F5'], ['D#5', 1.5, 0.5], ['E5', 2, 0.5], ['E5', 3, 0.5, 'F5'], ['D#5', 3.5, 0.5]],  // M7
    [['E5', 0, 0.5], ['A5', 1, 0.5], ['G5', 2, 0.5], ['G5', 3, 0.5], ['E5', 3.5, 0.5]],                                 // M8
    [['F5', 0, 0.5], ['A5', 1, 0.5], ['G5', 2, 0.5], ['G5', 3, 0.5], ['D5', 3.5, 0.5]],                                 // M9
    [['E5', 0, 0.5], ['A5', 1, 0.5], ['G5', 2, 0.5], ['G5', 3, 0.5], ['E5', 3.5, 0.5]],                                 // M10
    [['D5', 0, 0.5], ['B5', 1, 1], ['C5', 2, 0.5], ['A5', 3, 1]],                                                       // M11
    [['B4', 0, 0.5], ['G5', 1, 0.5], ['F#5', 1.5, 0.5], ['G5', 2, 0.5], ['A5', 2.5, 0.5], ['G5', 3, 0.5], ['F5', 3.5, 0.5]], // M12
    [['E5', 0, 0.5], ['E5', 1, 0.5, 'F5'], ['D#5', 1.5, 0.5], ['E5', 2, 0.5], ['E5', 3, 0.5, 'F5'], ['D#5', 3.5, 0.5]],  // M13
    [['E5', 0, 0.5], ['D5', 1, 0.5], ['C5', 2, 0.5], ['E5', 3, 0.5, 'F5'], ['D#5', 3.5, 0.5]],                          // M14
    [['E5', 0, 0.5], ['E5', 1, 0.5, 'F5'], ['D#5', 1.5, 0.5], ['E5', 2, 0.5], ['E5', 3, 0.5, 'F5'], ['D#5', 3.5, 0.5]],  // M15
    [['E5', 0, 0.5], ['A5', 1, 0.5], ['G5', 2, 0.5], ['G5', 3, 0.5], ['E5', 3.5, 0.5]],                                 // M16
    [['F#5', 0, 0.5], ['E6', 1, 0.5], ['D6', 2, 2]],                                                                    // M17
    [['D6', 1, 0.5], ['C6', 2, 2]],                                                                                     // M18
    [['B5', 0, 1.5], ['A5', 1.5, 0.5], ['G5', 2, 0.5], ['F5', 2.5, 0.5], ['E5', 3, 0.5], ['D5', 3.5, 0.5]],             // M19
    [['C5', 0, 1], ['C5', 1, 1], ['C5', 2, 1]]                                                                          // M20
  ];
  // half-bar left-hand chords of 1주제 (one [first 2 beats, last 2 beats] pair per bar)
  const CH_A = [
    ['C', 'C'], ['C', 'C'], ['C', 'C'], ['C', 'C'],                       // M5–M8
    ['G7b', 'G7b'], ['C', 'C'], ['Gd', 'D7'], ['Gb', 'G7'],                // M9–M12
    ['C', 'C'], ['C', 'C'], ['C', 'C'], ['C', 'C'],                       // M13–M16
    ['D', 'G7'], ['C', 'C'], ['G7f', 'G7'], ['C', 'C']                     // M17–M20
  ];

  // 2주제 B — M22–M28, D major → C major (7 bars; M21 is the two-eighth pickup below)
  //   도 … 레–도–시 | 도 … 레–도–시 / 도–파–라 / 도–레–도–시 / 도–미–솔 / 솔~ 파 / 라~ 솔 / 시–시–라–솔
  const MEL_B = [
    [['C6', 0, 0.5], ['C6', 1, 0.5, 'D6'], ['B5', 1.5, 0.5], ['C6', 2, 0.5], ['C6', 3, 0.5, 'D6'], ['B5', 3.5, 0.5]],  // M22
    [['C6', 0, 0.5], ['F6', 1, 0.5], ['A5', 2, 0.5], ['C6', 3, 0.5, 'D6'], ['B5', 3.5, 0.5]],                          // M23
    [['C6', 0, 0.5], ['C6', 1, 0.5, 'D6'], ['B5', 1.5, 0.5], ['C6', 2, 0.5], ['C6', 3, 0.5, 'D6'], ['B5', 3.5, 0.5]],  // M24
    [['C6', 0, 0.5], ['E6', 1, 0.5], ['G5', 2, 0.5], ['G4', 3, 0.25], ['G5', 3.25, 0.25]],                              // M25
    [['G5', 0, 2], ['F5', 2, 0.5], ['G4', 3, 0.25], ['A5', 3.25, 0.25]],                                                // M26
    [['A5', 0, 2], ['G5', 2, 0.5], ['E5', 3, 0.25], ['C6', 3.25, 0.25]],                                                // M27
    // M28: the edition's last eighth (F5) is left to the Trio's F#–G pickup, which takes its beat here
    [['B5', 0, 0.5], ['B5', 1, 0.5], ['A5', 1.5, 0.5], ['G5', 2, 0.5]]                                                  // M28
  ];
  const CH_B = [
    ['Fc', 'F'], ['Fa', 'Fc'], ['C', 'Ce'], ['Cg', 'C'], ['G7', 'G7'], ['Cg', 'C'], ['G7', 'G7']   // M22–M28
  ];
  // M21 pickup (beat 79): the turn figure's two eighths that launch 2주제
  const PICKUP_B = [['C6', 0, 0.5, 'D6'], ['B5', 0.5, 0.5]];

  // 트리오 — M75–M82, A major → G major (8 bars; M74 is the two-eighth pickup below)
  // G major solfege (G = 도): 레–파–시~ 라 / 솔–파–파–파 / 미–솔–도~ / 도(trill)–시–도 / …
  //   … 미–솔–도–미–솔~ 파–미 / 레–도–시–라–솔–파–미–레
  const MEL_T = [
    [['A4', 0, 0.5], ['C5', 0.5, 0.5], ['F#5', 1, 2], ['E5', 3, 1]],                                                      // M75
    [['D5', 0, 1], ['C5', 1, 0.5], ['C5', 2, 0.5], ['C5', 3, 0.5]],                                                      // M76
    [['B4', 0, 0.5], ['D5', 0.5, 0.5], ['G5', 1, 0.5], ['G5', 2, 0.5], ['G5', 3, 0.5]],                                 // M77
    [['G4', 0, 3, '', 'trill-mark'], ['F#4', 3, 0.5], ['G4', 3.5, 0.5]],                                                // M78
    [['A4', 0, 0.5], ['C5', 0.5, 0.5], ['F#5', 1, 2], ['E5', 3, 1]],                                                      // M79
    [['D5', 0, 1], ['C5', 1, 0.5], ['C5', 2, 0.5], ['C5', 3, 0.5]],                                                      // M80
    [['B4', 0, 0.5], ['D5', 0.5, 0.5], ['G5', 1, 0.5], ['B5', 1.5, 0.5], ['D6', 2, 1], ['C6', 3, 0.5], ['B5', 3.5, 0.5]], // M81
    [['A5', 0, 0.5], ['G5', 0.5, 0.5], ['F#5', 1, 0.5], ['E5', 1.5, 0.5], ['D5', 2, 0.5], ['C5', 2.5, 0.5], ['B4', 3, 0.5], ['A4', 3.5, 0.5]] // M82
  ];
  const CH_T = [
    ['T_D7', 'T_D7'], ['T_D7', 'T_D7'], ['T_G', 'T_Gd'], ['T_G', 'T_Gd'],
    ['T_D7', 'T_D7'], ['T_D7', 'T_D7'], ['T_G', 'T_G'], ['T_D7', 'T_D7']   // M75–M82
  ];
  // M74 pickup (beat 107): the trio's own F#–G turn into G major
  const PICKUP_T = [['F#4', 0, 0.5], ['G4', 0.5, 0.5]];

  const SECTIONS = [
    { name: 'intro', from: 0, to: SEC_A },
    { name: 'themeA', from: SEC_A, to: SEC_B },
    { name: 'themeB', from: SEC_B, to: SEC_TRIO },
    { name: 'trio', from: SEC_TRIO, to: SEC_FIN },
    { name: 'finale', from: SEC_FIN, to: FINAL_BEAT },
    { name: 'coda', from: FINAL_BEAT, to: TOTAL_BEATS }
  ];

  // ---------------------------------------------------------- build timeline
  // Events: { i: instrument index, b: absolute beat, d: duration in beats,
  //           m: midi note (or 0 for percussion), v: velocity, k: voice kind }
  let _timelineCache = null;
  function buildTimeline() {
    if (_timelineCache) return _timelineCache;
    const raw = [];
    const add = (i, b, d, m, v, k) => raw.push({ i, b: +b.toFixed(4), d: +d.toFixed(4), m, v: +v.toFixed(3), k: k || 'n' });
    const ch = (name) => CH[name];

    // Play a block of printed measures: every note [name, pos, len, grace?, orn?] is placed at
    // startBeat + 4·measure + pos, transposed by `transpose` semitones. Grace notes land
    // just before the beat (Haslinger: "played just before the beat, very quickly").
    const addMelody = (i, measures, startBeat, transpose, vel, kind) => {
      for (let mi = 0; mi < measures.length; mi++) {
        const base = startBeat + mi * 4;
        for (const nt of measures[mi]) {
          const m = nn(nt[0]) + transpose;
          const b = base + nt[1];
          const d = nt[2];
          const orn = nt[4] || '';
          add(i, b, d, m, vel + (d >= 1.5 ? 0.03 : 0), kind);
          if (nt[3]) add(i, Math.max(0, b - 0.11), 0.2, nn(nt[3]) + transpose, vel * 0.78, kind);
          if (orn === 'trill-mark') {
            // the trio's trill: quick upper-neighbour flickers over the held note
            const up = nn(nt[0]) + transpose + 2;
            for (const off of [0.25, 0.75, 1.25, 1.75]) add(i, b + off, 0.3, up, vel * 0.62, kind);
          }
        }
      }
    };

    // ---------------- 0 · 큰북 (Bass Drum + crash cymbal) ----------------
    // M1: the six staccato C-major chord blows that open the march
    [0, 0.5, 1.0, 2.0, 2.5, 3.0].forEach((b, k) => add(0, b, 0, 0, (k === 0 || k === 3) ? 1.00 : 0.86, 'kick'));
    add(0, 0, 0, 0, 0.80, 'crash');
    add(0, 2, 0, 0, 0.40, 'crash');
    // march bars: "BOOM–boom" on every quarter (strong beats 1 & 3, light answers 2 & 4)
    const marchKick = (from, to, strong, light, pickup) => {
      for (let b = from; b < to; b += 4) {
        add(0, b, 0, 0, strong, 'kick');
        add(0, b + 1, 0, 0, light, 'kick');
        add(0, b + 2, 0, 0, strong - 0.12, 'kick');
        add(0, b + 3, 0, 0, light, 'kick');
        if (pickup && Math.round((b - from) / 4) % 4 === 3) add(0, b + 3.5, 0, 0, pickup, 'kick');
      }
    };
    marchKick(4, 16, 0.90, 0.52, 0.42);          // M2–M4 intro march
    marchKick(SEC_A, 48, 0.86, 0.48, 0);         // 1주제 p (M5–M12)
    marchKick(48, 76, 0.96, 0.58, 0.46);         // 1주제 f (M13–M19)
    [76, 77, 78].forEach((b, k) => add(0, b, 0, 0, [0.98, 0.82, 0.90][k], 'kick'));   // M20: three closing chord blows
    add(0, 76, 0, 0, 0.56, 'crash');
    marchKick(SEC_B, 108, 0.90, 0.52, 0.42);     // 2주제 B (M22–M28)
    marchKick(SEC_TRIO, 140, 0.60, 0.34, 0);     // 트리오: light on its feet
    marchKick(SEC_FIN, 168, 1.00, 0.62, 0.50);   // 피날레 A′ (M13–M19)
    add(0, SEC_A, 0, 0, 0.50, 'crash');
    add(0, 48, 0, 0, 0.56, 'crash');
    add(0, SEC_B, 0, 0, 0.62, 'crash');
    add(0, SEC_TRIO, 0, 0, 0.46, 'crash');
    add(0, SEC_FIN, 0, 0, 0.82, 'crash');
    // M20 closing bar (beats 168, 169, 170) — the edition's last three chords
    add(0, 168, 0, 0, 1.00, 'kick'); add(0, 168, 0, 0, 1.00, 'crash');
    add(0, 169, 0, 0, 0.86, 'kick');
    add(0, 170, 0, 0, 0.92, 'kick'); add(0, 170, 0, 0, 0.58, 'crash');
    // bravo coda (172–180)
    add(0, 172, 0, 0, 0.92, 'kick'); add(0, 172, 0, 0, 0.70, 'crash');
    add(0, 173.5, 0, 0, 0.54, 'kick');
    add(0, 175, 0, 0, 0.62, 'kick');
    add(0, 176, 0, 0, 0.98, 'kick');
    add(0, 176, 0, 0, 0.74, 'crash');

    // ---------------- 1 · 스네어 드럼 (Snare) ----------------
    // (early-join: a child may wake the rabbit already on the very first blows)
    add(1, 0.0, 0, 0, 0.42, 'snare'); add(1, 0.5, 0, 0, 0.30, 'snare');
    // M1: wakes on the third chord blow, then rolls into the fanfare call (M2)
    add(1, 1.0, 0, 0, 0.60, 'snare');
    add(1, 2.0, 0, 0, 0.76, 'snare'); add(1, 2.25, 0, 0, 0.30, 'snare');
    add(1, 2.5, 0, 0, 0.52, 'snare'); add(1, 2.75, 0, 0, 0.34, 'snare');
    add(1, 3.0, 0, 0, 0.80, 'snare');
    for (let k = 0; k < 8; k++) add(1, 3.25 + k * 0.09, 0, 0, 0.30 + k * 0.055, 'snare');
    // march pattern: [0.5, 1.0, 1.5, 1.75] twice per 4/4 bar; an optional 8-hit roll closes the phrase
    const marchSnare = (from, to, v, rollEvery) => {
      for (let b = from; b < to; b += 4) {
        const idx = Math.round((b - from) / 4);
        if (rollEvery && idx % rollEvery === rollEvery - 1) {
          add(1, b + 0.5, 0, 0, 0.30 * v, 'snare');
          add(1, b + 1.0, 0, 0, 0.62 * v, 'snare');
          for (let k = 0; k < 8; k++) add(1, b + 2.0 + k * 0.25, 0, 0, (0.26 + k * 0.05) * v, 'snare');
          continue;
        }
        [[0.5, 0.34], [1.0, 0.70], [1.5, 0.36], [1.75, 0.22], [2.5, 0.30], [3.0, 0.66], [3.5, 0.36], [3.75, 0.24]]
          .forEach(h => add(1, b + h[0], 0, 0, h[1] * v, 'snare'));
      }
    };
    marchSnare(4, 16, 0.86, 0);          // intro march M2–M4
    marchSnare(SEC_A, 44, 0.86, 0);      // 1주제 p (M5–M11)
    marchSnare(44, 48, 0.90, 1);         // M12: little roll into the f half
    marchSnare(48, 76, 0.96, 0);         // 1주제 f (M13–M19)
    [76, 77, 78].forEach((b, k) => add(1, b, 0, 0, [0.92, 0.58, 0.74][k], 'snare'));
    [[79, 0.36], [79.25, 0.30], [79.5, 0.46], [79.75, 0.42]].forEach(h => add(1, h[0], 0, 0, h[1], 'snare')); // M21 pickup
    marchSnare(SEC_B, 108, 0.82, 0);     // 2주제 (M22–M28)
    for (let b = SEC_TRIO; b < SEC_FIN; b += 4) {   // 트리오: sparse, soft
      [[0.5, 0.20], [1.0, 0.40], [1.5, 0.20], [2.5, 0.20], [3.0, 0.40], [3.5, 0.20]].forEach(h => add(1, b + h[0], 0, 0, h[1], 'snare'));
    }
    marchSnare(SEC_FIN, 152, 1.0, 0);    // 피날레 M13–M15
    marchSnare(152, 156, 1.0, 1);        // M16: roll into the high leap
    marchSnare(156, 164, 1.0, 0);        // M17–M18
    for (let k = 0; k < 12; k++) add(1, 165 + k * 0.25, 0, 0, 0.28 + k * 0.05, 'snare');   // M19 roll → closing chords
    add(1, 168, 0, 0, 0.95, 'snare'); add(1, 169, 0, 0, 0.60, 'snare'); add(1, 170, 0, 0, 0.80, 'snare');
    add(1, 172, 0, 0, 0.62, 'snare');
    add(1, 175.5, 0, 0, 0.44, 'snare');
    add(1, 176, 0, 0, 0.86, 'snare');
    add(1, 176.5, 0, 0, 0.34, 'snare');

    // ---------------- 2 · 셰이커 + 원숭이 실로폰 (Shaker + Xylo) ----------------
    // (early-join shimmer on the opening blows, before the monkey's official beat 2)
    [0, 0.5, 1.0, 1.5].forEach((b, k) => add(2, b, 0, 0, [0.4, 0.24, 0.34, 0.24][k], 'shaker'));
    // M1: the monkey wakes on the second group of chord blows and doubles them on the
    // xylophone (C–E–G–C) — the first pitched harmony the children hear
    [2.0, 2.5, 3.0].forEach((b, k) => {
      [72, 76, 79, 84].forEach((m2, j) => add(2, b, 0.5, m2, 0.40 - j * 0.02 + k * 0.015, 'xylo'));
      add(2, b, 0, 0, 0.52, 'shaker');
    });
    add(2, 3.25, 0, 0, 0.30, 'shaker'); add(2, 3.5, 0, 0, 0.42, 'shaker'); add(2, 3.75, 0, 0, 0.52, 'shaker');
    const shakerBar = (from, to, pat, v) => {
      for (let b = from; b < to; b += 4) for (let k = 0; k < 8; k++) add(2, b + k * 0.5, 0, 0, pat[k % 4] * v, 'shaker');
    };
    shakerBar(4, 16, [0.62, 0.30, 0.52, 0.34], 0.90);        // intro M2–M4
    shakerBar(SEC_A, 48, [0.66, 0.32, 0.58, 0.38], 0.88);    // 1주제 p
    shakerBar(48, 76, [0.68, 0.32, 0.60, 0.38], 1.00);       // 1주제 f
    shakerBar(SEC_B, 108, [0.42, 0.68, 0.38, 0.62], 0.92);   // 2주제 off-beat accent
    shakerBar(SEC_TRIO, 140, [0.30, 0.60, 0.28, 0.54], 0.86); // 트리오 light
    shakerBar(SEC_FIN, 168, [0.70, 0.30, 0.60, 0.34], 1.00); // 피날레
    // xylophone sparkles: 1주제 f (second half of every other bar); trio twinkles; finale
    for (let m = 0; m < 7; m++) {
      const b = 48 + m * 4;
      const c1 = ch(CH_A[8 + m][1]);
      if (m % 2 === 1) {
        add(2, b + 1.0, 0.5, c1.triad[1] + 24, 0.24, 'xylo');
        add(2, b + 2.5, 0.5, c1.triad[2] + 24, 0.26, 'xylo');
      }
    }
    [76, 77, 78].forEach(bb => [72, 76, 79, 84].forEach((m2, j) => add(2, bb, 0.45, m2, 0.44 - j * 0.02, 'xylo')));
    for (let m = 0; m < 8; m++) {   // trio twinkles
      const b = SEC_TRIO + m * 4;
      const c1 = ch(CH_T[m][1]);
      add(2, b + 2.5, 0.5, c1.triad[1] + 24, 0.20, 'xylo');
      if (m >= 4) add(2, b + 0.5, 0.5, c1.triad[2] + 24, 0.18, 'xylo');
    }
    for (let m = 0; m < 7; m++) {   // finale sparkles
      const b = SEC_FIN + m * 4;
      const c1 = ch(CH_A[8 + m][1]);
      if (m % 2 === 0) add(2, b + 1.0, 0.5, c1.triad[1] + 24, 0.28, 'xylo');
      add(2, b + 2.5, 0.5, c1.triad[2] + 24, 0.30, 'xylo');
    }
    [168, 169, 170].forEach(bb => [72, 76, 79, 84].forEach((m2, j) => add(2, bb, 0.45, m2, 0.46 - j * 0.02, 'xylo')));
    add(2, 172, 0, 0, 0.84, 'shaker'); add(2, 172.5, 0.5, 96, 0.34, 'xylo');
    add(2, 173.5, 0, 0, 0.36, 'shaker'); add(2, 175, 0, 0, 0.50, 'shaker');
    add(2, 176, 0, 0, 0.76, 'shaker'); add(2, 176.5, 0.5, 96, 0.30, 'xylo'); add(2, 177, 0, 0, 0.30, 'shaker');

    // ---------------- 3 · 하프 (Harp) ----------------
    // (early-join: the harp may double the opening chord blows before its official beat 4)
    [0, 0.5, 1.0, 2.0, 2.5, 3.0].forEach(b => { add(3, b, 0.5, 64, 0.44, 'harp'); add(3, b, 0.5, 72, 0.40, 'harp'); add(3, b, 0.5, 43, 0.40, 'harp'); });
    // M2 (beat 4): the harp opens the fanfare call — 미–레–도–시 (E–D–C–B in octaves,
    // printed F#–E–D–C# in D major) over the descending octaves C–B–A–G
    add(3, 4.0, 0.9, 76, 0.62, 'harp'); add(3, 4.0, 0.9, 88, 0.46, 'harp');
    add(3, 5.0, 0.9, 74, 0.60, 'harp'); add(3, 5.0, 0.9, 86, 0.44, 'harp');
    add(3, 6.0, 1.4, 72, 0.64, 'harp'); add(3, 6.0, 1.4, 84, 0.46, 'harp');
    add(3, 7.5, 0.5, 83, 0.60, 'harp');
    add(3, 4.0, 1.0, 48, 0.52, 'harp'); add(3, 5.0, 1.0, 47, 0.48, 'harp');
    add(3, 6.0, 1.4, 45, 0.50, 'harp'); add(3, 7.5, 0.5, 43, 0.46, 'harp');
    // M3 (beat 8): a quick D7 roll under the piano's fanfare figure; M4 (beat 12): the G chord
    [54, 57, 60, 62].forEach((m2, k) => add(3, 8.0 + k * 0.05, 0.5, m2, 0.42, 'harp'));
    [55, 62, 67, 71, 74].forEach((m2, k) => add(3, 12.0 + k * 0.04, 0.6, m2, 0.46, 'harp'));
    const harpArps = (chords, startBeat, mode, vel) => {
      for (let mi = 0; mi < chords.length; mi++) {
        const base = startBeat + mi * 4;
        for (let h = 0; h < 2; h++) {
          const c = ch(chords[mi][h]), hb = base + h * 2, a = c.arp;
          if (mode === '8ths') {
            const seq = [a[0], a[1], a[2], a[3]], vv = [0.52, 0.36, 0.44, 0.46];
            for (let k = 0; k < 4; k++) add(3, hb + k * 0.5, 0.9, seq[k], vv[k] * vel, 'harp');
          } else if (mode === '16ths') {
            const seq = [a[0], a[1], a[2], a[3], a[2], a[1], a[2], a[3]], vv = [0.42, 0.26, 0.34, 0.27, 0.38, 0.26, 0.31, 0.28];
            for (let k = 0; k < 8; k++) add(3, hb + k * 0.25, 0.75, seq[k], vv[k] * vel, 'harp');
          } else {
            const seq = [a[1], a[2]], vv = [0.48, 0.38];
            for (let k = 0; k < 2; k++) add(3, hb + k * 1.0, 0.8, seq[k], vv[k] * vel, 'harp');
          }
        }
      }
    };
    harpArps(CH_A.slice(0, 8), 16, '8ths', 0.82);    // 1주제 p (M5–M12)
    harpArps(CH_A.slice(8, 15), 48, '8ths', 1.00);   // 1주제 f (M13–M19)
    [76, 77, 78].forEach(bb => [48, 55, 64, 72].forEach((m2, j) => add(3, bb + j * 0.03, 0.7, m2, 0.52 - j * 0.03, 'harp')));
    harpArps(CH_B, 80, '16ths', 0.92);               // 2주제: sixteenth ripples
    harpArps(CH_T, 108, 'quarters', 0.92);           // 트리오: gentle quarters
    harpArps(CH_A.slice(8, 15), 140, '8ths', 1.06);  // 피날레
    [168, 169, 170].forEach(bb => [48, 55, 64, 72, 76].forEach((m2, j) => add(3, bb + j * 0.025, 0.65, m2, 0.56 - j * 0.03, 'harp')));
    [48, 55, 60, 64, 67, 72, 76, 79, 84].forEach((m2, idx) => add(3, 172 + idx * 0.05, 3.2, m2, 0.56 - idx * 0.02, 'harp'));
    [60, 64, 67, 72, 76].forEach((m2, idx) => add(3, 176 + idx * 0.045, 0.6, m2, 0.50 - idx * 0.02, 'harp'));

    // ---------------- 4 · 피아노 (Piano) ----------------
    // (early-join: waking the pig before beat 8 lets the piano take the opening blows + M2 call)
    [0, 0.5, 1.0, 2.0, 2.5, 3.0].forEach(b => [64, 67, 72].forEach((m2, k) => add(4, b, 0.45, m2, 0.52 - k * 0.02, 'piano')));
    add(4, 0, 0.45, 48, 0.50, 'piano'); add(4, 2, 0.45, 48, 0.50, 'piano');
    add(4, 4.0, 0.9, 76, 0.60, 'piano'); add(4, 4.0, 0.9, 88, 0.44, 'piano');
    add(4, 5.0, 0.9, 74, 0.58, 'piano'); add(4, 5.0, 0.9, 86, 0.42, 'piano');
    add(4, 6.0, 1.4, 72, 0.62, 'piano'); add(4, 6.0, 1.4, 84, 0.44, 'piano');
    add(4, 7.5, 0.5, 83, 0.58, 'piano');
    // M3 (beat 8): the piano takes the fanfare — 라–솔#–라–시–도 (A–G#–A–B–C → D) over D7
    [['A5', 0, 0.5], ['G#5', 0.5, 0.5], ['A5', 1, 0.5], ['B5', 1.5, 0.5], ['C6', 2, 1]].forEach(nt =>
      add(4, 8 + nt[1], nt[2], nn(nt[0]), 0.84, 'piano'));
    [78, 81, 84, 86].forEach((m2, k) => add(4, 11.0, 0.6, m2, 0.72 - k * 0.02, 'piano'));   // D7 chord (M3 beat 4)
    add(4, 8.0, 1.2, 54, 0.60, 'piano');    // F#3
    add(4, 11.0, 0.9, 50, 0.62, 'piano');   // D3
    // M4 (beat 12): the dominant G chord, then the p turn pickup (grace F→E–D#)
    [43, 67, 71, 74, 79].forEach((m2, k) => add(4, 12.0, 0.55, m2, 0.64 - k * 0.015, 'piano'));
    add(4, 14.89, 0.2, 77, 0.60, 'piano');  // grace F5
    add(4, 15.0, 0.5, 76, 0.76, 'piano');   // E5
    add(4, 15.5, 0.5, 75, 0.74, 'piano');   // D#5
    // printed left-hand oom-pah: bass on beats 1 & 3, chord on beats 2 & 4
    const pianoOomPah = (chords, startBeat, vb, vt) => {
      for (let mi = 0; mi < chords.length; mi++) {
        const base = startBeat + mi * 4;
        for (let h = 0; h < 2; h++) {
          const c = ch(chords[mi][h]), hb = base + h * 2;
          add(4, hb, 0.82, c.bass, vb, 'piano');
          for (const t of c.triad) add(4, hb + 1, 0.42, t, vt, 'piano');
        }
      }
    };
    // 1주제 A (M5–M20): p → f, octave doubling in the f half as printed
    addMelody(4, MEL_A.slice(0, 8), 16, 0, 0.80, 'piano');
    addMelody(4, MEL_A.slice(8), 48, 0, 0.90, 'piano');
    addMelody(4, MEL_A.slice(8), 48, -12, 0.42, 'piano');
    pianoOomPah(CH_A.slice(0, 15), 16, 0.60, 0.36);   // M5–M19
    [76, 77, 78].forEach(bb => [48, 52, 55, 64, 67].forEach((m2, k) => add(4, bb, 0.55, m2, 0.66 - k * 0.02, 'piano')));  // M20
    // M21 pickup → 2주제 B (M22–M28)
    addMelody(4, [PICKUP_B], 79, 0, 0.86, 'piano');
    addMelody(4, MEL_B, 80, 0, 0.86, 'piano');
    pianoOomPah(CH_B, 80, 0.58, 0.36);
    // 트리오 (M75–M82): melody + the trio's soft lower voice of the printed thirds
    addMelody(4, [PICKUP_T], 107, 0, 0.62, 'piano');
    addMelody(4, MEL_T, 108, 0, 0.62, 'piano');
    add(4, 108.0, 0.5, nn('F#4'), 0.42, 'piano');    // M75 lower voices
    add(4, 109.0, 0.9, nn('A4'), 0.42, 'piano');
    add(4, 111.0, 0.9, nn('G4'), 0.42, 'piano');
    add(4, 112.0, 0.9, nn('F#4'), 0.42, 'piano');    // M76
    add(4, 113.0, 0.4, nn('E4'), 0.40, 'piano'); add(4, 114.0, 0.4, nn('E4'), 0.40, 'piano'); add(4, 115.0, 0.4, nn('E4'), 0.40, 'piano');
    add(4, 116.0, 0.4, nn('D4'), 0.42, 'piano');     // M77
    add(4, 117.0, 0.4, nn('B4'), 0.40, 'piano'); add(4, 118.0, 0.4, nn('B4'), 0.40, 'piano'); add(4, 119.0, 0.4, nn('B4'), 0.40, 'piano');
    add(4, 132.0, 0.4, nn('D4'), 0.42, 'piano');     // M81
    pianoOomPah(CH_T, 108, 0.52, 0.32);
    // 피날레 A′ (M13–M20)
    addMelody(4, MEL_A.slice(8), 140, 0, 0.92, 'piano');
    addMelody(4, MEL_A.slice(8), 140, -12, 0.46, 'piano');
    pianoOomPah(CH_A.slice(8, 15), 140, 0.66, 0.42);
    [168, 169, 170].forEach(bb => [48, 52, 55, 64, 67].forEach((m2, k) => add(4, bb, 0.55, m2, 0.70 - k * 0.02, 'piano')));
    // bravo coda
    [48, 55, 60, 64, 67, 72].forEach((m2, idx) => add(4, 172 + idx * 0.04, 3.0, m2, 0.66 - idx * 0.02, 'piano'));
    [48, 60, 64, 67, 72].forEach((m2, idx) => add(4, 176 + idx * 0.04, 0.7, m2, 0.64 - idx * 0.02, 'piano'));

    // ---------------- 5 · 콘트라베이스 (Double Bass) ----------------
    // (early-join: the printed bass hits of M1, the descending octaves of M2 and the D7 of M3)
    [0, 0.5, 1.0, 2.0, 2.5, 3.0].forEach(b => add(5, b, 0.5, 48, 0.72, 'arco'));
    add(5, 4.0, 0.9, 48, 0.72, 'arco'); add(5, 5.0, 0.9, 47, 0.68, 'arco'); add(5, 6.0, 1.4, 45, 0.70, 'arco'); add(5, 7.5, 0.5, 43, 0.66, 'arco');
    add(5, 8.0, 0.9, 54, 0.70, 'arco'); add(5, 11.0, 0.9, 50, 0.72, 'arco');
    // M4 (beat 12): enters on the dominant G; from 1주제 it walks the printed bass line
    add(5, 12.0, 1.1, 43, 0.80, 'arco');
    const bassLine = (chords, startBeat, vb, va, kind, d) => {
      for (let mi = 0; mi < chords.length; mi++) {
        const base = startBeat + mi * 4;
        for (let h = 0; h < 2; h++) {
          const c = ch(chords[mi][h]), hb = base + h * 2;
          add(5, hb, d || 0.86, c.bass, vb, kind);
          add(5, hb + 1, d || 0.86, c.alt, va, kind);
        }
      }
    };
    bassLine(CH_A.slice(0, 15), 16, 0.74, 0.52, 'arco');      // 1주제 M5–M19
    [76, 77, 78].forEach(bb => add(5, bb, 0.6, 48, 0.82, 'arco'));   // M20 closing chords
    bassLine(CH_B, 80, 0.72, 0.50, 'arco');                    // 2주제
    bassLine(CH_T, 108, 0.70, 0.46, 'pizz', 0.52);             // 트리오: light pizzicato
    bassLine(CH_A.slice(8, 15), 140, 0.80, 0.56, 'arco');      // 피날레 M13–M19
    [168, 169, 170].forEach(bb => add(5, bb, 0.6, 48, 0.86, 'arco'));
    add(5, 172, 3.0, 48, 0.84, 'arco');
    add(5, 176, 0.9, 48, 0.88, 'arco');

    // ---------------- 6 · 첼로 (Cello) ----------------
    // (early-join: warm chord blows of M1 + the M2 call an octave down)
    [0, 0.5, 1.0, 2.0, 2.5, 3.0].forEach(b => { add(6, b, 0.5, 55, 0.46, 'arco'); add(6, b, 0.5, 64, 0.42, 'arco'); });
    add(6, 4.0, 0.9, 60, 0.52, 'arco'); add(6, 5.0, 0.9, 59, 0.50, 'arco'); add(6, 6.0, 1.4, 57, 0.52, 'arco'); add(6, 7.5, 0.5, 55, 0.50, 'arco');
    const celloHarm = (chords, startBeat, vel) => {
      for (let mi = 0; mi < chords.length; mi++) {
        const base = startBeat + mi * 4;
        for (let h = 0; h < 2; h++) {
          const c = ch(chords[mi][h]), hb = base + h * 2;
          add(6, hb, 0.95, c.cello[0], 0.52 * vel, 'arco');
          add(6, hb + 1, 0.9, c.cello[1], 0.46 * vel, 'arco');
        }
      }
    };
    celloHarm(CH_A.slice(0, 8), 16, 0.95);                     // 1주제 p M5–M12: warm two-note harmony
    addMelody(6, MEL_A.slice(8, 12), 48, -12, 0.58, 'arco');   // 1주제 f M13–M16: sings the tune an octave below
    celloHarm(CH_A.slice(12, 14), 64, 1.0);                    // M17–M18 harmony
    addMelody(6, MEL_A.slice(14, 15), 72, -12, 0.58, 'arco');  // M19
    addMelody(6, MEL_A.slice(15, 16), 76, -12, 0.60, 'arco');  // M20
    // 2주제 B (M22–M28): flowing eighth counter-line
    for (let mi = 0; mi < CH_B.length; mi++) {
      const base = 80 + mi * 4;
      for (let h = 0; h < 2; h++) {
        const c = ch(CH_B[mi][h]), hb = base + h * 2;
        const seq = [c.cello[0], c.cello[1], c.cello[0] + 12, c.cello[1]];
        const vv = [0.42, 0.36, 0.40, 0.36];
        for (let k = 0; k < 4; k++) add(6, hb + k * 0.5, 0.44, seq[k], vv[k], 'arco');
      }
    }
    // 트리오: sings the trio melody an octave below (with the trill)
    addMelody(6, [PICKUP_T], 107, -12, 0.56, 'arco');
    addMelody(6, MEL_T, 108, -12, 0.58, 'arco');
    // 피날레 A′ (M13–M20)
    addMelody(6, MEL_A.slice(8, 12), 140, -12, 0.62, 'arco');
    celloHarm(CH_A.slice(12, 14), 156, 1.05);
    addMelody(6, MEL_A.slice(14, 15), 164, -12, 0.62, 'arco');
    addMelody(6, MEL_A.slice(15, 16), 168, -12, 0.64, 'arco');
    [48, 55, 64].forEach((m2, idx) => add(6, 172, 3.0, m2, 0.60 - idx * 0.05, 'arco'));
    [48, 55, 64].forEach((m2, idx) => add(6, 176, 0.9, m2, 0.62 - idx * 0.05, 'arco'));

    // ---------------- 7 · 트럼펫 (Trumpet) ----------------
    // enters at M6 (beat 20) with the tune (M5 stays as an early-join bar); soft off-beat stabs in 2주제
    addMelody(7, MEL_A.slice(0, 8), 16, 0, 0.66, 'trumpet');  // M5 early-join + 1주제 p M6–M12
    addMelody(7, MEL_A.slice(8), 48, 0, 0.80, 'trumpet');      // 1주제 f M13–M20
    addMelody(7, [PICKUP_B], 79, 0, 0.74, 'trumpet');
    for (let mi = 0; mi < CH_B.length; mi++) {                  // 2주제: off-beat stabs
      const base = 80 + mi * 4;
      for (let h = 0; h < 2; h++) {
        const c = ch(CH_B[mi][h]), hb = base + h * 2;
        add(7, hb + 0.5, 0.22, c.triad[1] + 12, 0.30, 'stab');
        add(7, hb + 1.5, 0.22, c.triad[2] + 12, 0.30, 'stab');
      }
    }
    addMelody(7, [PICKUP_T], 107, 0, 0.56, 'trumpet');
    addMelody(7, MEL_T, 108, 0, 0.58, 'trumpet');               // 트리오
    addMelody(7, MEL_A.slice(8), 140, 0, 0.82, 'trumpet');      // 피날레
    [72, 76, 79].forEach((m2, idx) => add(7, 172, 2.6, m2, 0.64 - idx * 0.07, 'trumpet'));
    [72, 76, 79].forEach((m2, idx) => add(7, 176, 0.9, m2, 0.68 - idx * 0.07, 'trumpet'));

    // ---------------- 8 · 플루트 (Flute) ----------------
    // enters at M7 (beat 24) an octave above the written tune (the engine adds a body layer below);
    // M5–M6 stay as early-join bars
    addMelody(8, MEL_A.slice(0, 8), 16, 12, 0.70, 'flute');   // M5–M6 early-join + 1주제 p M7–M12
    addMelody(8, MEL_A.slice(8), 48, 12, 0.72, 'flute');       // 1주제 f M13–M20
    addMelody(8, [PICKUP_B], 79, 12, 0.70, 'flute');
    addMelody(8, MEL_B, 80, 12, 0.70, 'flute');                // 2주제
    addMelody(8, [PICKUP_T], 107, 12, 0.66, 'flute');
    addMelody(8, MEL_T, 108, 12, 0.70, 'flute');               // 트리오
    addMelody(8, MEL_A.slice(8), 140, 12, 0.76, 'flute');      // 피날레
    [84, 88, 91].forEach((m2, idx) => add(8, 172, 2.6, m2, 0.62 - idx * 0.07, 'flute'));
    [84, 86, 88, 86].forEach((m2, idx) => add(8, 174.0 + idx * 0.25, 0.25, m2, 0.34, 'flute'));
    [84, 88, 91].forEach((m2, idx) => add(8, 176, 0.9, m2, 0.64 - idx * 0.07, 'flute'));

    // ---------------- 9 · 바이올린 (Violins) ----------------
    // enters at M8 (beat 28) and carries the tune to the end; M5–M7 stay as early-join bars
    addMelody(9, MEL_A.slice(0, 8), 16, 0, 0.84, 'violin');   // M5–M7 early-join + 1주제 p M8–M12
    addMelody(9, MEL_A.slice(8), 48, 0, 0.90, 'violin');       // 1주제 f M13–M20
    addMelody(9, [PICKUP_B], 79, 0, 0.86, 'violin');
    addMelody(9, MEL_B, 80, 0, 0.88, 'violin');                // 2주제
    addMelody(9, [PICKUP_T], 107, 0, 0.72, 'violin');
    addMelody(9, MEL_T, 108, 0, 0.78, 'violin');               // 트리오
    addMelody(9, MEL_A.slice(8), 140, 0, 0.95, 'violin');      // 피날레
    [72, 76, 79, 84].forEach((m2, idx) => add(9, 172, 2.8, m2, 0.62 - idx * 0.04, 'violin'));
    [72, 76, 79, 84].forEach((m2, idx) => add(9, 176, 0.9, m2, 0.68 - idx * 0.04, 'violin'));

    // -------- split: early-join stream (before official entrance) + main stream --------
    const entBeat = (i) => ENTRANCE_BAR[i] * 4;
    const earlyEvents = raw
      .filter(e => e.b < entBeat(e.i) - 1e-4)
      .map(e => ({ i: e.i, b: e.b, t: +(e.b * BEAT).toFixed(5), d: e.d, m: e.m, v: e.v, k: e.k }))
      .sort((a, b) => a.t - b.t);
    const byInstEarly = Array.from({ length: 10 }, () => []);
    for (const e of earlyEvents) byInstEarly[e.i].push(e);

    const events = raw
      .filter(e => e.b >= entBeat(e.i) - 1e-6)
      .map(e => ({ i: e.i, b: e.b, t: +(e.b * BEAT).toFixed(5), d: e.d, m: e.m, v: e.v, k: e.k }))
      .sort((a, b) => (a.t - b.t) || (a.i - b.i));

    const byInst = Array.from({ length: 10 }, () => []);
    for (const e of events) byInst[e.i].push(e);

    const firstBeat = [], lastBeat = [], entranceTime = [];
    for (let i = 0; i < 10; i++) {
      const a = byInst[i];
      firstBeat[i] = a.length ? a[0].b : entBeat(i);
      lastBeat[i] = a.length ? a[a.length - 1].b : firstBeat[i];
      entranceTime[i] = firstBeat[i] * BEAT;
    }

    const CAPTIONS = [
      { from: 0, to: 4, section: '팡파르', main: '팡파르! 도-미-솔-도', sub: '큰북·스네어·실로폰이 쾅쾅쾅!' },
      { from: 4, to: 8, section: '팡파르', main: '미–레–도–시', sub: '하프가 높은 음으로 팡파르를 불러요' },
      { from: 8, to: 12, section: '팡파르', main: '라–솔#–라–시–도', sub: '피아노가 합류해요!' },
      { from: 12, to: 16, section: '팡파르', main: '솔! 그리고 미–레#', sub: '콘트라베이스 합류 · 이제 1주제가 시작돼요' },
      { from: 16, to: 24, section: '1주제 · 신나는 행진', main: '미–파미–레# 미–레–도', sub: '피아노가 1주제를 노래해요!' },
      { from: 24, to: 32, section: '1주제 · 신나는 행진', main: '미–파미–레# 미–라–솔~', sub: '트럼펫·플루트·바이올린이 하나둘 합류!' },
      { from: 32, to: 40, section: '1주제 · 신나는 행진', main: '파–라–솔~ 미–라–솔~', sub: '열 마리 동물이 모두 모였어요!' },
      { from: 40, to: 48, section: '1주제 · 신나는 행진', main: '레–시–도–라 시–솔–파#–솔', sub: '행진이 점점 신나져요!' },
      { from: 48, to: 56, section: '1주제 · 다 함께', main: '1주제 · 다 함께 행진!', sub: '미–파미–레# 미–레–도 · 모두 힘차게!' },
      { from: 56, to: 64, section: '1주제 · 다 함께', main: '미–파미–레# 미–라–솔~', sub: '트럼펫이 빛나고 플루트가 반짝!' },
      { from: 64, to: 72, section: '1주제 · 다 함께', main: '파#–미–레~ 레–도~', sub: '높이 솟았다가 살랑 내려와요' },
      { from: 72, to: 80, section: '1주제 · 다 함께', main: '시–라–솔–파–미–레 도!', sub: '1주제 끝! 이제 2주제로!' },
      { from: 80, to: 88, section: '2주제 · 높은 음 행진', main: '도–레도–시 도–파–라', sub: '피아노와 바이올린이 높은 음으로 노래해요!' },
      { from: 88, to: 96, section: '2주제 · 높은 음 행진', main: '도–레도–시 도–미–솔~', sub: '플루트도 반짝반짝 함께 불러요' },
      { from: 96, to: 104, section: '2주제 · 높은 음 행진', main: '솔~ 파~ 라~ 솔~', sub: '살랑살랑 2주제 노래' },
      { from: 104, to: 108, section: '2주제 · 높은 음 행진', main: '시–시–라–솔', sub: '이제 트리오로 가요!' },
      { from: 108, to: 116, section: '트리오 · 사장조', main: '트리오 · 사장조의 노래', sub: '레–파–시~ 라 · 첼로와 바이올린이 부드럽게!' },
      { from: 116, to: 124, section: '트리오 · 사장조', main: '미–솔–도~ (도르르르~)', sub: '도–시–도 트릴! 플루트와 피아노도 함께' },
      { from: 124, to: 132, section: '트리오 · 사장조', main: '레–파–시~ 라 솔–파', sub: '한 번 더 부드럽게 노래해요' },
      { from: 132, to: 140, section: '트리오 · 사장조', main: '솔~ 파–미 레–도–시–라', sub: '반짝 내려오는 음계! 이제 피날레!' },
      { from: 140, to: 148, section: '피날레 · 다 함께!', main: '피날레 · 1주제 다시!', sub: '열 악기가 모두 힘차게!' },
      { from: 148, to: 156, section: '피날레 · 다 함께!', main: '미–파미–레# 미–라–솔~', sub: '바이올린이 빛나고 트럼펫이 울려요' },
      { from: 156, to: 164, section: '피날레 · 다 함께!', main: '파#–미–레~ 레–도~', sub: '점점 더 크게! 드럼도 신나요' },
      { from: 164, to: 168, section: '피날레 · 다 함께!', main: '시–라–솔–파–미–레!', sub: '드럼 굴리기 시작!' },
      { from: 168, to: 999, section: '브라보!', main: '브라보! 앙코르!', sub: '라데츠키 행진곡 · 모두 함께 박수!' }
    ];

    _timelineCache = {
      events, byInst, byInstEarly, earlyEvents, firstBeat, lastBeat, entranceTime,
      bpm: BPM, beat: BEAT, bar: BAR, totalBars: TOTAL_BARS, totalBeats: TOTAL_BEATS,
      duration: DURATION, finalBeat: FINAL_BEAT, cheerBeat: CHEER_BEAT,
      cheerTime: CHEER_BEAT * BEAT, finalTime: FINAL_BEAT * BEAT,
      captions: CAPTIONS, entranceBar: ENTRANCE_BAR.slice(), sections: SECTIONS
    };
    return _timelineCache;
  }

  // ------------------------------------------------------------ timeline stats
  function analyzeTimeline() {
    const tl = buildTimeline();
    const perInst = [];
    let totalEvents = 0;
    let firstBeforeEntrance = 0;
    for (let i = 0; i < 10; i++) {
      const arr = tl.byInst[i];
      totalEvents += arr.length;
      const entB = ENTRANCE_BAR[i] * 4;
      const before = arr.filter(e => e.b < entB - 1e-5).length;
      firstBeforeEntrance += before;
      let maxGap = 0, maxGapAt = null;
      let maxSndGap = 0, maxSndGapAt = null;
      for (let k = 1; k < arr.length; k++) {
        const g = arr[k].b - arr[k - 1].b;
        if (g > maxGap) { maxGap = g; maxGapAt = [+(arr[k - 1].b).toFixed(2), +(arr[k].b).toFixed(2)]; }
        const prev = arr[k - 1];
        const endB = prev.b + Math.max(0, prev.d || 0);
        const sg = Math.max(0, arr[k].b - endB);
        if (sg > maxSndGap) { maxSndGap = sg; maxSndGapAt = [+(prev.b).toFixed(2), +(arr[k].b).toFixed(2)]; }
      }
      const sections = { intro: 0, themeA: 0, themeB: 0, trio: 0, finale: 0, coda: 0 };
      for (const e of arr) {
        if (e.b < SEC_A) sections.intro++;
        else if (e.b < SEC_B) sections.themeA++;
        else if (e.b < SEC_TRIO) sections.themeB++;
        else if (e.b < SEC_FIN) sections.trio++;
        else if (e.b < FINAL_BEAT) sections.finale++;
        else sections.coda++;
      }
      const boundaryGaps = [SEC_A, SEC_B, SEC_TRIO, SEC_FIN, FINAL_BEAT].map(bb => {
        const beforeEv = arr.filter(e => e.b <= bb + 1e-5).slice(-1)[0];
        const afterEv = arr.find(e => e.b >= bb - 1e-5);
        return beforeEv && afterEv ? +(afterEv.b - beforeEv.b).toFixed(2) : null;
      });
      perInst.push({
        index: i, name: INST[i].name,
        entranceBar: ENTRANCE_BAR[i], entranceBeat: +tl.firstBeat[i].toFixed(2),
        entranceTime: +tl.entranceTime[i].toFixed(3),
        firstBeat: tl.firstBeat[i], lastBeat: tl.lastBeat[i],
        events: arr.length, eventsBeforeEntrance: before,
        maxGapBeats: +maxGap.toFixed(2), maxGapAt,
        maxSoundingGapBeats: +maxSndGap.toFixed(2), maxSoundingGapAt: maxSndGapAt,
        boundaryGapsBeats: boundaryGaps, sections
      });
    }
    // ensemble coverage: for every beat position 0..164, time until next ensemble event
    let maxSilentGap = 0, maxSilentAt = null;
    const firstTimes = tl.events.map(e => e.t);
    for (let k = 1; k < tl.events.length; k++) {
      const gap = tl.events[k].t - tl.events[k - 1].t;
      if (gap > maxSilentGap && tl.events[k - 1].t < tl.finalTime) {
        maxSilentGap = gap; maxSilentAt = [tl.events[k - 1].t, tl.events[k].t];
      }
    }
    // every entrance/transition has events within 0.25 beats on both sides
    const checks = [];
    const boundaries = [SEC_A, SEC_B, SEC_TRIO, SEC_FIN, tl.finalBeat];
    for (const bb of boundaries) {
      const nearBefore = tl.events.filter(e => e.b <= bb + 1e-5 && e.b >= bb - 0.5).length;
      const nearAfter = tl.events.filter(e => e.b >= bb - 1e-5 && e.b <= bb + 0.5).length;
      checks.push({ beat: bb, nearBefore, nearAfter, ok: nearBefore > 0 && nearAfter > 0 });
    }
    const entranceChecks = [];
    for (let i = 0; i < 10; i++) {
      const eb = tl.firstBeat[i];
      const a = tl.events.filter(e => e.b >= eb - 0.5 && e.b < eb).length;
      const b = tl.events.filter(e => e.b >= eb && e.b <= eb + 0.5).length;
      entranceChecks.push({ i, name: INST[i].name, beat: eb, justBefore: a, atAndAfter: b, firstEventAtEntrance: tl.byInst[i][0].b === eb });
    }
    return {
      totalEvents, firstBeforeEntrance,
      earlyCounts: tl.byInstEarly.map(a => a.length),
      duration: +tl.duration.toFixed(3),
      finalTime: +tl.finalTime.toFixed(3), cheerTime: +tl.cheerTime.toFixed(3),
      perInst, maxEnsembleSilentGap: +maxSilentGap.toFixed(3), maxEnsembleSilentAt: maxSilentAt,
      transitions: checks, entrances: entranceChecks
    };
  }

  // ------------------------------------------------------------- audio utils
  function midiToFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function makeNoiseBuffer(ctx) {
    if (ctx.__aoNoise) return ctx.__aoNoise;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let s = 0x1234567;
    for (let i = 0; i < len; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      d[i] = (s / 2147483648) - 1;
    }
    ctx.__aoNoise = buf;
    return buf;
  }

  function makeReverbIR(ctx) {
    if (ctx.__aoIR) return ctx.__aoIR;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.55);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let s = 0x9e3779b9 ^ (ch * 7919);
      for (let i = 0; i < len; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const n = (s / 2147483648) - 1;
        const t = i / len;
        d[i] = n * Math.pow(1 - t, 2.4) * (i < sr * 0.012 ? i / (sr * 0.012) : 1) * 0.55;
      }
    }
    ctx.__aoIR = buf;
    return buf;
  }

  function makeApplauseBuffer(ctx) {
    if (ctx.__aoApplause) return ctx.__aoApplause;
    const sr = ctx.sampleRate;
    const dur = 2.9;
    const len = Math.floor(sr * dur);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let s = 0x51ed270b;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const claps = 420;
    for (let c = 0; c < claps; c++) {
      // density builds quickly then fades
      const pos = Math.pow(rnd(), 0.82) * (dur - 0.12);
      const envScale = pos < 0.25 ? 0.45 + pos * 2.2 : (pos > dur - 0.9 ? Math.max(0, (dur - pos) / 0.9) : 1);
      const start = Math.floor(pos * sr);
      const clen = Math.floor(sr * (0.018 + rnd() * 0.035));
      const amp = (0.25 + rnd() * 0.55) * envScale;
      let last = 0;
      for (let i = 0; i < clen && start + i < len; i++) {
        const t = i / clen;
        const n = rnd() * 2 - 1;
        const hp = n - last * 0.75; last = n;
        d[start + i] += hp * amp * Math.pow(1 - t, 2.6) * 0.55;
      }
    }
    ctx.__aoApplause = buf;
    return buf;
  }

  // Soft-knee bus limiter curve: transparent below 0.62, smoothly capped at ceiling.
  function makeLimiterCurve(ceiling) {
    const N = 2048;
    const curve = new Float32Array(N + 1);
    const knee = 0.62;
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * 2 - 1;
      const a = Math.abs(x), s = x < 0 ? -1 : 1;
      let y;
      if (a <= knee) y = x;
      else {
        const t = Math.min(1, (a - knee) / (1 - knee));
        y = s * (knee + (ceiling - knee) * (1 - Math.pow(1 - t, 1.6)));
      }
      curve[i] = y;
    }
    return curve;
  }

  function createGraph(ctx, opts) {
    opts = opts || {};
    const useReverb = opts.reverb !== false;
    const master = ctx.createGain();
    master.gain.value = MASTER_VOL;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -13;
    comp.knee.value = 16;
    comp.ratio.value = 3.0;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    master.connect(comp);

    const mix = ctx.createGain(); mix.gain.value = 1.0;
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeLimiterCurve(LIMITER_CEIL);
    shaper.oversample = '2x';
    mix.connect(shaper); shaper.connect(ctx.destination);

    const dry = ctx.createGain(); dry.gain.value = useReverb ? 0.93 : 1.0;
    comp.connect(dry); dry.connect(mix);
    let wet = null;
    if (useReverb) {
      // Lightweight warm theater tail: two short low-passed feedback delays.
      wet = ctx.createGain(); wet.gain.value = 0.15;
      const taps = [
        { time: 0.097, fb: 0.24, lp: 2500 },
        { time: 0.173, fb: 0.17, lp: 2100 }
      ];
      taps.forEach(t => {
        const d = ctx.createDelay(0.6); d.delayTime.value = t.time;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = t.lp; lp.Q.value = 0.4;
        const fbg = ctx.createGain(); fbg.gain.value = t.fb;
        comp.connect(d); d.connect(lp); lp.connect(wet); lp.connect(fbg); fbg.connect(d);
      });
      wet.connect(mix);
    }

    const channels = [];
    for (let i = 0; i < 10; i++) {
      const toggle = ctx.createGain(); toggle.gain.value = 1;
      const trim = ctx.createGain(); trim.gain.value = CHANNEL_TRIM[i];
      const gate = ctx.createGain(); gate.gain.value = 0;
      toggle.connect(trim);
      let tail = trim;
      const eqDefs = CHANNEL_EQ[i];
      if (eqDefs) {
        eqDefs.forEach(d => {
          const f = ctx.createBiquadFilter();
          f.type = d.type; f.frequency.value = d.f; f.Q.value = d.Q;
          if (d.gain != null) f.gain.value = d.gain;
          tail.connect(f); tail = f;
        });
      }
      tail.connect(gate); gate.connect(master);
      channels.push({ toggle, trim, gate, eq: tail !== trim ? tail : null });
    }
    return { ctx, master, comp, dry, wet, mix, shaper, channels, reverb: useReverb, bufs: null };
  }

  // basic envelope helper: connects gain node to dest and returns it
  function envGain(ctx, when, peak, attack, decay, dest) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + attack + decay);
    g.connect(dest);
    return g;
  }

  // --------------------------------------------------------------- voices
  function voiceKick(ctx, ev, when, dest, noiseBuf) {
    const v = ev.v;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(108, when);
    o.frequency.exponentialRampToValueAtTime(43, when + 0.16);
    const g = envGain(ctx, when, 0.92 * v, 0.004, 0.34, dest);
    o.connect(g); o.start(when); o.stop(when + 0.44);

    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const ng = envGain(ctx, when, 0.22 * v, 0.003, 0.065, dest);
    n.connect(lp); lp.connect(ng);
    n.start(when, (ev.b * 0.37) % 1.4); n.stop(when + 0.11);
  }

  function voiceCrash(ctx, ev, when, dest, noiseBuf) {
    const v = ev.v;
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 4200;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 8200; bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(0.34 * v, when + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 1.45);
    n.connect(hp); hp.connect(bp); bp.connect(g); g.connect(dest);
    n.start(when); n.stop(when + 1.55);
    [5233, 6742, 8119].forEach((f, idx) => {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const og = envGain(ctx, when, 0.018 * v / (idx + 1), 0.004, 1.1, dest);
      o.connect(og); o.start(when); o.stop(when + 1.2);
    });
  }

  function voiceSnare(ctx, ev, when, dest, noiseBuf) {
    const v = ev.v;
    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2300; bp.Q.value = 0.8;
    const g = envGain(ctx, when, 0.48 * v, 0.002, 0.13, dest);
    n.connect(hp); hp.connect(bp); bp.connect(g);
    n.start(when, (ev.b * 0.17) % 1.5); n.stop(when + 0.2);
    const o = ctx.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(190, when); o.frequency.exponentialRampToValueAtTime(120, when + 0.06);
    const og = envGain(ctx, when, 0.26 * v, 0.002, 0.07, dest);
    o.connect(og); o.start(when); o.stop(when + 0.11);
  }

  function voiceShaker(ctx, ev, when, dest, noiseBuf) {
    const v = ev.v;
    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5200;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 7900; bp.Q.value = 1.1;
    const g = envGain(ctx, when, 0.24 * v, 0.006, 0.062, dest);
    n.connect(hp); hp.connect(bp); bp.connect(g);
    n.start(when, (ev.b * 0.23) % 1.5); n.stop(when + 0.125);
  }

  function voiceXylo(ctx, ev, when, dest) {
    const f = midiToFreq(ev.m);
    const v = ev.v;
    [[1, 1, 0.38], [3, 0.30, 0.17], [5.4, 0.14, 0.09]].forEach(part => {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.value = f * part[0];
      const g = envGain(ctx, when, 0.30 * v * part[1], 0.002, part[2], dest);
      o.connect(g); o.start(when); o.stop(when + part[2] + 0.05);
    });
  }

  function voiceHarp(ctx, ev, when, dest) {
    const f = midiToFreq(ev.m);
    const v = ev.v;
    const total = Math.max(0.42, ev.d * BEAT * 1.35);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(5200, f * 7); lp.Q.value = 0.6;
    const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, when);
    g1.gain.linearRampToValueAtTime(0.34 * v, when + 0.004);
    g1.gain.exponentialRampToValueAtTime(0.0001, when + total);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, when);
    g2.gain.linearRampToValueAtTime(0.12 * v, when + 0.003);
    g2.gain.exponentialRampToValueAtTime(0.0001, when + total * 0.45);
    o1.connect(lp); lp.connect(g1); g1.connect(dest);
    o2.connect(g2); g2.connect(dest);
    o1.start(when); o2.start(when);
    o1.stop(when + total + 0.06); o2.stop(when + total + 0.06);
  }

  function voicePiano(ctx, ev, when, dest) {
    const f = midiToFreq(ev.m);
    const v = ev.v;
    const total = Math.max(0.32, ev.d * BEAT * 1.3);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.value = Math.min(5200, 1600 + f * 4.2); lp.Q.value = 0.5;
    lp.connect(dest);
    const parts = [
      ['triangle', 1, 0.30, 1.0],
      ['sine', 1, 0.22, 1.0],
      ['triangle', 2, 0.075, 0.55],
      ['sine', 3, 0.03, 0.4]
    ];
    parts.forEach(p => {
      const o = ctx.createOscillator(); o.type = p[0];
      o.frequency.value = f * p[1];
      if (p[1] === 2) o.detune.value = 4;
      const g = envGain(ctx, when, p[2] * v, 0.004, total * p[3], lp);
      o.connect(g); o.start(when); o.stop(when + total * p[3] + 0.08);
    });
  }

  function voiceBass(ctx, ev, when, dest) {
    const f = midiToFreq(ev.m);
    const v = ev.v;
    if (ev.k === 'pizz') {
      const dur = Math.max(0.22, ev.d * BEAT * 0.95);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 620;
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f;
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(0.38 * v, when + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.12);
      o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(dest);
      o1.start(when); o2.start(when); o1.stop(when + dur + 0.18); o2.stop(when + dur + 0.18);
      return;
    }
    const dur = Math.max(0.28, ev.d * BEAT);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520; lp.Q.value = 0.7;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 0.5;
    const g1 = ctx.createGain(); g1.gain.value = 0.26 * v;
    const g2 = ctx.createGain(); g2.gain.value = 0.20 * v;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(1, when + 0.045);
    env.gain.setValueAtTime(1, when + 0.045);
    env.gain.setValueAtTime(0.86, when + Math.max(0.06, dur - 0.04));
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.13);
    o1.connect(g1); g1.connect(lp); lp.connect(env); env.connect(dest);
    o2.connect(g2); g2.connect(env);
    o1.start(when); o2.start(when); o1.stop(when + dur + 0.2); o2.stop(when + dur + 0.2);
  }

  function voiceCello(ctx, ev, when, dest) {
    const f = midiToFreq(ev.m);
    const v = ev.v;
    if (ev.k === 'pizz') {
      const dur = Math.max(0.2, ev.d * BEAT);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = f;
      const g1 = ctx.createGain(); g1.gain.value = 0.8;
      const g2 = ctx.createGain(); g2.gain.value = 0.35;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, when);
      env.gain.linearRampToValueAtTime(0.34 * v, when + 0.005);
      env.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.14);
      o1.connect(g1); o2.connect(g2); g1.connect(lp); g2.connect(lp); lp.connect(env); env.connect(dest);
      o1.start(when); o2.start(when); o1.stop(when + dur + 0.2); o2.stop(when + dur + 0.2);
      return;
    }
    const dur = Math.max(0.26, ev.d * BEAT);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1150; lp.Q.value = 0.6;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = f; o2.detune.value = 5;
    const g1 = ctx.createGain(); g1.gain.value = 0.23 * v;
    const g2 = ctx.createGain(); g2.gain.value = 0.15 * v;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(1, when + 0.055);
    env.gain.setValueAtTime(1, when + 0.055);
    env.gain.setValueAtTime(0.84, when + Math.max(0.07, dur - 0.05));
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.15);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.1;
    const lg = ctx.createGain(); lg.gain.value = 5.5;
    lfo.connect(lg); lg.connect(o1.detune); lg.connect(o2.detune);
    lfo.start(when); lfo.stop(when + dur + 0.2);
    o1.connect(g1); o2.connect(g2); g1.connect(lp); g2.connect(lp); lp.connect(env); env.connect(dest);
    o1.start(when); o2.start(when); o1.stop(when + dur + 0.22); o2.stop(when + dur + 0.22);
  }

  function voiceTrumpet(ctx, ev, when, dest) {
    const f = midiToFreq(ev.m);
    const v = ev.v;
    const st = ev.k === 'stab';
    const dur = Math.max(0.18, ev.d * BEAT * (st ? 0.95 : 1.0));
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    o1.frequency.setValueAtTime(f * 0.988, when);
    o1.frequency.linearRampToValueAtTime(f, when + 0.032);
    const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = f; o2.detune.value = 4;
    const g2 = ctx.createGain(); g2.gain.value = 0.45;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.9;
    lp.frequency.setValueAtTime(1200, when);
    lp.frequency.linearRampToValueAtTime(st ? 2500 : 3100, when + 0.045);
    lp.frequency.linearRampToValueAtTime(1800, when + Math.max(0.12, dur));
    const env = ctx.createGain();
    const peak = 0.26 * v;
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(peak, when + (st ? 0.012 : 0.028));
    env.gain.setValueAtTime(peak, when + (st ? 0.012 : 0.028));
    env.gain.setValueAtTime(peak * 0.82, when + Math.max(0.05, dur - 0.03));
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur + (st ? 0.1 : 0.1));
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.4;
    const lg = ctx.createGain(); lg.gain.value = 4.5;
    lfo.connect(lg); lg.connect(o1.detune); lg.connect(o2.detune);
    lfo.start(when); lfo.stop(when + dur + 0.15);
    o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(env); env.connect(dest);
    const stopT = when + dur + 0.16;
    o1.start(when); o2.start(when); o1.stop(stopT); o2.stop(stopT);
  }

  function voiceFlute(ctx, ev, when, dest, noiseBuf) {
    // v2: full, singing flute — warm fundamental + soft sub-octave body (phone-speaker
    // friendly) plus octave/2nd/3rd upper partials so the melody floats clearly on top.
    const f = midiToFreq(ev.m);
    const v = ev.v;
    const st = ev.d <= 0.4;
    const dur = Math.max(0.2, ev.d * BEAT * (st ? 0.9 : 1.0));
    const att = st ? 0.02 : 0.038;
    const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = f;
    const o1b = ctx.createOscillator(); o1b.type = 'triangle'; o1b.frequency.value = f;
    const sub = ctx.createOscillator(); sub.type = 'triangle'; sub.frequency.value = f * 0.5;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
    const o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = f * 3;
    const g1 = ctx.createGain(); g1.gain.value = 0.20 * v;
    const g1b = ctx.createGain(); g1b.gain.value = 0.075 * v;
    const gsub = ctx.createGain(); gsub.gain.value = 0.06 * v;
    const g2 = ctx.createGain(); g2.gain.value = 0.095 * v;
    const g3 = ctx.createGain(); g3.gain.value = 0.028 * v;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(1, when + att);
    env.gain.setValueAtTime(1, when + att);
    env.gain.setValueAtTime(0.9, when + Math.max(att + 0.02, dur));
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.11);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.4;
    const lg = ctx.createGain(); lg.gain.value = 6.5;
    lfo.connect(lg); lg.connect(o1.detune); lg.connect(o1b.detune); lg.connect(o2.detune); lg.connect(o3.detune);
    lfo.start(when); lfo.stop(when + dur + 0.16);
    o1.connect(g1); o1b.connect(g1b); sub.connect(gsub); o2.connect(g2); o3.connect(g3);
    g1.connect(env); g1b.connect(env); gsub.connect(env); g2.connect(env); g3.connect(env);
    env.connect(dest);
    const stopT = when + dur + 0.17;
    [o1, o1b, sub, o2, o3].forEach(o => { o.start(when); o.stop(stopT); });
    // breath air
    const n = ctx.createBufferSource(); n.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2700; bp.Q.value = 0.9;
    const ng = envGain(ctx, when, 0.035 * v, 0.03, Math.min(0.25, dur + 0.04), dest);
    n.connect(bp); bp.connect(ng);
    n.start(when, (ev.b * 0.13) % 1.5); n.stop(when + Math.min(0.4, dur + 0.12));
  }

  function voiceViolin(ctx, ev, when, dest) {
    const f = midiToFreq(ev.m);
    const v = ev.v;
    const k = ev.k;
    if (k === 'pizz') {
      const dur = Math.max(0.2, ev.d * BEAT);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2300;
      const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
      const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = f;
      const g2 = ctx.createGain(); g2.gain.value = 0.35;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, when);
      env.gain.linearRampToValueAtTime(0.32 * v, when + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.16);
      o1.connect(lp); o2.connect(g2); g2.connect(lp); lp.connect(env); env.connect(dest);
      o1.start(when); o2.start(when); o1.stop(when + dur + 0.22); o2.stop(when + dur + 0.22);
      return;
    }
    const pad = k === 'pad';
    const dur = Math.max(0.24, ev.d * BEAT);
    const att = pad ? 0.16 : 0.045;
    const rel = pad ? 0.26 : 0.13;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.value = pad ? 2600 : 4400; lp.Q.value = 0.7;
    const body = ctx.createBiquadFilter(); body.type = 'peaking';
    body.frequency.value = 1100; body.Q.value = 0.9; body.gain.value = 3.5;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = f; o1.detune.value = -7;
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = f; o2.detune.value = 7;
    const o3 = ctx.createOscillator(); o3.type = 'triangle'; o3.frequency.value = f; o3.detune.value = 2;
    const g1 = ctx.createGain(); g1.gain.value = 0.19 * v;
    const g2 = ctx.createGain(); g2.gain.value = 0.19 * v;
    const g3 = ctx.createGain(); g3.gain.value = 0.08 * v;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(1, when + att);
    env.gain.setValueAtTime(1, when + att);
    env.gain.setValueAtTime(pad ? 0.8 : 0.88, when + Math.max(att + 0.02, dur - 0.02));
    env.gain.exponentialRampToValueAtTime(0.0001, when + dur + rel);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.5;
    const lg = ctx.createGain(); lg.gain.value = 7.0;
    lfo.connect(lg); lg.connect(o1.detune); lg.connect(o2.detune); lg.connect(o3.detune);
    lfo.start(when); lfo.stop(when + dur + rel + 0.1);
    o1.connect(g1); o2.connect(g2); o3.connect(g3);
    g1.connect(lp); g2.connect(lp); g3.connect(lp); lp.connect(body); body.connect(env); env.connect(dest);
    const stopT = when + dur + rel + 0.08;
    o1.start(when); o2.start(when); o3.start(when); o1.stop(stopT); o2.stop(stopT); o3.stop(stopT);
  }

  // ------------------------------------------------- v3 sampled voice helpers
  function hash01(n) {
    const x = Math.sin(n * 12.9898 + 4.1414) * 43758.5453;
    return x - Math.floor(x);
  }
  function sampleRatio(s, midi) {
    const target = midiToFreq(midi);
    const f0 = (s.f0 && s.f0 > 0) ? s.f0 : midiToFreq(s.m);
    return target / f0;
  }
  function bestAnchor(pool, midi, bufs) {
    let best = null, bd = 1e9;
    for (const k of pool) {
      const s = SAMPLES[k];
      if (!s || !bufs[k]) continue;
      const d = Math.abs(s.m - midi);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  function sampleSustain(ctx, bufs, pool, ev, when, dest, o) {
    const key = bestAnchor(pool, ev.m, bufs);
    if (!key) return false;
    const s = SAMPLES[key], buf = bufs[key];
    const ratio = sampleRatio(s, ev.m);
    const noteDur = Math.max(0.07, ev.d * BEAT * (o.durScale || 1));
    const rel = o.rel || 0.085;
    const att = Math.min(o.att || 0.012, noteDur * 0.4);
    const v = (o.fixedV != null) ? o.fixedV : Math.min(1.35, Math.max(0.35, ev.v));
    const amp = o.gain * v;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = ratio;
    if ((noteDur + rel) * ratio > buf.duration - 0.03 && s.le > s.ls + 0.05) {
      src.loop = true; src.loopStart = s.ls; src.loopEnd = s.le;
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(amp, when + att);
    g.gain.linearRampToValueAtTime(amp * (o.sustain || 0.86), when + noteDur);
    g.gain.linearRampToValueAtTime(0.0001, when + noteDur + rel);
    src.connect(g); g.connect(dest);
    src.start(when);
    src.stop(when + noteDur + rel + 0.03);
    return true;
  }
  function samplePluck(ctx, bufs, pool, ev, when, dest, o) {
    const key = bestAnchor(pool, ev.m, bufs);
    if (!key) return false;
    const s = SAMPLES[key], buf = bufs[key];
    const ratio = sampleRatio(s, ev.m);
    const dur = buf.duration - 0.012;
    const ring = Math.min(dur, Math.max(o.minRing || 0.24, ev.d * BEAT * (o.ringScale || 1.5)) + (o.tail || 0));
    const v = Math.min(1.3, Math.max(0.35, ev.v));
    const amp = o.gain * v;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = ratio;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(amp, when + 0.004);
    g.gain.setValueAtTime(amp, when + Math.max(0.02, ring * (o.hold || 0.55)));
    g.gain.linearRampToValueAtTime(0.0001, when + ring + (o.fade || 0.06));
    src.connect(g); g.connect(dest);
    src.start(when);
    src.stop(when + ring + (o.fade || 0.06) + 0.03);
    return true;
  }
  function samplePerc(ctx, bufs, key, when, dest, amp, rate) {
    const buf = bufs[key];
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate || 1;
    const g = ctx.createGain();
    g.gain.value = amp;
    src.connect(g); g.connect(dest);
    src.start(when);
    return true;
  }
  function playSampled(ctx, graph, i, ev, when) {
    const S = graph.bufs;
    if (!S) return false;
    const dest = graph.channels[i].toggle;
    const G = SAMPLE_GAIN;
    switch (i) {
      case 0:
        if (ev.k === 'crash') return samplePerc(ctx, S, 'cy1', when, dest, G.crash * Math.min(1.3, ev.v / 0.6), 1);
        return samplePerc(ctx, S, (Math.floor(ev.b * 2 + 0.01) % 2 === 0) ? 'bd1' : 'bd2', when, dest,
          G.kick * Math.min(1.25, 0.45 + ev.v * 0.8), 1);
      case 1:
        return samplePerc(ctx, S, 'sn1', when, dest, G.snare * Math.min(1.2, 0.4 + ev.v * 0.8), 0.97 + 0.06 * hash01(ev.b));
      case 2:
        if (ev.k === 'xylo') return samplePluck(ctx, S, SAMPLE_POOLS.xylo, ev, when, dest, { gain: G.xylo, ringScale: 1.0, minRing: 0.2, hold: 0.5, fade: 0.04 });
        return samplePerc(ctx, S, 'sh1', when, dest, G.shaker * Math.min(1.2, 0.35 + ev.v * 0.95), 0.94 + 0.12 * hash01(ev.b));
      case 3:
        return samplePluck(ctx, S, SAMPLE_POOLS.harp, ev, when, dest, { gain: G.harp, ringScale: 2.4, tail: 0.35, minRing: 0.55, hold: 0.6, fade: 0.14 });
      case 4:
        return samplePluck(ctx, S, SAMPLE_POOLS.piano, ev, when, dest, { gain: G.piano, ringScale: 2.6, tail: 0.3, minRing: 0.6, hold: 0.5, fade: 0.16 });
      case 5:
        if (ev.k === 'pizz') return samplePluck(ctx, S, SAMPLE_POOLS.bassPizz, ev, when, dest, { gain: G.bassPizz, ringScale: 2.0, minRing: 0.45, hold: 0.5, fade: 0.1 });
        return sampleSustain(ctx, S, SAMPLE_POOLS.bass, ev, when, dest, { gain: G.bassArco, durScale: 1.0, rel: 0.13, att: 0.03, sustain: 0.85 });
      case 6:
        if (ev.k === 'pizz') return samplePluck(ctx, S, SAMPLE_POOLS.celloPizz, ev, when, dest, { gain: G.celloPizz, ringScale: 2.0, minRing: 0.42, hold: 0.5, fade: 0.1 });
        return sampleSustain(ctx, S, SAMPLE_POOLS.cello, ev, when, dest, { gain: G.celloArco, durScale: 1.0, rel: 0.11, att: 0.02, sustain: 0.85 });
      case 7:
        if (ev.k === 'stab') return sampleSustain(ctx, S, SAMPLE_POOLS.trumpet, ev, when, dest, { gain: G.trumpetStab, durScale: 0.9, rel: 0.05, att: 0.008, sustain: 0.8 });
        return sampleSustain(ctx, S, SAMPLE_POOLS.trumpet, ev, when, dest, { gain: G.trumpet, durScale: 1.0, rel: 0.1, att: 0.015, sustain: 0.85 });
      case 8: {
        // v3.1: the written flute line sits an octave up (C6–A6 ≈ 1–2 kHz). Add a warm
        // octave-below body layer from the same flute sample (half playback rate) so the
        // melody keeps real mid-range body (500–1000 Hz) on a phone speaker.
        const fbv = { m: ev.m - 12, v: ev.v, d: ev.d, k: ev.k, b: ev.b };
        sampleSustain(ctx, S, SAMPLE_POOLS.flute, fbv, when, dest, { gain: G.fluteBody, durScale: 1.0, rel: 0.1, att: 0.03, sustain: 0.86 });
        return sampleSustain(ctx, S, SAMPLE_POOLS.flute, ev, when, dest, { gain: G.flute, durScale: 1.0, rel: 0.09, att: 0.015, sustain: 0.88 });
      }
      case 9:
        if (ev.k === 'pizz') return samplePluck(ctx, S, SAMPLE_POOLS.violinPizz, ev, when, dest, { gain: G.violinPizz, ringScale: 1.8, minRing: 0.3, hold: 0.5, fade: 0.08 });
        if (ev.k === 'pad') return sampleSustain(ctx, S, SAMPLE_POOLS.violin, ev, when, dest, { gain: G.violinPad, fixedV: 1, durScale: 1.04, att: 0.09, rel: 0.2, sustain: 0.8 });
        return sampleSustain(ctx, S, SAMPLE_POOLS.violin, ev, when, dest, { gain: G.violin, durScale: 1.0, rel: 0.075, att: 0.008, sustain: 0.9 });
    }
    return false;
  }

  function playVoice(ctx, graph, i, ev, when) {
    const dest = graph.channels[i].toggle;
    if (graph.bufs) { try { if (playSampled(ctx, graph, i, ev, when)) return; } catch (e) {} }
    const nb = makeNoiseBuffer(ctx);
    switch (i) {
      case 0: if (ev.k === 'crash') voiceCrash(ctx, ev, when, dest, nb); else voiceKick(ctx, ev, when, dest, nb); break;
      case 1: voiceSnare(ctx, ev, when, dest, nb); break;
      case 2: if (ev.k === 'xylo') voiceXylo(ctx, ev, when, dest); else voiceShaker(ctx, ev, when, dest, nb); break;
      case 3: voiceHarp(ctx, ev, when, dest); break;
      case 4: voicePiano(ctx, ev, when, dest); break;
      case 5: voiceBass(ctx, ev, when, dest); break;
      case 6: voiceCello(ctx, ev, when, dest); break;
      case 7: voiceTrumpet(ctx, ev, when, dest); break;
      case 8: voiceFlute(ctx, ev, when, dest, nb); break;
      case 9: voiceViolin(ctx, ev, when, dest); break;
    }
  }

  // ------------------------------------------------------ scheduling helpers
  function scheduleFull(ctx, graph, timeline, startAt, opts) {
    opts = opts || {};
    const solo = (typeof opts.solo === 'number') ? opts.solo : null;
    const normalize = !!opts.normalize;
    const t0 = opts.fromSec || 0;
    const t1 = opts.toSec || 1e9;
    let scheduled = 0;

    for (let i = 0; i < 10; i++) {
      const ch = graph.channels[i];
      if (solo !== null) {
        ch.toggle.gain.value = (i === solo) ? 1 : 0;
        ch.gate.gain.value = (i === solo) ? 1 : 0;
      } else {
        ch.toggle.gain.value = 1;
        ch.gate.gain.value = 0;
        const et = timeline.entranceTime[i];
        if (!normalize) {
          if (timeline.firstBeat[i] <= 0.001) {
            ch.gate.gain.setValueAtTime(1, startAt);
          } else {
            const abs = startAt + et;
            ch.gate.gain.setValueAtTime(0, Math.max(startAt, abs - 0.004));
            ch.gate.gain.linearRampToValueAtTime(1, abs + 0.035);
          }
        } else {
          ch.gate.gain.setValueAtTime(1, startAt);
        }
      }
    }

    for (const ev of timeline.events) {
      if (solo !== null && ev.i !== solo) continue;
      if (ev.t < t0 - 1e-6 || ev.t >= t1) continue;
      let when;
      if (solo !== null && normalize) when = ev.t - t0;
      else if (normalize) when = ev.t - t0;
      else when = startAt + ev.t;
      if (when < 0) continue;
      playVoice(ctx, graph, ev.i, ev, when);
      scheduled++;
    }

    // gentle synthesized applause after the final chord (not in solo renders)
    if (solo === null && !opts.noApplause) {
      const apStart = (normalize ? 0 : startAt) + timeline.finalTime + 0.22 - t0;
      if (apStart >= 0 && apStart < t1) {
        const src = ctx.createBufferSource(); src.buffer = makeApplauseBuffer(ctx);
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1500; bp.Q.value = 0.55;
        const ag = ctx.createGain(); ag.gain.value = 0.28;
        src.connect(bp); bp.connect(ag); ag.connect(graph.master);
        src.start(apStart);
        scheduled++;
      }
    }
    return scheduled;
  }

  function scheduleInstrumentRange(ctx, graph, timeline, i, fromSec, toSec, startAt) {
    let n = 0;
    const arr = timeline.byInst[i];
    for (const ev of arr) {
      if (ev.t < fromSec - 0.006) continue;
      if (ev.t >= toSec - 0.001) break;
      const when = startAt + ev.t;
      if (when < ctx.currentTime + 0.005) continue;
      playVoice(ctx, graph, i, ev, when);
      n++;
    }
    return n;
  }

  function scheduleEarlyRange(ctx, graph, timeline, i, fromSec, toSec, startAt) {
    let n = 0;
    const arr = timeline.byInstEarly[i] || [];
    for (const ev of arr) {
      if (ev.t < fromSec - 0.01) continue;
      if (ev.t >= toSec - 0.005) break;
      let when = startAt + ev.t;
      if (when < ctx.currentTime + 0.008) when = ctx.currentTime + 0.008;
      playVoice(ctx, graph, i, ev, when);
      n++;
    }
    earlyNoteCount += n;
    return n;
  }

  // -------------------------------------------------------- offline rendering
  // 1/3-octave band RMS (STFT, Hann 2048) for mix / phone-speaker diagnostics
  const DIAG_BANDS = [125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300];
  function diagBands(data, sr) {
    const N = 2048, hop = 1024;
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const re = new Float64Array(N), im = new Float64Array(N);
    const acc = new Float64Array(DIAG_BANDS.length);
    let frames = 0;
    const fft = () => {
      for (let i = 1, j = 0; i < N; i++) {
        let bit = N >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let len = 2; len <= N; len <<= 1) {
        const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
        for (let i = 0; i < N; i += len) {
          let cr = 1, ci = 0;
          for (let k = 0; k < len / 2; k++) {
            const ur = re[i + k], ui = im[i + k];
            const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
            const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
            re[i + k] = ur + vr; im[i + k] = ui + vi;
            re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
            const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
          }
        }
      }
    };
    const binLo = DIAG_BANDS.map(f => Math.max(1, Math.round(f * Math.pow(2, -1 / 6) * N / sr)));
    const binHi = DIAG_BANDS.map(f => Math.min(N / 2, Math.round(f * Math.pow(2, 1 / 6) * N / sr)));
    for (let start = 0; start + N <= data.length; start += hop) {
      for (let i = 0; i < N; i++) { re[i] = data[start + i] * win[i]; im[i] = 0; }
      fft();
      for (let b = 0; b < DIAG_BANDS.length; b++) {
        let p = 0;
        for (let k = binLo[b]; k <= binHi[b]; k++) p += re[k] * re[k] + im[k] * im[k];
        acc[b] += p;
      }
      frames++;
    }
    const out = {};
    const norm = (N * N * 0.375) * Math.max(1, frames); // positive-bin power → rms²
    for (let b = 0; b < DIAG_BANDS.length; b++) out[DIAG_BANDS[b]] = +Math.sqrt(2 * acc[b] / norm).toFixed(5);
    return out;
  }
  async function renderOffline(opts) {
    opts = opts || {};
    const tl = buildTimeline();
    const sr = 44100;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) throw new Error('OfflineAudioContext unavailable');
    const full = opts.mode !== 'solo';
    const solo = full ? null : (opts.solo | 0);
    let fromSec = 0, toSec = tl.duration, dur = tl.duration;
    if (!full) {
      fromSec = opts.fromSec != null ? opts.fromSec : 16 * tl.bar;
      dur = opts.durSec != null ? opts.durSec : 6 * tl.bar;
      toSec = fromSec + dur;
    }
    if (full && opts.maxSec != null) { dur = Math.min(dur, opts.maxSec); toSec = dur; }
    const ctx = new OAC(full ? 2 : 1, Math.ceil(dur * sr), sr);
    const graph = createGraph(ctx, { reverb: opts.reverb === false ? false : (full ? true : (opts.reverb === true)) });
    try { graph.bufs = await ensureSampleBuffers(ctx); } catch (e) { graph.bufs = null; }
    scheduleFull(ctx, graph, tl, 0, {
      solo: full ? null : solo,
      normalize: !full ? true : false,
      fromSec, toSec,
      noApplause: !full
    });
    const buf = await ctx.startRendering();
    const data = buf.getChannelData(0);
    let peak = 0, sum = 0, zc = 0, prev = 0;
    for (let i = 0; i < data.length; i++) {
      const x = data[i];
      const ax = x < 0 ? -x : x;
      if (ax > peak) peak = ax;
      sum += x * x;
      if ((x >= 0 && prev < 0) || (x < 0 && prev >= 0)) zc++;
      prev = x;
    }
    const rms = Math.sqrt(sum / Math.max(1, data.length));
    const out = {
      mode: full ? 'full' : 'solo', solo: full ? null : solo, name: full ? 'ensemble' : INST[solo].name,
      duration: +dur.toFixed(3), samples: data.length,
      peak: +peak.toFixed(4), rms: +rms.toFixed(5), zcr: +(zc / (dur)).toFixed(1),
      clipped: peak >= 0.999 ? true : false
    };
    if (full) {
      // section RMS + L/R peak check
      const L = buf.getChannelData(0), R = buf.numberOfChannels > 1 ? buf.getChannelData(1) : L;
      let peakLR = 0;
      for (let i = 0; i < L.length; i++) { const a = Math.abs(L[i]), b = Math.abs(R[i]); if (a > peakLR) peakLR = a; if (b > peakLR) peakLR = b; }
      out.peakLR = +peakLR.toFixed(4);
      const secs = tl.sections.map(s => [s.name, s.from * BEAT, s.to * BEAT]);
      out.sections = {};
      for (const [nm, a, b] of secs) {
        let s = 0, p = 0, cnt = 0;
        const i0 = Math.floor(a * sr), i1 = Math.min(L.length, Math.floor(b * sr));
        for (let i = i0; i < i1; i++) { const x = L[i]; s += x * x; const ax = Math.abs(x); if (ax > p) p = ax; cnt++; }
        out.sections[nm] = { rms: +Math.sqrt(s / Math.max(1, cnt)).toFixed(4), peak: +p.toFixed(4) };
      }
      // 200 ms RMS windows (after the first 0.4 s) → silence / dropout check
      const win = Math.floor(0.2 * sr);
      let minWin = 1, silentWins = 0, winCount = 0; const silentAt = [];
      for (let i0 = Math.floor(0.4 * sr); i0 + win <= L.length; i0 += win) {
        let s = 0;
        for (let i = i0; i < i0 + win; i++) s += L[i] * L[i];
        const r = Math.sqrt(s / win);
        if (r < minWin) minWin = r;
        if (r < 0.005) { silentWins++; if (silentAt.length < 30) silentAt.push(+(i0 / sr).toFixed(2)); }
        winCount++;
      }
      out.windows = { count: winCount, silent: silentWins, minRms: +minWin.toFixed(5), silentAt };
      out.spectrum = diagBands(L, sr);
    } else {
      // Goertzel-ish band energy fingerprint (8 bands) for distinctness checks
      const bands = [73, 146, 293, 587, 1175, 2350, 4700, 7000];
      const energies = [];
      for (const f of bands) {
        let re = 0, im = 0;
        const w = 2 * Math.PI * f / sr;
        const step = 3; // subsample for speed
        for (let i = 0; i < data.length; i += step) {
          re += data[i] * Math.cos(w * i);
          im += data[i] * Math.sin(w * i);
        }
        energies.push(+(Math.sqrt(re * re + im * im) / (data.length / step)).toFixed(5));
      }
      const norm = Math.sqrt(energies.reduce((a, b) => a + b * b, 0)) || 1;
      out.bands = energies.map(x => +(x / norm).toFixed(4));
      out.spectrum = diagBands(data, sr);
    }
    return out;
  }

  async function renderWindow(fromSec, durSec, useReverb) {
    const tl = buildTimeline();
    const sr = 44100;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) throw new Error('OfflineAudioContext unavailable');
    const pre = 0.6;
    const startT = Math.max(0, fromSec - pre);
    const dur = Math.min(tl.duration - startT, durSec + pre);
    const ctx = new OAC(2, Math.ceil(dur * sr), sr);
    const graph = createGraph(ctx, { reverb: useReverb !== false });
    try { graph.bufs = await ensureSampleBuffers(ctx); } catch (e) { graph.bufs = null; }
    // normalize=true shifts timeline by startT and opens all gates immediately
    const sched = scheduleFull(ctx, graph, tl, 0, {
      solo: null, normalize: true, fromSec: startT, toSec: startT + dur,
      noApplause: false
    });
    const buf = await ctx.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 0, sum = 0;
    const i0 = Math.floor(pre * sr);
    for (let i = 0; i < L.length; i++) {
      const a = Math.abs(L[i]), b = Math.abs(R[i]);
      if (a > peak) peak = a; if (b > peak) peak = b;
      if (i >= i0) sum += L[i] * L[i];
    }
    return { fromSec: +fromSec.toFixed(2), durSec: +durSec.toFixed(2), peak: +peak.toFixed(4), rmsAfterPre: +Math.sqrt(sum / Math.max(1, L.length - i0)).toFixed(4), scheduled: sched };
  }

  // debug (v3.1): simulate "press play at 0 s, child taps sleeping instrument i at tapSec"
  // with the same graph state as real playback (all gates open, toggle 1) — instant blip,
  // early-join notes up to the official entrance, then the regular timeline.
  async function renderTapEarly(i, tapSec, durSec) {
    const tl = buildTimeline();
    const sr = 44100;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const startT = Math.max(0, tapSec - 0.05);
    const dur = durSec || 3.0;
    const ctx = new OAC(1, Math.ceil(dur * sr), sr);
    const graph = createGraph(ctx, { reverb: true });
    try { graph.bufs = await ensureSampleBuffers(ctx); } catch (e) { graph.bufs = null; }
    for (let k = 0; k < 10; k++) { graph.channels[k].gate.gain.value = 1; graph.channels[k].toggle.gain.value = 1; }
    const shift = -startT;
    const bt = BLIP_NOTES[i] && BLIP_NOTES[i][0];
    let n = 0;
    if (bt) {
      const ev = { i, b: 0, d: (bt.k === 'kick' || bt.k === 'snare' || bt.k === 'shaker') ? bt.d : Math.min(0.6, bt.d), m: bt.m, v: bt.v, k: bt.k };
      playVoice(ctx, graph, i, ev, tapSec + 0.02 + shift); n++;
    }
    const entT = tl.entranceTime[i];
    for (const ev of tl.byInstEarly[i]) {
      if (ev.t < tapSec + 0.025 - 0.01) continue;
      if (ev.t >= entT - 0.005) break;
      if ((ev.t - startT) >= dur) break;
      playVoice(ctx, graph, i, ev, ev.t + shift); n++;
    }
    for (const ev of tl.byInst[i]) {
      if (ev.t < entT - 0.001) continue;
      if ((ev.t - startT) >= dur) break;
      playVoice(ctx, graph, i, ev, Math.max(ev.t, tapSec + 0.02) + shift); n++;
    }
    const buf = await ctx.startRendering();
    const data = buf.getChannelData(0);
    let peak = 0, sum = 0;
    for (let k = 0; k < data.length; k++) { const a = Math.abs(data[k]); if (a > peak) peak = a; sum += data[k] * data[k]; }
    const w = Math.floor(0.1 * sr), p0 = Math.floor((tapSec - startT) * sr);
    const wins = [];
    for (let p = p0; p + w <= data.length && wins.length < 30; p += w) {
      let s = 0; for (let k = p; k < p + w; k++) s += data[k] * data[k];
      wins.push(+Math.sqrt(s / w).toFixed(4));
    }
    return { i, name: INST[i].name, tapSec: +tapSec.toFixed(2), scheduled: n, peak: +peak.toFixed(4), rms: +Math.sqrt(sum / data.length).toFixed(5), wins100ms: wins };
  }

  // =====================================================================
  //  UI controller
  // =====================================================================
  const $ = (id) => document.getElementById(id);
  const mainBtn = $('mainBtn'), mainLabel = $('mainLabel'), mainIcon = $('mainIcon');
  const restartBtn = $('restartBtn'), hintEl = $('hint');
  const modeTabs = Array.from(document.querySelectorAll('.mode-tab'));
  const volSlider = $('volSlider'), volPct = $('volPct'), volBtn = $('volBtn');
  const controlRow = $('controlRow');
  const notesBar = $('notesBar'), notesBadge = $('notesBadge');
  const noteBtns = Array.from(document.querySelectorAll('.note-btn'));
  const progressPill = $('progressPill'), progressText = $('progressText');
  const sectionChip = $('sectionChip'), captionEl = $('caption');
  const captionMain = $('captionMain'), captionSub = $('captionSub');
  const stageFrame = $('stageFrame'), stageCanvas = $('stageCanvas');
  const finaleBanner = $('finaleBanner');
  const canvas = $('confetti');
  const musicians = Array.from(document.querySelectorAll('.musician'));

  let state = 'idle'; // idle | playing | paused | ended
  let ctx = null, graph = null, startAt = 0;
  let virtualTime = 0, lastVirtualFrame = performance.now();
  let entered = new Array(10).fill(false);
  let on = new Array(10).fill(false);
  let userOverride = new Array(10).fill(false);
  let earlyScheduled = new Array(10).fill(false);
  let cheerShown = false;
  let lastCaptionKey = '';
  let lastProgressKey = '';
  let lastSectionKey = '';
  let scheduledCount = 0;
  let earlyNoteCount = 0;
  let previewCtx = null, previewGraph = null;
  const previewTimers = new Map();
  const isPlaying = () => state === 'playing';
  const isActive = () => state === 'playing' || state === 'paused';

  // ------------------------------------------------------- SVG stage animation
  // Every inline-SVG musician carries separated <g data-g="..." data-px data-py>
  // groups (arms, bows, sticks, horn, head, spark). This driver rotates/translates
  // them beat-by-beat from the real note timeline while the instrument is playing,
  // and returns them to a calm resting pose when dormant or muted.
  const conductorEl = $('conductor');
  const stageEls = musicians.concat([conductorEl]);
  const animGroups = new Map();

  function animGroupsFor(el) {
    let m = animGroups.get(el);
    if (m) return m;
    m = {};
    el.querySelectorAll('[data-g]').forEach(g => {
      const name = g.getAttribute('data-g');
      m[name] = { node: g, px: parseFloat(g.getAttribute('data-px') || '0'), py: parseFloat(g.getAttribute('data-py') || '0') };
    });
    animGroups.set(el, m);
    return m;
  }
  // v4: a golden sparkle ring inside every musician (and the conductor) for free-play taps
  musicians.concat([conductorEl]).filter(Boolean).forEach(el => {
    const ring = document.createElement('span');
    ring.className = 'fp-ring';
    ring.setAttribute('aria-hidden', 'true');
    el.appendChild(ring);
  });
  function xfStr(tx, ty, rot, sx, sy, g) {
    let s = '';
    if (Math.abs(tx) > 0.005 || Math.abs(ty) > 0.005) s += 'translate(' + tx.toFixed(2) + ' ' + ty.toFixed(2) + ') ';
    if (Math.abs(rot) > 0.005) s += 'rotate(' + rot.toFixed(2) + ' ' + g.px + ' ' + g.py + ') ';
    if (sx != null && (Math.abs(sx - 1) > 0.001 || Math.abs(sy - 1) > 0.001)) {
      s += 'translate(' + g.px + ' ' + g.py + ') scale(' + sx.toFixed(3) + ' ' + sy.toFixed(3) + ') translate(' + (-g.px) + ' ' + (-g.py) + ')';
    }
    return s.trim();
  }
  function setT(m, name, tx, ty, rot, sx, sy) {
    const g = m[name];
    if (!g) return;
    if (sx == null) { sx = 1; sy = 1; }
    if (sy == null) sy = sx;
    g.node.setAttribute('transform', xfStr(tx || 0, ty || 0, rot || 0, sx, sy, g));
  }
  function setRot(m, name, a) { const g = m[name]; if (g) g.node.setAttribute('transform', rotStr(a, g)); }
  function rotStr(a, g) { return 'rotate(' + a.toFixed(2) + ' ' + g.px + ' ' + g.py + ')'; }
  function setSpark(m, p, maxScale) {
    const g = m.spark;
    if (!g) return;
    if (p <= 0.01) { g.node.setAttribute('opacity', '0'); return; }
    g.node.setAttribute('opacity', Math.min(1, 0.15 + 0.95 * p).toFixed(2));
    const s = 0.55 + (maxScale || 0.8) * p;
    g.node.setAttribute('transform', 'translate(' + g.px + ' ' + g.py + ') scale(' + s.toFixed(3) + ') translate(' + (-g.px) + ' ' + (-g.py) + ')');
  }
  function evIndexAt(arr, beat) {
    let lo = 0, hi = arr.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (arr[mid].b <= beat + 0.0005) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }
  function pulseOf(arr, idx, beat, decay) {
    if (idx < 0 || idx >= arr.length) return 0;
    const dt = beat - arr[idx].b;
    if (dt < 0 || dt > 2.4) return 0;
    return Math.exp(-dt * (decay || 5));
  }

  // -------- rest poses: every instrument stays in a natural playing posture
  // (bowing arm resting on the bow, sticks lifted, trumpet level, flute level…)
  function restMusician(i, m) {
    switch (i) {
      case 0: setT(m, 'armR', 0, 0, -10, 1, 1); setT(m, 'armL', 0, 0, 0, 1, 1); setT(m, 'drum', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); setSpark(m, 0); break;
      case 1: setT(m, 'armL', 0, 0, -46, 1, 1); setT(m, 'armR', 0, 0, 46, 1, 1); setT(m, 'drum', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); break;
      case 2: setT(m, 'armL', 0, 0, -4, 1, 1); setT(m, 'armR', 0, 0, 4, 1, 1); setT(m, 'tail', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); break;
      case 3: setT(m, 'armL', 0, 0, 0, 1, 1); setT(m, 'armR', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); setSpark(m, 0); break;
      case 4: setT(m, 'armL', 0, 0, -4, 1, 1); setT(m, 'armR', 0, 0, -4, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); break;
      case 5: setT(m, 'armL', 0, 0, 0, 1, 1); setT(m, 'armR', 0, 0, 0, 1, 1); setT(m, 'bow', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); break;
      case 6: setT(m, 'armL', 0, 0, 0, 1, 1); setT(m, 'armR', 0, 0, 0, 1, 1); setT(m, 'bow', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); break;
      case 7: setT(m, 'horn', 0, 0, 0, 1, 1); setT(m, 'valves', 0, 0, 0, 1, 1); setT(m, 'armL', 0, 0, 0, 1, 1); setT(m, 'armR', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); setSpark(m, 0); break;
      case 8: setT(m, 'armL', 0, 0, 0, 1, 1); setT(m, 'armR', 0, 0, 0, 1, 1); setT(m, 'flute', 0, 0, 0, 1, 1); setT(m, 'head', 0, 0, 0, 1, 1); break;
      case 9:
        setT(m, 'wArmL', 0, 0, 0, 1, 1); setT(m, 'wArmR', 0, 0, 0, 1, 1); setT(m, 'wBow', 0, 0, 0, 1, 1); setT(m, 'wHead', 0, 0, 0, 1, 1);
        setT(m, 'kArmL', 0, 0, 0, 1, 1); setT(m, 'kArmR', 0, 0, 0, 1, 1); setT(m, 'kBow', 0, 0, 0, 1, 1); setT(m, 'kHead', 0, 0, 0, 1, 1);
        break;
    }
  }

  // v4: shared pose driver — used by the concert (note pulses from the timeline) and by
  // free-play (pulses from each tap), so every animal keeps the exact same motion language.
  function poseMusician(i, m, st) {
    const p = st.p, pP = st.pP, dt = st.dt, dtP = st.dtP, w = st.w, w2 = st.w2, idx = st.idx, beat = st.beat;
    switch (i) {
    case 0: { // bass drum turtle: whole mallet arm swings overhead down onto the drumhead
      const swing = -10 + 64 * p;
      setT(m, 'armR', 0, 0, swing, 1, 1);
      setT(m, 'armL', 0, 0, 3 * w2, 1, 1);
      const ds = 1 + 0.05 * p;
      setT(m, 'drum', 0, -2.2 * p, 0, ds, ds);
      setT(m, 'head', 0, 0, 4 * w2 - 5 * p, 1, 1);
      setSpark(m, p * 0.9, 0.7);
      break;
    }
    case 1: { // snare rabbit: left & right sticks alternate, big arcs off the drumhead
      const pL = (idx % 2 === 0) ? p : pP;
      const pR = (idx % 2 === 0) ? pP : p;
      setT(m, 'armL', 0, 0, -56 * (1 - pL), 1, 1);
      setT(m, 'armR', 0, 0, 56 * (1 - pR), 1, 1);
      const ds = 1 + 0.035 * Math.max(pL, pR);
      setT(m, 'drum', 0, -1.4 * Math.max(pL, pR), 0, ds, ds);
      setT(m, 'head', 0, 0, 3.2 * w2 + 2.5 * (p - 0.4), 1, 1);
      break;
    }
    case 2: { // shaker monkey: both maracas rattle in quick wrist shakes
      const shR = (dt < 1.3) ? Math.sin(dt * Math.PI * 2 * 3.3) * Math.exp(-dt * 3.0) : 0;
      const shL = (dtP < 1.3) ? Math.sin(dtP * Math.PI * 2 * 3.3 + 1.7) * Math.exp(-dtP * 3.0) : 0;
      setT(m, 'armR', 0, 0, 4 + 24 * shR, 1, 1);
      setT(m, 'armL', 0, 0, -4 - 22 * shL, 1, 1);
      setT(m, 'tail', 0, 0, 9 * Math.sin(Math.PI * beat + 0.5), 1, 1);
      setT(m, 'head', 0, 0, 4 * w2 - 3 * shR, 1, 1);
      break;
    }
    case 3: { // harp penguin: both flippers pluck alternately across the strings
      setT(m, 'armR', 0, 0, -4 - 10 * p + 2.5 * w2, 1, 1);
      setT(m, 'armL', 0, 0, 4 + 10 * pP - 2.5 * w2, 1, 1);
      setT(m, 'head', 0, 0, 3 * w2, 1, 1);
      setSpark(m, Math.max(p, pP * 0.8), 0.6);
      break;
    }
    case 4: { // piano pig: curved hands bob alternately down onto the keys
      const pL = (idx % 2 === 0) ? p : pP;
      const pR = (idx % 2 === 0) ? pP : p;
      setT(m, 'armL', 0, 0, -5 + 13 * pL, 1, 1);
      setT(m, 'armR', 0, 0, -5 + 13 * pR, 1, 1);
      setT(m, 'head', 0, 0, 4 * w2 + 3 * p, 1, 1);
      break;
    }
    case 5: { // double bass donkey: bow pulls horizontally back & forth on the strings
      const s = 7 * w * (0.8 + 0.2 * Math.max(p, pP));
      setT(m, 'bow', s, -s * 0.07, -2.5 * w, 1, 1);
      setT(m, 'armR', s * 0.78, -s * 0.05, 0, 1, 1);
      setT(m, 'armL', 0, 0, 3.2 * Math.sin(4 * Math.PI * beat) + 2 * w2, 1, 1);
      setT(m, 'head', 0, 0, 3 * w2, 1, 1);
      break;
    }
    case 6: { // cello lion: smooth bowing + gentle swaying mane
      const s = 7 * Math.sin(Math.PI * beat + 0.5) * (0.8 + 0.2 * Math.max(p, pP));
      setT(m, 'bow', s, -s * 0.07, -2.5 * Math.sin(Math.PI * beat + 0.5), 1, 1);
      setT(m, 'armR', s * 0.78, -s * 0.05, 0, 1, 1);
      setT(m, 'armL', 0, 0, 3.2 * Math.sin(4 * Math.PI * beat + 0.4) + 2 * w2, 1, 1);
      setT(m, 'head', 0, 0, 4 * w2 + 2 * w, 1, 1);
      break;
    }
    case 7: { // trumpet bear: horn lifts & bounces at the mouth, valves pump, bell sparkles
      const lift = 7.5 * p + 2.6 * Math.max(0, Math.sin(Math.PI * beat));
      setT(m, 'horn', 0, 0, -lift, 1, 1);
      setT(m, 'valves', 0, 1.3 * p, 0, 1, 1);
      setT(m, 'armL', 0, 0, -lift * 0.42, 1, 1);
      setT(m, 'armR', 0, 0, -lift * 0.32, 1, 1);
      setT(m, 'head', 0, 0, -2.2 * p + 2 * w, 1, 1);
      setSpark(m, p, 0.75);
      break;
    }
    case 8: { // flute cat: gently bobbing flute + finger flutter on each note
      const fb = (dt < 1.0) ? Math.sin(dt * Math.PI * 2 * 3.6) * Math.exp(-dt * 3.2) : 0;
      const fb2 = (dtP < 1.0) ? Math.sin(dtP * Math.PI * 2 * 3.6 + 1.4) * Math.exp(-dtP * 3.2) : 0;
      setT(m, 'armL', 0, 0, 3 * p + 2.4 * fb, 1, 1);
      setT(m, 'armR', 0, 0, -3 * p - 2.6 * fb2, 1, 1);
      setT(m, 'flute', 0, 0, -(2.0 * p + 1.3 * w2), 1, 1);
      setT(m, 'head', 0, 0, 3.2 * w2 + 1.5 * p, 1, 1);
      break;
    }
    case 9: { // violin wolf & kangaroo duet: bows sweep back and forth across the strings
      const amp = 0.8 + 0.2 * Math.max(p, pP);
      const swW = Math.sin(Math.PI * beat) * amp;
      const swK = Math.sin(Math.PI * beat + 1.25) * amp;
      // bow axis is perpendicular to the violin (0.44, 0.90)
      setT(m, 'wBow', 8.6 * swW * 0.44, 8.6 * swW * 0.90, -6 * swW, 1, 1);
      setT(m, 'wArmR', 0, 0, 11 * swW, 1, 1);
      setT(m, 'wArmL', 0, 0, 3.4 * Math.sin(2 * Math.PI * beat + 0.6), 1, 1);
      setT(m, 'wHead', 0, 0, 2.6 * w2 + 2.4 * swW, 1, 1);
      setT(m, 'kBow', 8.6 * swK * 0.44, 8.6 * swK * 0.90, -6 * swK, 1, 1);
      setT(m, 'kArmR', 0, 0, 11 * swK, 1, 1);
      setT(m, 'kArmL', 0, 0, 3.4 * Math.sin(2 * Math.PI * beat + 1.9), 1, 1);
      setT(m, 'kHead', 0, 0, 2.6 * w2 + 2.4 * swK, 1, 1);
      break;
    }
    }
  }

  function animateStage(beat, playing) {
    const tl = buildTimeline();
    // ---- conductor stork: bouncy 2/4 march beat (one sweep per beat, downbeat accent)
    {
      const m = animGroupsFor(conductorEl);
      if (playing) {
        const aR = 18 * Math.sin(Math.PI * beat + 0.45) + 5 * Math.sin(2 * Math.PI * beat);
        const aL = 13 * Math.sin(Math.PI * beat - 0.35) + 4 * Math.sin(2 * Math.PI * beat + 0.8);
        setT(m, 'armR', 0, 0, aR, 1, 1);
        setT(m, 'armL', 0, 0, aL, 1, 1);
        if (m.spark) {
          const sp = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * beat + 0.2));
          m.spark.node.setAttribute('opacity', sp.toFixed(2));
          const s = 0.5 + 0.55 * sp;
          m.spark.node.setAttribute('transform', 'translate(' + m.spark.px + ' ' + m.spark.py + ') scale(' + s.toFixed(3) + ') translate(' + (-m.spark.px) + ' ' + (-m.spark.py) + ')');
        }
      } else {
        setT(m, 'armR', 0, 0, 8, 1, 1); setT(m, 'armL', 0, 0, -4, 1, 1);
        if (m.spark) { m.spark.node.setAttribute('opacity', '0'); m.spark.node.setAttribute('transform', ''); }
      }
    }
    for (let i = 0; i < 10; i++) {
      const m = animGroupsFor(musicians[i]);
      let arr = tl.byInst[i];
      const active = playing && on[i] && entered[i];
      if (!active) { restMusician(i, m); continue; }
      let idx = evIndexAt(arr, beat);
      if (idx < 0) {
        // woke up early by a tap: animate against the early-join note stream
        if (earlyScheduled[i] && tl.byInstEarly[i] && tl.byInstEarly[i].length) {
          arr = tl.byInstEarly[i];
          idx = evIndexAt(arr, beat);
        }
        if (idx < 0) { restMusician(i, m); continue; }
      }
      const p = pulseOf(arr, idx, beat, 5);
      const pP = idx > 0 ? pulseOf(arr, idx - 1, beat, 5) : 0;
      const dt = idx >= 0 ? Math.max(0, beat - arr[idx].b) : 0;
      const dtP = idx > 0 ? Math.max(0, beat - arr[idx - 1].b) : 9;
      const w = Math.sin(Math.PI * beat);          // one bow stroke per march beat
      const w2 = Math.sin(Math.PI * beat / 2);     // gentle half-measure sway
      poseMusician(i, m, { idx, p, pP, dt, dtP, w, w2, beat });
    }
  }

  function restAllStage() {
    for (let i = 0; i < 10; i++) restMusician(i, animGroupsFor(musicians[i]));
    animateStage(0, false);
  }

  // ------------------------------------------------------------ layout fit
  // v4.2: the stage fills the viewport width edge to edge first (scale = fw / 390), and when the
  // frame is still taller than the 390 x 470 artboard (tall phones), the starry wall backdrop
  // stretches upward (up to 90 design px) so the orchestra stage fills the height instead of
  // leaving empty bands above and below.
  // v4.3: the mode toggle moved up into the HUD and the dock got slimmer, so the tall-screen
  // starry wall can stretch a little further (up to 170 design px) and the stage keeps filling
  // the whole frame edge to edge with no dark letterbox bands.
  const STAGE_EXT_MAX = 170;
  function fitStage() {
    const wide = window.innerWidth >= 760;
    if (wide) document.documentElement.setAttribute('data-wide', '');
    else document.documentElement.removeAttribute('data-wide');
    const fw = stageFrame.clientWidth, fh = stageFrame.clientHeight;
    if (!fw || !fh) return;
    const cw = wide ? 760 : 390;
    const ch = 470;
    const targetW = wide ? Math.min(fw - 20, 1040) : fw;
    // on phones limit upscaling so sprites stay crisp
    const maxS = wide ? 1.32 : Math.min(1.16, fw / 375);
    let extra = 0, sc;
    if (wide) {
      sc = Math.min(targetW / cw, maxS, fh / ch);
      stageCanvas.style.removeProperty('height');
      stageCanvas.style.setProperty('--extra', '0px');
      document.body.classList.remove('has-ext');
      document.body.classList.remove('has-ext2');
    } else {
      sc = Math.min(targetW / cw, maxS);          // width-first: edge to edge
      const availDesign = fh / sc;                 // design px the frame can show at that scale
      if (availDesign < ch) { sc = Math.max(0.55, fh / ch); extra = 0; }  // short screen: height binds
      else extra = Math.round(Math.min(STAGE_EXT_MAX, availDesign - ch));
      stageCanvas.style.height = (ch + extra) + 'px';
      stageCanvas.style.setProperty('--extra', extra + 'px');
      document.body.classList.toggle('has-ext', extra >= 36);
      document.body.classList.toggle('has-ext2', extra >= 120);
    }
    stageCanvas.style.transform = 'translate(-50%, -50%) scale(' + sc.toFixed(4) + ')';
    resizeConfetti();
    if (state === 'playing' || state === 'paused') updateUI(false);
  }
  window.addEventListener('resize', fitStage);
  window.addEventListener('orientationchange', () => setTimeout(fitStage, 120));

  // ------------------------------------------------------------ caption/UI
  function currentBeat() {
    if (state === 'idle') return 0;
    if (ctx && (state === 'playing' || state === 'paused' || state === 'ended')) {
      return Math.max(0, (ctx.currentTime - startAt) / BEAT);
    }
    return virtualTime / BEAT;
  }
  function getPlayTime() {
    if (state === 'idle') return 0;
    if (ctx) return Math.min(DURATION, Math.max(0, ctx.currentTime - startAt));
    return Math.min(DURATION, virtualTime);
  }
  function captionAtBeat(beat) {
    const tl = buildTimeline();
    const caps = tl.captions;
    for (let i = 0; i < caps.length; i++) if (beat >= caps[i].from - 1e-4 && beat < caps[i].to) return caps[i];
    return caps[caps.length - 1];
  }
  function setCaption(cap, animate) {
    if (!cap) return;
    const key = cap.main + '|' + cap.sub;
    if (key === lastCaptionKey) return;
    lastCaptionKey = key;
    captionMain.textContent = cap.main;
    captionSub.textContent = cap.sub;
    if (animate) {
      captionEl.classList.remove('swap');
      void captionEl.offsetWidth;
      captionEl.classList.add('swap');
    }
  }
  function setSection(text) {
    // v4.3: the top HUD row now also hosts the mode toggle, so the chip shows just the short
    // section name (e.g. '1주제' instead of '1주제 · 신나는 행진'); the caption keeps the full line.
    const short = String(text == null ? '' : text).split(' · ')[0];
    if (short === lastSectionKey) return;
    lastSectionKey = short;
    sectionChip.textContent = short;
  }
  function setProgress(text, pulse) {
    if (text !== lastProgressKey) {
      lastProgressKey = text;
      progressText.textContent = text;
    }
    if (pulse) {
      progressPill.classList.remove('pulse');
      void progressPill.offsetWidth;
      progressPill.classList.add('pulse');
    }
  }
  function setUIState(st) {
    state = st;
    document.body.classList.toggle('paused', st === 'paused');
    if (st === 'idle') {
      mainLabel.textContent = '연주 시작!'; mainIcon.textContent = '▶';
      mainBtn.classList.remove('is-playing', 'is-paused');
      restartBtn.hidden = true;
    } else if (st === 'playing') {
      mainLabel.textContent = '잠시 멈춤'; mainIcon.textContent = '⏸';
      mainBtn.classList.remove('is-paused'); mainBtn.classList.add('is-playing');
      restartBtn.hidden = false;
    } else if (st === 'paused') {
      mainLabel.textContent = '계속 연주'; mainIcon.textContent = '▶';
      mainBtn.classList.remove('is-playing'); mainBtn.classList.add('is-paused');
      restartBtn.hidden = false;
    } else if (st === 'ended') {
      mainLabel.textContent = '다시 연주!'; mainIcon.textContent = '↺';
      mainBtn.classList.remove('is-playing', 'is-paused');
      restartBtn.hidden = false;
    } else if (st === 'free') {
      mainBtn.classList.remove('is-playing', 'is-paused');
      restartBtn.hidden = true;
    }
  }
  function resetSlotsUI() {
    musicians.forEach((el, i) => {
      if (hitTimers[i]) { clearTimeout(hitTimers[i]); hitTimers[i] = null; }
      el.classList.remove('on', 'muted', 'hit', 'preview', 'awake', 'fp');
      el.classList.add('dormant');
      el.setAttribute('aria-pressed', 'false');
    });
    document.body.classList.remove('cheer');
    finaleBanner.classList.remove('show');
    confettiActive = false;
    confettiParticles = [];
    clearConfettiCanvas();
    lastCaptionKey = ''; lastProgressKey = ''; lastSectionKey = '';
    restAllStage();
  }

  // ------------------------------------------------------- audio start/stop
  const LOOKAHEAD = 1.15;           // seconds of music scheduled ahead on the AudioContext clock
  let scheduleCursor = 0;
  let schedTimer = null;
  let lastScheduledT = 0;
  let currentTimeline = null;

  function tickScheduler() {
    if (state !== 'playing' || !ctx || !graph || !currentTimeline) return 0;
    const tl = currentTimeline;
    const nowT = ctx.currentTime - startAt;
    const horizon = nowT + LOOKAHEAD;
    let n = 0;
    while (scheduleCursor < tl.events.length && tl.events[scheduleCursor].t <= horizon) {
      const ev = tl.events[scheduleCursor++];
      let when = startAt + ev.t;
      if (when < ctx.currentTime + 0.004) when = ctx.currentTime + 0.004;
      playVoice(ctx, graph, ev.i, ev, when);
      scheduledCount++;
      lastScheduledT = ev.t;
      n++;
    }
    return n;
  }
  function stopScheduler() {
    if (schedTimer) { clearInterval(schedTimer); schedTimer = null; }
  }
  function startScheduler() {
    stopScheduler();
    scheduleCursor = 0; scheduledCount = 0; lastScheduledT = 0;
    tickScheduler();
    schedTimer = setInterval(tickScheduler, 45);
  }

  function closeAudio() {
    stopScheduler();

    if (ctx) {
      try { ctx.onstatechange = null; ctx.close(); } catch (e) {}
    }
    ctx = null; graph = null; startAt = 0;
  }
  async function startFromScratch() {
    closeAudio();
    resetSlotsUI();
    entered = new Array(10).fill(false);
    on = new Array(10).fill(false);
    userOverride = new Array(10).fill(false);
    earlyScheduled = new Array(10).fill(false);
    earlyNoteCount = 0;
    cheerShown = false;
    virtualTime = 0; lastVirtualFrame = performance.now();
    const tl = buildTimeline();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      try {
        ctx = new AC({ latencyHint: 'interactive' });
        graph = createGraph(ctx, { reverb: true });
        applyGainToGraph(graph, null, false);
        try { graph.bufs = await ensureSampleBuffers(ctx); } catch (e) { graph.bufs = null; }
        for (let i = 0; i < 10; i++) { graph.channels[i].gate.gain.value = 1; graph.channels[i].toggle.gain.value = 1; }
        currentTimeline = tl;
        startAt = ctx.currentTime + 0.12;
        startScheduler();
        if (ctx.state === 'suspended') { try { await ctx.resume(); } catch (e) {} }
      } catch (e) {
        console.warn('Audio init failed, running visual-only', e);
        closeAudio();
        setupVirtualOnly(tl);
      }
    } else {
      setupVirtualOnly(tl);
      hintEl.innerHTML = '이 기기에서는 소리가 나지 않을 수 있지만, 무대는 그대로 움직여요';
    }
    setUIState('playing');
    updateUI(true);
  }
  function setupVirtualOnly(tl) {
    ctx = null; graph = null; startAt = 0; virtualTime = 0; lastVirtualFrame = performance.now();
  }
  async function togglePause() {
    if (state === 'playing') {
      if (ctx) { try { await ctx.suspend(); } catch (e) {} }
      setUIState('paused');
    } else if (state === 'paused') {
      if (ctx) { try { await ctx.resume(); } catch (e) {} }
      else lastVirtualFrame = performance.now();
      setUIState('playing');
    }
  }
  async function restart() {
    await startFromScratch();
  }

  // --------------------------------------------------- instrument tap logic
  function canUseAudio() { return !!(window.AudioContext || window.webkitAudioContext); }
  function ensurePreviewAudio() {
    if (!canUseAudio()) return null;
    if (!previewCtx) {
      try {
        previewCtx = new (window.AudioContext || window.webkitAudioContext)();
        previewGraph = createGraph(previewCtx, { reverb: false });
        for (let i = 0; i < 10; i++) { previewGraph.channels[i].gate.gain.value = 0; previewGraph.channels[i].toggle.gain.value = 1; }
        applyGainToGraph(previewGraph, null, false);
      } catch (e) { previewCtx = null; previewGraph = null; }
    }
    if (previewCtx && previewCtx.state === 'suspended') previewCtx.resume().catch(() => {});
    return previewCtx ? { ctx: previewCtx, graph: previewGraph } : null;
  }
  // one-note blips per instrument: used for idle previews and for an instant audible
  // reply the moment a child taps an instrument during playback.
  const BLIP_NOTES = [
    [{ k: 'kick', m: 0, v: 0.8, d: 0, b: 0 }],
    [{ k: 'snare', m: 0, v: 0.75, d: 0, b: 0 }],
    [{ k: 'shaker', m: 0, v: 0.8, d: 0, b: 0 }, { k: 'xylo', m: 91, v: 0.5, d: 0.5, b: 0.5 }],
    [{ k: 'harp', m: 60, v: 0.8, d: 0.6, b: 0 }, { k: 'harp', m: 67, v: 0.7, d: 0.6, b: 1 }, { k: 'harp', m: 72, v: 0.75, d: 0.8, b: 2 }, { k: 'harp', m: 76, v: 0.7, d: 0.9, b: 3 }],
    [{ k: 'piano', m: 72, v: 0.85, d: 1, b: 0 }, { k: 'piano', m: 76, v: 0.7, d: 1, b: 1 }, { k: 'piano', m: 79, v: 0.8, d: 1, b: 2 }],
    [{ k: 'pizz', m: 48, v: 0.9, d: 0.5, b: 0 }, { k: 'pizz', m: 55, v: 0.7, d: 0.5, b: 1 }],
    [{ k: 'arco', m: 55, v: 0.75, d: 1.0, b: 0 }, { k: 'arco', m: 60, v: 0.6, d: 1.0, b: 0.5 }],
    [{ k: 'trumpet', m: 72, v: 0.75, d: 0.6, b: 0 }, { k: 'trumpet', m: 79, v: 0.7, d: 1.0, b: 1.5 }],
    [{ k: 'flute', m: 84, v: 0.7, d: 0.8, b: 0 }, { k: 'flute', m: 88, v: 0.65, d: 1.0, b: 2 }],
    [{ k: 'violin', m: 72, v: 0.75, d: 1.2, b: 0 }, { k: 'violin', m: 76, v: 0.65, d: 1.2, b: 1 }]
  ];
  // v3.1: schedule one short note of instrument i right now on the main playback graph,
  // so a tap (early join or un-mute) always answers with sound within ~20 ms.
  function tapBlipMain(i) {
    if (!ctx || !graph) return;
    const bt = BLIP_NOTES[i] && BLIP_NOTES[i][0];
    if (!bt) return;
    const when = ctx.currentTime + 0.02;
    const ev = { i, b: 0, d: (bt.k === 'kick' || bt.k === 'snare' || bt.k === 'shaker') ? bt.d : Math.min(0.6, bt.d), m: bt.m, v: bt.v, k: bt.k };
    try { playVoice(ctx, graph, i, ev, when); } catch (e) {}
  }
  async function previewBlip(i) {
    const pv = ensurePreviewAudio();
    if (!pv) return;
    const c = pv.ctx, g = pv.graph;
    for (let k = 0; k < 10; k++) g.channels[k].gate.gain.value = (k === i ? 1 : 0);
    if (!g.bufs) { try { g.bufs = await ensureSampleBuffers(c); } catch (e) { g.bufs = null; } }
    const w = c.currentTime + 0.02;
    const notes = BLIP_NOTES[i];
    notes.forEach(nt => {
      const ev = { i, b: nt.b, d: nt.d, m: nt.m, v: nt.v, k: nt.k };
      playVoice(c, g, i, ev, w + (nt.b * BEAT * 0.45));
    });
  }
  function flashPreview(i) {
    const el = musicians[i];
    el.classList.remove('preview');
    void el.offsetWidth;
    el.classList.add('preview');
    if (previewTimers.has(i)) clearTimeout(previewTimers.get(i));
    previewTimers.set(i, setTimeout(() => el.classList.remove('preview'), 430));
  }

  function rampGateOpen(i, immediate) {
    if (!graph) return;
    const ch = graph.channels[i];
    const now = ctx.currentTime;
    ch.gate.gain.cancelScheduledValues(now);
    ch.gate.gain.setValueAtTime(1, now);
    if (!immediate) ch.gate.gain.setTargetAtTime(1, now, 0.01);
  }
  function rampToggle(i, toOn) {
    if (!graph) return;
    const ch = graph.channels[i];
    const now = ctx.currentTime;
    const g = ch.toggle.gain;
    g.cancelScheduledValues(now);
    const cur = Math.max(0.0001, Math.min(1, g.value));
    g.setValueAtTime(cur, now);
    if (toOn) g.linearRampToValueAtTime(1, now + 0.045);
    else g.linearRampToValueAtTime(0.0001, now + 0.055);
  }

  // =====================================================================
  //  v4 · two modes (연주 시작 / 연주해 보기) + master volume + free-play
  // =====================================================================
  const VOL_KEY = 'animal_orch_radetzky_vol';
  const VOL_DEFAULT = 80;
  let volume = VOL_DEFAULT;
  let lastNonZeroVol = VOL_DEFAULT;
  let mode = 'concert';                 // 'concert' (연주 시작) | 'free' (연주해 보기)
  let fpBeat = 0;                       // free-running beat clock driving free-play poses
  let fpTotalTaps = 0;
  let activeMelodic = 4;                // v4.2: melodic 악기 the 도~솔 bar plays (default: 피아노)
  const DEFAULT_FREE_INSTR = 4;
  const noteHitTimers = [null, null, null, null, null];
  const fpStep = new Array(10).fill(0);
  const fpLastBeat = new Array(10).fill(-999);
  const fpPrevBeat = new Array(10).fill(-999);
  const fpTapCount = new Array(10).fill(0);
  const fpTimers = new Array(10).fill(null);
  let conductorTapBeat = -999, conductorTapCount = 0, conductorTimer = null;
  let freeCaptionUntil = 0, freeCaptionActive = false;
  let freeCtx = null, freeGraph = null, freeBufsPromise = null;

  // Radetzky March, Op. 228 — the REAL opening as Haslinger printed it (transposed to C major),
  // in semitones from 도:  팡파르 도-도-도 · 미-레-도-시 · 라-솔#-라-시-도 · 솔 … 미-레# ·
  // 미 (파)미-레# 미 …  Each tap of a melodic animal steps to the next note so kids can tap
  // out the march themselves.
  const TWINKLE_STEPS = [0, 0, 0, 0, 0, 0,  4, 2, 0, 11,  9, 8, 9, 11, 0,  7, 4, 3,  4, 4, 3, 4, 4, 3, 4];
  const TWINKLE_SYLL = { 0: '도', 1: '도#', 2: '레', 3: '레#', 4: '미', 5: '파', 6: '파#', 7: '솔', 8: '솔#', 9: '라', 10: '라#', 11: '시' };
  // base MIDI note for each melodic instrument + its free-play note length (beats) / velocity.
  // Velocities are balanced so every single tap lands in a similar loudness window
  // (active-window RMS ≈ 0.03–0.04 at 100% volume; see renderFreePlayTest).
  const FP_MELODY = {
    3: { base: 60, d: 0.55, v: 1.00 },   // 하프
    4: { base: 72, d: 0.55, v: 1.30 },   // 피아노
    5: { base: 48, d: 1.15, v: 0.78 },   // 콘트라베이스
    6: { base: 48, d: 1.15, v: 0.60 },   // 첼로
    7: { base: 72, d: 0.95, v: 0.95 },   // 트럼펫
    8: { base: 84, d: 1.10, v: 0.62 },   // 플루트
    9: { base: 72, d: 1.15, v: 0.65 }    // 바이올린
  };
  const FP_PERC_WORD = ['쿵!', '또닥!', '샬랄라!'];
  const FP_ANIMAL_LINE = ['거북이가', '토끼가', '원숭이가', '펭귄이', '아기 돼지가', '당나귀가', '사자가', '곰이', '고양이가', '늑대와 캥거루가'];
  const FP_DECAY = 2.7;
  // v4.2: the five note buttons — 도 레 미 파 솔 = C D E F G above each instrument's 도 (cfg.base).
  const NOTE_STEPS = [0, 2, 4, 5, 7];
  const NOTE_SYLL = ['도', '레', '미', '파', '솔'];
  const CONCERT_HINT_HTML = '동물을 <b>콕</b> 누르면 그 악기만 켜고 끌 수 있어요';
  const FREE_HINT_HTML = '동물을 눌러 악기를 바꾸고 <b>도·레·미·파·솔</b>을 눌러 보세요!';
  const FREE_CAP_DEFAULT = { main: '자유 연주 시간!', sub: '동물을 골라 내 악기로 도·레·미·파·솔을 눌러요 · 황새는 지휘자' };

  // ---------------------------------------------------------- master volume
  function readSavedVolume() {
    try {
      const raw = window.localStorage.getItem(VOL_KEY);
      if (raw == null || raw === '') return VOL_DEFAULT;
      const v = parseInt(raw, 10);
      if (!isFinite(v)) return VOL_DEFAULT;
      return Math.max(0, Math.min(100, v));
    } catch (e) { return VOL_DEFAULT; }
  }
  function saveVolume(v) {
    try { window.localStorage.setItem(VOL_KEY, String(v)); } catch (e) {}
  }
  function volFactor() { return Math.max(0, Math.min(100, volume)) / 100; }
  // master = MASTER_VOL × slider (100% = the calibrated v3.4 ensemble level, so the full
  // mix peak stays under 0.85; 0% ramps to true zero = silent).
  function applyGainToGraph(g, c, ramp) {
    if (!g || !g.master) return;
    const target = MASTER_VOL * volFactor();
    try {
      const gn = g.master.gain;
      if (!ramp || !c) { try { gn.cancelScheduledValues(0); } catch (e0) {} gn.value = target; return; }
      const now = c.currentTime;
      gn.cancelScheduledValues(now);
      if (target <= 0.00001) {
        gn.setTargetAtTime(0, now, 0.015);
        gn.setValueAtTime(0, now + 0.07);
      } else {
        gn.setTargetAtTime(target, now, 0.02);
      }
    } catch (e) { try { g.master.gain.value = target; } catch (e2) {} }
  }
  function applyVolumeToLiveGraphs(ramp) {
    if (graph && ctx) applyGainToGraph(graph, ctx, ramp);
    if (previewGraph && previewCtx) applyGainToGraph(previewGraph, previewCtx, ramp);
    if (freeGraph && freeCtx) applyGainToGraph(freeGraph, freeCtx, ramp);
  }
  function renderVolumeUI() {
    if (!volSlider) return;
    volSlider.value = String(volume);
    volSlider.style.setProperty('--vp', volume + '%');
    volPct.textContent = volume + '%';
    const muted = volume === 0;
    volBtn.textContent = muted ? '🔇' : (volume < 45 ? '🔈' : '🔊');
    volBtn.setAttribute('aria-label', muted ? '소리 켜기' : '음소거');
    volBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
  }
  function setVolume(v, opts) {
    opts = opts || {};
    const n = Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
    volume = n;
    if (n > 0) lastNonZeroVol = n;
    renderVolumeUI();
    if (opts.apply !== false) applyVolumeToLiveGraphs(!!opts.ramp);
    if (opts.save !== false) saveVolume(volume);
  }

  // ------------------------------------------------------- free-play audio
  // free-play graph: every channel open; the concert tucks the trumpet −8 dB behind the
  // ensemble, but standing alone on a tap it should speak at full voice (trim 0.40 → 0.80).
  function setupFreeGraph(g) {
    for (let i = 0; i < 10; i++) { g.channels[i].gate.gain.value = 1; g.channels[i].toggle.gain.value = 1; }
    g.channels[7].trim.gain.value = CHANNEL_TRIM[7] * 2.0;
    // v2: the concert's piano trim (1.08) is for the ensemble mix only — a solo tap in free-play
    // keeps the balanced v4.2 piano level.
    g.channels[4].trim.gain.value = 1.00;
    // v4.3: the concert contrabass boost (CHANNEL_TRIM[5] = 1.38 in v2) is for the ensemble mix only —
    // a solo tap in free-play keeps its v4.2 level (1.00) so 도~솔 stays balanced with every 악기.
    g.channels[5].trim.gain.value = 1.00;
    // v4.2: the concert violin trim (0.98 in v2) is for the ensemble mix only — a solo tap in
    // free-play keeps its v4.1 level so 도~솔 on the violin stays balanced with every other 악기.
    g.channels[9].trim.gain.value = 1.0;
    return g;
  }
  function ensureFreeAudio() {
    if (!canUseAudio()) return null;
    if (!freeCtx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        freeCtx = new AC({ latencyHint: 'interactive' });
        freeGraph = createGraph(freeCtx, { reverb: true });
        setupFreeGraph(freeGraph);
        applyGainToGraph(freeGraph, null, false);
        const myGraph = freeGraph;
        freeBufsPromise = ensureSampleBuffers(freeCtx).then(b => {
          if (freeGraph === myGraph) myGraph.bufs = b;
          return b;
        }).catch(() => null);
      } catch (e) { freeCtx = null; freeGraph = null; freeBufsPromise = null; }
    }
    if (freeCtx && freeCtx.state === 'suspended') { freeCtx.resume().catch(() => {}); }
    return freeCtx ? { ctx: freeCtx, graph: freeGraph } : null;
  }
  function closeFreeAudio() {
    if (freeCtx) { try { freeCtx.close(); } catch (e) {} }
    freeCtx = null; freeGraph = null; freeBufsPromise = null;
  }
  // v4.2: play ONE exact sampled pitch (MIDI note) on melodic instrument i — the 도·레·미·파·솔 bar
  function freeScheduleNote(c, g, i, midi, when) {
    const cfg = FP_MELODY[i];
    if (!cfg) return;
    const k = (i === 7) ? 'trumpet' : (i === 8) ? 'flute' : 'arco';
    playVoice(c, g, i, { i, k, m: midi, v: cfg.v, d: cfg.d, b: 0 }, when);
  }
  function freeScheduleTap(c, g, i, step, when) {
    if (i === 0) {
      playVoice(c, g, 0, { i: 0, k: 'kick', m: 0, v: 0.86, d: 0, b: step }, when);
    } else if (i === 1) {
      playVoice(c, g, 1, { i: 1, k: 'snare', m: 0, v: 1.0, d: 0, b: step }, when);
    } else if (i === 2) {
      // shaker: a crisp double "cha-cha" rattle
      playVoice(c, g, 2, { i: 2, k: 'shaker', m: 0, v: 0.86, d: 0, b: step }, when);
      playVoice(c, g, 2, { i: 2, k: 'shaker', m: 0, v: 0.64, d: 0, b: step + 0.37 }, when + 0.078);
    } else {
      const cfg = FP_MELODY[i];
      if (!cfg) return;
      const m = cfg.base + TWINKLE_STEPS[step % TWINKLE_STEPS.length];
      freeScheduleNote(c, g, i, m, when);
    }
  }
  function freeScheduleChime(c, g, when) {
    // the conductor's happy “ta-da!” — a rising harp arpeggio topped with a
    // triumphant trumpet fanfare chord (도-미-솔)
    const seq = [72, 76, 79, 84, 88, 91];
    seq.forEach((m, k) => {
      playVoice(c, g, 3, { i: 3, k: 'harp', m, v: 0.40 + k * 0.012, d: 0.42, b: k }, when + k * 0.055);
    });
    [72, 76, 79].forEach((m, k) => {
      playVoice(c, g, 7, { i: 7, k: 'trumpet', m, v: 0.62, d: 1.1, b: k }, when + 0.30);
    });
  }

  // ------------------------------------------------- free-play interaction
  // fire a free-play sound on the free-play graph, waiting for samples if needed
  function freeFireWith(fn) {
    const pv = ensureFreeAudio();
    if (!pv || !pv.graph) return;
    const myCtx = pv.ctx, myGraph = pv.graph;
    const fire = () => {
      if (freeCtx !== myCtx || freeGraph !== myGraph) return;
      try { fn(myCtx, myGraph, myCtx.currentTime + 0.012); } catch (e) {}
    };
    if (myGraph.bufs) fire();
    else if (freeBufsPromise) freeBufsPromise.then(fire);
  }
  // v4.2: one tap of an animal — bob it, flash its glow ring and its name tag
  function freePulse(i) {
    const el = musicians[i];
    fpPrevBeat[i] = fpLastBeat[i];
    fpLastBeat[i] = fpBeat;
    fpTapCount[i]++;
    el.classList.remove('fp');
    void el.offsetWidth;
    el.classList.add('fp');
    if (fpTimers[i]) clearTimeout(fpTimers[i]);
    fpTimers[i] = setTimeout(() => { el.classList.remove('fp'); fpTimers[i] = null; }, 1100);
    triggerHit(i);
  }
  // v4.2: select the melodic 악기 the 도·레·미·파·솔 bar plays (gold glow + badge)
  function setActiveMelodic(i, quiet) {
    if (!FP_MELODY[i]) return;
    activeMelodic = i;
    for (let k = 0; k < 10; k++) musicians[k].classList.toggle('sel', k === i);
    if (notesBadge) {
      notesBadge.textContent = INST[i].name + ' · 도~솔';
      if (!quiet) {
        notesBadge.classList.remove('pop'); void notesBadge.offsetWidth; notesBadge.classList.add('pop');
      }
    }
    if (notesBar) notesBar.setAttribute('aria-label', INST[i].name + ' 도레미파솔');
  }
  function freeTap(i) {
    fpTotalTaps++;
    if (FP_MELODY[i]) {
      // v4.2: a melodic animal becomes the active 악기 and sounds its 도 right away
      const cfg = FP_MELODY[i];
      setActiveMelodic(i);
      freePulse(i);
      setProgress('자유 연주 · ' + fpTotalTaps + '번', true);
      setCaption({ main: INST[i].name + ' — 도', sub: FP_ANIMAL_LINE[i] + ' 연주해요! 아래 도·레·미·파·솔을 눌러 봐요' }, true);
      freeCaptionActive = true;
      freeCaptionUntil = performance.now() + 1600;
      freeFireWith((c, g, when) => freeScheduleNote(c, g, i, cfg.base, when));
      return;
    }
    // percussion (큰북 · 스네어 · 셰이커): sounds its hit right away; the note bar stays on
    // the last melodic 악기 so no button is ever dead
    const step = fpStep[i];
    fpStep[i] = (fpStep[i] + 1) % TWINKLE_STEPS.length;
    freePulse(i);
    setProgress('자유 연주 · ' + fpTotalTaps + '번', true);
    setCaption({ main: INST[i].name + ' — ' + FP_PERC_WORD[i], sub: FP_ANIMAL_LINE[i] + ' 연주해요!' }, true);
    freeCaptionActive = true;
    freeCaptionUntil = performance.now() + 1600;
    freeFireWith((c, g, when) => freeScheduleTap(c, g, i, step, when));
  }
  // v4.2: tapping 도 · 레 · 미 · 파 · 솔 on the note bar sounds the exact pitch on the active 악기
  function noteTap(k) {
    if (mode !== 'free') return;
    const i = activeMelodic;
    const cfg = FP_MELODY[i];
    if (!cfg) return;
    fpTotalTaps++;
    freePulse(i);
    setProgress('자유 연주 · ' + fpTotalTaps + '번', true);
    setCaption({ main: INST[i].name + ' — ' + NOTE_SYLL[k], sub: FP_ANIMAL_LINE[i] + ' ' + NOTE_SYLL[k] + ' 소리를 내요!' }, true);
    freeCaptionActive = true;
    freeCaptionUntil = performance.now() + 1500;
    const btn = noteBtns[k];
    if (btn) {
      btn.classList.add('is-hit');
      if (noteHitTimers[k]) clearTimeout(noteHitTimers[k]);
      noteHitTimers[k] = setTimeout(() => { btn.classList.remove('is-hit'); noteHitTimers[k] = null; }, 150);
    }
    const midi = cfg.base + NOTE_STEPS[k];
    freeFireWith((c, g, when) => freeScheduleNote(c, g, i, midi, when));
  }
  function freeConductorTap() {
    conductorTapBeat = fpBeat;
    conductorTapCount++;
    conductorEl.classList.remove('fp');
    void conductorEl.offsetWidth;
    conductorEl.classList.add('fp');
    if (conductorTimer) clearTimeout(conductorTimer);
    conductorTimer = setTimeout(() => conductorEl.classList.remove('fp'), 1100);
    setCaption({ main: '지휘자 황새 — 팡파르!', sub: '고개 숙여 인사해요! 👋' }, true);
    freeCaptionActive = true;
    freeCaptionUntil = performance.now() + 1800;
    const pv = ensureFreeAudio();
    if (!pv || !pv.graph) return;
    const myCtx = pv.ctx, myGraph = pv.graph;
    const fire = () => {
      if (freeCtx !== myCtx || freeGraph !== myGraph) return;
      try { freeScheduleChime(myCtx, myGraph, myCtx.currentTime + 0.012); } catch (e) {}
    };
    if (myGraph.bufs) fire();
    else if (freeBufsPromise) freeBufsPromise.then(fire);
  }
  function tickFreeCaption() {
    if (freeCaptionActive && performance.now() >= freeCaptionUntil) {
      freeCaptionActive = false;
      setCaption(FREE_CAP_DEFAULT, true);
    }
  }
  function animateFreeStage() {
    // conductor: cheerful two-wing wave + spark when tapped (otherwise calm rest pose)
    {
      const m = animGroupsFor(conductorEl);
      const cdt = conductorTapBeat > -500 ? (fpBeat - conductorTapBeat) : 99;
      if (cdt >= 0 && cdt < 4.5) {
        const pc = Math.exp(-cdt * 1.35);
        const ph = cdt * Math.PI * 2 * 1.9;
        setT(m, 'armR', 0, 0, 8 + 24 * pc * Math.sin(ph), 1, 1);
        setT(m, 'armL', 0, 0, -4 - 22 * pc * Math.sin(ph + 0.7), 1, 1);
        if (m.spark) {
          const sp = Math.min(1, pc * 1.15);
          m.spark.node.setAttribute('opacity', sp.toFixed(2));
          const s = 0.5 + 0.6 * sp;
          m.spark.node.setAttribute('transform', 'translate(' + m.spark.px + ' ' + m.spark.py + ') scale(' + s.toFixed(3) + ') translate(' + (-m.spark.px) + ' ' + (-m.spark.py) + ')');
        }
      } else {
        setT(m, 'armR', 0, 0, 8, 1, 1); setT(m, 'armL', 0, 0, -4, 1, 1);
        if (m.spark) { m.spark.node.setAttribute('opacity', '0'); m.spark.node.setAttribute('transform', ''); }
      }
    }
    const w = Math.sin(Math.PI * fpBeat);
    const w2 = Math.sin(Math.PI * fpBeat / 2);
    for (let i = 0; i < 10; i++) {
      const m = animGroupsFor(musicians[i]);
      const t = fpLastBeat[i];
      if (t < -500) { restMusician(i, m); continue; }
      const dt = Math.max(0, fpBeat - t);
      const dtP = fpPrevBeat[i] > -500 ? Math.max(0, fpBeat - fpPrevBeat[i]) : 99;
      const p = Math.exp(-dt * FP_DECAY);
      const pP = Math.exp(-dtP * FP_DECAY);
      if (p < 0.015 && pP < 0.015) { restMusician(i, m); continue; }
      poseMusician(i, m, { idx: fpTapCount[i] - 1, p, pP, dt, dtP, w, w2, beat: fpBeat });
    }
  }

  // --------------------------------------------------------- mode switching
  function updateModeTabs() {
    modeTabs.forEach(t => {
      const active = t.getAttribute('data-mode') === mode;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }
  function clearFreePlayState() {
    for (let i = 0; i < 10; i++) {
      if (fpTimers[i]) { clearTimeout(fpTimers[i]); fpTimers[i] = null; }
      musicians[i].classList.remove('fp', 'awake', 'sel');
      fpStep[i] = 0; fpLastBeat[i] = -999; fpPrevBeat[i] = -999; fpTapCount[i] = 0;
    }
    for (let k = 0; k < 5; k++) {
      if (noteHitTimers[k]) { clearTimeout(noteHitTimers[k]); noteHitTimers[k] = null; }
      if (noteBtns[k]) noteBtns[k].classList.remove('is-hit');
    }
    activeMelodic = DEFAULT_FREE_INSTR;
    if (notesBadge) notesBadge.textContent = INST[DEFAULT_FREE_INSTR].name + ' · 도~솔';
    if (notesBar) notesBar.setAttribute('aria-label', INST[DEFAULT_FREE_INSTR].name + ' 도레미파솔');
    if (conductorTimer) { clearTimeout(conductorTimer); conductorTimer = null; }
    conductorEl.classList.remove('fp');
    conductorTapBeat = -999; conductorTapCount = 0;
    fpTotalTaps = 0; fpBeat = 0; freeCaptionActive = false; freeCaptionUntil = 0;
  }
  function setMode(next) {
    next = (next === 'free') ? 'free' : 'concert';
    if (next === mode) { updateModeTabs(); return; }
    mode = next;
    document.body.classList.toggle('freeplay', mode === 'free');
    updateModeTabs();
    if (mode === 'free') {
      // leaving the concert: close its audio cleanly, wake every animal for free-play
      closeAudio();
      resetSlotsUI();
      clearFreePlayState();
      for (let i = 0; i < 10; i++) {
        const el = musicians[i];
        el.classList.remove('dormant', 'muted', 'on', 'hit', 'preview', 'fp');
        el.classList.add('awake');
        el.setAttribute('aria-pressed', 'false');
      }
      setUIState('free');
      setActiveMelodic(DEFAULT_FREE_INSTR, true);   // v4.2: 피아노 is ready for the very first 도~솔 tap
      setProgress('자유 연주 · 0번', false);
      setSection('자유 연주');
      setCaption(FREE_CAP_DEFAULT, true);
      hintEl.innerHTML = FREE_HINT_HTML;
      conductorEl.setAttribute('aria-hidden', 'false');
      conductorEl.setAttribute('role', 'button');
      conductorEl.setAttribute('tabindex', '0');
      conductorEl.setAttribute('aria-label', '지휘자 황새와 인사하기');
      restAllStage();
      ensureFreeAudio();       // pre-warm inside the click gesture so the first tap sounds instantly
      fitStage();
    } else {
      closeFreeAudio();
      clearFreePlayState();
      resetSlotsUI();
      conductorEl.setAttribute('aria-hidden', 'true');
      conductorEl.removeAttribute('role');
      conductorEl.removeAttribute('tabindex');
      conductorEl.removeAttribute('aria-label');
      entered = new Array(10).fill(false);
      on = new Array(10).fill(false);
      userOverride = new Array(10).fill(false);
      earlyScheduled = new Array(10).fill(false);
      cheerShown = false;
      setUIState('idle');
      setProgress('악기 0/10 · 준비 중', false);
      setSection('오프닝');
      setCaption({ main: '지휘자 황새가 기다려요', sub: '연주 시작!을 누르면 악기 친구들이 하나둘 합류해요' }, true);
      hintEl.innerHTML = CONCERT_HINT_HTML;
      restAllStage();
      fitStage();
    }
  }

  function markSlotUI(i) {
    const el = musicians[i];
    el.classList.toggle('on', !!on[i]);
    el.classList.toggle('muted', entered[i] && !on[i]);
    el.classList.toggle('dormant', !entered[i]);
    el.setAttribute('aria-pressed', on[i] ? 'true' : 'false');
  }
  const hitTimers = new Array(10).fill(null);
  function triggerHit(i) {
    const el = musicians[i];
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
    if (hitTimers[i]) clearTimeout(hitTimers[i]);
    hitTimers[i] = setTimeout(() => { el.classList.remove('hit'); hitTimers[i] = null; }, 1200);
  }
  function prefixProgressText() {
    const tl = buildTimeline();
    const beat = currentBeat();
    if (beat >= tl.cheerBeat) return '악기 10/10 · 브라보!';
    if (beat >= SEC_FIN) return '악기 10/10 · 피날레!';
    if (beat >= SEC_TRIO) return '악기 10/10 · 트리오';
    if (beat >= SEC_B) return '악기 10/10 · 2주제';
    let count = 0, lastIdx = -1;
    for (let i = 0; i < 10; i++) if (entered[i]) { count++; if (i > lastIdx) lastIdx = i; }
    if (count === 0) return '악기 0/10 · 준비 중';
    return '악기 ' + count + '/10 · ' + INST[lastIdx].name;
  }

  function tapInstrument(i) {
    const el = musicians[i];
    if (mode === 'free') { freeTap(i); return; }
    if (state === 'idle' || state === 'ended') {
      previewBlip(i);
      flashPreview(i);
      return;
    }
    if (state === 'paused') {
      // while paused, allow visual toggling for the next resume (no notes scheduled while suspended)
      if (!entered[i]) {
        const nowT = ctx ? Math.max(0, ctx.currentTime - startAt) : virtualTime / 1000;
        const entranceT = buildTimeline().entranceTime[i];
        if (ctx && graph && !earlyScheduled[i] && nowT < entranceT - 0.02) {
          scheduleEarlyRange(ctx, graph, buildTimeline(), i, nowT + 0.025, entranceT, startAt);
          earlyScheduled[i] = true;
        }
        entered[i] = true; on[i] = true; userOverride[i] = true;
        rampGateOpen(i, true);
        tapBlipMain(i);
        markSlotUI(i);
        setProgress(prefixProgressText(), true);
        return;
      }
      on[i] = !on[i]; userOverride[i] = true;
      if (ctx && graph) {
        const ch = graph.channels[i];
        ch.toggle.gain.cancelScheduledValues(ctx.currentTime);
        ch.toggle.gain.setValueAtTime(on[i] ? 1 : 0.0001, ctx.currentTime);
      }
      markSlotUI(i);
      if (on[i]) { triggerHit(i); tapBlipMain(i); }
      return;
    }
    if (state !== 'playing') return;
    const tl = buildTimeline();

    if (!entered[i]) {
      // tap a sleeping musician before its auto entrance -> it joins early!
      const nowT = Math.max(0, ctx ? ctx.currentTime - startAt : virtualTime / 1000);
      const entranceT = tl.entranceTime[i];
      if (ctx && graph) {
        rampGateOpen(i, true);
        if (!earlyScheduled[i] && nowT < entranceT - 0.02) {
          const from = Math.max(0, nowT + 0.025);
          scheduleEarlyRange(ctx, graph, tl, i, from, entranceT, startAt);
          earlyScheduled[i] = true;
        }
        tapBlipMain(i);
      }
      entered[i] = true; on[i] = true; userOverride[i] = true;
      markSlotUI(i);
      triggerHit(i);
      setProgress(prefixProgressText(), true);
      return;
    }

    // toggle ON/OFF
    on[i] = !on[i];
    userOverride[i] = true;
    rampToggle(i, on[i]);
    markSlotUI(i);
    if (on[i]) { triggerHit(i); tapBlipMain(i); }
  }

  musicians.forEach((el, i) => {
    el.addEventListener('click', (e) => { e.preventDefault(); tapInstrument(i); });
  });

  mainBtn.addEventListener('click', () => {
    if (state === 'idle') startFromScratch();
    else if (state === 'playing' || state === 'paused') togglePause();
    else if (state === 'ended') startFromScratch();
  });
  restartBtn.addEventListener('click', () => { if (state !== 'idle') restart(); });

  // v4: mode tabs, volume slider / mute, conductor tap (free-play only)
  modeTabs.forEach(t => { t.addEventListener('click', () => { setMode(t.getAttribute('data-mode')); }); });
  if (volSlider) volSlider.addEventListener('input', () => { setVolume(parseInt(volSlider.value, 10), { ramp: true }); });
  if (volBtn) volBtn.addEventListener('click', () => {
    if (volume > 0) setVolume(0, { ramp: true }); else setVolume(lastNonZeroVol || VOL_DEFAULT, { ramp: true });
  });
  conductorEl.addEventListener('click', (e) => { if (mode === 'free') { e.preventDefault(); freeConductorTap(); } });
  noteBtns.forEach((btn, k) => {
    btn.addEventListener('click', (e) => { e.preventDefault(); noteTap(k); });
  });
  conductorEl.addEventListener('keydown', (e) => {
    if (mode === 'free' && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) { e.preventDefault(); freeConductorTap(); }
  });
  volume = readSavedVolume();
  lastNonZeroVol = volume > 0 ? volume : VOL_DEFAULT;
  renderVolumeUI();

  // ------------------------------------------------------------ confetti
  let confettiParticles = [];
  let confettiActive = false;
  let confettiSpawnUntil = 0;
  let confettiLast = 0;
  let cctx = null;
  const CONFETTI_COLORS = ['#ffd45e', '#ff8a65', '#fff1c1', '#e43f3f', '#62c7b7', '#f4a62a', '#ffb7c5', '#9fd67a'];

  function resizeConfetti() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = stageFrame.clientWidth, h = stageFrame.clientHeight;
    if (!w || !h) return;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    if (!cctx) cctx = canvas.getContext('2d');
    cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function clearConfettiCanvas() {
    if (!cctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
  }
  function spawnConfetti(count, w, h, topBurst) {
    for (let k = 0; k < count; k++) {
      const fromTop = topBurst ? Math.random() < 0.65 : true;
      confettiParticles.push({
        x: Math.random() * w,
        y: fromTop ? -20 - Math.random() * h * 0.45 : h * (0.25 + Math.random() * 0.3),
        vx: (Math.random() - 0.5) * 150 + (fromTop ? 0 : (Math.random() - 0.5) * 60),
        vy: fromTop ? 70 + Math.random() * 120 : 40 + Math.random() * 60,
        g: 210 + Math.random() * 90,
        size: 3.5 + Math.random() * 4.2,
        color: CONFETTI_COLORS[(Math.random() * CONFETTI_COLORS.length) | 0],
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 9,
        shape: Math.random() < 0.26 ? 'circle' : (Math.random() < 0.3 ? 'ribbon' : 'rect'),
        swing: Math.random() * Math.PI * 2,
        swingSp: 2 + Math.random() * 3,
        life: 0
      });
    }
  }
  function startConfetti() {
    resizeConfetti();
    confettiParticles = [];
    const w = stageFrame.clientWidth, h = stageFrame.clientHeight;
    spawnConfetti(84, w, h, true);
    spawnConfetti(22, w, h, false);
    confettiActive = true;
    confettiSpawnUntil = performance.now() + 1300;
    confettiLast = performance.now();
  }
  function updateConfetti(now, dt) {
    if (!cctx) return;
    const w = stageFrame.clientWidth, h = stageFrame.clientHeight;
    if (confettiActive && now < confettiSpawnUntil && confettiParticles.length < 170) {
      spawnConfetti(1, w, h, true);
    }
    cctx.clearRect(0, 0, w, h);
    for (const p of confettiParticles) {
      p.life += dt;
      p.vy += p.g * dt;
      p.x += (p.vx + Math.sin(p.swing + p.life * p.swingSp) * 34) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.y > h + 24) {
        if (confettiParticles.length <= 170 && p.life < 7) { p.y = -24; p.vy = 70 + Math.random() * 80; p.x = Math.random() * w; p.vx = (Math.random() - 0.5) * 130; }
        continue;
      }
      cctx.save();
      cctx.translate(p.x, p.y);
      cctx.rotate(p.rot);
      cctx.fillStyle = p.color;
      cctx.globalAlpha = 0.92;
      if (p.shape === 'circle') {
        cctx.beginPath(); cctx.arc(0, 0, p.size * 0.5, 0, Math.PI * 2); cctx.fill();
      } else if (p.shape === 'ribbon') {
        cctx.fillRect(-p.size * 0.35, -p.size * 1.15, p.size * 0.7, p.size * 2.3);
      } else {
        cctx.fillRect(-p.size, -p.size * 0.55, p.size * 2, p.size * 1.1);
      }
      cctx.restore();
    }
  }

  // ------------------------------------------------------------ main frame loop
  function updateUI(force) {
    if (state === 'free') return;
    const tl = buildTimeline();
    const beat = currentBeat();
    if (state === 'idle') {
      setProgress('악기 0/10 · 준비 중', false);
      setSection('오프닝');
      setCaption({ main: '지휘자 황새가 기다려요', sub: '연주 시작!을 누르면 악기 친구들이 하나둘 합류해요' }, false);
      return;
    }
    if (state === 'ended') {
      setProgress('악기 10/10 · 앙코르!', false);
      setSection('앙코르!');
      setCaption({ main: '브라보! 앵콜!', sub: '처음부터 다시 연주해 볼까요?' }, false);
      return;
    }
    // auto entrances
    if (state === 'playing' || force) {
      for (let i = 0; i < 10; i++) {
        if (!entered[i] && beat >= tl.firstBeat[i] - 0.02) {
          entered[i] = true;
          if (!userOverride[i]) {
            on[i] = true;
            if (graph) {
              const ch = graph.channels[i];
              // gate is already automated at this exact time; ensure open
              if (ctx) {
                const now = ctx.currentTime;
                if (now > startAt + tl.entranceTime[i] + 0.05) {
                  ch.gate.gain.cancelScheduledValues(now);
                  ch.gate.gain.setValueAtTime(1, now);
                }
              }
            }
          }
          markSlotUI(i);
          triggerHit(i);
          setProgress(prefixProgressText(), true);
        }
      }
    }
    // caption & section
    const cap = captionAtBeat(beat);
    setCaption(cap, true);
    setSection(cap.section);
    // progress (without pulse)
    setProgress(prefixProgressText(), false);
    // cheer / confetti
    if (!cheerShown && beat >= tl.cheerBeat) {
      cheerShown = true;
      document.body.classList.add('cheer');
      finaleBanner.classList.add('show');
      startConfetti();
    }
    // ended?
    const pt = getPlayTime();
    if (state === 'playing' && pt >= DURATION - 0.01) {
      setUIState('ended');
      if (ctx) { try { ctx.suspend(); } catch (e) {} }
      setProgress('악기 10/10 · 앙코르!', false);
      setSection('앙코르!');
      setCaption({ main: '브라보! 앵콜!', sub: '처음부터 다시 연주해 볼까요?' }, true);
    }
  }

  let lastFrameNow = performance.now();
  function frame(now) {
    const dtMs = Math.min(60, Math.max(0, now - lastFrameNow));
    lastFrameNow = now;
    const dt = dtMs / 1000;
    // v4: free-play mode — its own beat clock drives tap poses & the conductor's wave
    if (mode === 'free') {
      fpBeat += dtMs / 1000 / BEAT;
      animateFreeStage();
      tickFreeCaption();
      requestAnimationFrame(frame);
      return;
    }
    // virtual clock fallback (no Web Audio)
    if (!ctx) {
      if (state === 'playing') {
        virtualTime += dtMs;
        if (virtualTime >= DURATION * 1000) virtualTime = DURATION * 1000;
      }
    }
    if (state === 'playing') tickScheduler();
    if (state === 'playing' || state === 'paused' || state === 'ended') {
      if (state !== 'paused') updateUI(false);
    }
    if (state === 'playing') {
      animateStage(currentBeat(), true);
    } else if (state === 'idle' || state === 'ended') {
      animateStage(0, false);
    }
    if (confettiActive) {
      if (state === 'playing' || state === 'ended') {
        updateConfetti(now, state === 'playing' ? dt : 0);
      } else if (state === 'paused') {
        updateConfetti(now, 0);
      }
    }
    requestAnimationFrame(frame);
  }

  // v4 diagnostic: render free-play taps offline through the exact same graph/voices
  // (including the violin channel EQ and the slider volume) to check peaks / clipping.
  async function renderFreePlayTest(scenario, vol) {
    const sr = 44100;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) throw new Error('OfflineAudioContext unavailable');
    const v = (vol == null) ? volume : vol;
    let taps = [];
    if (Array.isArray(scenario)) taps = scenario;
    else if (scenario === 'chord') { for (let i = 0; i < 10; i++) taps.push({ t: 0.05, i, step: 0 }); }
    else if (scenario === 'chord-conductor') { for (let i = 0; i < 10; i++) taps.push({ t: 0.05, i, step: 0 }); taps.push({ t: 0.05, i: 10, step: 0 }); }
    else if (scenario === 'violin-rapid') { for (let k = 0; k < 12; k++) taps.push({ t: 0.05 + k * 0.09, i: 9, step: k % 14 }); }
    else if (scenario === 'all-rapid') { for (let k = 0; k < 24; k++) taps.push({ t: 0.05 + k * 0.08, i: k % 10, step: Math.floor(k / 10) }); }
    else if (scenario === 'radetzky-piano') { for (let k = 0; k < 18; k++) taps.push({ t: 0.05 + k * 0.24, i: 4, step: k }); }
    else if (scenario === 'conductor') { taps = [{ t: 0.05, i: 10, step: 0 }]; }
    const last = taps.reduce((a, t) => Math.max(a, t.t), 0);
    const dur = Math.max(1.6, last + 2.2);
    const ctx = new OAC(2, Math.ceil(dur * sr), sr);
    const graph = createGraph(ctx, { reverb: true });
    setupFreeGraph(graph);
    graph.master.gain.value = MASTER_VOL * (Math.max(0, Math.min(100, v)) / 100);
    try { graph.bufs = await ensureSampleBuffers(ctx); } catch (e) { graph.bufs = null; }
    taps.forEach(tp => {
      if (tp.i === 10) freeScheduleChime(ctx, graph, tp.t);
      else if (tp.note != null) freeScheduleNote(ctx, graph, tp.i, FP_MELODY[tp.i].base + NOTE_STEPS[tp.note], tp.t);
      else freeScheduleTap(ctx, graph, tp.i, tp.step || 0, tp.t);
    });
    const buf = await ctx.startRendering();
    const L = buf.getChannelData(0), R = buf.getChannelData(1);
    let peak = 0, sum = 0, clippedSamples = 0;
    const a0 = Math.floor((taps.length ? taps[0].t + 0.01 : 0.05) * sr), a1 = Math.min(L.length, a0 + Math.floor(0.62 * sr));
    let aSum = 0, aPeak = 0;
    for (let k = 0; k < L.length; k++) {
      const a = Math.abs(L[k]), b = Math.abs(R[k]);
      if (a > peak) peak = a; if (b > peak) peak = b;
      if (a >= 0.999 || b >= 0.999) clippedSamples++;
      sum += L[k] * L[k];
      if (k >= a0 && k < a1) { aSum += L[k] * L[k]; if (a > aPeak) aPeak = a; }
    }
    return { scenario: Array.isArray(scenario) ? 'custom' : scenario, taps: taps.length, vol: v, dur: +dur.toFixed(2), peak: +peak.toFixed(4), peakActive: +aPeak.toFixed(4), rms: +Math.sqrt(sum / L.length).toFixed(5), rmsActive: +Math.sqrt(aSum / Math.max(1, a1 - a0)).toFixed(5), clipped: clippedSamples > 0, clippedSamples };
  }

  // ------------------------------------------------- v4.3 pitch probe (diagnostic)
  // Measures the REAL rendered fundamental of a note so the contrabass pitch fix can be
  // verified (autocorrelation + Hann-windowed FFT with parabolic interpolation).
  function fftRadix2(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const ur = re[i + k], ui = im[i + k];
          const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
          const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
          re[i + k] = ur + vr; im[i + k] = ui + vi;
          re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
          const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
  }
  function measureFundamental(data, sr, i0, i1, fmin, fmax) {
    const n = i1 - i0;
    if (n < 256) return null;
    let sum = 0, peak = 0, mean = 0;
    for (let k = i0; k < i1; k++) { const v = data[k]; sum += v * v; mean += v; const a = Math.abs(v); if (a > peak) peak = a; }
    const rms = Math.sqrt(sum / n);
    mean /= n;
    // ---- autocorrelation (normalised, unbiased for the lag overlap) ----
    const x = new Float64Array(n);
    let r0 = 0;
    for (let k = 0; k < n; k++) { x[k] = data[i0 + k] - mean; r0 += x[k] * x[k]; }
    const minLag = Math.max(2, Math.floor(sr / fmax));
    const maxLag = Math.min(n - 4, Math.ceil(sr / fmin));
    const acf = new Float64Array(maxLag + 2);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let s = 0;
      for (let k = 0; k + lag < n; k++) s += x[k] * x[k + lag];
      const norm = r0 * (n - lag) / n;
      acf[lag] = norm > 1e-18 ? s / norm : 0;
    }
    let gmax = -1;
    for (let lag = minLag; lag <= maxLag; lag++) if (acf[lag] > gmax) gmax = acf[lag];
    let lagPick = -1;
    for (let lag = minLag + 1; lag < maxLag; lag++) {
      if (acf[lag] > acf[lag - 1] && acf[lag] >= acf[lag + 1] && acf[lag] >= gmax * 0.88) { lagPick = lag; break; }
    }
    if (lagPick < 0) { for (let lag = minLag; lag <= maxLag; lag++) if (acf[lag] === gmax) { lagPick = lag; break; } }
    let f0Acf = 0;
    if (lagPick > 0) {
      const y0 = acf[lagPick - 1], y1 = acf[lagPick], y2 = acf[lagPick + 1];
      const den = (y0 - 2 * y1 + y2);
      const d = Math.abs(den) > 1e-12 ? 0.5 * (y0 - y2) / den : 0;
      f0Acf = sr / (lagPick + d);
    }
    // ---- Hann-windowed FFT (zero padded) + harmonic product spectrum ----
    let N = 1; while (N < n * 4) N <<= 1; if (N > 131072) N = 131072; while (N < n) N <<= 1;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 0; k < n; k++) re[k] = x[k] * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / (n - 1)));
    fftRadix2(re, im);
    const half = N >> 1;
    const mag = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) mag[k] = Math.hypot(re[k], im[k]);
    const df = sr / N;
    const bLo = Math.max(1, Math.floor(fmin / df)), bHi = Math.min(half - 1, Math.ceil(fmax / df));
    let bi = bLo;
    for (let k = bLo; k <= bHi; k++) if (mag[k] > mag[bi]) bi = k;
    const a1 = Math.log(mag[bi - 1] + 1e-18), b1 = Math.log(mag[bi] + 1e-18), c1 = Math.log(mag[bi + 1] + 1e-18);
    const dd = (a1 - 2 * b1 + c1) !== 0 ? 0.5 * (a1 - c1) / (a1 - 2 * b1 + c1) : 0;
    const f0Fft = (bi + dd) * df;
    // harmonic product spectrum (3 harmonics) for a second opinion
    let hpsBest = bLo, hpsVal = -1;
    for (let k = bLo; k <= bHi; k++) {
      if (k * 3 > half) break;
      const v = mag[k] * mag[k * 2] * mag[k * 3];
      if (v > hpsVal) { hpsVal = v; hpsBest = k; }
    }
    const f0Hps = hpsBest * df;
    // top spectral peaks (relative to the strongest) for the report
    const pk = [];
    for (let k = bLo; k <= bHi; k++) {
      if (mag[k] > mag[k - 1] && mag[k] > mag[k + 1]) pk.push([k * df, mag[k]]);
    }
    pk.sort((p, q) => q[1] - p[1]);
    const top = [];
    for (const t of pk) {
      if (top.every(o => Math.abs(t[0] - o[0]) / o[0] > 0.04)) top.push(t);
      if (top.length >= 5) break;
    }
    const mref = top.length ? top[0][1] : 1;
    return {
      f0Acf: +f0Acf.toFixed(2), f0Fft: +f0Fft.toFixed(2), f0Hps: +f0Hps.toFixed(2), acfPeak: +gmax.toFixed(3),
      fftPeakHz: +(top.length ? top[0][0] : 0).toFixed(1),
      peaks: top.map(t => [+t[0].toFixed(1), +(t[1] / mref).toFixed(2)]),
      rms: +rms.toFixed(5), peak: +peak.toFixed(4)
    };
  }
  async function probeFreeNote(i, noteIdx, opts) {
    opts = opts || {};
    const sr = 44100;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new OAC(1, Math.ceil(1.6 * sr), sr);
    const graph = createGraph(ctx, { reverb: false });
    setupFreeGraph(graph);
    graph.master.gain.value = MASTER_VOL * ((opts.vol == null ? 100 : opts.vol) / 100);
    try { graph.bufs = await ensureSampleBuffers(ctx); } catch (e) { graph.bufs = null; }
    const when = 0.05;
    const midi = FP_MELODY[i].base + NOTE_STEPS[noteIdx];
    freeScheduleNote(ctx, graph, i, midi, when);
    const buf = await ctx.startRendering();
    const data = buf.getChannelData(0);
    const target = midiToFreq(midi);
    const a = Math.floor((when + 0.12) * sr), b = Math.min(data.length, a + Math.floor(0.55 * sr));
    const m = measureFundamental(data, sr, a, b, Math.max(40, target * 0.55), target * 2.6);
    if (!m) return null;
    const cents = (f) => +(1200 * Math.log2(f / target)).toFixed(1);
    return {
      instrument: INST[i].name, i, syll: NOTE_SYLL[noteIdx], noteIdx, midi, target: +target.toFixed(2),
      f0Acf: m.f0Acf, f0Fft: m.f0Fft, f0Hps: m.f0Hps,
      centsAcf: cents(m.f0Acf), centsFft: cents(m.f0Fft), centsHps: cents(m.f0Hps),
      fftPeakHz: m.fftPeakHz, peaks: m.peaks, rms: m.rms, peak: m.peak
    };
  }
  async function probeConcertSolo(i, opts) {
    opts = opts || {};
    const tl = buildTimeline();
    const sr = 44100;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const fromSec = opts.fromSec != null ? opts.fromSec : 0;
    const toSec = opts.toSec != null ? opts.toSec : tl.duration;
    const dur = Math.max(1, toSec - fromSec);
    const ctx = new OAC(1, Math.ceil(dur * sr), sr);
    const graph = createGraph(ctx, { reverb: false });
    graph.master.gain.value = MASTER_VOL * ((opts.vol == null ? 100 : opts.vol) / 100);
    try { graph.bufs = await ensureSampleBuffers(ctx); } catch (e) { graph.bufs = null; }
    scheduleFull(ctx, graph, tl, 0, { solo: i, normalize: true, fromSec, toSec, noApplause: true });
    const buf = await ctx.startRendering();
    const data = buf.getChannelData(0);
    const arr = tl.byInst[i].filter(ev => ev.t >= fromSec && ev.t < toSec);
    const minBeatDur = opts.minBeatDur != null ? opts.minBeatDur : 0.55;
    const groups = {};
    for (const ev of arr) {
      if ((ev.d || 0) < minBeatDur) continue;
      const key = ev.m + ':' + (ev.k || '');
      (groups[key] = groups[key] || []).push(ev);
    }
    // a clean measurement window needs an isolated note: no other event of this instrument
    // starting inside it (or still ringing from before). Prefer the earliest isolated take,
    // otherwise fall back to the longest one.
    const isolated = (ev, len) => {
      const wStart = ev.t + 0.15, wEnd = ev.t + 0.16 + len + 0.12;
      for (const o of arr) {
        if (o === ev) continue;
        const oEnd = o.t + Math.max(0.2, (o.d || 0) * BEAT) + 0.14;
        if (o.t < wEnd && oEnd > wStart) return false;
      }
      return true;
    };
    const out = [];
    for (const key of Object.keys(groups)) {
      const list = groups[key].sort((a, b) => a.t - b.t);
      let ev = null;
      for (const cand of list) {
        const len0 = Math.min(0.45, Math.max(0.14, cand.d * BEAT - 0.18));
        if (isolated(cand, len0)) { ev = cand; break; }
      }
      const iso = !!ev;
      if (!ev) { ev = list.reduce((a, b) => (b.d > a.d ? b : a), list[0]); }
      const t0 = ev.t - fromSec + 0.15;
      const len = Math.min(0.45, Math.max(0.14, ev.d * BEAT - 0.18));
      const a = Math.floor(t0 * sr), b = Math.min(data.length, a + Math.floor(len * sr));
      const target = midiToFreq(ev.m);
      const m = measureFundamental(data, sr, a, b, Math.max(40, target * 0.55), target * 2.4);
      if (!m) continue;
      const cents = (f) => +(1200 * Math.log2(f / target)).toFixed(1);
      out.push({
        key, midi: ev.m, kind: ev.k || '', t: +ev.t.toFixed(2), d: ev.d, isolated: iso, target: +target.toFixed(2),
        f0Acf: m.f0Acf, f0Fft: m.f0Fft, centsAcf: cents(m.f0Acf), centsFft: cents(m.f0Fft), rms: m.rms
      });
    }
    out.sort((p, q) => (p.midi - q.midi) || (p.kind < q.kind ? -1 : 1));
    return out;
  }

  // -------------------------------------------------------------- debug API
  function timelineDigest() {
    const tl = buildTimeline();
    return {
      bpm: tl.bpm, beat: tl.beat, bar: tl.bar, totalBars: tl.totalBars, totalBeats: tl.totalBeats,
      duration: +tl.duration.toFixed(3), finalTime: +tl.finalTime.toFixed(3), cheerTime: +tl.cheerTime.toFixed(3),
      entranceBar: tl.entranceBar,
      firstBeat: tl.firstBeat.map(x => +x.toFixed(3)),
      entranceTime: tl.entranceTime.map(x => +x.toFixed(3)),
      lastBeat: tl.lastBeat.map(x => +x.toFixed(3)),
      counts: tl.byInst.map(a => a.length),
      totalEvents: tl.events.length,
      captions: tl.captions.map(c => ({ from: c.from, to: c.to, section: c.section, main: c.main }))
    };
  }
  function getDebugState() {
    return {
      state, mode, volume,
      playTime: +getPlayTime().toFixed(3), beat: +currentBeat().toFixed(3),
      duration: +DURATION.toFixed(3), ctxState: ctx ? ctx.state : null,
      freeCtxState: freeCtx ? freeCtx.state : null,
      masterGain: (ctx && graph) ? +graph.master.gain.value.toFixed(4) : null,
      freeMasterGain: (freeCtx && freeGraph) ? +freeGraph.master.gain.value.toFixed(4) : null,
      previewMasterGain: (previewCtx && previewGraph) ? +previewGraph.master.gain.value.toFixed(4) : null,
      fpTotalTaps, fpStep: fpStep.slice(), fpTapCount: fpTapCount.slice(),
      activeMelodic, activeMelodicName: INST[activeMelodic] ? INST[activeMelodic].name : null,
      notesBadge: notesBadge ? notesBadge.textContent : null,
      fpLastBeat: fpLastBeat.map(x => +x.toFixed(2)),
      conductorTapBeat: +conductorTapBeat.toFixed(2), conductorTapCount,
      scheduledCount, earlyNoteCount, scheduleCursor, lastScheduledT: +lastScheduledT.toFixed(2), entered: entered.slice(), on: on.slice(), userOverride: userOverride.slice(),
      cheerShown, progress: progressText.textContent, section: sectionChip.textContent,
      caption: captionMain.textContent + ' / ' + captionSub.textContent,
      finaleShown: finaleBanner.classList.contains('show'),
      confettiActive
    };
  }
  window.__orch = {
    INST, buildTimeline, analyzeTimeline, timelineDigest, renderOffline, renderFreePlayTest,
    probeFreeNote, probeConcertSolo,
    getState: getDebugState,
    setMode: (m) => setMode(m),
    setVolume: (v, opts) => setVolume(v, opts),
    getVolume: () => ({
      volume, saved: (function () { try { return window.localStorage.getItem(VOL_KEY); } catch (e) { return null; } })(),
      masterGain: (ctx && graph) ? +graph.master.gain.value.toFixed(4) : null,
      freeMasterGain: (freeCtx && freeGraph) ? +freeGraph.master.gain.value.toFixed(4) : null,
      previewMasterGain: (previewCtx && previewGraph) ? +previewGraph.master.gain.value.toFixed(4) : null
    }),
    freeTap: (i) => freeTap(i),
    noteTap: (k) => noteTap(k),
    getActiveMelodic: () => activeMelodic,
    // v4.2 debug: which sample / playback rate each melodic 악기's 도·레·미·파·솔 uses
    notesDebug: () => {
      const POOL = { 3: SAMPLE_POOLS.harp, 4: SAMPLE_POOLS.piano, 5: SAMPLE_POOLS.bass, 6: SAMPLE_POOLS.cello, 7: SAMPLE_POOLS.trumpet, 8: SAMPLE_POOLS.flute, 9: SAMPLE_POOLS.violin };
      const out = {};
      for (const i of Object.keys(FP_MELODY)) {
        const cfg = FP_MELODY[i], pool = POOL[i];
        const bufs = {}; pool.forEach(k2 => { bufs[k2] = true; });
        out[INST[i].name] = NOTE_STEPS.map((st, k) => {
          const midi = cfg.base + st;
          const key = bestAnchor(pool, midi, bufs);
          const s = SAMPLES[key];
          const ratio = sampleRatio(s, midi);
          const f0 = (s.f0 && s.f0 > 0) ? s.f0 : midiToFreq(s.m);
          return { syll: NOTE_SYLL[k], midi, freq: +midiToFreq(midi).toFixed(1), sample: key, sampleM: s.m, sampleF0: f0, rate: +ratio.toFixed(3), outFreq: +(f0 * ratio).toFixed(1) };
        });
      }
      return out;
    },
    conductorTap: () => freeConductorTap(),
    // debug: measure the live free-play output (analyser on the free-play master bus)
    freeLevel: (ms) => new Promise((resolve) => {
      if (!freeCtx || !freeGraph) { resolve(null); return; }
      try {
        const an = freeCtx.createAnalyser(); an.fftSize = 2048;
        freeGraph.master.connect(an);
        const buf = new Float32Array(an.fftSize);
        let peak = 0, maxRms = 0, frames = 0;
        const t0 = performance.now();
        const step = () => {
          an.getFloatTimeDomainData(buf);
          let s = 0;
          for (let k = 0; k < buf.length; k++) { const v = buf[k]; s += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); }
          const r = Math.sqrt(s / buf.length);
          if (r > maxRms) maxRms = r;
          frames++;
          if (performance.now() - t0 < (ms || 400)) requestAnimationFrame(step);
          else {
            try { freeGraph.master.disconnect(an); } catch (e) {}
            resolve({ maxRms: +maxRms.toFixed(5), peak: +peak.toFixed(4), frames, state: freeCtx ? freeCtx.state : null });
          }
        };
        requestAnimationFrame(step);
      } catch (e) { resolve(null); }
    }),
    samplesInfo: () => ({
      total: Object.keys(SAMPLES).length,
      fetched: sampleRawMap ? Object.keys(sampleRawMap).filter(k => !!sampleRawMap[k]).length : 0,
      decoded: Array.from(sampleDecoded.entries()).map(e => [e[0], Object.keys(e[1]).length]),
      durations: Array.from(sampleDecoded.entries()).map(e => [e[0], Object.fromEntries(Object.entries(e[1]).map(([k, b]) => [k, +b.duration.toFixed(3)]))]),
      gain: SAMPLE_GAIN,
      trim: CHANNEL_TRIM.slice(),
      eq: CHANNEL_EQ
    }),
    // debug: pose every musician at a beat (for visual review screenshots)
    previewPose: (beat) => {
      on = new Array(10).fill(true); entered = new Array(10).fill(true);
      musicians.forEach(el => { el.classList.remove('dormant', 'muted'); el.classList.add('on'); });
      animateStage(beat || 0, true);
    },
    restStage: () => { on = new Array(10).fill(false); restAllStage(); },
    animSnapshot: () => stageEls.map(el => {
      const m = animGroupsFor(el);
      const out = {};
      for (const k in m) out[k] = { t: m[k].node.getAttribute('transform') || '', o: m[k].node.getAttribute('opacity') };
      return out;
    }),
    start: () => startFromScratch(),
    pause: () => togglePause(),
    restart: () => restart(),
    tap: (i) => tapInstrument(i),
    // test helper: produce a solo offline render over a busy window
    renderWindow: (fromSec, durSec, reverb) => renderWindow(fromSec, durSec, reverb),
    renderTapEarly: (i, tapSec, durSec) => renderTapEarly(i, tapSec, durSec),
    renderSolo: (i, fromBar, durBars) => renderOffline({
      mode: 'solo', solo: i,
      fromSec: (fromBar != null ? fromBar : 16) * BAR,
      durSec: (durBars != null ? durBars : 6) * BAR
    })
  };

  // init
  loadRawSamples();
  fitStage();
  requestAnimationFrame((t) => { lastFrameNow = t; lastVirtualFrame = t; requestAnimationFrame(frame); });
  setTimeout(fitStage, 60);
  window.addEventListener('load', fitStage);
})();
