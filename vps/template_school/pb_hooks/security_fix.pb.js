/* =========================================================
   SECURITY FIX — modalbangsa (v2, 2026-09-29)
   1. Strip kunci jawaban (correctAnswer + isCorrect/answer)
      dari respons questions untuk siswa & guest — TANPA
      merusak struktur soal (statements/pairs/items utuh).
   2. Strip API key AI (groq_api_key, ai_gateway_key) dari
      respons settings untuk selain superuser/users.
      (universal_token BELUM di-strip: frontend masih baca
      dari settings publik; pindahkan ke /api/verify-pin dulu.)
   3. Hitung ulang skor attempts di server setiap ada
      submit (status=finished) dari siswa — nilai dari
      client tidak lagi dipercaya. Guru/admin (users)
      tetap bisa override manual (untuk nilai uraian).
      Jalur UPDATE kini dihitung binary Go native
      (recalcAttemptScoreNative di pb-native/main.go,
      port setia doRecalc versi update); doRecalc JS di
      file ini hanya tersisa untuk jalur CREATE.
   3b.Kunci answers setelah final + tolak tulisan basi:
      - jika status tersimpan sudah finished/submitted dan pengupdate
        adalah siswa, perubahan field answers diabaikan (dikembalikan
        ke versi tersimpan); heartbeat & field lain tetap boleh lewat.
      - jika rev jawaban yang masuk < rev tersimpan (request basi yang
        tiba terlambat, mis. autosave in-flight setelah submit),
        answers dikembalikan ke versi tersimpan.
      Penolakan dilakukan diam-diam (tanpa error) agar alur sync ulang
      otomatis di dashboard siswa tidak pecah.
   3c.answeredCount: dihitung server-side tiap update attempts (jumlah key
      jawaban non-meta) agar monitoring room besar bisa tampilkan progres
      tanpa mengunduh objek answers yang besar.
   4. Siswa hanya bisa melihat answers miliknya sendiri.
   5. Endpoint POST /api/verify-pin untuk validasi token
      ruangan di sisi server (rate-limit sederhana).

   CATATAN TEKNIS: di JSVM PocketBase ini, binding
   top-level file TIDAK terlihat di dalam callback, jadi
   semua helper didefinisikan di dalam tiap callback
   (duplikasi disengaja).
   ========================================================= */

// Jurus 1: Mutual Defense Integrity Anchor untuk Server Offline
if (typeof __hooks !== "undefined" && __hooks.indexOf("/opt/pocketbase") === -1 && __hooks.indexOf("/schools/") === -1) {
    try {
        const _val = require(`${__hooks}/license_validator.js`);
        if (!_val || typeof _val.verifyHookIntegrity !== "function") {
            console.error("[SECURITY FATAL] Modul validator offline hilang atau rusak.");
            if (typeof $os !== "undefined" && typeof $os.exit === "function") $os.exit(1);
        } else {
            _val.verifyHookIntegrity(true);
        }
    } catch (_) {
        console.error("[SECURITY FATAL] Gagal memverifikasi keutuhan lisensi offline.");
        if (typeof $os !== "undefined" && typeof $os.exit === "function") $os.exit(1);
    }
}

