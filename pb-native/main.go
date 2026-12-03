// pb-examku: PocketBase v0.36.9 dengan endpoint auth native Go (paralel).
//
// Fast login untuk siswa — alternatif ringan pengganti bcrypt.
// POST /api/fast-login { username, password }
// Verifikasi: SHA-256(pepper + username + password) vs field fastHash.
// Pepper dari env FAST_LOGIN_PEPPER (disarankan) atau file
// <dataDir>/../fastlogin_pepper.key (auto-generate via crypto/rand).
// Rate limit: 20/menit per-akun + 2000/menit per-IP (ramah NAT sekolah).
// HANYA untuk collection "students".
//
// Login kartu ujian juga native: POST /api/student/exam-login
// { username|nisn, password } — verifikasi examPassword plain vs record
// siswa (examUsername || username || examNumber), terbitkan token auth.
// Plus POST /api/student/generate-exam-credentials untuk generate massal
// kredensial kartu. Keduanya menggantikan pb_hooks/student_exam_login.pb.js
// yang serial (goja) dan kolaps pada badai login (LT43: 2.155/2.500 gagal
// di tahap attempt, instance OOM). Versi Go ini paralel penuh.
package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"hash/fnv"
	"log"
	"math"
	"math/big"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"strconv"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/plugins/jsvm"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/router"
	"github.com/pocketbase/pocketbase/tools/types"
)

// ---------------------------------------------------------------------------
// Rate limiter (thread-safe)
// ---------------------------------------------------------------------------

type rlEntry struct {
	n int
	t time.Time
}

type rateLimiter struct {
	mu      sync.Mutex
	entries map[string]*rlEntry
	max     int
}

func newRateLimiter(max int) *rateLimiter {
	return &rateLimiter{entries: make(map[string]*rlEntry), max: max}
}

// allow mencatat 1 hit dan mengembalikan false jika melebihi batas.
func (r *rateLimiter) allow(key string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	now := time.Now()
	e, ok := r.entries[key]
	if !ok || now.Sub(e.t) > time.Minute {
		e = &rlEntry{n: 0, t: now}
		r.entries[key] = e
	}
	e.n++
	return e.n <= r.max
}

func getEnvInt(key string, def int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return def
}

var (
	rlUser = newRateLimiter(getEnvInt("FAST_LOGIN_RL_USER", 20)) // per-username: cegah brute force 1 akun
	// rlIP dihapus — lihat NOTE di handler login
)

// ---------------------------------------------------------------------------
// Pepper
// ---------------------------------------------------------------------------

var (
	pepperOnce sync.Once
	pepperVal  string
)

func getPepper(app *pocketbase.PocketBase) string {
	pepperOnce.Do(func() {
		if p := os.Getenv("FAST_LOGIN_PEPPER"); p != "" {
			pepperVal = p
			return
		}
		dataDir := app.DataDir()
		pepperFile := filepath.Join(filepath.Dir(dataDir), "fastlogin_pepper.key")
		if b, err := os.ReadFile(pepperFile); err == nil {
			if s := strings.TrimSpace(string(b)); len(s) >= 32 {
				pepperVal = s
				return
			}
		}
		// Auto-generate dengan crypto/rand (non-blocking, tidak seperti
		// $os.readFile("/dev/urandom") di goja yang hang tanpa EOF).
		b := make([]byte, 32)
		if _, err := rand.Read(b); err != nil {
			log.Println("[FAST_LOGIN] WARNING: pepper generated without CSPRNG, set FAST_LOGIN_PEPPER via env!")
		} else {
			log.Println("[FAST_LOGIN] WARNING: pepper auto-generated without env, set FAST_LOGIN_PEPPER via env for production!")
		}
		pepperVal = hex.EncodeToString(b)
		_ = os.WriteFile(pepperFile, []byte(pepperVal), 0600)
		log.Println("[FAST_LOGIN] pepper auto-generated:", pepperFile)
	})
	return pepperVal
}

func sha256Hex(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

func clientIP(e *core.RequestEvent) string {
	h := e.Request.Header
	ip := h.Get("X-Forwarded-For")
	if ip == "" {
		ip = h.Get("X-Real-Ip")
	}
	if i := strings.Index(ip, ","); i >= 0 {
		ip = ip[:i]
	}
	ip = strings.TrimSpace(ip)
	if ip == "" {
		ip = "unknown"
		// fallback ke RemoteAddr tanpa port
		if ra := e.Request.RemoteAddr; ra != "" {
			if i := strings.LastIndex(ra, ":"); i >= 0 {
				ip = ra[:i]
			} else {
				ip = ra
			}
		}
	}
	return ip
}

// ---------------------------------------------------------------------------
// Penegakan "Wajib Exambro" di login SISWA (server-side)
// ---------------------------------------------------------------------------
// Guard frontend (ExambroGuard.tsx) hanya memblokir tampilan; endpoint login
// native sebelumnya tidak memeriksa klien sama sekali, jadi siswa bisa login
// dari browser biasa lewat API langsung. Di sini /api/fast-login dan
// /api/student/exam-login (keduanya khusus siswa) menolak User-Agent di luar
// allowlist bila settings tenant is_exambro_enabled = true.
// Login guru/staf lewat auth PocketBase standar TIDAK melewati handler ini.
//
// Daftar token HARUS konsisten dengan ALLOWED_USER_AGENTS di
// src/components/auth/ExambroGuard.tsx. Hasil verifikasi log login produksi
// (2026-12-01): satu-satunya UA Exambro asli yang beredar adalah
// "MosaExambro/2.0 (Android)"; SEB iOS memakai token "SEB/<versi>" dan SEB
// desktop "SafeExamBrowser". Token "wv" polos SENGAJA tidak diterima —
// semua WebView aplikasi lain (termasuk browser dalam aplikasi Instagram)
// memuat token itu; "seb" polos diganti "seb/" (format token SEB asli).

var exambroAllowedTokens = []string{
	"mosaexambro",
	"exambro",
	"exambrowser",
	"exambroandroid",
	"protected_exambro",
	"exambro_klas",
	"safeexambrowser",
	"seb/",
}

func uaAllowedExambro(ua string) bool {
	u := strings.ToLower(ua)
	// APK usang tetap ditolak walau memuat token exambro (samakan frontend).
	if strings.Contains(u, "mosaexambro/1.0") {
		return false
	}
	for _, t := range exambroAllowedTokens {
		if strings.Contains(u, t) {
			return true
		}
	}
	return false
}

var (
	exambroCacheMu  sync.Mutex
	exambroCacheVal bool
	exambroCacheAt  time.Time
	exambroCacheOK  bool
)

// exambroRequired membaca settings tenant (record pertama menurut created,
// sama seperti frontend) dengan cache 30 detik agar badai login tidak
// menambah query per request. Error dikembalikan agar pemanggil fail-open.
func exambroRequired(app *pocketbase.PocketBase) (bool, error) {
	exambroCacheMu.Lock()
	defer exambroCacheMu.Unlock()
	if exambroCacheOK && time.Since(exambroCacheAt) < 30*time.Second {
		return exambroCacheVal, nil
	}
	recs, err := app.FindRecordsByFilter("settings", "", "created", 1, 0)
	if err != nil {
		return false, err
	}
	val := false
	if len(recs) > 0 {
		val = recs[0].GetBool("is_exambro_enabled")
	}
	exambroCacheVal, exambroCacheAt, exambroCacheOK = val, time.Now(), true
	return val, nil
}

// exambroBlocked mengembalikan true bila login siswa ini harus ditolak:
// setting aktif DAN User-Agent tidak lolos allowlist. Kegagalan membaca
// settings bersifat fail-open (dicatat di log) agar glitch sesaat tidak
// mengunci siswa yang sah.
func exambroBlocked(app *pocketbase.PocketBase, e *core.RequestEvent) bool {
	req, err := exambroRequired(app)
	if err != nil {
		log.Println("[EXAMBRO_GATE] gagal baca settings, fail-open:", err)
		return false
	}
	if !req {
		return false
	}
	return !uaAllowedExambro(e.Request.Header.Get("User-Agent"))
}

const exambroBlockedMsg = "Login siswa wajib melalui aplikasi Exambro atau Safe Exam Browser (SEB). Akses dari browser biasa dinonaktifkan oleh sekolah."

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

func fastLoginHandler(app *pocketbase.PocketBase) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		e.Response.Header().Set("Access-Control-Allow-Origin", "*")
		e.Response.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
		e.Response.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")

		// Penegakan Wajib Exambro (server-side) — sebelum rate limit agar
		// request tertolak tidak memakan kuota percobaan akun.
		if exambroBlocked(app, e) {
			return e.JSON(http.StatusForbidden, map[string]string{"message": exambroBlockedMsg})
		}

		pepper := getPepper(app)
		if pepper == "" {
			return e.JSON(http.StatusInternalServerError, map[string]string{"message": "Fast login belum dikonfigurasi."})
		}

		var body struct {
			Username string `json:"username"`
			Identity string `json:"identity"`
			Password string `json:"password"`
		}
		_ = e.BindBody(&body) // body boleh kosong; validasi di bawah
		username := strings.TrimSpace(body.Username)
		if username == "" {
			username = strings.TrimSpace(body.Identity)
		}
		password := body.Password

		// Rate limit sebelum validasi (seperti versi JS)
		rlKey := strings.ToLower(username)
		if rlKey == "" {
			rlKey = "-"
		}
		if !rlUser.allow(rlKey) {
			return e.JSON(429, map[string]string{"message": "Terlalu banyak percobaan untuk akun ini. Tunggu sebentar."})
		}
		// NOTE: IP-based limiter dihapus (opsi 3) — sekolah di belakang NAT
		// dengan ribuan siswa burst login akan kena blokir. Proteksi brute-force
		// cukup via per-user limiter (20/menit per username).

		if username == "" || password == "" {
			return e.JSON(http.StatusBadRequest, map[string]string{"message": "Username dan password wajib diisi."})
		}

		rec, err := app.FindFirstRecordByData("students", "username", username)
		if err != nil || rec == nil {
			return e.JSON(http.StatusBadRequest, map[string]string{"message": "Username atau password salah."})
		}

		stored := rec.GetString("fastHash")
		computed := sha256Hex(pepper + username + password)

		if stored == "" {
			// Belum punya fastHash: verifikasi via bcrypt, lalu migrasi otomatis
			if !rec.ValidatePassword(password) {
				return e.JSON(http.StatusBadRequest, map[string]string{"message": "Username atau password salah."})
			}
			rec.Set("fastHash", computed)
			if err := app.Save(rec); err != nil {
				log.Println("[FAST_LOGIN] gagal simpan fastHash:", err)
			}
		} else if subtle.ConstantTimeCompare([]byte(computed), []byte(stored)) != 1 {
			// fastHash tidak cocok: mungkin password baru diganti.
			// Coba verifikasi bcrypt sebagai fallback, lalu refresh fastHash.
			if !rec.ValidatePassword(password) {
				return e.JSON(http.StatusBadRequest, map[string]string{"message": "Username atau password salah."})
			}
			rec.Set("fastHash", computed)
			if err := app.Save(rec); err != nil {
				log.Println("[FAST_LOGIN] gagal simpan fastHash:", err)
			}
		}

		token, err := rec.NewAuthToken()
		if err != nil {
			return e.JSON(http.StatusInternalServerError, map[string]string{"message": "Gagal membuat token."})
		}

		// Strip field sensitif seperti versi JS
		out := rec.PublicExport()
		delete(out, "fastHash")
		delete(out, "password")
		delete(out, "tokenKey")

		return e.JSON(http.StatusOK, map[string]any{"token": token, "record": out})
	}
}

