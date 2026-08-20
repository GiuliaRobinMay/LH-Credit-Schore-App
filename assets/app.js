/* ==================================================================
   Lesko Help — Credit Score Coach
   Everything runs and stays in this browser. No server, no tracking.
   The estimate uses FICO's published factor weights (35/30/15/10/10)
   over self-reported answers — an educational range, not a credit pull.
   ================================================================== */

(function () {
  "use strict";

  var STORE_KEY = "lhcs.v1";

  /* ---------------------------------------------------------- helpers */

  function $(id) { return document.getElementById(id); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function uid() {
    return (window.crypto && crypto.randomUUID)
      ? crypto.randomUUID()
      : "id-" + Date.now() + "-" + Math.floor(Math.random() * 1e6);
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" +
      String(d.getMonth() + 1).padStart(2, "0") + "-" +
      String(d.getDate()).padStart(2, "0");
  }

  function fmtDate(iso) {
    var d = new Date(iso + "T12:00:00");
    if (isNaN(d)) return iso;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $("toast");
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 2600);
  }

  /* ---------------------------------------------------------- storage */

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var data = raw ? JSON.parse(raw) : null;
      if (!data || typeof data !== "object") data = {};
      if (!Array.isArray(data.entries)) data.entries = [];
      if (typeof data.goal !== "number") data.goal = null;
      return data;
    } catch (e) {
      return { entries: [], goal: null };
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      toast("Could not save — is storage blocked?");
    }
  }

  var state = load();

  /* ======================================================= ESTIMATOR */

  var BANDS = [
    { min: 300, max: 579, name: "Poor",        color: "#e8453c" },
    { min: 580, max: 669, name: "Fair",        color: "#e9a725" },
    { min: 670, max: 739, name: "Good",        color: "#f6c544" },
    { min: 740, max: 799, name: "Very good",   color: "#7bc484" },
    { min: 800, max: 850, name: "Exceptional", color: "#2e9e5b" }
  ];

  var QUESTIONS = [
    {
      id: "has", num: "Q1",
      title: "Do you have any credit accounts in your name?",
      help: "Credit cards or loans, open now or in the past.",
      pills: true,
      opts: [
        { v: "yes", label: "Yes" },
        { v: "no",  label: "No — never had any" }
      ]
    },
    {
      id: "payment", num: "Q2", weight: 35, bar: "Payment history",
      title: "Have you been late on a payment (30+ days)?",
      help: "The single biggest ingredient — 35% of the recipe.",
      opts: [
        { v: 1.0,  label: "Never — always on time" },
        { v: 0.8,  label: "Once, more than a year ago" },
        { v: 0.5,  label: "Once or twice in the past year" },
        { v: 0.3,  label: "Several times in the past two years" },
        { v: 0.15, label: "I have an unpaid collection or charge-off" },
        { v: 0.05, label: "Bankruptcy or foreclosure in the past 7 years" }
      ]
    },
    {
      id: "util", num: "Q3", weight: 30, bar: "Amounts owed",
      title: "How much of your card limits are you using?",
      help: "All card balances ÷ all card limits. A guess is fine.",
      opts: [
        { v: 1.0,  label: "Under 10%" },
        { v: 0.85, label: "10–29%" },
        { v: 0.55, label: "30–49%" },
        { v: 0.3,  label: "50–74%" },
        { v: 0.1,  label: "75% or more — close to maxed" },
        { v: 0.55, label: "I don’t have credit cards", nocards: true }
      ]
    },
    {
      id: "age", num: "Q4", weight: 15, bar: "Length of history",
      title: "How old is your oldest credit account?",
      opts: [
        { v: 0.25, label: "Under 2 years" },
        { v: 0.45, label: "2–4 years" },
        { v: 0.7,  label: "5–8 years" },
        { v: 0.85, label: "9–14 years" },
        { v: 1.0,  label: "15+ years" }
      ]
    },
    {
      id: "newcredit", num: "Q5", weight: 10, bar: "New credit",
      title: "Credit applications in the last 12 months?",
      help: "Times a lender did a “hard pull” — cards, loans, financing.",
      pills: true,
      opts: [
        { v: 1.0,  label: "None" },
        { v: 0.85, label: "1" },
        { v: 0.6,  label: "2–3" },
        { v: 0.3,  label: "4 or more" }
      ]
    },
    {
      id: "mix", num: "Q6", weight: 10, bar: "Credit mix", multi: true,
      title: "Which types of credit do you have?",
      help: "Tick all that apply — variety counts a little (10%).",
      opts: [
        { v: "card",     label: "Credit card(s)" },
        { v: "auto",     label: "Car loan" },
        { v: "student",  label: "Student loan" },
        { v: "mortgage", label: "Mortgage" },
        { v: "personal", label: "Personal or other loan" }
      ]
    }
  ];

  var answers = { has: "yes", mix: [] };

  function renderQuestions() {
    var html = QUESTIONS.map(function (q) {
      var opts = q.opts.map(function (o, i) {
        var type = q.multi ? "checkbox" : "radio";
        return '<label class="opt"><input type="' + type + '" name="' + q.id +
          '" value="' + (q.multi ? o.v : i) + '"' +
          (q.id === "has" && o.v === "yes" ? " checked" : "") +
          "><span>" + o.label + "</span></label>";
      }).join("");
      return '<div class="q-card" id="qc-' + q.id + '">' +
        "<h3><span class='q-num'>" + q.num + "</span>" + q.title + "</h3>" +
        (q.help ? '<p class="q-help">' + q.help + "</p>" : "") +
        '<div class="opts' + (q.pills ? " pills" : "") + '">' + opts + "</div></div>";
    }).join("");
    $("quizForm").innerHTML = html;
  }

  function readAnswers() {
    answers = { has: "yes", mix: [] };
    QUESTIONS.forEach(function (q) {
      var inputs = document.querySelectorAll('input[name="' + q.id + '"]');
      if (q.multi) {
        answers.mix = [];
        inputs.forEach(function (inp) { if (inp.checked) answers.mix.push(inp.value); });
      } else {
        inputs.forEach(function (inp) {
          if (inp.checked) {
            var opt = q.opts[Number(inp.value)];
            if (q.id === "has") answers.has = opt.v;
            else { answers[q.id] = opt.v; if (opt.nocards) answers.noCards = true; }
          }
        });
      }
    });
    // highlight selected options
    document.querySelectorAll(".opt").forEach(function (l) {
      l.classList.toggle("on", l.querySelector("input").checked);
    });
  }

  function mixScore() {
    var n = answers.mix.length;
    if (answers.noCards && n === 0) return 0.3;
    return n === 0 ? 0.3 : n === 1 ? 0.55 : n === 2 ? 0.75 : 1.0;
  }

  function bandFor(score) {
    for (var i = 0; i < BANDS.length; i++)
      if (score <= BANDS[i].max) return BANDS[i];
    return BANDS[BANDS.length - 1];
  }

  function computeEstimate() {
    var core = ["payment", "util", "age", "newcredit"];
    var missing = core.filter(function (k) { return answers[k] == null; });
    if (missing.length) return { pending: core.length - missing.length, total: core.length };
    var f = {
      payment: answers.payment,
      util: answers.util,
      age: answers.age,
      newcredit: answers.newcredit,
      mix: mixScore()
    };
    var pct = 0.35 * f.payment + 0.30 * f.util + 0.15 * f.age +
              0.10 * f.newcredit + 0.10 * f.mix;
    var mid = Math.round(300 + 550 * pct);
    return {
      mid: mid,
      lo: Math.max(300, mid - 25),
      hi: Math.min(850, mid + 25),
      factors: f,
      band: bandFor(mid)
    };
  }

  /* ------------------------------------------------------------ gauge */

  function polar(cx, cy, r, t) {           // t: 0..1 across the dial
    var a = Math.PI - t * Math.PI;
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
  }

  function arcPath(cx, cy, r, t0, t1) {
    var p0 = polar(cx, cy, r, t0), p1 = polar(cx, cy, r, t1);
    // the dial spans a half-circle, so every segment takes the short arc
    return "M" + p0[0].toFixed(2) + " " + p0[1].toFixed(2) +
      " A" + r + " " + r + " 0 0 1 " +
      p1[0].toFixed(2) + " " + p1[1].toFixed(2);
  }

  function renderGauge(est) {
    var cx = 150, cy = 150, R = 118;
    var segs = BANDS.map(function (b) {
      var t0 = (b.min - 300) / 550, t1 = (b.max + 1 - 300) / 550;
      return '<path d="' + arcPath(cx, cy, R, t0, Math.min(t1, 1)) +
        '" stroke="' + b.color + '" stroke-width="16" fill="none" stroke-linecap="butt" opacity=".92"/>';
    }).join("");

    var needle = "", num = "—", sub = "answer the questions";
    if (est && est.mid) {
      var t = (est.mid - 300) / 550;
      var tip = polar(cx, cy, R - 24, t);
      needle =
        '<line x1="' + cx + '" y1="' + cy + '" x2="' + tip[0].toFixed(1) + '" y2="' + tip[1].toFixed(1) +
          '" stroke="#16223f" stroke-width="3.5" stroke-linecap="round"/>' +
        '<circle cx="' + cx + '" cy="' + cy + '" r="7" fill="#16223f"/>';
      num = est.lo + "–" + est.hi;
      sub = "estimated range";
    } else if (est && est.total) {
      sub = est.pending + " of " + est.total + " answered";
    }

    $("gaugeBox").innerHTML =
      '<svg viewBox="0 0 300 168" aria-hidden="true">' +
        segs + needle +
        '<text x="16"  y="164" font-size="11" fill="#8a93a8" font-family="ui-monospace,monospace">300</text>' +
        '<text x="258" y="164" font-size="11" fill="#8a93a8" font-family="ui-monospace,monospace">850</text>' +
        '<text x="150" y="120" text-anchor="middle" class="gauge-num" fill="#16223f">' + num + "</text>" +
        '<text x="150" y="140" text-anchor="middle" class="gauge-sub" fill="#4a5570">' + sub + "</text>" +
      "</svg>";
  }

  function renderFactorBars(est) {
    if (!est || !est.factors) { $("factorBars").innerHTML = ""; return; }
    var rows = QUESTIONS.filter(function (q) { return q.bar; }).map(function (q) {
      var f = q.id === "mix" ? est.factors.mix : est.factors[q.id];
      var color = f >= 0.8 ? "#2e9e5b" : f >= 0.55 ? "#e9a725" : "#e8453c";
      return '<div class="fbar-row">' +
        '<span class="mono-label">' + q.bar + "</span>" +
        '<span class="fbar-weight">' + q.weight + "% of score</span>" +
        '<div class="fbar-track"><div class="fbar-fill" style="width:' +
          Math.round(f * 100) + "%;background:" + color + '"></div></div></div>';
    }).join("");
    $("factorBars").innerHTML = rows;
  }

  function renderEstimate() {
    var noCredit = answers.has === "no";
    QUESTIONS.forEach(function (q) {
      if (q.id !== "has") $("qc-" + q.id).style.display = noCredit ? "none" : "";
    });
    $("resultCard").hidden = noCredit;
    $("starterCard").hidden = !noCredit;

    var est = noCredit ? null : computeEstimate();
    if (!noCredit) {
      renderGauge(est);
      renderFactorBars(est);
      var bl = $("bandLine");
      if (est && est.mid) {
        bl.innerHTML = 'That’s in the <b style="color:' + est.band.color + '">' +
          est.band.name.toLowerCase() + "</b> range";
        $("saveEstimate").hidden = false;
      } else {
        bl.textContent = "";
        $("saveEstimate").hidden = true;
      }
    }
    renderTips(est && est.mid ? est : null, noCredit);
    return est;
  }

  /* ------------------------------------------------------------- tips */

  function tipCard(t, i) {
    var impact = t.impact === 3 ? '<span class="badge hot">High impact</span>' :
                 t.impact === 2 ? '<span class="badge warm">Medium impact</span>' :
                                  '<span class="badge">Steady gains</span>';
    return '<div class="tip t-' + t.color + '" data-suit="' + t.suit +
      '" style="animation-delay:' + (i * 60) + 'ms">' + impact +
      "<h3>" + t.title + "</h3><p>" + t.body + "</p></div>";
  }

  function renderTips(est, noCredit) {
    var tips = [];

    if (noCredit) {
      tips.push(
        { impact: 3, color: "blue", suit: "♠", title: "Start your file — the free way",
          body: "A secured card or a credit-builder loan at a local credit union starts the clock. Six months of on-time payments and your first score appears. The steps are on the right (or above, on a phone)." },
        { impact: 2, color: "green", suit: "♣", title: "Report the bills you already pay",
          body: "Free tools like Experian Boost can count your utilities, phone, and streaming payments. Some rent-reporting services add your rent. Free lift, no new debt." }
      );
    } else if (est) {
      var f = est.factors;
      if (f.payment < 1)
        tips.push({ impact: 3, color: "red", suit: "♥", title: "Make on-time automatic",
          body: "Payment history is 35% of your score — the biggest lever there is. Set autopay for at least the minimum on every account, then pay extra by hand. Every on-time month quietly outvotes an old late." });
      if (f.payment <= 0.15)
        tips.push({ impact: 3, color: "red", suit: "♥", title: "Deal with the collection — with a plan",
          body: "First make them prove it’s yours (a free “debt validation” letter — templates at <a href='https://www.consumerfinance.gov/consumer-tools/debt-collection/' target='_blank' rel='noopener'>consumerfinance.gov</a>). If it’s real, negotiate — ask about pay-for-delete — or get a free nonprofit counselor via NFCC below." });
      if (f.util <= 0.55 && !answers.noCards)
        tips.push({ impact: 3, color: "blue", suit: "♠", title: "Get card balances under 30% — then under 10%",
          body: "Utilization is 30% of your score and the <i>fastest</i> lever: it resets with every statement, no memory. Pay before the statement date, ask for a limit raise (request a soft pull), and watch this one move in 1–2 months." });
      if (answers.noCards)
        tips.push({ impact: 2, color: "blue", suit: "♠", title: "Add one low-cost card to the file",
          body: "A no-fee or secured card, used lightly and paid in full, feeds the two biggest score ingredients every single month. Keep it forever — it becomes your “oldest account.”" });
      if (f.age < 0.7)
        tips.push({ impact: 1, color: "yellow", suit: "♦", title: "Protect your oldest account",
          body: "Age is 15% and only time fixes it — so never close your oldest card in a spring-clean. Put a small subscription on it and autopay it. Time is on your side from here." });
      if (f.newcredit <= 0.6)
        tips.push({ impact: 2, color: "yellow", suit: "♦", title: "Pause new applications for 6 months",
          body: "Each hard pull dings a little, but several close together read as risk. Let them age — most inquiries stop counting after a year. (Checking your own score never counts.)" });
      if (est.factors.mix < 0.75)
        tips.push({ impact: 1, color: "green", suit: "♣", title: "Let your mix grow naturally",
          body: "Variety is only 10% — never take a loan just for the score. When life brings a car loan or similar anyway, it rounds out your file on its own." });
    }

    // the evergreen Lesko moves — always shown
    tips.push(
      { impact: 2, color: "green", suit: "♣", title: "Pull your free reports — weekly if you like",
        body: "Errors on reports are common and drag real scores down. <a href='https://www.annualcreditreport.com' target='_blank' rel='noopener'>AnnualCreditReport.com</a> gives you all three bureaus free every week, permanently. Dispute anything wrong — it’s free and it works." },
      { impact: 1, color: "yellow", suit: "♦", title: "Never pay to see your own number",
        body: "Your bank app, Experian, or Credit Karma will show a score for $0. Log it below each month — the habit of watching is half the magic." }
    );

    if (!est && !noCredit)
      tips.unshift({ impact: 2, color: "blue", suit: "♠", title: "Answer the six questions above",
        body: "Your plan personalizes itself from your answers — biggest levers first. Honest guesses beat perfect numbers you don’t have." });

    tips.sort(function (a, b) { return b.impact - a.impact; });
    $("tipGrid").innerHTML = tips.map(tipCard).join("");
  }

  /* ========================================================= TRACKER */

  function sortedEntries() {
    return state.entries.slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });
  }

  function renderStats() {
    var es = sortedEntries();
    var latest = es.length ? es[es.length - 1] : null;
    var first = es.length ? es[0] : null;

    $("statLatest").textContent = latest ? latest.score : "—";

    var chEl = $("statChange");
    if (es.length >= 2) {
      var d = latest.score - first.score;
      chEl.innerHTML = d === 0 ? "±0" :
        d > 0 ? '<span class="up">▲ +' + d + "</span>" :
                '<span class="down">▼ ' + d + "</span>";
    } else chEl.textContent = "—";

    $("goalInput").value = state.goal || "";
    var tg = $("statToGoal");
    if (state.goal && latest) {
      var gap = state.goal - latest.score;
      tg.textContent = gap > 0 ? gap + " pts to go" : "Goal reached! 🎉";
    } else tg.textContent = state.goal ? "log a score to track it" : "set one!";
  }

  function renderChart() {
    var es = sortedEntries();
    var box = $("chartBox");
    $("chartEmpty").hidden = es.length > 0;
    if (!es.length) { box.innerHTML = ""; return; }

    var W = 640, H = 240, L = 40, Rp = 14, T = 12, B = 28;

    var scores = es.map(function (e) { return e.score; });
    if (state.goal) scores.push(state.goal);
    var lo = Math.min.apply(null, scores), hi = Math.max.apply(null, scores);
    lo = Math.max(300, Math.floor((lo - 30) / 10) * 10);
    hi = Math.min(850, Math.ceil((hi + 30) / 10) * 10);
    if (hi - lo < 120) { var pad = Math.round((120 - (hi - lo)) / 2);
      lo = Math.max(300, lo - pad); hi = Math.min(850, hi + pad); }

    function y(s) { return T + (hi - s) / (hi - lo) * (H - T - B); }
    var t0 = new Date(es[0].date + "T12:00:00").getTime();
    var t1 = new Date(es[es.length - 1].date + "T12:00:00").getTime();
    function x(iso) {
      if (t1 === t0) return (L + W - Rp) / 2;
      var t = new Date(iso + "T12:00:00").getTime();
      return L + (t - t0) / (t1 - t0) * (W - L - Rp);
    }

    var svg = '<svg viewBox="0 0 ' + W + " " + H + '">';

    BANDS.forEach(function (b) {                       // band stripes
      var top = Math.max(b.min, lo), btm = Math.min(b.max + 1, hi);
      if (top >= hi || btm <= lo) return;
      svg += '<rect x="' + L + '" y="' + y(btm).toFixed(1) + '" width="' + (W - L - Rp) +
        '" height="' + (y(top) - y(btm)).toFixed(1) + '" fill="' + b.color + '" opacity=".09"/>';
    });

    for (var g = Math.ceil(lo / 50) * 50; g <= hi; g += 50) {   // gridlines
      svg += '<line x1="' + L + '" y1="' + y(g).toFixed(1) + '" x2="' + (W - Rp) +
        '" y2="' + y(g).toFixed(1) + '" stroke="rgba(22,34,63,.12)" stroke-width="1"/>' +
        '<text x="' + (L - 6) + '" y="' + (y(g) + 3.5).toFixed(1) +
        '" text-anchor="end" font-size="10" fill="#8a93a8" font-family="ui-monospace,monospace">' + g + "</text>";
    }

    if (state.goal && state.goal >= lo && state.goal <= hi)
      svg += '<line x1="' + L + '" y1="' + y(state.goal).toFixed(1) + '" x2="' + (W - Rp) +
        '" y2="' + y(state.goal).toFixed(1) +
        '" stroke="#2e43c8" stroke-width="1.6" stroke-dasharray="6 5"/>' +
        '<text x="' + (W - Rp) + '" y="' + (y(state.goal) - 5).toFixed(1) +
        '" text-anchor="end" font-size="10" fill="#2e43c8" font-family="ui-monospace,monospace">GOAL ' + state.goal + "</text>";

    var pts = es.map(function (e) { return x(e.date).toFixed(1) + "," + y(e.score).toFixed(1); });
    if (es.length > 1)
      svg += '<polyline points="' + pts.join(" ") +
        '" fill="none" stroke="#16223f" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>';

    es.forEach(function (e) {
      svg += '<circle cx="' + x(e.date).toFixed(1) + '" cy="' + y(e.score).toFixed(1) +
        '" r="5" fill="#e8453c" stroke="#fffefa" stroke-width="2"><title>' +
        esc(e.score + " — " + fmtDate(e.date) + (e.source ? " (" + e.source + ")" : "")) +
        "</title></circle>";
    });

    svg += '<text x="' + L + '" y="' + (H - 8) + '" font-size="10" fill="#8a93a8" font-family="ui-monospace,monospace">' +
      esc(fmtDate(es[0].date)) + "</text>";
    if (es.length > 1)
      svg += '<text x="' + (W - Rp) + '" y="' + (H - 8) +
        '" text-anchor="end" font-size="10" fill="#8a93a8" font-family="ui-monospace,monospace">' +
        esc(fmtDate(es[es.length - 1].date)) + "</text>";

    box.innerHTML = svg + "</svg>";
  }

  function renderEntries() {
    var es = sortedEntries().reverse();
    $("entryList").innerHTML = es.map(function (e) {
      return '<div class="entry-row">' +
        '<span class="e-score">' + esc(e.score) + "</span>" +
        '<span class="e-date">' + esc(fmtDate(e.date)) + "</span>" +
        '<span class="e-src">' + esc(e.source || "") + "</span>" +
        '<span class="e-note">' + esc(e.note || "") + "</span>" +
        '<button type="button" class="del" data-id="' + esc(e.id) + '" aria-label="Delete entry">✕</button>' +
        "</div>";
    }).join("");
  }

  function renderTracker() { renderStats(); renderChart(); renderEntries(); }

  function addEntry(entry) {
    state.entries.push(entry);
    save();
    renderTracker();
  }

  /* ------------------------------------------------------ data tools */

  function exportBackup() {
    var blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "lesko-credit-coach-backup-" + todayStr() + ".json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast("Backup saved to your device");
  }

  function importBackup(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        if (!data || !Array.isArray(data.entries)) throw new Error("bad file");
        var ok = confirm("Replace what's currently saved here with this backup (" +
          data.entries.length + " entries)?");
        if (!ok) return;
        state = {
          entries: data.entries.filter(function (e) {
            return e && e.date && typeof e.score === "number";
          }).map(function (e) {
            return { id: e.id || uid(), date: String(e.date).slice(0, 10),
                     score: Math.max(300, Math.min(850, Math.round(e.score))),
                     source: String(e.source || "").slice(0, 60),
                     note: String(e.note || "").slice(0, 120) };
          }),
          goal: typeof data.goal === "number" ? data.goal : null
        };
        save();
        renderTracker();
        toast("Backup imported");
      } catch (e) {
        toast("That file doesn't look like a backup");
      }
    };
    reader.readAsText(file);
  }

  /* ========================================================== wiring */

  renderQuestions();
  readAnswers();
  renderEstimate();
  renderTracker();
  $("e-date").value = todayStr();

  $("quizForm").addEventListener("change", function () {
    readAnswers();
    renderEstimate();
  });

  $("saveEstimate").addEventListener("click", function () {
    var est = computeEstimate();
    if (!est || !est.mid) return;
    addEntry({ id: uid(), date: todayStr(), score: est.mid,
               source: "This estimator", note: "estimated " + est.lo + "–" + est.hi });
    toast("Estimate logged in My progress");
    document.getElementById("progress").scrollIntoView({ behavior: "smooth" });
  });

  $("entryForm").addEventListener("submit", function (ev) {
    ev.preventDefault();
    var score = Number($("e-score").value);
    var date = $("e-date").value;
    if (!date || !(score >= 300 && score <= 850)) {
      toast("Scores run from 300 to 850");
      return;
    }
    addEntry({ id: uid(), date: date, score: Math.round(score),
               source: $("e-source").value, note: $("e-note").value.trim() });
    $("e-score").value = "";
    $("e-note").value = "";
    toast("Score logged — keep climbing!");
  });

  $("entryList").addEventListener("click", function (ev) {
    var btn = ev.target.closest(".del");
    if (!btn) return;
    state.entries = state.entries.filter(function (e) { return e.id !== btn.dataset.id; });
    save();
    renderTracker();
    toast("Entry deleted");
  });

  $("goalInput").addEventListener("change", function () {
    var v = Number(this.value);
    state.goal = v >= 300 && v <= 850 ? Math.round(v) : null;
    save();
    renderStats();
    renderChart();
  });

  $("exportBtn").addEventListener("click", exportBackup);

  $("importFile").addEventListener("change", function () {
    if (this.files && this.files[0]) importBackup(this.files[0]);
    this.value = "";
  });

  $("wipeBtn").addEventListener("click", function () {
    if (!confirm("Erase every score, note, and goal saved in this browser? This cannot be undone.")) return;
    state = { entries: [], goal: null };
    try { localStorage.removeItem(STORE_KEY); } catch (e) {}
    renderTracker();
    toast("Everything erased. Fresh start.");
  });

})();