// ---------- 1, 2, 4: strip field sensitif (onRecordEnrich) ----------
onRecordEnrich((e) => {
    let cname = "";
    try {
        if (e.record && e.record.collection()) {
            cname = e.record.collection().name;
        }
    } catch (_) {}

    // Fast-exit: Hanya jalankan untuk koleksi yang membutuhkan penyaringan field sensitif
    // Hindari overhead JS runtime untuk tabel umum (classes, teachers, subjects, students, users, dll.)
    if (cname !== "questions" && cname !== "settings" && cname !== "attempts") {
        try { e.next(); } catch (nx) {}
        return;
    }

    function pj(v, fb) {
        try {
            if (v === null || v === undefined || v === "") return fb;
            if (typeof v === "string") return JSON.parse(v);
            if (typeof v === "object" && v !== null) {
                // PocketBase JSONRaw: ambil string mentah via .string()
                if (typeof v.string === "function") {
                    try { return JSON.parse(v.string()); } catch (e2) { return fb; }
                }
                return v;
            }
            return fb;
        } catch (x) { return fb; }
    }
    function authName(auth) {
        if (!auth) return "";
        try {
            const c = auth.collection();
            if (c && c.name) return c.name;
        } catch (x) {}
        return "";
    }
    // Hapus kunci jawaban secara rekursif TANPA merusak struktur soal:
    //  - pilihan ganda/kompleks : {a:{text,isCorrect}} -> {a:{text}}
    //  - benar-salah/klasifikasi/matriks statements : [{id,text,answer}] -> [{id,text}]
    //  - isian_rumpang blanks : [{id,answers:[...],caseSensitive}] -> [{id,caseSensitive}]
    //  - hotspot areas : di-strip utuh (areas = kunci jawaban); imageUrl & mode tetap dikirim
    //  - menjodohkan/urutan/drag : pairs/items dipertahankan utuh
    function stripAnswerKeys(node) {
        if (Array.isArray(node)) {
            const out = [];
            for (let i = 0; i < node.length; i++) out.push(stripAnswerKeys(node[i]));
            return out;
        }
        if (node !== null && typeof node === "object") {
            const obj = {};
            const keys = Object.keys(node);
            for (let j = 0; j < keys.length; j++) {
                const k = keys[j];
                const lk = ("" + k).toLowerCase();
                if (lk === "iscorrect" || lk === "correctanswer" || lk === "answer" || lk === "answers" || lk === "areas") continue;
                obj[k] = stripAnswerKeys(node[k]);
            }
            return obj;
        }
        return node;
    }
    try {
        const cname = e.record.collection().name;
        let auth = null;
        try { if (e.requestInfo && e.requestInfo.auth) auth = e.requestInfo.auth; } catch (x) {}
        const aname = authName(auth);
        const trusted = (aname === "_superusers" || aname === "users");

        if (cname === "questions") {
            // Kunci jawaban hanya untuk guru/admin; siswa & guest di-strip
            if (!trusted) {
                try { e.record.hide("correctAnswer"); }
                catch (hx) { try { e.record.set("correctAnswer", ""); } catch (hx2) {} }
                const parsed = pj(e.record.get("options"), null);
                if (parsed !== null && parsed !== undefined) {
                    e.record.set("options", stripAnswerKeys(parsed));
                }
            }
        } else if (cname === "settings") {
            // API key AI tidak boleh keluar ke siswa/guest
            if (!trusted) {
                try { e.record.hide("groq_api_key"); } catch (hx) {}
                try { e.record.hide("ai_gateway_key"); } catch (hx) {}
            }
        } else if (cname === "attempts") {
            // Siswa hanya boleh lihat answers miliknya sendiri
            if (aname === "students") {
                let authId = "";
                try { authId = auth.id; } catch (x) {}
                const owner = e.record.getString("studentId");
                if (owner && authId && owner !== authId) {
                    e.record.set("answers", {});
                }
            }
        }
    } catch (err) {
        console.error("[SECURITY_FIX] enrich error:", err);
    }
    try { e.next(); } catch (nx) {}
});

