// @ts-nocheck
/* ============================================================
   Aman Study Point — Secure Quiz Loader (api/get-quiz.js)
   ------------------------------------------------------------
   🔒 SECURITY FIX (answers leak):
   Pehle categoryTests + dailyQuiz nodes PUBLIC si — koi vi
   Developer Tools ya sidhe Firebase REST naal SAARE sawaal
   + JAWAB download kar sakda si (100% cheating possible si).
   Hun:
   1. Jawab (answer) server hi kadhi dinda hai — browser
      tak KADHI nahi pujarda.
   2. Paid tests layi PASS-CHECK vi server-side hai —
      browser valon paywall skip karna namumkin.
   3. Identity (login) vi server verify karda hai.
   ============================================================ */

const FIREBASE_DB_URL =
  process.env.FIREBASE_DB_URL ||
  "https://aman-study-point-default-rtdb.firebaseio.com";
const FIREBASE_DB_SECRET = process.env.FIREBASE_DB_SECRET;
// Public web API key — eh har ek client page de source vich khulhi
// hai hi (public cheez hai), is layi server vich likhna surakhit hai.
const WEB_API_KEY = "AIzaSyDHKhXcfzOPHBYzkn1CXuz2tw0Iix1EzMw";

/* 👑 ADMIN MASTER KEY — admin email nal login = sab tests hamesha unlocked */
const ADMIN_EMAIL = "deadpool73503@gmail.com";
async function isAdminToken(idToken) {
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: idToken }),
      }
    );
    const d = await r.json();
    const email = d && d.users && d.users[0] && d.users[0].email;
    return !!email && String(email).trim().toLowerCase() === ADMIN_EMAIL;
  } catch (e) {
    return false;
  }
}

function stripAnswer(q) {
  if (!q || typeof q !== "object") return q;
  const copy = Object.assign({}, q);
  delete copy.answer;
  return copy;
}

/* 🧹 QUESTION/OPTION CLEANER — "Set 6990" ਹਟਾਓ, () ਹਟਾਓ, ਨੰਬਰ ਹਟਾਓ */
function cleanQuestion(q) {
  if (!q || typeof q !== "object") return q;
  const cleaned = Object.assign({}, q);
  /* ਸਵਾਲ ਦਾ ਟੈਕਸਟ ਸਾਫ਼ ਕਰੋ */
  if (typeof cleaned.q === "string") {
    let t = cleaned.q;
    /* "Set: 6990" / "Set 6990" / "set-6990" / "ਸੈੱਟ 6990" ਵਰਗੀਆਂ ਲਾਈਨਾਂ ਹਟਾਓ */
    t = t.replace(/^(set|ਸੈੱਟ|ਸੈਟ)\s*[:\-]?\s*\d+\s*[\n\r]+/i, "");
    t = t.replace(/^(set|ਸੈੱਟ|ਸੈਟ)\s*[:\-]?\s*\d+\s*[-–—]\s*/i, "");
    /* ਸ਼ੁਰੂ ਵਿੱਚ ਨੰਬਰ ਹਟਾਓ: "1. ", "Q1. ", "Q.1 ", "੧. " ਆਦਿ */
    t = t.replace(/^\s*(q\.?|ਪ੍ਰ\.?|ਸ\.?)?\s*\d+\s*[\)\.\:\-]\s*/i, "");
    /* ਵਾਧੂ ਖਾਲੀ ਲਾਈਨਾਂ ਹਟਾਓ */
    t = t.replace(/^\s+/, "").replace(/\s+$/, "");
    cleaned.q = t;
  }
  /* ਵਿਕਲਪਾਂ ਵਿੱਚੋਂ () ਹਟਾਓ (ਹਿੰਟ ਹਟਾਉਣ ਲਈ) */
  if (Array.isArray(cleaned.options)) {
    cleaned.options = cleaned.options.map(function (opt) {
      if (typeof opt !== "string") return opt;
      let o = opt;
      /* ਪਹਿਲਾਂ A) B) C) D) ਵਰਗੇ ਅੱਖਰ ਹਟਾਓ (ਬਰੈਕਟ ਹਟਾਉਣ ਤੋਂ ਪਹਿਲਾਂ) */
      o = o.replace(/^\s*[a-dA-D]\s*[\)\.\:]\s*/, "");
      /* ਫੇਰ ( ) ਬਰੈਕਟ ਹਟਾਓ — ਸਮੱਗਰੀ ਰੱਖੋ */
      o = o.replace(/[()]/g, "");
      return o.replace(/^\s+/, "").replace(/\s+$/, "");
    });
  }
  return cleaned;
}