// ---------------------------------------------------------------------------
// Login kartu ujian (exam-login) + generate kredensial — native Go.
// Kontrak respons identik dengan hook JS lama agar frontend tidak berubah.
// ---------------------------------------------------------------------------

func setExamCORS(e *core.RequestEvent) {
	h := e.Response.Header()
	h.Set("Access-Control-Allow-Origin", "*")
	h.Set("Access-Control-Allow-Methods", "POST, OPTIONS")
	h.Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Token")
}

func examOptionsHandler(e *core.RequestEvent) error {
	setExamCORS(e)
	return e.NoContent(http.StatusNoContent)
}

// POST /api/student/exam-login { username|nisn, password }
// Siswa login dengan kredensial tercetak di kartu ujian (examUsername /
// username NISN / examNumber + examPassword plain), terhubung ke akun
// siswa sebenarnya tanpa password akun pribadi.
func examLoginHandler(app *pocketbase.PocketBase) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		setExamCORS(e)

		// Penegakan Wajib Exambro (server-side) untuk login kartu ujian.
		if exambroBlocked(app, e) {
			return e.JSON(http.StatusForbidden, map[string]any{
				"ok": false, "message": exambroBlockedMsg})
		}

		var body struct {
			Username string `json:"username"`
			Nisn     string `json:"nisn"`
			Password string `json:"password"`
		}
		_ = e.BindBody(&body) // body boleh kosong; validasi di bawah
		username := strings.TrimSpace(body.Username)
		if username == "" {
			username = strings.TrimSpace(body.Nisn)
		}
		password := strings.TrimSpace(body.Password)

		if username == "" || password == "" {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "Username dan Password ujian wajib diisi."})
		}

		student, err := app.FindFirstRecordByFilter(
			"students",
			"examUsername = {:u} || username = {:u} || examNumber = {:u}",
			dbx.Params{"u": username},
		)
		if err != nil || student == nil {
			return e.JSON(http.StatusNotFound, map[string]any{
				"ok": false, "message": "Akun peserta ujian tidak ditemukan."})
		}

		saved := student.GetString("examPassword")
		if saved == "" || subtle.ConstantTimeCompare([]byte(saved), []byte(password)) != 1 {
			return e.JSON(http.StatusUnauthorized, map[string]any{
				"ok": false, "message": "Kredensial ujian tidak cocok. Pastikan username dan password sesuai dengan yang tercetak di kartu ujian."})
		}

		token, err := student.NewAuthToken()
		if err != nil || token == "" {
			return e.JSON(http.StatusInternalServerError, map[string]any{
				"ok": false, "message": "Gagal membuat sesi login peserta ujian."})
		}

		// Samakan dengan fast-login: jangan bocorkan field sensitif.
		out := student.PublicExport()
		delete(out, "password")
		delete(out, "tokenKey")
		delete(out, "fastHash")

		return e.JSON(http.StatusOK, map[string]any{
			"ok": true, "token": token, "record": out, "examLogin": true})
	}
}

// POST /api/student/generate-exam-credentials { prefix?, studentIds?, onlyEmpty? }
// Generate / regenerate examUsername + examPassword massal dalam 1 transaksi.
func generateExamCredentialsHandler(app *pocketbase.PocketBase) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		setExamCORS(e)

		var body struct {
			Prefix     string   `json:"prefix"`
			StudentIDs []string `json:"studentIds"`
			OnlyEmpty  bool     `json:"onlyEmpty"`
		}
		_ = e.BindBody(&body)
		prefix := strings.ToUpper(strings.TrimSpace(body.Prefix))
		if prefix == "" {
			prefix = "TU"
		}

		query := "SELECT id, username FROM students WHERE 1=1"
		if body.OnlyEmpty {
			query += " AND (examUsername = '' OR examUsername IS NULL OR examPassword = '' OR examPassword IS NULL)"
		}

		type credRow struct {
			ID       string `db:"id"`
			Username string `db:"username"`
		}
		rows := []credRow{}
		if err := app.DB().NewQuery(query).All(&rows); err != nil {
			return e.JSON(http.StatusInternalServerError, map[string]any{
				"ok": false, "message": "Gagal menghasilkan kredensial ujian: " + err.Error()})
		}

		targets := rows
		if len(body.StudentIDs) > 0 {
			set := make(map[string]bool, len(body.StudentIDs))
			for _, id := range body.StudentIDs {
				set[id] = true
			}
			targets = nil
			for _, r := range rows {
				if set[r.ID] {
					targets = append(targets, r)
				}
			}
		}

		type genCred struct {
			ID           string `json:"id"`
			ExamUsername string `json:"examUsername"`
			ExamPassword string `json:"examPassword"`
		}
		generated := make([]genCred, 0, len(targets))
		updated := 0

		// Satu transaksi SQLite untuk seluruh siswa (1 fsync), seperti versi JS.
		err := app.RunInTransaction(func(txApp core.App) error {
			for _, r := range targets {
				nisn := strings.TrimSpace(r.Username)
				examUser := prefix + nisn
				if nisn == "" {
					short := r.ID
					if len(short) > 8 {
						short = short[:8]
					}
					examUser = prefix + short
				}

				// Password acak 5 digit angka + '*' (contoh: 28327*)
				n, rerr := rand.Int(rand.Reader, big.NewInt(90000))
				num := int64(10000)
				if rerr == nil {
					num += n.Int64()
				}
				examPass := strconv.FormatInt(num, 10) + "*"

				if _, err := txApp.DB().NewQuery(
					"UPDATE students SET examUsername = {:u}, examPassword = {:p} WHERE id = {:id}",
				).Bind(dbx.Params{"u": examUser, "p": examPass, "id": r.ID}).Execute(); err != nil {
					log.Println("[GENERATE_EXAM_CREDENTIALS_ERR] Student id:", r.ID, err)
					continue
				}
				updated++
				generated = append(generated, genCred{ID: r.ID, ExamUsername: examUser, ExamPassword: examPass})
			}
			return nil
		})
		if err != nil {
			return e.JSON(http.StatusInternalServerError, map[string]any{
				"ok": false, "message": "Gagal menghasilkan kredensial ujian: " + err.Error()})
		}

		return e.JSON(http.StatusOK, map[string]any{
			"ok":           true,
			"message":      "Berhasil menghasilkan kredensial ujian untuk " + strconv.Itoa(updated) + " siswa dalam sekejap.",
			"updatedCount": updated,
			"prefix":       prefix,
			"credentials":  generated,
		})
	}
}

// ---------------------------------------------------------------------------
// Start attempt native + bulk create/delete untuk import & hapus massal.
// Jalur API record biasa mengantre di badai (LT45: create attempt p50 11 dtk)
// dan loop per-record di frontend membuat import/hapus ribuan baris lambat.
// Endpoint ini: auth token -> 1 transaksi -> respons ringkas.
// ---------------------------------------------------------------------------

