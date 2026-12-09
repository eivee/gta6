package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

func newStore(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "app.db")
	s, err := openStore(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s, path
}

func userVersion(t *testing.T, db *sql.DB) int {
	t.Helper()
	var v int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestMigrateFreshAndIdempotent(t *testing.T) {
	s, path := newStore(t)
	if v := userVersion(t, s.db); v != 1 {
		t.Fatalf("user_version = %d, want 1", v)
	}
	if err := migrate(context.Background(), s.db, path, migrations); err != nil {
		t.Fatalf("second run: %v", err)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(path), "backups")); !os.IsNotExist(err) {
		t.Fatalf("a fresh database needs no backup, got %v", err)
	}
}

func TestMigrateUpgradeBacksUpFirst(t *testing.T) {
	s, path := newStore(t)
	v := "[\"a\"]"
	if _, err := s.Put(context.Background(), "found", Entry{Value: &v, UpdatedAt: 1}); err != nil {
		t.Fatal(err)
	}
	next := fstest.MapFS{
		"migrations/001_kv.sql":    {Data: mustRead(t, "migrations/001_kv.sql")},
		"migrations/002_extra.sql": {Data: []byte(`ALTER TABLE kv ADD COLUMN device TEXT;`)},
	}
	if err := migrate(context.Background(), s.db, path, next); err != nil {
		t.Fatal(err)
	}
	if got := userVersion(t, s.db); got != 2 {
		t.Fatalf("user_version = %d, want 2", got)
	}
	backups, _ := filepath.Glob(filepath.Join(filepath.Dir(path), "backups", "app-v1-*.db"))
	if len(backups) != 1 {
		t.Fatalf("want one backup of version 1, got %v", backups)
	}
}

func TestMigrateFailureRollsBack(t *testing.T) {
	s, path := newStore(t)
	bad := fstest.MapFS{
		"migrations/001_kv.sql":  {Data: mustRead(t, "migrations/001_kv.sql")},
		"migrations/002_bad.sql": {Data: []byte(`CREATE TABLE t (x); SELECT nope FROM nowhere;`)},
	}
	if err := migrate(context.Background(), s.db, path, bad); err == nil {
		t.Fatal("want an error from the broken migration")
	}
	if got := userVersion(t, s.db); got != 1 {
		t.Fatalf("user_version = %d after a failed migration, want 1", got)
	}
	var n int
	s.db.QueryRow(`SELECT count(*) FROM sqlite_master WHERE name = 't'`).Scan(&n)
	if n != 0 {
		t.Fatal("the failed migration's table should have been rolled back")
	}
}

func TestMigrateRefusesOlderBuildAndGaps(t *testing.T) {
	s, path := newStore(t)
	if _, err := s.db.Exec(`PRAGMA user_version = 5`); err != nil {
		t.Fatal(err)
	}
	if err := migrate(context.Background(), s.db, path, migrations); err == nil || !strings.Contains(err.Error(), "older build") {
		t.Fatalf("want a refusal for a newer database, got %v", err)
	}
	gap := fstest.MapFS{
		"migrations/001_kv.sql": {Data: []byte(`SELECT 1;`)},
		"migrations/003_x.sql":  {Data: []byte(`SELECT 1;`)},
	}
	if err := migrate(context.Background(), s.db, path, gap); err == nil || !strings.Contains(err.Error(), "without gaps") {
		t.Fatalf("want a gap error, got %v", err)
	}
}

func TestAPILastWriteWins(t *testing.T) {
	s, _ := newStore(t)
	mux := http.NewServeMux()
	(&api{store: s, commit: "abc"}).routes(mux)

	put := func(body string) (int, Entry) {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest(http.MethodPut, "/api/kv/found", strings.NewReader(body)))
		var e Entry
		json.Unmarshal(rec.Body.Bytes(), &e)
		return rec.Code, e
	}

	if code, e := put(`{"value":"[\"a\"]","updated_at":200}`); code != 200 || *e.Value != `["a"]` {
		t.Fatalf("first put: %d %+v", code, e)
	}
	// An older write from another device loses and gets the newer value back.
	if code, e := put(`{"value":"[]","updated_at":100}`); code != 200 || e.UpdatedAt != 200 || *e.Value != `["a"]` {
		t.Fatalf("stale put: %d %+v", code, e)
	}
	// A deletion is kept as a null value so it reaches other devices.
	if _, e := put(`{"value":null,"updated_at":300}`); e.Value != nil || e.UpdatedAt != 300 {
		t.Fatalf("delete: %+v", e)
	}

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/kv", nil))
	var all struct{ Entries map[string]Entry }
	if err := json.Unmarshal(rec.Body.Bytes(), &all); err != nil {
		t.Fatal(err)
	}
	if e, ok := all.Entries["found"]; !ok || e.Value != nil || e.UpdatedAt != 300 {
		t.Fatalf("list: %s", rec.Body)
	}
	if cc := rec.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("Cache-Control = %q", cc)
	}

	for _, bad := range []string{`{"value":"x"}`, `{"value":"x","updated_at":1,"extra":1}`, `nope`} {
		if code, _ := put(bad); code != http.StatusBadRequest {
			t.Errorf("%s: status %d, want 400", bad, code)
		}
	}
}

func TestStatic(t *testing.T) {
	root := t.TempDir()
	for name, body := range map[string]string{
		"index.html":                      "home",
		"404.html":                        "not on the map",
		"assets/maplibre-gl-worker-x.mjs": "export {}",
		"l/hidden-package-001/index.html": "location",
		"browse.html":                     "browse",
		"tiles/night/0/0,0,0.webp":        "webp",
	} {
		p := filepath.Join(root, name)
		os.MkdirAll(filepath.Dir(p), 0o755)
		os.WriteFile(p, []byte(body), 0o644)
	}
	os.WriteFile(filepath.Join(filepath.Dir(root), "secret"), []byte("outside"), 0o644)
	h := staticHandler(root)

	cases := []struct {
		path, wantType, wantBody, wantLocation string
		wantStatus                             int
	}{
		{"/", "text/html", "home", "", 200},
		{"/assets/maplibre-gl-worker-x.mjs", "text/javascript", "export {}", "", 200},
		{"/l/hidden-package-001", "", "", "/l/hidden-package-001/", 301},
		{"/l/hidden-package-001/", "text/html", "location", "", 200},
		{"/browse", "text/html", "browse", "", 200},
		{"/tiles/night/0/0,0,0.webp", "image/webp", "webp", "", 200},
		{"/nope", "text/html", "not on the map", "", 404},
		{"/../secret", "text/html", "not on the map", "", 404},
	}
	for _, c := range cases {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, c.path, nil))
		if rec.Code != c.wantStatus {
			t.Errorf("%s: status %d, want %d", c.path, rec.Code, c.wantStatus)
		}
		if c.wantType != "" && !strings.HasPrefix(rec.Header().Get("Content-Type"), c.wantType) {
			t.Errorf("%s: Content-Type %q, want %s", c.path, rec.Header().Get("Content-Type"), c.wantType)
		}
		if c.wantBody != "" && rec.Body.String() != c.wantBody {
			t.Errorf("%s: body %q, want %q", c.path, rec.Body.String(), c.wantBody)
		}
		if c.wantLocation != "" && rec.Header().Get("Location") != c.wantLocation {
			t.Errorf("%s: Location %q, want %q", c.path, rec.Header().Get("Location"), c.wantLocation)
		}
	}
}

func mustRead(t *testing.T, name string) []byte {
	t.Helper()
	b, err := migrations.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	return b
}