// Firebase idToken verify karo + email match karo
async function verifyIdentity(idToken, expectedPhone) {
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: idToken }),
      }
    );
    const d = await r.json();
    const email = d && d.users && d.users[0] && d.users[0].email;
    if (!email) return false;
    if (expectedPhone) {
      return email === `${expectedPhone}@amanstudypoint.student`;
    }
    return true;
  } catch (e) {
    return false;
  }
}

module.exports = async (req, res) => {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Only POST allowed" });
  }
  if (!FIREBASE_DB_SECRET) {
    return res
      .status(500)
      .json({ success: false, message: "Server config missing (FIREBASE_DB_SECRET)" });
  }

  try {
    const body = req.body || {};
    const { type, cat, id, phone, idToken } = body;

    /* ---- Mode 1: TEST LIST (sirf keys — jawab nahi) ---- */
    if (type === "list") {
      if (!cat) {
        return res.status(400).json({ success: false, message: "cat missing" });
      }
      const r = await fetch(
        `${FIREBASE_DB_URL}/categoryTests/${encodeURIComponent(cat)}.json?shallow=true&auth=${FIREBASE_DB_SECRET}`
      );
      const data = await r.json();
      const keys = data && typeof data === "object" ? Object.keys(data) : [];
      return res.status(200).json({ success: true, keys: keys });
    }

    /* ---- Mode 2: DAILY QUIZ (free content — jawab kadhe) ---- */
    if (type === "daily") {
      const r = await fetch(
        `${FIREBASE_DB_URL}/dailyQuiz.json?auth=${FIREBASE_DB_SECRET}`
      );
      const quiz = await r.json();
      const questions = Array.isArray(quiz) ? quiz.map(function(q) { return stripAnswer(cleanQuestion(q)); }) : [];
      return res.status(200).json({ success: true, questions: questions });
    }

    /* ---- Mode 3: CATEGORY TEST (identity + pass server-side) ---- */
    if (!cat || !id) {
      return res.status(400).json({ success: false, message: "cat/id missing" });
    }

    /* 👑 ADMIN = master key — admin lai pass-check skip, sab tests unlocked */
    const isAdmin = await isAdminToken(idToken);
    const identityOk = isAdmin || (await verifyIdentity(idToken, phone));
    if (!identityOk) {
      return res
        .status(403)
        .json({ success: false, message: "ਲੌਗਿਨ ਸੈਸ਼ਨ ਗ਼ਲਤ ਹੈ — ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਲੌਗਿਨ ਕਰੋ" });
    }

    // Pehla test = FREE DEMO (client de logic ate ikro order)
    const lr = await fetch(
      `${FIREBASE_DB_URL}/categoryTests/${encodeURIComponent(cat)}.json?shallow=true&auth=${FIREBASE_DB_SECRET}`
    );
    const ldata = await lr.json();
    const keys = ldata && typeof ldata === "object" ? Object.keys(ldata) : [];
    const isFreeDemo = keys.length > 0 && keys[0] === id;

    if (!isFreeDemo && !isAdmin) {
      // 🔒 PASS CHECK — server-side (browser skip nahi kar sakda)
      // (👑 admin lai skip — master key)
      if (!phone) {
        return res.status(403).json({ success: false, message: "Login chahida" });
      }
      const pr = await fetch(
        `${FIREBASE_DB_URL}/users/${encodeURIComponent(phone)}/passes/${encodeURIComponent(cat)}.json?auth=${FIREBASE_DB_SECRET}`
      );
      const expiry = await pr.json();
      if (!expiry || typeof expiry !== "number" || expiry <= Date.now()) {
        return res
          .status(403)
          .json({ success: false, message: "Pass active nahi hai — pass khareedo" });
      }
    }

    const qr = await fetch(
      `${FIREBASE_DB_URL}/categoryTests/${encodeURIComponent(cat)}/${encodeURIComponent(id)}/questions.json?auth=${FIREBASE_DB_SECRET}`
    );
    const questions = await qr.json();
    if (!Array.isArray(questions) || questions.length === 0) {
      return res.status(404).json({ success: false, message: "ਟੈਸਟ ਨਹੀਂ ਮਿਲਿਆ" });
    }

    return res
      .status(200)
      .json({ success: true, questions: questions.map(function(q) { return stripAnswer(cleanQuestion(q)); }), isFreeDemo: isFreeDemo });
  } catch (e) {
    return res.status(500).json({ success: false, message: "Server error" });
  }
};
