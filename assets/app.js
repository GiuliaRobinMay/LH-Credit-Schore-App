/* ==================================================================
   Lesko Help — Credit Score Coach
   Everything runs and stays in this browser. No server, no tracking.
   The estimate uses FICO's published factor weights (35/30/15/10/10),
   with sub-weights for what FICO says matters inside each factor
   (recency/severity of lates, per-card utilization, loan paydown…),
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

  /* ============================================================= TABS */

  var TABS = ["estimate", "plan", "progress", "free", "privacy"];

  function switchTab(name) {
    if (TABS.indexOf(name) < 0) name = "estimate";
    TABS.forEach(function (t) {
      var on = t === name;
      $("tab-" + t).classList.toggle("active", on);
      $("tab-" + t).setAttribute("aria-selected", on ? "true" : "false");
      $("panel-" + t).classList.toggle("active", on);
    });
    if (history.replaceState) history.replaceState(null, "", "#" + name);
  }

  function initTabs() {
    TABS.forEach(function (t) {
      $("tab-" + t).addEventListener("click", function () { switchTab(t); });
    });
    document.addEventListener("click", function (ev) {
      var a = ev.target.closest("a.tablink");
      if (!a) return;
      ev.preventDefault();
      switchTab(a.dataset.tab);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    window.addEventListener("hashchange", function () {
      switchTab(location.hash.replace("#", ""));
    });
    switchTab(location.hash.replace("#", "") || "estimate");
  }

  /* ======================================================= ESTIMATOR */

  var BANDS = [
    { min: 300, max: 579, name: "Poor",        color: "#e8453c" },
    { min: 580, max: 669, name: "Fair",        color: "#e9a725" },
    { min: 670, max: 739, name: "Good",        color: "#f6c544" },
    { min: 740, max: 799, name: "Very good",   color: "#7bc484" },
    { min: 800, max: 850, name: "Exceptional", color: "#2e9e5b" }
  ];

  /* Answers: question id -> option index (array of values for multi). */
  var ans = {};

  function pick(qid) {
    var q = byId[qid];
    return (q && ans[qid] != null) ? q.opts[ans[qid]] : null;
  }
  function code(qid)  { var o = pick(qid); return o ? (o.code != null ? o.code : null) : null; }
  function val(qid)   { var o = pick(qid); return o ? o.v : null; }
  function yes()      { return code("has") === "yes"; }
  function hasCards() { return code("cards") !== "c0"; }
  function everLate() { return code("late") !== "never"; }

  /* Modeled on the standard ten-question US estimators (e.g. myFICO's),
     expanded with the sub-factors FICO documents: recency & severity of
     lates, collections, public records, per-card utilization, and
     installment paydown. Coach questions shape the plan, not the score. */
  var QUESTIONS = [
    {
      id: "has",
      title: "Do you have any credit accounts in your name?",
      help: "Credit cards or loans, open now or in the past.",
      pills: true,
      opts: [
        { code: "yes", label: "Yes" },
        { code: "no",  label: "No — never had any" }
      ]
    },
    {
      id: "cards", when: yes,
      title: "How many credit cards do you have open?",
      help: "Bank cards and store cards both count.",
      pills: true,
      opts: [
        { code: "c0", mix: 0.4,  label: "None" },
        { code: "c1", mix: 0.8,  label: "1" },
        { code: "c2", mix: 1.0,  label: "2–4" },
        { code: "c5", mix: 0.9,  label: "5 or more" }
      ]
    },
    {
      id: "oldest", when: yes,
      title: "How long ago did you open your very first credit account?",
      help: "Card or loan — the age of your file matters.",
      opts: [
        { v: 0.15, label: "Under a year ago" },
        { v: 0.3,  label: "1–2 years ago" },
        { v: 0.5,  label: "3–5 years ago" },
        { v: 0.7,  label: "6–9 years ago" },
        { v: 0.85, label: "10–14 years ago" },
        { v: 0.95, label: "15–19 years ago" },
        { v: 1.0,  label: "20+ years ago" }
      ]
    },
    {
      id: "newest", when: yes,
      title: "When did you last open a new account?",
      help: "New accounts lower your average age for a while.",
      opts: [
        { len: 0.5,  nc: 0.5, label: "Within the last 3 months" },
        { len: 0.65, nc: 0.7, label: "3–12 months ago" },
        { len: 0.85, nc: 0.9, label: "1–3 years ago" },
        { len: 1.0,  nc: 1.0, label: "More than 3 years ago" }
      ]
    },
    {
      id: "late", when: yes,
      title: "Ever paid a credit account 30+ days late?",
      help: "The biggest single ingredient starts here.",
      opts: [
        { code: "never", v: 1.0,  label: "Never — always on time" },
        { code: "once",  v: 0.7,  label: "Once" },
        { code: "few",   v: 0.45, label: "Two or three times" },
        { code: "many",  v: 0.2,  label: "More than that" }
      ]
    },
    {
      id: "lateRecent", when: function () { return yes() && everLate() && ans.late != null; },
      title: "How recent was the latest late payment?",
      help: "Recent lates hurt far more than old ones.",
      opts: [
        { v: 0.15, label: "Within the last 6 months" },
        { v: 0.45, label: "6 months – 2 years ago" },
        { v: 0.8,  label: "2–7 years ago" },
        { v: 1.0,  label: "More than 7 years ago" }
      ]
    },
    {
      id: "lateSev", when: function () { return yes() && everLate() && ans.late != null; },
      title: "How late did it get, at the worst?",
      opts: [
        { v: 0.75, label: "About 30 days" },
        { v: 0.45, label: "60–90 days" },
        { v: 0.2,  label: "90+ days, or a repossession" }
      ]
    },
    {
      id: "coll", when: yes,
      title: "Any accounts in collections or charged off?",
      opts: [
        { code: "none",   v: 1.0,  label: "None" },
        { code: "paid",   v: 0.55, label: "Yes — paid or settled" },
        { code: "unpaid", v: 0.15, label: "Yes — still unpaid" }
      ]
    },
    {
      id: "public", when: yes,
      title: "Bankruptcy or foreclosure on your record?",
      help: "They fall off after 7–10 years, fading as they age.",
      opts: [
        { v: 1.0, label: "No" },
        { v: 0.5, label: "Yes — more than 4 years ago" },
        { v: 0.3, label: "Yes — 2–4 years ago" },
        { v: 0.1, label: "Yes — within the last 2 years" }
      ]
    },
    {
      id: "util", when: function () { return yes() && ans.cards != null && hasCards(); },
      title: "All card balances ÷ all card limits ≈ ?",
      help: "Your overall “utilization.” A guess is fine.",
      opts: [
        { v: 1.0,  label: "Under 10%" },
        { v: 0.85, label: "10–29%" },
        { v: 0.55, label: "30–49%" },
        { v: 0.3,  label: "50–74%" },
        { v: 0.1,  label: "75% or more — close to maxed" }
      ]
    },
    {
      id: "maxed", when: function () { return yes() && ans.cards != null && hasCards(); },
      title: "Is any single card above 90% of its limit?",
      help: "One maxed card stings even when the rest are low.",
      pills: true,
      opts: [
        { v: 1.0,  label: "No" },
        { v: 0.55, label: "One" },
        { v: 0.25, label: "Several" }
      ]
    },
    {
      id: "loanbal", when: yes,
      title: "Your loans — how much is still owed vs. what you borrowed?",
      help: "Car, student, personal loans. Paying them down counts.",
      opts: [
        { code: "noloan", v: 0.85, label: "I don’t have loans" },
        { v: 1.0,  label: "Mostly paid off — under a third left" },
        { v: 0.7,  label: "About half left" },
        { v: 0.5,  label: "Most of it still owed" }
      ]
    },
    {
      id: "inq", when: yes,
      title: "How many times did you apply for credit in the last 12 months?",
      help: "Times a lender did a “hard pull.” Checking your own score never counts.",
      pills: true,
      opts: [
        { v: 1.0,  label: "None" },
        { v: 0.85, label: "1" },
        { v: 0.6,  label: "2–3" },
        { v: 0.35, label: "4–6" },
        { v: 0.15, label: "7 or more" }
      ]
    },
    {
      id: "types", when: yes, multi: true,
      title: "Which types of credit do you have?",
      help: "Tick all that apply — variety counts a little (10%).",
      opts: [
        { code: "card",     label: "Credit card(s)" },
        { code: "auto",     label: "Car loan" },
        { code: "student",  label: "Student loan" },
        { code: "mortgage", label: "Mortgage" },
        { code: "personal", label: "Personal or other loan" }
      ]
    },
    {
      id: "payfull", coach: true, when: function () { return yes() && ans.cards != null && hasCards(); },
      title: "Cards: do you pay in full or carry a balance?",
      help: "Doesn’t change the estimate — it sharpens your plan.",
      opts: [
        { code: "full",   label: "In full, every month" },
        { code: "some",   label: "I carry some most months" },
        { code: "lot",    label: "I carry a lot" },
        { code: "varies", label: "It varies" }
      ]
    },
    {
      id: "autopay", coach: true, when: yes,
      title: "Is autopay set up for at least the minimums?",
      help: "Doesn’t change the estimate — it sharpens your plan.",
      pills: true,
      opts: [
        { code: "all",  label: "Yes, on everything" },
        { code: "some", label: "On some things" },
        { code: "no",   label: "No" }
      ]
    },
    {
      id: "reports", coach: true, when: yes,
      title: "Checked your free credit reports in the past year?",
      help: "Doesn’t change the estimate — it sharpens your plan.",
      pills: true,
      opts: [
        { code: "yes",     label: "Yes" },
        { code: "no",      label: "No" },
        { code: "unknown", label: "Didn’t know they’re free" }
      ]
    }
  ];

  var byId = {};
  QUESTIONS.forEach(function (q) { byId[q.id] = q; });

  function flow() {
    return QUESTIONS.filter(function (q) { return !q.when || q.when(); });
  }

  function typesScore() {
    var n = (ans.types || []).length;
    return n === 0 ? 0.3 : n === 1 ? 0.55 : n === 2 ? 0.75 : n === 3 ? 0.9 : 1.0;
  }

  function bandFor(score) {
    for (var i = 0; i < BANDS.length; i++)
      if (score <= BANDS[i].max) return BANDS[i];
    return BANDS[BANDS.length - 1];
  }

  function computeEstimate() {
    if (!yes()) return null;
    var scoring = flow().filter(function (q) { return !q.coach && !q.multi && q.id !== "has"; });
    var answered = scoring.filter(function (q) { return ans[q.id] != null; });
    if (answered.length < scoring.length)
      return { pending: answered.length, total: scoring.length };

    var noCards = !hasCards();
    var payment =
      0.35 * val("late") +
      0.20 * (everLate() ? val("lateRecent") : 1) +
      0.15 * (everLate() ? val("lateSev") : 1) +
      0.15 * val("coll") +
      0.15 * val("public");
    var amounts =
      0.60 * (noCards ? 0.55 : val("util")) +
      0.25 * (noCards ? 0.75 : val("maxed")) +
      0.15 * val("loanbal");
    var length =
      0.65 * val("oldest") +
      0.35 * pick("newest").len;
    var newcredit =
      0.70 * val("inq") +
      0.30 * pick("newest").nc;
    var mix =
      0.70 * typesScore() +
      0.30 * pick("cards").mix;

    var f = { payment: payment, amounts: amounts, length: length, newcredit: newcredit, mix: mix };
    var pct = 0.35 * payment + 0.30 * amounts + 0.15 * length +
              0.10 * newcredit + 0.10 * mix;
    var mid = Math.round(300 + 550 * pct);
    return {
      mid: mid,
      lo: Math.max(300, mid - 25),
      hi: Math.min(850, mid + 25),
      factors: f,
      band: bandFor(mid)
    };
  }

  /* --------------------------------------------------------- carousel */

  var qIndex = 0;          // position in flow(); flow().length means "done"

  function clampIndex() {
    var len = flow().length;
    if (qIndex > len) qIndex = len;
    if (qIndex < 0) qIndex = 0;
  }

  function cardHTML(q) {
    var opts = q.opts.map(function (o, i) {
      var type = q.multi ? "checkbox" : "radio";
      var checked = q.multi
        ? (ans[q.id] || []).indexOf(o.code) >= 0
        : ans[q.id] === i;
      return '<label class="opt' + (checked ? " on" : "") + '"><input type="' + type +
        '" name="' + q.id + '" value="' + (q.multi ? o.code : i) + '"' +
        (checked ? " checked" : "") + "><span>" + o.label + "</span></label>";
    }).join("");
    return '<div class="q-card">' +
      "<h3>" + q.title + "</h3>" +
      (q.help ? '<p class="q-help">' + q.help + "</p>" : "") +
      '<div class="opts' + (q.pills ? " pills" : "") + '">' + opts + "</div></div>";
  }

  function doneHTML() {
    var noCredit = !yes();
    return '<div class="q-card q-done">' +
      "<h3>" + (noCredit
        ? "No credit file yet — and that’s fixable, for free."
        : "That’s everything!") + "</h3>" +
      '<p class="q-help">' + (noCredit
        ? "Your starter plan is on this page — five free steps to your first score. Your coaching cards are in the Action plan tab."
        : "Your estimated range is ready, and your answers have been turned into a personal plan in the Action plan tab.") + "</p>" +
      '<div class="done-actions">' +
        '<a href="#plan" class="btn tablink" data-tab="plan">See my action plan &rarr;</a>' +
      "</div></div>";
  }

  function renderQuiz(dir) {
    clampIndex();
    var fl = flow(), len = fl.length;
    var stage = $("quizStage");
    var done = qIndex >= len;
    var q = done ? null : fl[qIndex];

    stage.innerHTML = done ? doneHTML() : cardHTML(q);
    var card = stage.firstChild;
    if (dir) card.classList.add(dir === "back" ? "slide-prev" : "slide-next");

    // until the first answer the flow hasn't branched, so skip the total
    var showTotal = ans.has != null;
    $("quizCount").textContent = done ? "All done ✓" :
      "Question " + (qIndex + 1) + (showTotal ? " of " + len : "");
    $("quizProgress").style.width =
      Math.round((done ? len : qIndex) / len * 100) + "%";

    $("quizBack").disabled = qIndex === 0;
    $("quizNext").hidden = done;
    $("quizNext").textContent = (qIndex === len - 1 && showTotal) ? "Done ✓" : "Next →";
  }

  var advanceTimer = null;

  function goNext() {
    var fl = flow();
    if (qIndex >= fl.length) return;
    var q = fl[qIndex];
    if (!q.multi && ans[q.id] == null) {
      toast("Pick one — an honest guess is fine");
      return;
    }
    qIndex += 1;
    renderQuiz("next");
  }

  function onQuizChange(ev) {
    var inp = ev.target;
    var fl = flow();
    if (qIndex >= fl.length) return;
    var q = fl[qIndex];
    if (inp.name !== q.id) return;

    if (q.multi) {
      var set = [];
      $("quizStage").querySelectorAll("input:checked").forEach(function (i) { set.push(i.value); });
      ans[q.id] = set;
      $("quizStage").querySelectorAll(".opt").forEach(function (l) {
        l.classList.toggle("on", l.querySelector("input").checked);
      });
    } else {
      ans[q.id] = Number(inp.value);
      $("quizStage").querySelectorAll(".opt").forEach(function (l) {
        l.classList.toggle("on", l.querySelector("input").checked);
      });
      // branching may add/remove questions after this one
      clampIndex();
      clearTimeout(advanceTimer);
      advanceTimer = setTimeout(goNext, 320);
    }
    renderEstimate();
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
        '<text x="150" y="120" text-anchor="middle" class="gauge-num" fill="#16223f" paint-order="stroke" stroke="#fffefa" stroke-width="7" stroke-linejoin="round">' + num + "</text>" +
        '<text x="150" y="140" text-anchor="middle" class="gauge-sub" fill="#4a5570">' + sub + "</text>" +
      "</svg>";
  }

  var FACTOR_LABELS = [
    { key: "payment",   label: "Payment history",   weight: 35 },
    { key: "amounts",   label: "Amounts owed",      weight: 30 },
    { key: "length",    label: "Length of history", weight: 15 },
    { key: "newcredit", label: "New credit",        weight: 10 },
    { key: "mix",       label: "Credit mix",        weight: 10 }
  ];

  function renderFactorBars(est) {
    if (!est || !est.factors) { $("factorBars").innerHTML = ""; return; }
    $("factorBars").innerHTML = FACTOR_LABELS.map(function (fl) {
      var f = est.factors[fl.key];
      var color = f >= 0.8 ? "#2e9e5b" : f >= 0.55 ? "#e9a725" : "#e8453c";
      return '<div class="fbar-row">' +
        '<span class="mono-label">' + fl.label + "</span>" +
        '<span class="fbar-weight">' + fl.weight + "% of score</span>" +
        '<div class="fbar-track"><div class="fbar-fill" style="width:' +
          Math.round(f * 100) + "%;background:" + color + '"></div></div></div>';
    }).join("");
  }

  function renderEstimate() {
    var noCredit = code("has") === "no";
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
    var reportsSeen = code("reports") === "yes";

    if (noCredit) {
      tips.push(
        { impact: 3, color: "blue", suit: "♠", title: "Start your file — the free way",
          body: "A secured card or a credit-builder loan at a local credit union starts the clock. Six months of on-time payments and your first score appears. The five steps are in the Estimate tab." },
        { impact: 2, color: "green", suit: "♣", title: "Report the bills you already pay",
          body: "Free tools like Experian Boost can count your utilities, phone, and streaming payments. Some rent-reporting services add your rent. Free lift, no new debt." }
      );
    } else if (est) {
      var f = est.factors;
      var autopay = code("autopay");
      var carries = code("payfull") === "some" || code("payfull") === "lot";

      if (val("late") < 1 || autopay === "no" || autopay === "some")
        tips.push({ impact: (val("late") < 1 || autopay === "no") ? 3 : 2, color: "red", suit: "♥",
          title: "Make on-time automatic",
          body: "Payment history is 35% of your score — the biggest lever there is. Set autopay for at least the minimum on every account, then pay extra by hand. Every on-time month quietly outvotes an old late." });
      if (code("coll") === "unpaid")
        tips.push({ impact: 3, color: "red", suit: "♥", title: "Deal with the collection — with a plan",
          body: "First make them prove it’s yours (a free “debt validation” letter — templates at <a href='https://www.consumerfinance.gov/consumer-tools/debt-collection/' target='_blank' rel='noopener'>consumerfinance.gov</a>). If it’s real, negotiate — ask about pay-for-delete — or get a free nonprofit counselor via NFCC in The free stuff." });
      if (hasCards() && val("maxed") != null && val("maxed") < 1)
        tips.push({ impact: 3, color: "blue", suit: "♠", title: "Rescue the maxed-out card first",
          body: "Scoring looks at each card, not just the total — one card above 90% stings even when the rest are low. Push it under 90%, then under 50%, before spreading payments anywhere else." });
      if (hasCards() && val("util") != null && val("util") <= 0.55)
        tips.push({ impact: 3, color: "blue", suit: "♠", title: "Get balances under 30% — then under 10%",
          body: "Utilization is 30% of your score and the <i>fastest</i> lever: it resets with every statement, no memory. Pay before the statement date, ask for a limit raise (request a soft pull), and watch this move in 1–2 months." });
      else if (carries)
        tips.push({ impact: 2, color: "blue", suit: "♠", title: "Pay before the statement closes",
          body: "The balance on your statement is what gets reported — even if you pay in full later. A payment a few days before the closing date makes your utilization look as low as it really is." });
      if (!hasCards())
        tips.push({ impact: 2, color: "blue", suit: "♠", title: "Add one low-cost card to the file",
          body: "A no-fee or secured card, used lightly and paid in full, feeds the two biggest score ingredients every single month. Keep it forever — it becomes your “oldest account.”" });
      if (val("oldest") != null && val("oldest") < 0.7)
        tips.push({ impact: 1, color: "yellow", suit: "♦", title: "Protect your oldest account",
          body: "Age is 15% and only time fixes it — so never close your oldest card in a spring-clean. Put a small subscription on it and autopay it. Time is on your side from here." });
      if (val("inq") != null && val("inq") <= 0.6)
        tips.push({ impact: 2, color: "yellow", suit: "♦", title: "Pause new applications for 6 months",
          body: "Each hard pull dings a little, but several close together read as risk. Let them age — most inquiries stop counting after a year. (Checking your own score never counts.)" });
      if (f.mix < 0.75)
        tips.push({ impact: 1, color: "green", suit: "♣", title: "Let your mix grow naturally",
          body: "Variety is only 10% — never take a loan just for the score. When life brings a car loan or similar anyway, it rounds out your file on its own." });
    }

    // the evergreen Lesko moves — always shown
    tips.push(
      { impact: reportsSeen ? 2 : 3, color: "green", suit: "♣",
        title: "Pull your free reports — weekly if you like",
        body: "Errors on reports are common and drag real scores down. <a href='https://www.annualcreditreport.com' target='_blank' rel='noopener'>AnnualCreditReport.com</a> gives you all three bureaus free every week, permanently. Dispute anything wrong — it’s free and it works." },
      { impact: 1, color: "yellow", suit: "♦", title: "Never pay to see your own number",
        body: "Your bank app, Experian, or Credit Karma will show a score for $0. Log it in My progress each month — the habit of watching is half the magic." }
    );

    if (!est && !noCredit)
      tips.unshift({ impact: 2, color: "blue", suit: "♠", title: "Finish the questions in Estimate",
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

  initTabs();
  renderQuiz();
  renderEstimate();
  renderTracker();
  $("e-date").value = todayStr();

  $("quizStage").addEventListener("change", onQuizChange);
  $("quizNext").addEventListener("click", function () {
    clearTimeout(advanceTimer);
    goNext();
  });
  $("quizBack").addEventListener("click", function () {
    clearTimeout(advanceTimer);
    if (qIndex > 0) { qIndex -= 1; renderQuiz("back"); }
  });

  $("saveEstimate").addEventListener("click", function () {
    var est = computeEstimate();
    if (!est || !est.mid) return;
    addEntry({ id: uid(), date: todayStr(), score: est.mid,
               source: "This estimator", note: "estimated " + est.lo + "–" + est.hi });
    toast("Estimate logged in My progress");
    switchTab("progress");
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