// authFromHeader mengambil record auth dari header Authorization
// (token mentah ala SDK PocketBase, atau skema Bearer).
func authFromHeader(app *pocketbase.PocketBase, e *core.RequestEvent) *core.Record {
	token := strings.TrimSpace(strings.TrimPrefix(e.Request.Header.Get("Authorization"), "Bearer "))
	if token == "" {
		return nil
	}
	rec, err := app.FindAuthRecordByToken(token)
	if err != nil {
		return nil
	}
	return rec
}

func isStaff(rec *core.Record) bool {
	if rec == nil {
		return false
	}
	name := rec.Collection().Name
	return name == "_superusers" || name == "users"
}

// POST /api/student/start-attempt { examRoomId, answers?, startedAt? }
// Membuat (atau memakai ulang) attempt ongoing siswa yang login.
// Di server offline (di luar path cloud) endpoint menolak halus (403
// NATIVE_UNAVAILABLE) agar klien fallback ke jalur lama tempat gerbang
// lisensi offline ditegakkan — penegakan itu tidak boleh dilompati.
func startAttemptHandler(app *pocketbase.PocketBase) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		setExamCORS(e)

		dataDir := app.DataDir()
		if !strings.Contains(dataDir, "/opt/pocketbase") && !strings.Contains(dataDir, "/schools/") {
			return e.JSON(http.StatusForbidden, map[string]any{
				"ok": false, "code": "NATIVE_UNAVAILABLE",
				"message": "Endpoint native tidak dipakai di server offline."})
		}

		authRec := authFromHeader(app, e)
		if authRec == nil {
			return e.JSON(http.StatusUnauthorized, map[string]any{
				"ok": false, "message": "Sesi login tidak valid."})
		}
		if authRec.Collection().Name != "students" {
			return e.JSON(http.StatusForbidden, map[string]any{
				"ok": false, "message": "Hanya siswa yang dapat memulai attempt."})
		}

		var body struct {
			ExamRoomID string         `json:"examRoomId"`
			Answers    map[string]any `json:"answers"`
			StartedAt  string         `json:"startedAt"`
		}
		_ = e.BindBody(&body)
		roomID := strings.TrimSpace(body.ExamRoomID)
		if roomID == "" {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "examRoomId wajib diisi."})
		}
		if _, err := app.FindRecordById("exam_rooms", roomID); err != nil {
			return e.JSON(http.StatusNotFound, map[string]any{
				"ok": false, "message": "Ruang ujian tidak ditemukan."})
		}

		now := time.Now().UTC()
		var result *core.Record
		existing := false
		err := app.RunInTransaction(func(txApp core.App) error {
			// Dedupe: attempt ongoing siswa+ruang yang sama dipakai ulang
			// (pengganti cek getFullList + create di klien).
			found, ferr := txApp.FindFirstRecordByFilter("attempts",
				"studentId = {:s} && examRoomId = {:r} && status = 'ongoing'",
				dbx.Params{"s": authRec.Id, "r": roomID})
			if ferr == nil && found != nil {
				result = found
				existing = true
				return nil
			}
			coll, cerr := txApp.FindCollectionByNameOrId("attempts")
			if cerr != nil {
				return cerr
			}
			rec := core.NewRecord(coll)
			rec.Set("examRoomId", roomID)
			rec.Set("studentId", authRec.Id)
			rec.Set("status", "ongoing")
			rec.Set("cheatCount", 0)
			if body.Answers != nil {
				rec.Set("answers", body.Answers)
			}
			rec.Set("answeredCount", 0)
			if strings.TrimSpace(body.StartedAt) != "" {
				rec.Set("startedAt", body.StartedAt)
			} else {
				rec.Set("startedAt", now)
			}
			rec.Set("isOnline", true)
			rec.Set("lastHeartbeat", now)
			if err := txApp.Save(rec); err != nil {
				return err
			}
			result = rec
			return nil
		})
		if err != nil {
			return e.JSON(http.StatusInternalServerError, map[string]any{
				"ok": false, "message": "Gagal memulai attempt: " + err.Error()})
		}

		return e.JSON(http.StatusOK, map[string]any{
			"ok": true, "existing": existing, "record": result.PublicExport()})
	}
}

var bulkCreateWhitelist = map[string]bool{
	"questions": true, "students": true, "classes": true, "subjects": true,
	"teachers": true, "users": true,
}

var bulkDeleteWhitelist = map[string]bool{
	"questions": true, "attempts": true, "exams": true, "exam_rooms": true,
	"students": true, "classes": true, "subjects": true,
	"teachers": true, "users": true,
}

// POST /api/bulk/create { collection, records: [...] } — khusus staf.
// Semua record dibuat dalam 1 transaksi; kegagalan per baris dilaporkan
// per indeks tanpa membatalkan baris lain.
func bulkCreateHandler(app *pocketbase.PocketBase) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		setExamCORS(e)

		if !isStaff(authFromHeader(app, e)) {
			return e.JSON(http.StatusForbidden, map[string]any{
				"ok": false, "message": "Hanya staf yang dapat memakai bulk create."})
		}

		var body struct {
			Collection string           `json:"collection"`
			Records    []map[string]any `json:"records"`
		}
		_ = e.BindBody(&body)
		if !bulkCreateWhitelist[body.Collection] {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "Collection tidak diizinkan untuk bulk create: " + body.Collection})
		}
		if len(body.Records) == 0 || len(body.Records) > 2000 {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "Jumlah records harus 1..2000."})
		}

		type rowErr struct {
			Index   int    `json:"index"`
			Message string `json:"message"`
		}
		ids := make([]string, 0, len(body.Records))
		rowErrs := make([]rowErr, 0)

		err := app.RunInTransaction(func(txApp core.App) error {
			coll, cerr := txApp.FindCollectionByNameOrId(body.Collection)
			if cerr != nil {
				return cerr
			}
			pepper := ""
			if body.Collection == "students" {
				pepper = getPepper(app)
			}
			for i, m := range body.Records {
				rec := core.NewRecord(coll)
				if body.Collection == "students" || body.Collection == "users" {
					// Samakan perilaku jalur request untuk collection auth:
					// lengkapi passwordConfirm. fastHash hanya untuk students
					// (fast-login memang hanya mencari di students).
					if pw, ok := m["password"].(string); ok && pw != "" {
						if _, has := m["passwordConfirm"]; !has {
							m["passwordConfirm"] = pw
						}
						if body.Collection == "students" && pepper != "" {
							if un, ok := m["username"].(string); ok && strings.TrimSpace(un) != "" {
								if _, has := m["fastHash"]; !has {
									m["fastHash"] = sha256Hex(pepper + strings.TrimSpace(un) + pw)
								}
							}
						}
					}
				}
				for k, v := range m {
					rec.Set(k, v)
				}
				if err := txApp.Save(rec); err != nil {
					rowErrs = append(rowErrs, rowErr{Index: i, Message: err.Error()})
					continue
				}
				ids = append(ids, rec.Id)
			}
			return nil
		})
		if err != nil {
			return e.JSON(http.StatusInternalServerError, map[string]any{
				"ok": false, "message": "Bulk create gagal: " + err.Error()})
		}

		return e.JSON(http.StatusOK, map[string]any{
			"ok": true, "created": len(ids), "ids": ids, "errors": rowErrs})
	}
}

var bulkUpdateWhitelist = map[string]bool{
	"questions": true, "students": true, "classes": true, "subjects": true,
}

// POST /api/bulk/update { collection, records: [{id, ...fields}] } — khusus staf.
// Semua update dalam 1 transaksi; baris yang id-nya tidak ditemukan atau
// gagal validasi dilaporkan per indeks tanpa membatalkan baris lain.
func bulkUpdateHandler(app *pocketbase.PocketBase) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		setExamCORS(e)

		if !isStaff(authFromHeader(app, e)) {
			return e.JSON(http.StatusForbidden, map[string]any{
				"ok": false, "message": "Hanya staf yang dapat memakai bulk update."})
		}

		var body struct {
			Collection string           `json:"collection"`
			Records    []map[string]any `json:"records"`
		}
		_ = e.BindBody(&body)
		if !bulkUpdateWhitelist[body.Collection] {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "Collection tidak diizinkan untuk bulk update: " + body.Collection})
		}
		if len(body.Records) == 0 || len(body.Records) > 2000 {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "Jumlah records harus 1..2000."})
		}

		type rowErr struct {
			Index   int    `json:"index"`
			ID      string `json:"id"`
			Message string `json:"message"`
		}
		rowErrs := make([]rowErr, 0)
		updated := 0

		err := app.RunInTransaction(func(txApp core.App) error {
			pepper := ""
			if body.Collection == "students" {
				pepper = getPepper(app)
			}
			for i, m := range body.Records {
				idVal, _ := m["id"].(string)
				if strings.TrimSpace(idVal) == "" {
					rowErrs = append(rowErrs, rowErr{Index: i, Message: "id kosong"})
					continue
				}
				rec, ferr := txApp.FindRecordById(body.Collection, idVal)
				if ferr != nil || rec == nil {
					rowErrs = append(rowErrs, rowErr{Index: i, ID: idVal, Message: "record tidak ditemukan"})
					continue
				}
				if body.Collection == "students" {
					// Ganti password lewat bulk: lengkapi passwordConfirm +
					// hitung ulang fastHash dengan username efektif.
					if pw, ok := m["password"].(string); ok && pw != "" {
						if _, has := m["passwordConfirm"]; !has {
							m["passwordConfirm"] = pw
						}
						if pepper != "" {
							un := rec.GetString("username")
							if u2, ok := m["username"].(string); ok && strings.TrimSpace(u2) != "" {
								un = strings.TrimSpace(u2)
							}
							m["fastHash"] = sha256Hex(pepper + un + pw)
						}
					}
				}
				for k, v := range m {
					if k == "id" {
						continue
					}
					rec.Set(k, v)
				}
				if err := txApp.Save(rec); err != nil {
					rowErrs = append(rowErrs, rowErr{Index: i, ID: idVal, Message: err.Error()})
					continue
				}
				updated++
			}
			return nil
		})
		if err != nil {
			return e.JSON(http.StatusInternalServerError, map[string]any{
				"ok": false, "message": "Bulk update gagal: " + err.Error()})
		}

		return e.JSON(http.StatusOK, map[string]any{
			"ok": true, "updated": updated, "errors": rowErrs})
	}
}