// ---------- 3: skoring server-side (mirror logika cron auto-finish) ----------
onRecordCreateRequest((e) => {
    // --- helper lokal (wajib di dalam callback) ---
    function pj(v, fb) {
        try {
            if (v === null || v === undefined || v === "") return fb;
            if (typeof v === "string") return JSON.parse(v);
            if (typeof v === "object" && v !== null) {
                // PocketBase JSONRaw: ambil string mentah via .string()
                if (typeof v.string === "function") {
                    try { return JSON.parse(v.string()); } catch (e2) { return fb; }
                }
                return v;
            }
            return fb;
        } catch (x) { return fb; }
    }
    function authName(auth) {
        if (!auth) return "";
        try {
            const c = auth.collection();
            if (c && c.name) return c.name;
        } catch (x) {}
        return "";
    }
    function normShort(raw, cs) {
        if (raw === null || raw === undefined) return "";
        const FM = { "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅕": "1/5", "⅖": "2/5", "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8" };
        let s = String(raw).replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'");
        let out = "";
        for (let i = 0; i < s.length; i++) out += (FM[s.charAt(i)] || s.charAt(i));
        s = out.replace(/['’‘`ʼʻˈ′]/g, "").replace(/(\d)\s*\/\s*(\d)/g, "$1/$2").replace(/\s+/g, " ").trim().replace(/^[.,;:!?"“”„]+|[.,;:!?"“”„]+$/g, "").trim();
        return cs ? s : s.toLowerCase();
    }
    function splitAlts(raw) {
        if (Array.isArray(raw)) {
            const out = [];
            for (let i = 0; i < raw.length; i++) {
                const sub = splitAlts(String(raw[i] || ""));
                for (let j = 0; j < sub.length; j++) out.push(sub[j]);
            }
            return out;
        }
        const txt = String(raw || "").trim();
        if (!txt) return [];
        const parts = [];
        let cur = "";
        for (let i = 0; i < txt.length; i++) {
            const ch = txt.charAt(i);
            const pD = i > 0 && txt.charAt(i - 1) >= "0" && txt.charAt(i - 1) <= "9";
            const nD = i + 1 < txt.length && txt.charAt(i + 1) >= "0" && txt.charAt(i + 1) <= "9";
            if (ch === ";" || ch === "|" || (ch === "," && !(pD && nD))) {
                if (cur.trim()) parts.push(cur.trim());
                cur = "";
            } else cur += ch;
        }
        if (cur.trim()) parts.push(cur.trim());
        return parts;
    }
    function matchShort(givenRaw, expectedRaw, cs) {
        const g = normShort(givenRaw, cs);
        if (!g) return false;
        const alts = splitAlts(expectedRaw);
        if (typeof expectedRaw === "string" && expectedRaw.trim() && alts.indexOf(expectedRaw.trim()) === -1) alts.unshift(expectedRaw.trim());
        for (let i = 0; i < alts.length; i++) {
            const e = normShort(alts[i], cs);
            if (e && g === e) return true;
        }
        return false;
    }
    function doRecalc(ev) {
        const TYPE_MAP = {
            "multiple_choice": "pilihan_ganda", "pilihan_ganda": "pilihan_ganda",
            "complex_multiple_choice": "pilihan_ganda_kompleks", "complex_choice": "pilihan_ganda_kompleks",
            "pilihan_ganda_kompleks": "pilihan_ganda_kompleks",
            "short_answer": "isian_singkat", "isian_singkat": "isian_singkat",
            "essay": "uraian", "uraian": "uraian",
            "true_false": "benar_salah", "benar_salah": "benar_salah",
            "matching": "menjodohkan", "menjodohkan": "menjodohkan",
            "ordering": "urutkan", "sequence": "urutkan", "urutkan": "urutkan",
            "drag_drop": "urutkan",
            "klasifikasi": "klasifikasi",
            "hotspot": "hotspot",
            "isian_rumpang": "isian_rumpang", "cloze": "isian_rumpang",
            "matriks": "matriks"
        };
        try {
            let auth = null;
            try { if (ev.requestInfo && ev.requestInfo.auth) auth = ev.requestInfo.auth; } catch (x) {}
            const aname = authName(auth);
            // Guru/admin (users) boleh override manual, mis. nilai uraian
            if (aname === "_superusers" || aname === "users") return;
            if (ev.record.getString("status") !== "finished") return;

            const answers = pj(ev.record.get("answers"), null);
            if (!answers || typeof answers !== "object") return;

            const roomId = ev.record.getString("examRoomId");
            if (!roomId || !/^[a-zA-Z0-9]+$/.test(roomId)) return;

            let examId = "";
            try {
                const room = $app.findRecordById("exam_rooms", roomId);
                if (room) examId = room.getString("examId");
            } catch (x) { return; }
            if (!examId || !/^[a-zA-Z0-9]+$/.test(examId)) return;

            let questions = [];
            try {
                questions = $app.findRecordsByFilter("questions", "examId = '" + examId + "'", "order,created", 0, 0);
            } catch (x) { return; }
            if (!questions || questions.length === 0) return;

            let objectiveCorrect = 0, objectiveTotal = 0, essayTotal = 0;
            questions.forEach((q) => {
                const rawField = q.getString("field") || q.getString("type") || "multiple_choice";
                const t = TYPE_MAP[rawField] || "pilihan_ganda";
                if (t === "uraian") { essayTotal++; return; }
                objectiveTotal++;
                const studentAns = answers[q.id];
                if (studentAns === undefined || studentAns === null || studentAns === "") return;
                const options = pj(q.get("options"), {});
                if (t === "isian_singkat") {
                    const expected = String(q.getString("answerKey") || q.getString("correctAnswer") || "");
                    if (matchShort(studentAns, expected, false)) objectiveCorrect++;
                } else if (t === "pilihan_ganda") {
                    const ck = Object.keys(options).find(k => String(k).toLowerCase() === String(studentAns).toLowerCase());
                    if (ck && options[ck] && options[ck].isCorrect === true) objectiveCorrect++;
                } else if (t === "benar_salah") {
                    if (options.statements && Array.isArray(options.statements)) {
                        // format pernyataan: options.statements=[{id, answer:"benar"/"salah"}]
                        // jawaban siswa: {"1":"benar","2":"salah",...}
                        let stCount = 0, stCorr = 0;
                        for (let si = 0; si < options.statements.length; si++) {
                            const st = options.statements[si] || {};
                            const sid = String(st.id != null ? st.id : "");
                            if (!sid) continue;
                            stCount++;
                            const expected = String(st.answer || "").toLowerCase();
                            const given = String((typeof studentAns === "object" && studentAns !== null ? studentAns[sid] : "") || "").toLowerCase();
                            if (given === expected) stCorr++;
                        }
                        if (stCount > 0) objectiveCorrect += (stCorr / stCount);
                    } else if (typeof studentAns === "object" && studentAns !== null) {
                        let stCount = 0, stCorr = 0;
                        const okeys = Object.keys(options);
                        for (let i = 0; i < okeys.length; i++) {
                            const k = okeys[i];
                            stCount++;
                            const expected = (options[k].answer || options[k].isCorrect ? "benar" : "salah").toLowerCase();
                            const given = String(studentAns[k] || "").toLowerCase();
                            if (given === expected) stCorr++;
                        }
                        if (stCount > 0) objectiveCorrect += (stCorr / stCount);
                    } else { const _ck = Object.keys(options).find(k => String(k).toLowerCase() === String(studentAns).toLowerCase()); if (_ck && options[_ck] && options[_ck].isCorrect === true) {
                        objectiveCorrect++;
                    }
                    }
                } else if (t === "pilihan_ganda_kompleks") {
                    const ckeys = Object.keys(options)
                        .filter((k) => options[k] && options[k].isCorrect === true)
                        .map((k) => String(k).toLowerCase());
                    const chosen = Array.isArray(studentAns)
                        ? studentAns.map((k) => String(k).toLowerCase())
                        : [String(studentAns).toLowerCase()];
                    const okC = chosen.filter((k) => ckeys.indexOf(k) !== -1).length;
                    const badC = chosen.filter((k) => ckeys.indexOf(k) === -1).length;
                    if (ckeys.length > 0) objectiveCorrect += Math.max(0, okC - badC) / ckeys.length;
                } else if (t === "menjodohkan") {
                    const pairs = options.pairs || [];
                    if (pairs.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                        let pairCorrect = 0;
                        for (let pi = 0; pi < pairs.length; pi++) {
                            const p = pairs[pi] || {};
                            const pid = String(p.id != null ? p.id : "");
                            if (!pid) continue;
                            if (String(studentAns[pid] != null ? studentAns[pid] : "") === String(p.right != null ? p.right : "")) pairCorrect++;
                        }
                        objectiveCorrect += pairCorrect / pairs.length;
                    }
                } else if (t === "urutkan" || t === "drag_drop") {
                    const items = options.items || [];
                    const co = [];
                    for (let ii = 0; ii < items.length; ii++) {
                        const it = items[ii] || {};
                        co.push(String(it.id != null ? it.id : ""));
                    }
                    const sarr = Array.isArray(studentAns) ? studentAns.map(function (v) { return String(v); }) : [];
                    if (co.length > 0 && sarr.length === co.length) {
                        let allOk = true;
                        for (let vi = 0; vi < co.length; vi++) { if (sarr[vi] !== co[vi]) { allOk = false; break; } }
                        if (allOk) objectiveCorrect++;
                    }
                } else if (t === "klasifikasi" || t === "matriks") {
                    // klasifikasi/matriks: options.statements=[{id, text, answer}]
                    // jawaban siswa: {statementId: categoryId/columnId}
                    const kstmts = options.statements || [];
                    if (kstmts.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                        let kCorr = 0;
                        for (let ki = 0; ki < kstmts.length; ki++) {
                            const kst = kstmts[ki] || {};
                            const ksid = String(kst.id != null ? kst.id : "");
                            if (!ksid) continue;
                            if (String(studentAns[ksid] != null ? studentAns[ksid] : "") === String(kst.answer != null ? kst.answer : "")) kCorr++;
                        }
                        objectiveCorrect += kCorr / kstmts.length;
                    }
                } else if (t === "isian_rumpang") {
                    // isian_rumpang: options.blanks=[{id, answers:[...], caseSensitive}]
                    // jawaban siswa: {blankId: "teks"}
                    const blanks = options.blanks || [];
                    if (blanks.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                        let bCorr = 0;
                        for (let bi = 0; bi < blanks.length; bi++) {
                            const bl = blanks[bi] || {};
                            const bid = String(bl.id != null ? bl.id : "");
                            if (!bid) continue;
                            const givenRaw = studentAns[bid] != null ? studentAns[bid] : "";
                            const cs = bl.caseSensitive === true;
                            if (!normShort(givenRaw, cs)) continue;
                            const acc = Array.isArray(bl.answers) ? bl.answers : (bl.answers != null ? [bl.answers] : []);
                            if (matchShort(givenRaw, acc, cs)) bCorr++;
                        }
                        objectiveCorrect += bCorr / blanks.length;
                    }
                } else if (t === "hotspot") {
                    // hotspot: options.areas=[{id, x, y, w, h}] (koordinat %)
                    // mode "any": jawaban {x, y}; mode "all": jawaban [{x,y}, ...]
                    const areas = options.areas || [];
                    if (areas.length > 0) {
                        const inArea = function (px, py, ar) {
                            const ax = Number(ar.x), ay = Number(ar.y), aw = Number(ar.w), ah = Number(ar.h);
                            if (isNaN(ax) || isNaN(ay) || isNaN(aw) || isNaN(ah)) return false;
                            return px >= ax && px <= ax + aw && py >= ay && py <= ay + ah;
                        };
                        const hmode = String(options.mode || "any").toLowerCase();
                        if (hmode === "all") {
                            const pts = Array.isArray(studentAns) ? studentAns : [];
                            let hit = 0;
                            for (let hi = 0; hi < areas.length; hi++) {
                                const ar = areas[hi] || {};
                                for (let pti = 0; pti < pts.length; pti++) {
                                    const pt = pts[pti] || {};
                                    const px = Number(pt.x), py = Number(pt.y);
                                    if (!isNaN(px) && !isNaN(py) && inArea(px, py, ar)) { hit++; break; }
                                }
                            }
                            objectiveCorrect += hit / areas.length;
                        } else {
                            let hx = NaN, hy = NaN;
                            if (studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                                hx = Number(studentAns.x); hy = Number(studentAns.y);
                            }
                            if (!isNaN(hx) && !isNaN(hy)) {
                                for (let hj = 0; hj < areas.length; hj++) {
                                    if (inArea(hx, hy, areas[hj] || {})) { objectiveCorrect++; break; }
                                }
                            }
                        }
                    }
                }
            });

            const totalQuestions = objectiveTotal + essayTotal;
            const score = objectiveTotal > 0 ? Math.round((objectiveCorrect / objectiveTotal) * 100) : 0;
            ev.record.set("score", score);
            ev.record.set("correct", Math.floor(objectiveCorrect));
            ev.record.set("total", totalQuestions);
            ev.record.set("objectiveCorrect", Math.floor(objectiveCorrect));
            ev.record.set("objectiveTotal", objectiveTotal);
            ev.record.set("objectiveScore", score);
            console.log("[SECURITY_FIX] Skor dihitung ulang di server untuk attempt " + ev.record.id +
                " => " + score + " (" + Math.floor(objectiveCorrect) + "/" + totalQuestions + ")");
        } catch (err) {
            console.error("[SECURITY_FIX] recalc error:", err);
        }
    }
    // --- akhir helper lokal ---
    try {
        if (e.record.collection().name === "attempts") doRecalc(e);
    } catch (err) {
        console.error("[SECURITY_FIX] create hook error:", err);
    }
    e.next();
});

onRecordUpdateRequest((e) => {
    // --- helper lokal (duplikat dari create; wajib di dalam callback) ---
    function pj(v, fb) {
        try {
            if (v === null || v === undefined || v === "") return fb;
            if (typeof v === "string") return JSON.parse(v);
            if (typeof v === "object" && v !== null) {
                // PocketBase JSONRaw: ambil string mentah via .string()
                if (typeof v.string === "function") {
                    try { return JSON.parse(v.string()); } catch (e2) { return fb; }
                }
                return v;
            }
            return fb;
        } catch (x) { return fb; }
    }
    function authName(auth) {
        if (!auth) return "";
        try {
            const c = auth.collection();
            if (c && c.name) return c.name;
        } catch (x) {}
        return "";
    }
    function normShort(raw, cs) {
        if (raw === null || raw === undefined) return "";
        const FM = { "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅕": "1/5", "⅖": "2/5", "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8" };
        let s = String(raw).replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'");
        let out = "";
        for (let i = 0; i < s.length; i++) out += (FM[s.charAt(i)] || s.charAt(i));
        s = out.replace(/['’‘`ʼʻˈ′]/g, "").replace(/(\d)\s*\/\s*(\d)/g, "$1/$2").replace(/\s+/g, " ").trim().replace(/^[.,;:!?"“”„]+|[.,;:!?"“”„]+$/g, "").trim();
        return cs ? s : s.toLowerCase();
    }
    function splitAlts(raw) {
        if (Array.isArray(raw)) {
            const out = [];
            for (let i = 0; i < raw.length; i++) {
                const sub = splitAlts(String(raw[i] || ""));
                for (let j = 0; j < sub.length; j++) out.push(sub[j]);
            }
            return out;
        }
        const txt = String(raw || "").trim();
        if (!txt) return [];
        const parts = [];
        let cur = "";
        for (let i = 0; i < txt.length; i++) {
            const ch = txt.charAt(i);
            const pD = i > 0 && txt.charAt(i - 1) >= "0" && txt.charAt(i - 1) <= "9";
            const nD = i + 1 < txt.length && txt.charAt(i + 1) >= "0" && txt.charAt(i + 1) <= "9";
            if (ch === ";" || ch === "|" || (ch === "," && !(pD && nD))) {
                if (cur.trim()) parts.push(cur.trim());
                cur = "";
            } else cur += ch;
        }
        if (cur.trim()) parts.push(cur.trim());
        return parts;
    }
    function matchShort(givenRaw, expectedRaw, cs) {
        const g = normShort(givenRaw, cs);
        if (!g) return false;
        const alts = splitAlts(expectedRaw);
        if (typeof expectedRaw === "string" && expectedRaw.trim() && alts.indexOf(expectedRaw.trim()) === -1) alts.unshift(expectedRaw.trim());
        for (let i = 0; i < alts.length; i++) {
            const e = normShort(alts[i], cs);
            if (e && g === e) return true;
        }
        return false;
    }
    function doRecalc(ev) {
        const TYPE_MAP = {
            "multiple_choice": "pilihan_ganda", "pilihan_ganda": "pilihan_ganda",
            "complex_multiple_choice": "pilihan_ganda_kompleks", "complex_choice": "pilihan_ganda_kompleks",
            "pilihan_ganda_kompleks": "pilihan_ganda_kompleks",
            "short_answer": "isian_singkat", "isian_singkat": "isian_singkat",
            "essay": "uraian", "uraian": "uraian",
            "true_false": "benar_salah", "benar_salah": "benar_salah",
            "matching": "menjodohkan", "menjodohkan": "menjodohkan",
            "ordering": "urutkan", "sequence": "urutkan", "urutkan": "urutkan",
            "drag_drop": "urutkan",
            "klasifikasi": "klasifikasi",
            "hotspot": "hotspot",
            "isian_rumpang": "isian_rumpang", "cloze": "isian_rumpang",
            "matriks": "matriks"
        };
        try {
            let auth = null;
            try { if (ev.requestInfo && ev.requestInfo.auth) auth = ev.requestInfo.auth; } catch (x) {}
            const aname = authName(auth);
            if (aname === "_superusers" || aname === "users") return;
            if (ev.record.getString("status") !== "finished") return;

            const answers = pj(ev.record.get("answers"), null);
            if (!answers || typeof answers !== "object") return;

            const roomId = ev.record.getString("examRoomId");
            if (!roomId || !/^[a-zA-Z0-9]+$/.test(roomId)) return;

            let examId = "";
            try {
                const room = $app.findRecordById("exam_rooms", roomId);
                if (room) examId = room.getString("examId");
            } catch (x) { return; }
            if (!examId || !/^[a-zA-Z0-9]+$/.test(examId)) return;

            let questions = [];
            try {
                questions = $app.findRecordsByFilter("questions", "examId = '" + examId + "'", "order,created", 0, 0);
            } catch (x) { return; }
            if (!questions || questions.length === 0) return;

            let objectiveCorrect = 0, objectiveTotal = 0, essayTotal = 0;
            questions.forEach((q) => {
                const rawField = q.getString("field") || q.getString("type") || "multiple_choice";
                const t = TYPE_MAP[rawField] || "pilihan_ganda";
                if (t === "uraian") { essayTotal++; return; }
                objectiveTotal++;
                const studentAns = answers[q.id];
                if (studentAns === undefined || studentAns === null || studentAns === "") return;
                const options = pj(q.get("options"), {});
                if (t === "isian_singkat") {
                    const expected = String(q.getString("answerKey") || q.getString("correctAnswer") || "");
                    if (matchShort(studentAns, expected, false)) objectiveCorrect++;
                } else if (t === "pilihan_ganda") {
                    if (options[studentAns] && options[studentAns].isCorrect === true) objectiveCorrect++;
                } else if (t === "benar_salah") {
                    if (options.statements && Array.isArray(options.statements)) {
                        // format pernyataan: options.statements=[{id, answer:"benar"/"salah"}]
                        // jawaban siswa: {"1":"benar","2":"salah",...}
                        let stCount = 0, stCorr = 0;
                        for (let si = 0; si < options.statements.length; si++) {
                            const st = options.statements[si] || {};
                            const sid = String(st.id != null ? st.id : "");
                            if (!sid) continue;
                            stCount++;
                            const expected = String(st.answer || "").toLowerCase();
                            const given = String((typeof studentAns === "object" && studentAns !== null ? studentAns[sid] : "") || "").toLowerCase();
                            if (given === expected) stCorr++;
                        }
                        if (stCount > 0) objectiveCorrect += (stCorr / stCount);
                    } else if (typeof studentAns === "object" && studentAns !== null) {
                        let stCount = 0, stCorr = 0;
                        const okeys = Object.keys(options);
                        for (let i = 0; i < okeys.length; i++) {
                            const k = okeys[i];
                            stCount++;
                            const expected = (options[k].answer || options[k].isCorrect ? "benar" : "salah").toLowerCase();
                            const given = String(studentAns[k] || "").toLowerCase();
                            if (given === expected) stCorr++;
                        }
                        if (stCount > 0) objectiveCorrect += (stCorr / stCount);
                    } else { const _ck = Object.keys(options).find(k => String(k).toLowerCase() === String(studentAns).toLowerCase()); if (_ck && options[_ck] && options[_ck].isCorrect === true) {
                        objectiveCorrect++;
                    }
                    }
                } else if (t === "pilihan_ganda_kompleks") {
                    const ckeys = Object.keys(options)
                        .filter((k) => options[k] && options[k].isCorrect === true)
                        .map((k) => String(k).toLowerCase());
                    const chosen = Array.isArray(studentAns)
                        ? studentAns.map((k) => String(k).toLowerCase())
                        : [String(studentAns).toLowerCase()];
                    const okC = chosen.filter((k) => ckeys.indexOf(k) !== -1).length;
                    const badC = chosen.filter((k) => ckeys.indexOf(k) === -1).length;
                    if (ckeys.length > 0) objectiveCorrect += Math.max(0, okC - badC) / ckeys.length;
                } else if (t === "menjodohkan") {
                    const pairs = options.pairs || [];
                    if (pairs.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                        let pairCorrect = 0;
                        for (let pi = 0; pi < pairs.length; pi++) {
                            const p = pairs[pi] || {};
                            const pid = String(p.id != null ? p.id : "");
                            if (!pid) continue;
                            if (String(studentAns[pid] != null ? studentAns[pid] : "") === String(p.right != null ? p.right : "")) pairCorrect++;
                        }
                        objectiveCorrect += pairCorrect / pairs.length;
                    }
                } else if (t === "urutkan" || t === "drag_drop") {
                    const items = options.items || [];
                    const co = [];
                    for (let ii = 0; ii < items.length; ii++) {
                        const it = items[ii] || {};
                        co.push(String(it.id != null ? it.id : ""));
                    }
                    const sarr = Array.isArray(studentAns) ? studentAns.map(function (v) { return String(v); }) : [];
                    if (co.length > 0 && sarr.length === co.length) {
                        let allOk = true;
                        for (let vi = 0; vi < co.length; vi++) { if (sarr[vi] !== co[vi]) { allOk = false; break; } }
                        if (allOk) objectiveCorrect++;
                    }
                } else if (t === "klasifikasi" || t === "matriks") {
                    // klasifikasi/matriks: options.statements=[{id, text, answer}]
                    // jawaban siswa: {statementId: categoryId/columnId}
                    const kstmts = options.statements || [];
                    if (kstmts.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                        let kCorr = 0;
                        for (let ki = 0; ki < kstmts.length; ki++) {
                            const kst = kstmts[ki] || {};
                            const ksid = String(kst.id != null ? kst.id : "");
                            if (!ksid) continue;
                            if (String(studentAns[ksid] != null ? studentAns[ksid] : "") === String(kst.answer != null ? kst.answer : "")) kCorr++;
                        }
                        objectiveCorrect += kCorr / kstmts.length;
                    }
                } else if (t === "isian_rumpang") {
                    // isian_rumpang: options.blanks=[{id, answers:[...], caseSensitive}]
                    // jawaban siswa: {blankId: "teks"}
                    const blanks = options.blanks || [];
                    if (blanks.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                        let bCorr = 0;
                        for (let bi = 0; bi < blanks.length; bi++) {
                            const bl = blanks[bi] || {};
                            const bid = String(bl.id != null ? bl.id : "");
                            if (!bid) continue;
                            const givenRaw = studentAns[bid] != null ? studentAns[bid] : "";
                            const cs = bl.caseSensitive === true;
                            if (!normShort(givenRaw, cs)) continue;
                            const acc = Array.isArray(bl.answers) ? bl.answers : (bl.answers != null ? [bl.answers] : []);
                            if (matchShort(givenRaw, acc, cs)) bCorr++;
                        }
                        objectiveCorrect += bCorr / blanks.length;
                    }
                } else if (t === "hotspot") {
                    // hotspot: options.areas=[{id, x, y, w, h}] (koordinat %)
                    // mode "any": jawaban {x, y}; mode "all": jawaban [{x,y}, ...]
                    const areas = options.areas || [];
                    if (areas.length > 0) {
                        const inArea = function (px, py, ar) {
                            const ax = Number(ar.x), ay = Number(ar.y), aw = Number(ar.w), ah = Number(ar.h);
                            if (isNaN(ax) || isNaN(ay) || isNaN(aw) || isNaN(ah)) return false;
                            return px >= ax && px <= ax + aw && py >= ay && py <= ay + ah;
                        };
                        const hmode = String(options.mode || "any").toLowerCase();
                        if (hmode === "all") {
                            const pts = Array.isArray(studentAns) ? studentAns : [];
                            let hit = 0;
                            for (let hi = 0; hi < areas.length; hi++) {
                                const ar = areas[hi] || {};
                                for (let pti = 0; pti < pts.length; pti++) {
                                    const pt = pts[pti] || {};
                                    const px = Number(pt.x), py = Number(pt.y);
                                    if (!isNaN(px) && !isNaN(py) && inArea(px, py, ar)) { hit++; break; }
                                }
                            }
                            objectiveCorrect += hit / areas.length;
                        } else {
                            let hx = NaN, hy = NaN;
                            if (studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                                hx = Number(studentAns.x); hy = Number(studentAns.y);
                            }
                            if (!isNaN(hx) && !isNaN(hy)) {
                                for (let hj = 0; hj < areas.length; hj++) {
                                    if (inArea(hx, hy, areas[hj] || {})) { objectiveCorrect++; break; }
                                }
                            }
                        }
                    }
                }
            });

            const totalQuestions = objectiveTotal + essayTotal;
            const score = objectiveTotal > 0 ? Math.round((objectiveCorrect / objectiveTotal) * 100) : 0;
            ev.record.set("score", score);
            ev.record.set("correct", Math.floor(objectiveCorrect));
            ev.record.set("total", totalQuestions);
            try {
                const colFields = ev.record.collection().fields;
                if (colFields && colFields.getByName("objectiveCorrect")) ev.record.set("objectiveCorrect", Math.floor(objectiveCorrect));
                if (colFields && colFields.getByName("objectiveTotal")) ev.record.set("objectiveTotal", objectiveTotal);
                if (colFields && colFields.getByName("objectiveScore")) ev.record.set("objectiveScore", score);
            } catch (_) {}
            console.log("[SECURITY_FIX] Skor dihitung ulang di server untuk attempt " + ev.record.id +
                " => " + score + " (" + Math.floor(objectiveCorrect) + "/" + totalQuestions + ")");
        } catch (err) {
            console.error("[SECURITY_FIX] recalc error:", err);
        }
    }
    // --- akhir helper lokal ---
    // --- 3a, 3b, 3c: SUDAH DIPINDAHKAN KE GO NATIVE (pb-native) ---
    // Logika delta merge (__delta:true), lock & stale revision check, serta kalkulasi answeredCount
    // kini dieksekusi secara paralel & instan (< 1ms) di binary Go native (pb-native/main.go).
    // --- Recalc skor jalur UPDATE juga sudah di Go native ---
    // doRecalc untuk update attempts TIDAK lagi dipanggil di sini:
    // recalcAttemptScoreNative (pb-native/main.go) menghitung skor submit
    // di lapisan Go, dan retry submit yang identik dijawab native dari
    // record tersimpan (idempoten) tanpa recalc sama sekali. Alasan:
    // recalc goja per submit adalah biaya per-request terberat pada
    // gelombang submit dan terpicu berulang oleh retry klien (spiral
    // timeout->retry->recalc, run storm5000-fixed). Definisi doRecalc di
    // atas dipertahankan HANYA sebagai referensi logika yang diport;
    // jalur CREATE memakai salinannya sendiri dan tetap aktif.
    // PENTING: hook ini wajib dirilis bersama binary pb-native baru —
    // binary lama + hook ini = tidak ada recalc sama sekali di jalur update.
    e.next();
});

// ---------- 5: verifikasi PIN/token ruangan di server ----------
routerAdd("POST", "/api/verify-pin", (c) => {
    // rate-limit sederhana: maks 20x/menit per IP (disimpan di memori proses)
    let store = null;
    try {
        store = globalThis.__pinAttempts || (globalThis.__pinAttempts = {});
    } catch (x) { store = {}; }
    try {
        const info = c.requestInfo();
        let ip = "unknown";
        try {
            const hdrs = info.headers || {};
            const fwd = (hdrs["X-Forwarded-For"] || hdrs["x-forwarded-for"] || "").toString();
            ip = fwd.split(",")[0].trim() || "unknown";
        } catch (x) {}

        const now = Date.now();
        const bucket = (store[ip] || []).filter((t) => now - t < 60000);
        if (bucket.length >= 20) {
            return c.json(429, { ok: false, error: "Terlalu banyak percobaan, coba lagi sebentar." });
        }
        bucket.push(now);
        store[ip] = bucket;

        const body = info.body || {};
        const pin = ((body["pin"] || body["token"]) || "").toString().trim();

        let expected = "";
        try {
            const s = $app.findFirstRecordByFilter("settings", "id != ''");
            if (s) expected = s.getString("universal_token");
        } catch (x) {}

        const ok = pin !== "" && expected !== "" && pin === expected;
        return c.json(200, { ok: ok });
    } catch (err) {
        return c.json(500, { ok: false, error: String((err && err.message) || err) });
    }
});

console.log("[SECURITY_FIX] hook loaded: strip kunci jawaban, strip AI key, skoring server-side, verify-pin");
