/* =========================================================
   🚀 SYSTEM MASTER MAINTENANCE (OPTIMIZED & BULLETPROOF)
   Fungsi: Auto-Finish & Score, Offline Cleanup, & Token Universal
   ========================================================= */

// 🕒 1. PEMBERSIHAN STATUS OFFLINE (Setiap 2 Menit)
cronAdd("cleanupOfflineStudents", "*/2 * * * *", () => {
    try {
        const expiredTime = new Date(Date.now() - 5 * 60000).toISOString();
        $app.db().newQuery("UPDATE attempts SET isOnline = 0 WHERE status = 'ongoing' AND lastHeartbeat < {:expiredTime}")
            .bind({ expiredTime: expiredTime })
            .execute();
    } catch (e) {
        console.error("[CRON OFFLINE CLEANUP ERROR]:", e);
    }
});

// 🕒 2. AUTO-FINISH & AUTO-SCORE KETIKA TIMER HABIS (Setiap 1 Menit)
cronAdd("autoFinishAndScore", "* * * * *", () => {
    try {
        // PocketBase JS VM membutuhkan DynamicModel pointer untuk query.all()
        const expiredRow = new DynamicModel({
            id: "",
            examRoomId: "",
            status: "",
            startedAt: "",
            created: "",
            duration: 0
        });
        const expired = arrayOf(expiredRow);

        $app.db().newQuery(`
            SELECT a.id, a.examRoomId, a.status, a.startedAt, a.created, COALESCE(r.duration, 60) as duration
            FROM attempts a
            LEFT JOIN exam_rooms r ON a.examRoomId = r.id
            WHERE (a.status = 'ongoing' OR a.status = 'LOCKED')
              AND (
                -- 1. Attempt tanpa ruangan / ruangan dihapus (kadaluarsa > 1 jam)
                (r.id IS NULL AND datetime(COALESCE(NULLIF(a.startedAt, ''), a.created), '+60 minutes') < datetime('now'))
                -- 2. Timer durasi pengerjaan siswa habis
                OR (r.id IS NOT NULL AND datetime(COALESCE(NULLIF(a.startedAt, ''), a.created), '+' || COALESCE(r.duration, 60) || ' minutes') < datetime('now'))
                -- 3. Ruangan telah dinonaktifkan atau diarsipkan
                OR r.status = 'archive'
                OR r.isActive = 0
              )
        `).all(expired);

        if (expired.length === 0) return;

        console.log("[AUTO-FINISH] Menemukan " + expired.length + " ujian siswa yang waktunya habis. Memproses...");

        const typeMap = {
            "multiple_choice": "pilihan_ganda",
            "pilihan_ganda": "pilihan_ganda",
            "complex_multiple_choice": "pilihan_ganda_kompleks",
            "complex_choice": "pilihan_ganda_kompleks",
            "pilihan_ganda_kompleks": "pilihan_ganda_kompleks",
            "short_answer": "isian_singkat",
            "isian_singkat": "isian_singkat",
            "essay": "uraian",
            "uraian": "uraian",
            "true_false": "benar_salah",
            "benar_salah": "benar_salah",
            "matching": "menjodohkan",
            "menjodohkan": "menjodohkan",
            "ordering": "urutkan",
            "sequence": "urutkan",
            "urutkan": "urutkan",
            "drag_drop": "urutkan",
            "klasifikasi": "klasifikasi",
            "matriks": "matriks",
            "isian_rumpang": "isian_rumpang",
            "cloze": "isian_rumpang",
            "hotspot": "hotspot"
        };

        const normShort = function (raw, cs) {
            if (raw === null || raw === undefined) return "";
            const FM = { "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4", "⅕": "1/5", "⅖": "2/5", "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6", "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8" };
            let s = String(raw).replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;|&rsquo;|&lsquo;/gi, "'");
            let out = "";
            for (let i = 0; i < s.length; i++) out += (FM[s.charAt(i)] || s.charAt(i));
            s = out.replace(/['’‘`ʼʻˈ′]/g, "").replace(/(\d)\s*\/\s*(\d)/g, "$1/$2").replace(/\s+/g, " ").trim().replace(/^[.,;:!?"“”„]+|[.,;:!?"“”„]+$/g, "").trim();
            return cs ? s : s.toLowerCase();
        };
        const splitAlts = function (raw) {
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
        };
        const matchShort = function (givenRaw, expectedRaw, cs) {
            const g = normShort(givenRaw, cs);
            if (!g) return false;
            const alts = splitAlts(expectedRaw);
            if (typeof expectedRaw === "string" && expectedRaw.trim() && alts.indexOf(expectedRaw.trim()) === -1) alts.unshift(expectedRaw.trim());
            for (let i = 0; i < alts.length; i++) {
                const e = normShort(alts[i], cs);
                if (e && g === e) return true;
            }
            return false;
        };

        const roomsCache = {};
        const questionsCache = {};

        expired.forEach(row => {
            try {
                const att = $app.findRecordById("attempts", row.id);
                if (!att) return;

                const roomId = row.examRoomId;
                let room = null;
                if (roomId) {
                    room = roomsCache[roomId];
                    if (room === undefined) {
                        try {
                            room = $app.findRecordById("exam_rooms", roomId);
                            roomsCache[roomId] = room;
                        } catch (e) {
                            roomsCache[roomId] = null;
                        }
                    }
                }

                let questions = [];
                if (room) {
                    const examId = room.getString("examId");
                    questions = questionsCache[examId];
                    if (questions === undefined) {
                        try {
                            questions = $app.findRecordsByFilter("questions", "examId = '" + examId + "'", "order,created", 0, 0);
                            questionsCache[examId] = questions;
                        } catch (e) {
                            questionsCache[examId] = [];
                        }
                    }
                }

                // Parse jawaban siswa dari JSON string
                let answers = {};
                try {
                    const rawAnswers = att.getString("answers");
                    if (rawAnswers) answers = JSON.parse(rawAnswers);
                } catch (pe) {
                    answers = {};
                }

                let objectiveCorrect = 0;
                let objectiveTotal = 0;
                let essayTotal = 0;

                questions.forEach(q => {
                    const rawField = q.getString("field") || q.getString("type") || "multiple_choice";
                    const t = typeMap[rawField] || "pilihan_ganda";

                    if (t === "uraian") {
                        essayTotal++;
                        return;
                    }
                    objectiveTotal++;

                    const studentAns = answers[q.id];
                    if (studentAns === undefined || studentAns === null || studentAns === "") return;

                    let options = {};
                    try {
                        const rawOpt = q.getString("options");
                        if (rawOpt) options = JSON.parse(rawOpt);
                    } catch (oe) {
                        options = {};
                    }

                    if (t === "pilihan_ganda") {
                        if (options[studentAns] && options[studentAns].isCorrect === true) {
                            objectiveCorrect++;
                        }
                    } else if (t === "benar_salah") {
                        if (options.statements && Array.isArray(options.statements)) {
                            let stCount = 0;
                            let stCorr = 0;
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
                            let stCount = 0;
                            let stCorr = 0;
                            Object.keys(options).forEach(k => {
                                stCount++;
                                const expected = (options[k].answer || options[k].isCorrect ? "benar" : "salah").toLowerCase();
                                const given = String(studentAns[k] || "").toLowerCase();
                                if (given === expected) stCorr++;
                            });
                            if (stCount > 0) objectiveCorrect += (stCorr / stCount);
                        } else if (options[studentAns] && options[studentAns].isCorrect === true) {
                            objectiveCorrect++;
                        }
                    } else if (t === "pilihan_ganda_kompleks") {
                        const correctKeys = Object.keys(options)
                            .filter(k => options[k] && options[k].isCorrect === true)
                            .map(k => String(k).toLowerCase());
                        const chosenKeys = Array.isArray(studentAns)
                            ? studentAns.map(k => String(k).toLowerCase())
                            : [String(studentAns).toLowerCase()];

                        const correctChosen = chosenKeys.filter(k => correctKeys.includes(k));
                        const wrongChosen = chosenKeys.filter(k => !correctKeys.includes(k));
                        if (correctKeys.length > 0) {
                            const itemScore = Math.max(0, correctChosen.length - wrongChosen.length) / correctKeys.length;
                            objectiveCorrect += itemScore;
                        }
                    } else if (t === "isian_singkat") {
                        const expected = String(q.getString("answerKey") || q.getString("correctAnswer") || "");
                        if (matchShort(studentAns, expected, false)) objectiveCorrect++;
                    } else if (t === "menjodohkan") {
                        const pairs = options.pairs || [];
                        if (pairs.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                            let pairCorrect = 0;
                            for (let pi = 0; pi < pairs.length; pi++) {
                                const p = pairs[pi] || {};
                                const pid = String(p.id != null ? p.id : "");
                                if (pid && String(studentAns[pid] != null ? studentAns[pid] : "") === String(p.right != null ? p.right : "")) pairCorrect++;
                            }
                            objectiveCorrect += pairCorrect / pairs.length;
                        }
                    } else if (t === "urutkan") {
                        const items = options.items || [];
                        const co = items.map(function (it) { return String((it && it.id) != null ? it.id : ""); });
                        const sarr = Array.isArray(studentAns) ? studentAns.map(function (v) { return String(v); }) : [];
                        if (co.length > 0 && sarr.length === co.length && co.every(function (v, idx) { return sarr[idx] === v; })) objectiveCorrect++;
                    } else if (t === "klasifikasi" || t === "matriks") {
                        const kstmts = options.statements || [];
                        if (kstmts.length > 0 && studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                            let kCorr = 0;
                            for (let ki = 0; ki < kstmts.length; ki++) {
                                const kst = kstmts[ki] || {};
                                const ksid = String(kst.id != null ? kst.id : "");
                                if (ksid && String(studentAns[ksid] != null ? studentAns[ksid] : "") === String(kst.answer != null ? kst.answer : "")) kCorr++;
                            }
                            objectiveCorrect += kCorr / kstmts.length;
                        }
                    } else if (t === "isian_rumpang") {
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
                            } else if (studentAns !== null && typeof studentAns === "object" && !Array.isArray(studentAns)) {
                                const hx = Number(studentAns.x), hy = Number(studentAns.y);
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

                // Hitung usedTime berdasarkan startedAt
                let usedTime = row.duration * 60;
                const startStr = att.getString("startedAt") || att.getString("created");
                if (startStr) {
                    const diffSec = Math.floor((Date.now() - new Date(startStr).getTime()) / 1000);
                    if (diffSec > 0) usedTime = Math.min(diffSec, row.duration * 60);
                }

                att.set("status", "finished");
                att.set("score", score);
                att.set("correct", Math.floor(objectiveCorrect));
                att.set("total", totalQuestions);
                att.set("usedTime", usedTime);
                att.set("submittedAt", new Date().toISOString());
                att.set("isOnline", false);
                $app.save(att);

                console.log("[AUTO-FINISH] Selesai: Attempt ID " + row.id + " | Nilai: " + score + " (" + Math.floor(objectiveCorrect) + "/" + totalQuestions + ")");
            } catch (rowErr) {
                console.error("[AUTO-FINISH ROW ERROR] ID " + row.id + ":", rowErr);
            }
        });
    } catch (e) {
        console.error("[AUTO-FINISH CRON ERROR]:", e);
    }
});

// 🕒 3. ROTASI TOKEN UNIVERSAL (Setiap 10 Menit)
cronAdd("rotateUniversalToken", "*/10 * * * *", () => {
    try {
        const MIN_ROTATE_AGE_MS = 9 * 60 * 1000 + 30 * 1000;
        function parseUpdatedMs(raw) {
            if (!raw) return NaN;
            const s = String(raw).trim();
            const iso = (s.indexOf("T") === -1 && s.indexOf(" ") !== -1) ? s.replace(" ", "T") : s;
            return Date.parse(iso);
        }

        let rotatedToken = "";
        $app.runInTransaction((txApp) => {
            const list = txApp.findRecordsByFilter("settings", "1=1", "+created", 1, 0);
            if (!list || list.length === 0) return;
            const settings = list[0];

            // Cek apakah ada ruangan ujian yang sedang aktif
            let hasActiveRooms = false;
            try {
                const activeRooms = txApp.findRecordsByFilter("exam_rooms", "status != 'archive' && isActive != false", "", 1, 0);
                hasActiveRooms = activeRooms && activeRooms.length > 0;
            } catch (re) {}

            const currentToken = settings.getString("universal_token");
            // Jika tidak ada ujian aktif dan sudah ada token, lewati agar hemat disk I/O
            if (!hasActiveRooms && currentToken && currentToken.length === 6) {
                return;
            }

            // Jangan timpa token bila baru saja dirotasi (< 9m 30s), misal oleh trigger klien
            const prevUpdatedMs = parseUpdatedMs(settings.getString("universal_token_updated_at"));
            if (currentToken && currentToken.length === 6 && !isNaN(prevUpdatedMs)) {
                const ageMs = Date.now() - prevUpdatedMs;
                if (ageMs >= 0 && ageMs < MIN_ROTATE_AGE_MS) {
                    return;
                }
            }

            const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
            let token = "";
            for (let i = 0; i < 6; i++) token += chars.charAt(Math.floor(Math.random() * chars.length));

            settings.set("universal_token", token);
            settings.set("universal_token_updated_at", new Date().toISOString());
            txApp.save(settings);
            rotatedToken = token;
        });

        if (rotatedToken) {
            console.log("[CRON TOKEN] Token universal berhasil dirotasi:", rotatedToken);
        }
    } catch (e) {
        console.error("[CRON TOKEN ROTATION ERROR]:", e);
    }
});

// 🔄 ENDPOINT ROTASI TOKEN UNIVERSAL ON-DEMAND (Idempoten per 9m30s kecuali force=1)
["POST", "GET"].forEach((method) => {
    routerAdd(method, "/api/rotate-token", (c) => {
        try {
            try { c.setResponseHeader("Cache-Control", "no-store"); } catch (_) {}

            const MIN_ROTATE_AGE_MS = 9 * 60 * 1000 + 30 * 1000;
            function parseUpdatedMs(raw) {
                if (!raw) return NaN;
                const s = String(raw).trim();
                const iso = (s.indexOf("T") === -1 && s.indexOf(" ") !== -1) ? s.replace(" ", "T") : s;
                return Date.parse(iso);
            }

            let force = false;
            try {
                const info = c.requestInfo();
                const qForce = String((info && info.query && info.query["force"]) || "").toLowerCase();
                const bForce = !!(info && info.body && info.body["force"] === true);
                force = bForce || qForce === "1" || qForce === "true";
            } catch (_) {}

            let notFound = false;
            let outToken = "";
            let outUpdatedAt = "";
            let didRotate = false;

            $app.runInTransaction((txApp) => {
                const list = txApp.findRecordsByFilter("settings", "1=1", "+created", 1, 0);
                if (!list || list.length === 0) {
                    notFound = true;
                    return;
                }
                const settings = list[0];
                const prevToken = settings.getString("universal_token") || "";
                const prevUpdatedStr = settings.getString("universal_token_updated_at") || settings.getString("updated") || "";
                const prevUpdatedMs = parseUpdatedMs(prevUpdatedStr);

                if (!force && prevToken.length === 6 && !isNaN(prevUpdatedMs)) {
                    const ageMs = Date.now() - prevUpdatedMs;
                    if (ageMs >= 0 && ageMs < MIN_ROTATE_AGE_MS) {
                        outToken = prevToken;
                        outUpdatedAt = prevUpdatedStr;
                        didRotate = false;
                        return;
                    }
                }

                const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
                let token = "";
                for (let i = 0; i < 6; i++) token += chars.charAt(Math.floor(Math.random() * chars.length));

                const now = new Date().toISOString();
                settings.set("universal_token", token);
                settings.set("universal_token_updated_at", now);
                txApp.save(settings);

                outToken = token;
                outUpdatedAt = now;
                didRotate = true;
            });

            if (notFound) {
                return c.json(404, { ok: false, error: "Settings tidak ditemukan" });
            }

            return c.json(200, { ok: true, token: outToken, updated_at: outUpdatedAt, rotated: didRotate });
        } catch (err) {
            return c.json(500, { ok: false, error: String((err && err.message) || err) });
        }
    });
});

// 🕒 4. PENGARSIPAN OTOMATIS (Setiap jam 3 pagi)
cronAdd("autoArchive", "0 3 * * *", () => {
    try {
        const yesterday = new Date(Date.now() - 24 * 60 * 60000).toISOString();
        $app.db().newQuery("UPDATE exam_rooms SET status = 'archive' WHERE status != 'archive' AND (endTime < {:yesterday} OR end_time < {:yesterday})")
            .bind({ yesterday: yesterday })
            .execute();
        console.log("[CRON AUTO-ARCHIVE] Pengarsipan otomatis ruangan kadaluarsa selesai.");
    } catch (e) {
        console.error("[CRON AUTO-ARCHIVE ERROR]:", e);
    }
});

console.log("🚀 System Master Maintenance Optimized & Verified!");