// POST /api/bulk/delete { collection, ids: [...] } — khusus staf.
// Semua penghapusan dalam 1 transaksi lewat app.Delete (hook model +
// pembersihan file tetap berjalan), kegagalan per id dilaporkan.
func bulkDeleteHandler(app *pocketbase.PocketBase) func(e *core.RequestEvent) error {
	return func(e *core.RequestEvent) error {
		setExamCORS(e)

		if !isStaff(authFromHeader(app, e)) {
			return e.JSON(http.StatusForbidden, map[string]any{
				"ok": false, "message": "Hanya staf yang dapat memakai bulk delete."})
		}

		var body struct {
			Collection string   `json:"collection"`
			IDs        []string `json:"ids"`
		}
		_ = e.BindBody(&body)
		if !bulkDeleteWhitelist[body.Collection] {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "Collection tidak diizinkan untuk bulk delete: " + body.Collection})
		}
		if len(body.IDs) == 0 || len(body.IDs) > 5000 {
			return e.JSON(http.StatusBadRequest, map[string]any{
				"ok": false, "message": "Jumlah ids harus 1..5000."})
		}

		type rowErr struct {
			ID      string `json:"id"`
			Message string `json:"message"`
		}
		rowErrs := make([]rowErr, 0)
		deleted := 0

		err := app.RunInTransaction(func(txApp core.App) error {
			for _, id := range body.IDs {
				rec, ferr := txApp.FindRecordById(body.Collection, id)
				if ferr != nil || rec == nil {
					rowErrs = append(rowErrs, rowErr{ID: id, Message: "record tidak ditemukan"})
					continue
				}
				if err := txApp.Delete(rec); err != nil {
					rowErrs = append(rowErrs, rowErr{ID: id, Message: err.Error()})
					continue
				}
				deleted++
			}
			return nil
		})
		if err != nil {
			return e.JSON(http.StatusInternalServerError, map[string]any{
				"ok": false, "message": "Bulk delete gagal: " + err.Error()})
		}

		return e.JSON(http.StatusOK, map[string]any{
			"ok": true, "deleted": deleted, "errors": rowErrs})
	}
}

// ---------------------------------------------------------------------------
// Attempt CBT Helpers (Delta Merge, Stale Reject, Answered Counter)
// ---------------------------------------------------------------------------

func revOf(ans map[string]any) int {
	if ans == nil {
		return 0
	}
	meta, ok := ans["__meta"].(map[string]any)
	if !ok || meta == nil {
		return 0
	}
	switch v := meta["rev"].(type) {
	case float64:
		return int(v)
	case int:
		return v
	case int64:
		return int(v)
	case string:
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return 0
}

func countAnswered(ans map[string]any) int {
	count := 0
	for k := range ans {
		if !strings.HasPrefix(k, "__") {
			count++
		}
	}
	return count
}

// Serialisasi tulisan per attempt (striped mutex, 512 belang).
// Delta merge adalah read-modify-write: FindRecordById -> merge -> save di
// e.Next(). Tanpa kunci, dua update bersamaan untuk attempt yang sama
// (batch answers + progress sync + flush reconnect dari klien yang sama)
// dapat saling menimpa hasil merge (lost update). Kunci ditahan selama
// seluruh handler, termasuk save, agar urutan baca-gabung-simpan atomik
// per attempt. Attempt berbeda tidak saling menghalangi.
var attemptStripes [512]sync.Mutex

func lockAttempt(id string) func() {
	h := fnv.New32a()
	_, _ = h.Write([]byte(id))
	m := &attemptStripes[h.Sum32()%uint32(len(attemptStripes))]
	m.Lock()
	return m.Unlock
}

// ---------------------------------------------------------------------------
// Fast-path progress sync (PATCH attempts tanpa payload answers)
// ---------------------------------------------------------------------------

// Field skalar yang boleh diproses fast-path: persis payload progress sync
// mode batch ({answeredCount, isOnline, lastHeartbeat}) dan heartbeat
// ({isOnline, lastHeartbeat}) dari klien CBT. Payload lain — membawa answers,
// status, score, cheatCount, submittedAt, dll — selalu lewat jalur penuh.
var progressScalarFields = map[string]bool{
	"answeredCount": true,
	"isOnline":      true,
	"lastHeartbeat": true,
}

// tryProgressFastPath memproses PATCH attempts yang HANYA mengubah field
// skalar progress/liveness secara murah: satu UPDATE SQL tertarget ke kolom
// skalar saja. Tanpa FindRecordById+unmarshal/marshal/merge answers di jalur
// merge, tanpa menulis ulang kolom answers, tanpa striped mutex per attempt.
//
// Latar: progress sync mode batch menembak setelah hampir tiap jawaban pada
// pace rapat (±190 ribu PATCH pada load test 5.000 siswa/15 menit) dan dulu
// setiap PATCH membayar biaya jalur penuh — antrean tulis SQLite jenuh
// sampai layanan mati. Tulisan pembawa jawaban tidak berubah sama sekali.
//
// Kenapa aman:
//   - Otorisasi tidak dilewati: layer API PocketBase memuat ulang record
//     dengan UpdateRule SEBELUM hook request berjalan; request yang gagal
//     rule tidak pernah mencapai sini.
//   - UPDATE hanya menyentuh kolom answeredCount/isOnline/lastHeartbeat/
//     updated, jadi secara fisik tidak bisa menimpa answers/status/score
//     milik tulisan lain yang sedang berjalan — race full-record save
//     (record basi menimpa answers baru) justru tidak ada di jalur ini.
//   - Attempt finished/submitted: answeredCount dibekukan di nilai
//     tersimpan; hanya liveness yang diperbarui.
//   - answeredCount dari siswa dijaga monoton: max(nilai klien, nilai
//     tersimpan). Nilai klien mencerminkan progres lokal asli (termasuk
//     jawaban yang belum terkirim sebagai batch — memang itu tujuan
//     progress sync untuk monitoring), nilai tersimpan adalah lantai yang
//     pasti benar. Angka final tetap dihitung ulang dari answers oleh
//     jalur penuh (delta/submit), jadi progress tidak pernah menjadi
//     sumber kebenaran penilaian. Staf/superuser: nilai eksplisit dihormati.
//   - Kedua penjagaan itu ditegakkan DI DALAM satu pernyataan UPDATE
//     (CASE/MAX di SQL), bukan dari hasil SELECT sebelumnya: progress yang
//     mengantre saat gelombang submit bisa mengeksekusi SELECT sebelum
//     submit final commit lalu UPDATE-nya mendarat sesudahnya — cek
//     berbasis SELECT kalah balapan dan menimpa counter final 45 -> 44
//     (terbukti pada 154/5.000 attempt di load test storm5000-final).
//     Dengan CASE yang membaca status & nilai baris pada saat UPDATE
//     dieksekusi, tulisan seperti itu tidak bisa menurunkan counter dan
//     tidak bisa menyentuh counter attempt yang sudah finished.
//
// handled=true berarti request sudah selesai diproses di sini (respons
// terkirim atau error dikembalikan). handled=false berarti pemanggil wajib
// melanjutkan ke jalur penuh.
func tryProgressFastPath(e *core.RecordRequestEvent) (bool, error) {
	info, err := e.RequestInfo()
	if err != nil || info == nil || len(info.Body) == 0 {
		return false, nil
	}
	for k := range info.Body {
		if !progressScalarFields[k] {
			return false, nil
		}
	}

	// Satu SELECT by-id untuk memastikan record ada (kolom skalar saja;
	// JSON answers tidak dibongkar sama sekali). Status & answeredCount
	// dari SELECT ini TIDAK dipakai untuk memutuskan tulisan — keputusan
	// dibuat atomik di SQL bawah, karena SELECT bisa basi oleh submit
	// final yang commit di antara SELECT dan UPDATE.
	if stored, err := e.App.FindRecordById("attempts", e.Record.Id); err != nil || stored == nil {
		return false, nil // jalur penuh yang memunculkan error semestinya
	}

	sets := make([]string, 0, 4)
	bind := dbx.Params{"fpId": e.Record.Id}
	if v, ok := info.Body["isOnline"]; ok && v != nil {
		sets = append(sets, `"isOnline" = {:fpIsOnline}`)
		bind["fpIsOnline"] = e.Record.GetBool("isOnline")
	}
	if v, ok := info.Body["lastHeartbeat"]; ok && v != nil {
		hb := e.Record.GetDateTime("lastHeartbeat")
		if hb.IsZero() {
			hb = types.NowDateTime()
		}
		sets = append(sets, `"lastHeartbeat" = {:fpLastHeartbeat}`)
		bind["fpLastHeartbeat"] = hb
	}
	if _, ok := info.Body["answeredCount"]; ok {
		newCount := e.Record.GetInt("answeredCount")
		if newCount < 0 {
			newCount = 0
		}
		bind["fpNewCount"] = newCount
		isStudent := e.Auth != nil && e.Auth.Collection().Name == "students"
		if isStudent {
			// Monoton + beku, dinilai dari baris aktual saat UPDATE jalan:
			// finished/submitted -> pertahankan nilai tersimpan; selain
			// itu -> jangan pernah turun di bawah nilai tersimpan.
			sets = append(sets, `"answeredCount" = CASE WHEN "status" IN ('finished', 'submitted') THEN "answeredCount" ELSE MAX(COALESCE("answeredCount", 0), {:fpNewCount}) END`)
		} else {
			// Staf/superuser: nilai eksplisit dihormati, tapi tetap tidak
			// boleh mengubah counter attempt yang sudah selesai.
			sets = append(sets, `"answeredCount" = CASE WHEN "status" IN ('finished', 'submitted') THEN "answeredCount" ELSE {:fpNewCount} END`)
		}
	}
	nowDt := types.NowDateTime()
	sets = append(sets, `"updated" = {:fpUpdated}`)
	bind["fpUpdated"] = nowDt
	e.Record.Set("updated", nowDt)

	query := `UPDATE "attempts" SET ` + strings.Join(sets, ", ") + ` WHERE "id" = {:fpId}`
	if _, err := e.App.DB().NewQuery(query).Bind(bind).Execute(); err != nil {
		log.Printf("[NATIVE_ATTEMPTS] fast-path progress GAGAL untuk attempt %s: %v (fallback jalur penuh)\n", e.Record.Id, err)
		return false, nil
	}

	// Respons menampilkan nilai aktual pasca-UPDATE (dibaca ulang; bacaan
	// ini hanya untuk respons, bukan penentu tulisan).
	if fresh, ferr := e.App.FindRecordById("attempts", e.Record.Id); ferr == nil && fresh != nil {
		if _, ok := info.Body["answeredCount"]; ok {
			e.Record.Set("answeredCount", fresh.GetInt("answeredCount"))
		}
		if _, ok := info.Body["isOnline"]; ok {
			e.Record.Set("isOnline", fresh.GetBool("isOnline"))
		}
		if _, ok := info.Body["lastHeartbeat"]; ok {
			e.Record.Set("lastHeartbeat", fresh.GetDateTime("lastHeartbeat"))
		}
	}
	return true, e.JSON(http.StatusOK, e.Record)
}

// ---------------------------------------------------------------------------
// Recalc skor native — port setia doRecalc JS (security_fix.pb.js) versi
// JALUR UPDATE, menggantikannya untuk update attempts. Kesetaraan hasil
// dengan logika JS lama adalah syarat mutlak: peta tipe, aturan tiap tipe
// (termasuk pecahan parsial benar_salah/kompleks/menjodohkan/klasifikasi/
// matriks/isian_rumpang dan all-or-nothing urutkan/hotspot), pembulatan
// Math.round, floor untuk correct, dan field objective* yang hanya diisi
// bila kolomnya ada — semuanya meniru JS versi update baris demi baris.
// Perbedaan yang disengaja dari versi create JS (yang tetap dipakai untuk
// create): pilihan_ganda di jalur update memakai lookup kunci langsung
// (case-sensitive), sama seperti JS versi update.
// Jalur create tetap di JS; auto-finish cron (main.pb.js) menghitung
// skornya sendiri lewat model save dan tidak melewati handler ini.
// ---------------------------------------------------------------------------

var attemptScoreIDRe = regexp.MustCompile(`^[a-zA-Z0-9]+$`)

var htmlTagRe = regexp.MustCompile(`<[^>]*>`)
var multiSpaceRe = regexp.MustCompile(`\s+`)
var slashSpaceRe = regexp.MustCompile(`(\d)\s*/\s*(\d)`)

var shortTextReplacer = strings.NewReplacer(
	"&nbsp;", " ",
	"&amp;", "&",
	"&lt;", "<",
	"&gt;", ">",
	"&quot;", "\"",
	"&#39;", "'",
	"&apos;", "'",
	"&rsquo;", "'",
	"&lsquo;", "'",
	"½", "1/2",
	"⅓", "1/3",
	"⅔", "2/3",
	"¼", "1/4",
	"¾", "3/4",
	"⅕", "1/5",
	"⅖", "2/5",
	"⅗", "3/5",
	"⅘", "4/5",
	"⅙", "1/6",
	"⅚", "5/6",
	"⅛", "1/8",
	"⅜", "3/8",
	"⅝", "5/8",
	"⅞", "7/8",
)

var apostropheReplacer = strings.NewReplacer(
	"'", "",
	"’", "",
	"‘", "",
	"`", "",
	"ʼ", "",
	"ʻ", "",
	"ˈ", "",
	"′", "",
)

func normalizeShortTextNative(raw string, caseSensitive bool) string {
	s := htmlTagRe.ReplaceAllString(raw, "")
	s = shortTextReplacer.Replace(s)
	s = apostropheReplacer.Replace(s)
	s = slashSpaceRe.ReplaceAllString(s, "$1/$2")
	s = slashSpaceRe.ReplaceAllString(s, "$1/$2")
	s = multiSpaceRe.ReplaceAllString(s, " ")
	s = strings.TrimSpace(s)
	s = strings.Trim(s, ".,;:!?\"“”„")
	s = strings.TrimSpace(s)
	if !caseSensitive {
		s = strings.ToLower(s)
	}
	return s
}

func splitAnswerAlternativesNative(raw string) []string {
	text := strings.TrimSpace(raw)
	if text == "" {
		return nil
	}
	var parts []string
	var buf strings.Builder
	for i := 0; i < len(text); i++ {
		ch := text[i]
		isDelim := ch == ';' || ch == '|'
		prevDigit := i > 0 && text[i-1] >= '0' && text[i-1] <= '9'
		nextDigit := i+1 < len(text) && text[i+1] >= '0' && text[i+1] <= '9'
		isCommaDelim := ch == ',' && !(prevDigit && nextDigit)
		if isDelim || isCommaDelim {
			tok := strings.TrimSpace(buf.String())
			if tok != "" {
				parts = append(parts, tok)
			}
			buf.Reset()
		} else {
			buf.WriteByte(ch)
		}
	}
	if tail := strings.TrimSpace(buf.String()); tail != "" {
		parts = append(parts, tail)
	}
	return parts
}

func matchesShortAnswerNative(givenRaw string, expectedRaw string, caseSensitive bool) bool {
	given := normalizeShortTextNative(givenRaw, caseSensitive)
	if given == "" {
		return false
	}
	if whole := normalizeShortTextNative(expectedRaw, caseSensitive); whole != "" && given == whole {
		return true
	}
	for _, alt := range splitAnswerAlternativesNative(expectedRaw) {
		if exp := normalizeShortTextNative(alt, caseSensitive); exp != "" && given == exp {
			return true
		}
	}
	return false
}

var questionTypeMap = map[string]string{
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
	"hotspot":     "hotspot",
	"isian_rumpang": "isian_rumpang", "cloze": "isian_rumpang",
	"matriks": "matriks",
}

// jsString meniru String(v) JavaScript untuk nilai hasil parse JSON.
func jsString(v any) string {
	switch t := v.(type) {
	case nil:
		return "null"
	case string:
		return t
	case bool:
		if t {
			return "true"
		}
		return "false"
	case float64:
		if t == math.Trunc(t) && math.Abs(t) < 1e15 {
			return strconv.FormatInt(int64(t), 10)
		}
		return strconv.FormatFloat(t, 'g', -1, 64)
	case []any:
		parts := make([]string, len(t))
		for i, el := range t {
			if el != nil {
				parts[i] = jsString(el)
			}
		}
		return strings.Join(parts, ",")
	case map[string]any:
		return "[object Object]"
	}
	return ""
}

// jsTruthy meniru truthiness JavaScript (falsy: null/undefined, false,
// "", 0, NaN; objek & array selalu truthy).
func jsTruthy(v any) bool {
	switch t := v.(type) {
	case nil:
		return false
	case bool:
		return t
	case string:
		return t != ""
	case float64:
		return t != 0 && !math.IsNaN(t)
	}
	return true
}

// jsOrEmpty meniru pola JS `String(v || "")`.
func jsOrEmpty(v any) string {
	if !jsTruthy(v) {
		return ""
	}
	return jsString(v)
}

// jsNum meniru Number(v) JavaScript untuk nilai primitif.
func jsNum(v any) float64 {
	switch t := v.(type) {
	case float64:
		return t
	case bool:
		if t {
			return 1
		}
		return 0
	case string:
		s := strings.TrimSpace(t)
		if s == "" {
			return 0
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return math.NaN()
		}
		return f
	case nil:
		return 0
	}
	return math.NaN()
}

// jsNumField meniru Number(obj[key]) bila key dibaca dari objek JS:
// key yang tidak ada berarti undefined -> NaN (beda dengan null -> 0).
func jsNumField(m map[string]any, key string) float64 {
	if m == nil {
		return math.NaN()
	}
	v, ok := m[key]
	if !ok {
		return math.NaN()
	}
	return jsNum(v)
}

func asMap(v any) map[string]any {
	if m, ok := v.(map[string]any); ok {
		return m
	}
	return nil
}

func asSlice(v any) []any {
	if s, ok := v.([]any); ok {
		return s
	}
	return nil
}

// isCorrectFlag meniru `options[k] && options[k].isCorrect === true`.
func isCorrectFlag(m map[string]any) bool {
	if m == nil {
		return false
	}
	b, ok := m["isCorrect"].(bool)
	return ok && b
}

// strID meniru pola JS `String(obj.id != null ? obj.id : "")`.
func strID(m map[string]any) string {
	if m == nil {
		return ""
	}
	if v, ok := m["id"]; ok && v != nil {
		return jsString(v)
	}
	return ""
}

// strField meniru pola JS `String(obj[key] != null ? obj[key] : "")`.
func strField(m map[string]any, key string) string {
	if m == nil {
		return ""
	}
	if v, ok := m[key]; ok && v != nil {
		return jsString(v)
	}
	return ""
}

// ansString meniru pola JS `String(ans[key] != null ? ans[key] : "")`.
func ansString(ans map[string]any, key string) string {
	if ans == nil {
		return ""
	}
	if v, ok := ans[key]; ok && v != nil {
		return jsString(v)
	}
	return ""
}

// adminForceSubmitWithoutManualPayload mendeteksi aksi Force Submit oleh
// admin/guru: status transisi dari ongoing/LOCKED -> finished tanpa payload
// answers/overrides/penilaian esai manual dari klien. Dipakai agar ruangan
// besar (>300 peserta, yang tidak memuat answers di list monitoring) tetap
// mendapat skor objektif resmi dari answers tersimpan di SQLite.
func adminForceSubmitWithoutManualPayload(e *core.RecordRequestEvent, stored *core.Record, isAdmin bool) bool {
	if !isAdmin || stored == nil {
		return false
	}
	if e.Record.GetString("status") != "finished" {
		return false
	}
	storedStatus := stored.GetString("status")
	if storedStatus == "finished" || storedStatus == "submitted" {
		return false
	}
	if stored.GetInt("essayGraded") > 0 {
		return false
	}
	var storedOverrides map[string]any
	_ = stored.UnmarshalJSONField("overrides", &storedOverrides)
	if len(storedOverrides) > 0 {
		return false
	}
	info, err := e.RequestInfo()
	if err != nil || info == nil || len(info.Body) == 0 {
		return false
	}
	for _, k := range []string{"answers", "overrides", "essayScore", "essayCorrect", "essayGraded"} {
		if _, has := info.Body[k]; has {
			return false
		}
	}
	return true
}

// recalcAttemptScoreNative menghitung ulang skor attempt dari answers
// efektif (hasil merge) dan menaruhnya di e.Record sebelum save — persis
// peran doRecalc JS versi update. Early-return pada kondisi yang sama
// dengan JS: room/exam tidak valid, soal kosong, dsb (skor klien yang
// terlanjur ada di record dibiarkan, sama seperti JS).
func recalcAttemptScoreNative(e *core.RecordRequestEvent, answers map[string]any) {
	rec := e.Record

	roomId := rec.GetString("examRoomId")
	if roomId == "" || !attemptScoreIDRe.MatchString(roomId) {
		return
	}
	room, err := e.App.FindRecordById("exam_rooms", roomId)
	if err != nil || room == nil {
		return
	}
	examId := room.GetString("examId")
	if examId == "" || !attemptScoreIDRe.MatchString(examId) {
		return
	}
	questions, err := e.App.FindRecordsByFilter("questions",
		"examId = {:e}", "order,created", 0, 0, dbx.Params{"e": examId})
	if err != nil || len(questions) == 0 {
		return
	}

	objectiveCorrect := 0.0
	objectiveTotal := 0
	essayTotal := 0

	for _, q := range questions {
		rawField := q.GetString("field")
		if rawField == "" {
			rawField = q.GetString("type")
		}
		if rawField == "" {
			rawField = "multiple_choice"
		}
		t, ok := questionTypeMap[rawField]
		if !ok {
			t = "pilihan_ganda"
		}
		if t == "uraian" {
			essayTotal++
			continue
		}
		objectiveTotal++

		studentAns, has := answers[q.Id]
		if !has || studentAns == nil {
			continue
		}
		if s, isStr := studentAns.(string); isStr && s == "" {
			continue
		}

		var options map[string]any
		_ = q.UnmarshalJSONField("options", &options)
		if options == nil {
			options = map[string]any{}
		}

		switch t {
		case "isian_singkat":
			expected := q.GetString("answerKey")
			if expected == "" {
				expected = q.GetString("correctAnswer")
			}
			if matchesShortAnswerNative(jsString(studentAns), expected, false) {
				objectiveCorrect++
			}

		case "pilihan_ganda":
			// Versi update JS: lookup kunci langsung (case-sensitive).
			if isCorrectFlag(asMap(options[jsString(studentAns)])) {
				objectiveCorrect++
			}

		case "benar_salah":
			if stmts := asSlice(options["statements"]); stmts != nil {
				// Format pernyataan: statements=[{id, answer:"benar"/"salah"}]
				// jawaban siswa: {"1":"benar","2":"salah",...}
				ansMap := asMap(studentAns)
				stCount, stCorr := 0, 0
				for _, stRaw := range stmts {
					st := asMap(stRaw)
					sid := strID(st)
					if sid == "" {
						continue
					}
					stCount++
					expected := strings.ToLower(jsOrEmpty(st["answer"]))
					given := strings.ToLower(jsOrEmpty(ansMap[sid]))
					if given == expected {
						stCorr++
					}
				}
				if stCount > 0 {
					objectiveCorrect += float64(stCorr) / float64(stCount)
				}
			} else if ansMap := asMap(studentAns); ansMap != nil {
				stCount, stCorr := 0, 0
				for k, ov := range options {
					stCount++
					om := asMap(ov)
					truthy := om != nil && (jsTruthy(om["answer"]) || jsTruthy(om["isCorrect"]))
					expected := "salah"
					if truthy {
						expected = "benar"
					}
					given := strings.ToLower(jsOrEmpty(ansMap[k]))
					if given == expected {
						stCorr++
					}
				}
				if stCount > 0 {
					objectiveCorrect += float64(stCorr) / float64(stCount)
				}
			} else {
				target := strings.ToLower(jsString(studentAns))
				for k := range options {
					if strings.ToLower(k) == target {
						if isCorrectFlag(asMap(options[k])) {
							objectiveCorrect++
						}
						break
					}
				}
			}

		case "pilihan_ganda_kompleks":
			// ckeys ala JS: array kunci benar yang di-lowercase (panjang
			// array = penyebut, keanggotaan via indexOf) — tanpa dedupe.
			var ckeys []string
			ckSet := map[string]bool{}
			for k, ov := range options {
				if isCorrectFlag(asMap(ov)) {
					lk := strings.ToLower(k)
					ckeys = append(ckeys, lk)
					ckSet[lk] = true
				}
			}
			ckLen := len(ckeys)
			var chosen []string
			if arr, isArr := studentAns.([]any); isArr {
				for _, el := range arr {
					chosen = append(chosen, strings.ToLower(jsString(el)))
				}
			} else {
				chosen = []string{strings.ToLower(jsString(studentAns))}
			}
			if ckLen > 0 {
				okC, badC := 0, 0
				for _, c := range chosen {
					if ckSet[c] {
						okC++
					} else {
						badC++
					}
				}
				v := float64(okC-badC) / float64(ckLen)
				if v < 0 {
					v = 0
				}
				objectiveCorrect += v
			}

		case "menjodohkan":
			pairs := asSlice(options["pairs"])
			ansMap := asMap(studentAns)
			if len(pairs) > 0 && ansMap != nil {
				pairCorrect := 0
				for _, pRaw := range pairs {
					p := asMap(pRaw)
					pid := strID(p)
					if pid == "" {
						continue
					}
					if ansString(ansMap, pid) == strField(p, "right") {
						pairCorrect++
					}
				}
				objectiveCorrect += float64(pairCorrect) / float64(len(pairs))
			}

		case "urutkan":
			items := asSlice(options["items"])
			co := make([]string, 0, len(items))
			for _, itRaw := range items {
				co = append(co, strID(asMap(itRaw)))
			}
			var sarr []string
			if arr, isArr := studentAns.([]any); isArr {
				sarr = make([]string, 0, len(arr))
				for _, el := range arr {
					sarr = append(sarr, jsString(el))
				}
			}
			if len(co) > 0 && len(sarr) == len(co) {
				allOk := true
				for i := range co {
					if sarr[i] != co[i] {
						allOk = false
						break
					}
				}
				if allOk {
					objectiveCorrect++
				}
			}

		case "klasifikasi", "matriks":
			// statements=[{id, text, answer}]; jawaban: {statementId: kategori}
			kstmts := asSlice(options["statements"])
			ansMap := asMap(studentAns)
			if len(kstmts) > 0 && ansMap != nil {
				kCorr := 0
				for _, ksRaw := range kstmts {
					ks := asMap(ksRaw)
					ksid := strID(ks)
					if ksid == "" {
						continue
					}
					if ansString(ansMap, ksid) == strField(ks, "answer") {
						kCorr++
					}
				}
				objectiveCorrect += float64(kCorr) / float64(len(kstmts))
			}

		case "isian_rumpang":
			// blanks=[{id, answers:[...], caseSensitive}]; jawaban: {blankId: teks}
			blanks := asSlice(options["blanks"])
			ansMap := asMap(studentAns)
			if len(blanks) > 0 && ansMap != nil {
				bCorr := 0
				for _, blRaw := range blanks {
					bl := asMap(blRaw)
					bid := strID(bl)
					if bid == "" {
						continue
					}
					givenRaw := ansString(ansMap, bid)
					cs := bl != nil && isCorrectBool(bl["caseSensitive"])
					if normalizeShortTextNative(givenRaw, cs) == "" {
						continue
					}
					var acc []any
					if bl != nil {
						if arr, isArr := bl["answers"].([]any); isArr {
							acc = arr
						} else if bl["answers"] != nil {
							acc = []any{bl["answers"]}
						}
					}
					for _, a := range acc {
						if a == nil {
							continue
						}
						if matchesShortAnswerNative(givenRaw, jsString(a), cs) {
							bCorr++
							break
						}
					}
				}
				objectiveCorrect += float64(bCorr) / float64(len(blanks))
			}

		case "hotspot":
			// areas=[{id, x, y, w, h}] (koordinat %)
			// mode "any": jawaban {x, y}; mode "all": jawaban [{x,y}, ...]
			areas := asSlice(options["areas"])
			if len(areas) > 0 {
				inArea := func(px, py float64, ar map[string]any) bool {
					ax, ay := jsNumField(ar, "x"), jsNumField(ar, "y")
					aw, ah := jsNumField(ar, "w"), jsNumField(ar, "h")
					if math.IsNaN(ax) || math.IsNaN(ay) || math.IsNaN(aw) || math.IsNaN(ah) {
						return false
					}
					return px >= ax && px <= ax+aw && py >= ay && py <= ay+ah
				}
				hmode := "any"
				if mv, has := options["mode"]; has && jsTruthy(mv) {
					hmode = strings.ToLower(jsString(mv))
				}
				if hmode == "all" {
					pts := asSlice(studentAns)
					hit := 0
					for _, arRaw := range areas {
						ar := asMap(arRaw)
						for _, ptRaw := range pts {
							pt := asMap(ptRaw)
							px, py := jsNumField(pt, "x"), jsNumField(pt, "y")
							if !math.IsNaN(px) && !math.IsNaN(py) && inArea(px, py, ar) {
								hit++
								break
							}
						}
					}
					objectiveCorrect += float64(hit) / float64(len(areas))
				} else {
					am := asMap(studentAns)
					hx, hy := jsNumField(am, "x"), jsNumField(am, "y")
					if !math.IsNaN(hx) && !math.IsNaN(hy) {
						for _, arRaw := range areas {
							if inArea(hx, hy, asMap(arRaw)) {
								objectiveCorrect++
								break
							}
						}
					}
				}
			}
		}
	}

	totalQuestions := objectiveTotal + essayTotal
	score := 0
	if objectiveTotal > 0 {
		score = int(math.Round(objectiveCorrect / float64(objectiveTotal) * 100))
	}
	rec.Set("score", score)
	rec.Set("correct", int(math.Floor(objectiveCorrect)))
	rec.Set("total", totalQuestions)
	// Field objective* hanya diisi bila kolomnya ada (meniru guard JS versi update).
	fields := rec.Collection().Fields
	if fields.GetByName("objectiveCorrect") != nil {
		rec.Set("objectiveCorrect", int(math.Floor(objectiveCorrect)))
	}
	if fields.GetByName("objectiveTotal") != nil {
		rec.Set("objectiveTotal", objectiveTotal)
	}
	if fields.GetByName("objectiveScore") != nil {
		rec.Set("objectiveScore", score)
	}
	log.Printf("[NATIVE_ATTEMPTS] Skor dihitung ulang (native) untuk attempt %s => %d (%d/%d)\n",
		rec.Id, score, int(math.Floor(objectiveCorrect)), totalQuestions)
}

// isCorrectBool meniru `v === true` JavaScript.
func isCorrectBool(v any) bool {
	b, ok := v.(bool)
	return ok && b
}

func main() {
	app := pocketbase.New()

	// --- Plugin flags (sesuai binary standar PocketBase) ---
	var hooksDir string
	app.RootCmd.PersistentFlags().StringVar(&hooksDir, "hooksDir", "", "the directory with the JS app hooks")
	var hooksWatch bool
	app.RootCmd.PersistentFlags().BoolVar(&hooksWatch, "hooksWatch", true, "auto restart the app on pb_hooks file change")
	var hooksPool int
	app.RootCmd.PersistentFlags().IntVar(&hooksPool, "hooksPool", 15, "the total prewarm goja.Runtime instances for the JS app hooks execution")
	var migrationsDir string
	app.RootCmd.PersistentFlags().StringVar(&migrationsDir, "migrationsDir", "", "the directory with the user defined migrations")
	var automigrate bool
	app.RootCmd.PersistentFlags().BoolVar(&automigrate, "automigrate", true, "enable/disable auto migrations")

	// Load jsvm (pb_hooks) agar hooks JS existing tetap jalan
	jsvm.MustRegister(app, jsvm.Config{
		MigrationsDir: migrationsDir,
		HooksDir:      hooksDir,
		HooksWatch:    hooksWatch,
		HooksPoolSize: hooksPool,
	})
	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		TemplateLang: migratecmd.TemplateLangJS,
		Automigrate:  automigrate,
		Dir:          migrationsDir,
	})

	// Konfigurasi PRAGMA SQLite performa tinggi untuk konkurensi CBT (500-1000+ siswa)
	app.OnBootstrap().BindFunc(func(e *core.BootstrapEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		db := e.App.DB()
		_, _ = db.NewQuery("PRAGMA busy_timeout = 10000;").Execute()
		_, _ = db.NewQuery("PRAGMA journal_size_limit = 200000000;").Execute()
		_, _ = db.NewQuery("PRAGMA synchronous = NORMAL;").Execute()
		_, _ = db.NewQuery("PRAGMA mmap_size = 268435456;").Execute()
		_, _ = db.NewQuery("PRAGMA cache_size = -64000;").Execute()
		log.Println("[SQLITE] High-concurrency CBT PRAGMAs applied (busy_timeout=10s, synchronous=NORMAL, mmap=256MB, cache=64MB)")
		return nil
	})

	// Hitung answeredCount saat attempt dibuat pertama kali
	app.OnRecordCreateRequest("attempts").BindFunc(func(e *core.RecordRequestEvent) error {
		var incoming map[string]any
		_ = e.Record.UnmarshalJSONField("answers", &incoming)
		if incoming != nil {
			e.Record.Set("answeredCount", countAnswered(incoming))
		}
		return e.Next()
	})

	// Hook native Go untuk update attempt:
	// 0. Fast-path progress sync: PATCH tanpa payload answers (hanya
	//    answeredCount/isOnline/lastHeartbeat) diproses murah via satu
	//    UPDATE tertarget — lihat tryProgressFastPath.
	// 1. Delta merge answers (__delta: true), diserialisasi per attempt
	// 2. Anti-stale write (tolak rev basi) & kunci jawaban jika status=finished:
	//    tulisan jawaban ke attempt terkunci -> 409 (tidak lagi ditolak diam-diam);
	//    submit lengkap yang tiba <=15 menit setelah auto-finish -> diterima (grace)
	// 3. Kalkulasi cepat answeredCount
	// 4. Idempotensi submit: retry submit final yang identik pada attempt
	//    finished dijawab dari record tersimpan (tanpa tulis ulang & recalc)
	// 5. Recalc skor native untuk submit finished (pengganti doRecalc JS
	//    jalur update di security_fix.pb.js)
	// Menggantikan logika JS hook Goja agar eksekusi instan (< 1ms vs ~20ms) dan bebas lock contention.
	app.OnRecordUpdateRequest("attempts").BindFunc(func(e *core.RecordRequestEvent) error {
		// FAST-PATH progress/liveness: tidak menyentuh answers sama sekali.
		if handled, ferr := tryProgressFastPath(e); handled {
			return ferr
		}

		// Kunci per attempt: baca-gabung-simpan harus atomik (lihat lockAttempt).
		unlock := lockAttempt(e.Record.Id)
		defer unlock()

		var incoming map[string]any
		_ = e.Record.UnmarshalJSONField("answers", &incoming)

		isDelta := false
		if incoming != nil {
			if d, ok := incoming["__delta"].(bool); ok && d {
				isDelta = true
			}
		}

		// isAdmin dipakai gerbang lock/stale, idempotensi submit, dan recalc.
		isAdmin := e.HasSuperuserAuth() || (e.Auth != nil && e.Auth.Collection().Name == "users")

		var storedAns map[string]any
		isAdminForceSubmit := false
		stored, err := e.App.FindRecordById("attempts", e.Record.Id)
		if err == nil && stored != nil {
			_ = stored.UnmarshalJSONField("answers", &storedAns)
			if storedAns == nil {
				storedAns = make(map[string]any)
			}
			isAdminForceSubmit = adminForceSubmitWithoutManualPayload(e, stored, isAdmin)

			// 1. Delta merge
			if isDelta {
				merged := make(map[string]any, len(storedAns)+len(incoming))
				for k, v := range storedAns {
					merged[k] = v
				}
				for k, v := range incoming {
					if k != "__delta" {
						merged[k] = v
					}
				}
				incoming = merged
				e.Record.Set("answers", merged)
			}

			// 2. Lock & Stale write reject untuk non-admin (siswa)
			if !isAdmin && incoming != nil {
				storedStatus := stored.GetString("status")
				locked := storedStatus == "finished" || storedStatus == "submitted"
				incomingRev := revOf(incoming)
				storedRev := revOf(storedAns)

				inBytes, _ := json.Marshal(incoming)
				stBytes, _ := json.Marshal(storedAns)
				touched := string(inBytes) != string(stBytes)

				// Bedakan maksud request dari body mentah: transisi submit
				// (status finished/submitted atau submittedAt terisi) vs
				// tulisan jawaban biasa (delta autosave / flush answers).
				bodyStatus, bodyHasSubmittedAt := "", false
				if info, ierr := e.RequestInfo(); ierr == nil && info != nil {
					if s, ok := info.Body["status"].(string); ok {
						bodyStatus = s
					}
					if s, ok := info.Body["submittedAt"].(string); ok && s != "" {
						bodyHasSubmittedAt = true
					}
				}
				isFinishTransition := bodyStatus == "finished" || bodyStatus == "submitted" || bodyHasSubmittedAt

				if touched && locked {

					// Submit susulan yang sah: attempt ditutup auto-finish cron
					// tepat di deadline, tetapi submit lengkap siswa (jawaban
					// dikerjakan sebelum deadline, terkirim sesudahnya karena
					// antrean offline / balapan tick cron) tiba dalam masa
					// tenggang 15 menit sejak submittedAt tersimpan. Terima
					// answers-nya apa adanya (replace) agar jawaban tepat
					// waktu tidak hilang; skor dihitung ulang hook recalc.
					graceOK := false
					if isFinishTransition && !isDelta && incomingRev >= storedRev {
						if subAt := stored.GetDateTime("submittedAt"); !subAt.IsZero() &&
							time.Since(subAt.Time()) <= 15*time.Minute {
							graceOK = true
						}
					}

					switch {
					case graceOK:
						log.Printf("[NATIVE_ATTEMPTS] submit susulan DITERIMA (grace) untuk attempt %s (rev masuk=%d, rev tersimpan=%d)\n",
							e.Record.Id, incomingRev, storedRev)
					case isFinishTransition:
						// Submit ulang ke attempt yang sudah selesai: idempoten,
						// answers tetap versi tersimpan, request tetap 200.
						e.Record.Set("answers", storedAns)
						incoming = storedAns
						log.Printf("[NATIVE_ATTEMPTS] answers DITOLAK untuk attempt %s (locked=%v, rev masuk=%d, rev tersimpan=%d)\n",
							e.Record.Id, locked, incomingRev, storedRev)
					default:
						// Tulisan jawaban ke attempt terkunci TIDAK lagi ditolak
						// diam-diam (dulu: revert + HTTP 200, klien mengira
						// tersimpan). Sekarang request gagal terang-terangan
						// dengan 409 agar klien menghentikan sesi ujian.
						log.Printf("[NATIVE_ATTEMPTS] answers DITOLAK 409 (locked) untuk attempt %s (rev masuk=%d, rev tersimpan=%d)\n",
							e.Record.Id, incomingRev, storedRev)
						return router.NewApiError(http.StatusConflict,
							"Attempt sudah selesai; jawaban tidak disimpan.",
							map[string]any{"code": "attempt_locked"})
					}
				} else if touched && incomingRev < storedRev {
					// Stale murni (balapan tulisan se-attempt yang terlambat):
					// tetap ditolak senyap seperti sebelumnya — data yang lebih
					// baru sudah tersimpan, bukan kehilangan data.
					e.Record.Set("answers", storedAns)
					incoming = storedAns
					log.Printf("[NATIVE_ATTEMPTS] answers DITOLAK untuk attempt %s (locked=%v, rev masuk=%d, rev tersimpan=%d)\n",
						e.Record.Id, locked, incomingRev, storedRev)
				} else if locked && isFinishTransition && !isDelta && !touched {
					// IDEMPOTENSI SUBMIT: retry submit final yang identik
					// (answers hasil merge sama persis dengan yang tersimpan)
					// pada attempt yang sudah finished/submitted. Submit
					// pertama sudah menyimpan record sekaligus menghitung
					// skornya, jadi retry dijawab langsung dari record
					// tersimpan TANPA e.Next(): tidak ada tulis ulang record
					// dan tidak ada recalc skor berulang. Inilah pemutus
					// spiral timeout->retry->recalc pada gelombang submit
					// (run storm5000-fixed: 14.804 percobaan submit untuk
					// 5.000 siswa, masing-masing memicu recalc goja penuh).
					log.Printf("[NATIVE_ATTEMPTS] submit IDEMPOTEN (retry identik) untuk attempt %s — dijawab dari record tersimpan tanpa recalc/tulis ulang\n",
						e.Record.Id)
					return e.JSON(http.StatusOK, stored)
				}
			}
		}

		ansForScore := incoming
		if ansForScore == nil && isAdminForceSubmit {
			ansForScore = storedAns
		}

		// 3. Hitung answeredCount secara cepat di Go
		if ansForScore != nil {
			e.Record.Set("answeredCount", countAnswered(ansForScore))
		}

		// 4. Recalc skor native untuk submit siswa berstatus finished atau
		// Force Submit admin tanpa payload penilaian manual.
		// Penilaian/override manual guru tetap dikecualikan agar tidak tertimpa.
		if ansForScore != nil && e.Record.GetString("status") == "finished" && (!isAdmin || isAdminForceSubmit) {
			recalcAttemptScoreNative(e, ansForScore)
		}

		return e.Next()
	})

	// Pre-compute fastHash saat student dibuat agar login pertama langsung cepat
	// (tanpa lewat bcrypt). Pepper + username + password -> SHA256 hex.
	app.OnRecordCreateRequest("students").BindFunc(func(e *core.RecordRequestEvent) error {
		pepper := getPepper(app)
		if pepper != "" {
			username := strings.TrimSpace(e.Record.GetString("username"))
			// Password plaintext tersedia sebelum PB hashing di tahap save.
			// Jika sudah berupa hash bcrypt, lewati (fallback login akan migrasi).
			password := e.Record.GetString("password")
			if username != "" && password != "" && e.Record.GetString("fastHash") == "" &&
				!strings.HasPrefix(password, "$2a$") && !strings.HasPrefix(password, "$2b$") && !strings.HasPrefix(password, "$2y$") {
				e.Record.Set("fastHash", sha256Hex(pepper+username+password))
			}
		}
		return e.Next()
	})

	// Jika password diganti, refresh fastHash agar tetap sinkron
	app.OnRecordUpdateRequest("students").BindFunc(func(e *core.RecordRequestEvent) error {
		pepper := getPepper(app)
		if pepper != "" {
			username := strings.TrimSpace(e.Record.GetString("username"))
			password := e.Record.GetString("password")
			// Hanya jika password diubah (field password terisi plaintext baru)
			if username != "" && password != "" {
				// Cek apakah ini benar password baru, bukan hash lama yang di-load ulang.
				// PB menyimpan hash bcrypt yang diawali $2a$/$2b$; plaintext tidak.
				if !strings.HasPrefix(password, "$2a$") && !strings.HasPrefix(password, "$2b$") && !strings.HasPrefix(password, "$2y$") {
					e.Record.Set("fastHash", sha256Hex(pepper+username+password))
				}
			}
		}
		return e.Next()
	})

	app.OnServe().BindFunc(func(se *core.ServeEvent) error {
		se.Router.POST("/api/fast-login", fastLoginHandler(app))
		se.Router.OPTIONS("/api/fast-login", func(e *core.RequestEvent) error {
			e.Response.Header().Set("Access-Control-Allow-Origin", "*")
			e.Response.Header().Set("Access-Control-Allow-Methods", "POST, OPTIONS")
			e.Response.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			return e.NoContent(http.StatusNoContent)
		})
		log.Println("[FAST_LOGIN] go-native loaded: POST /api/fast-login (paralel)")
		se.Router.POST("/api/student/exam-login", examLoginHandler(app))
		se.Router.OPTIONS("/api/student/exam-login", examOptionsHandler)
		se.Router.POST("/api/student/generate-exam-credentials", generateExamCredentialsHandler(app))
		se.Router.OPTIONS("/api/student/generate-exam-credentials", examOptionsHandler)
		log.Println("[EXAM_LOGIN] go-native loaded: POST /api/student/exam-login + generate-exam-credentials (paralel)")
		se.Router.POST("/api/student/start-attempt", startAttemptHandler(app))
		se.Router.OPTIONS("/api/student/start-attempt", examOptionsHandler)
		se.Router.POST("/api/bulk/create", bulkCreateHandler(app))
		se.Router.OPTIONS("/api/bulk/create", examOptionsHandler)
		se.Router.POST("/api/bulk/update", bulkUpdateHandler(app))
		se.Router.OPTIONS("/api/bulk/update", examOptionsHandler)
		se.Router.POST("/api/bulk/delete", bulkDeleteHandler(app))
		se.Router.OPTIONS("/api/bulk/delete", examOptionsHandler)
		log.Println("[START_ATTEMPT+BULK] go-native loaded: POST /api/student/start-attempt, /api/bulk/create, /api/bulk/update, /api/bulk/delete")
		return se.Next()
	})

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
