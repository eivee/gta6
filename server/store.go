package main

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"time"

	_ "modernc.org/sqlite"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Store is the SQLite database at DATA_DIR/app.db.
type Store struct{ db *sql.DB }

// Entry is one key's value. A nil Value is a deletion.
type Entry struct {
	Value     *string `json:"value"`
	UpdatedAt int64   `json:"updated_at"`
}

func openStore(ctx context.Context, path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	dsn := "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	// One writer at a time is all SQLite allows anyway; a single connection avoids SQLITE_BUSY within
	// this process. Traffic is one person's browser.
	db.SetMaxOpenConns(1)
	if err := migrate(ctx, db, path, migrations); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

func (s *Store) Ping(ctx context.Context) error { return s.db.PingContext(ctx) }

// All returns every key, deletions included, so other devices learn about them.
func (s *Store) All(ctx context.Context) (map[string]Entry, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT key, value, updated_at FROM kv`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]Entry{}
	for rows.Next() {
		var k string
		var e Entry
		if err := rows.Scan(&k, &e.Value, &e.UpdatedAt); err != nil {
			return nil, err
		}
		out[k] = e
	}
	return out, rows.Err()
}

// Put stores e under key unless the stored value is newer, and returns what is stored afterwards:
// e itself, or the newer value that won.
func (s *Store) Put(ctx context.Context, key string, e Entry) (Entry, error) {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
		WHERE excluded.updated_at >= kv.updated_at`, key, e.Value, e.UpdatedAt)
	if err != nil {
		return Entry{}, err
	}
	var cur Entry
	err = s.db.QueryRowContext(ctx, `SELECT value, updated_at FROM kv WHERE key = ?`, key).Scan(&cur.Value, &cur.UpdatedAt)
	return cur, err
}

var migrationName = regexp.MustCompile(`^(\d+)_[a-z0-9_]+\.sql$`)

// migrate brings the database up to the newest file in migrations/, which are numbered 001, 002, ...
// without gaps. PRAGMA user_version records how many have run. Each one runs in its own transaction,
// and an existing database is copied to backups/ first, so a bad migration can be undone by hand.
func migrate(ctx context.Context, db *sql.DB, dbPath string, fsys fs.FS) error {
	paths, err := fs.Glob(fsys, "migrations/*.sql")
	if err != nil {
		return err
	}
	slices.Sort(paths)
	for i, p := range paths {
		m := migrationName.FindStringSubmatch(filepath.Base(p))
		if m == nil {
			return fmt.Errorf("migration %s: name must look like 001_what_it_does.sql", p)
		}
		if n, _ := strconv.Atoi(m[1]); n != i+1 {
			return fmt.Errorf("migration %s: expected number %03d, migrations must be numbered without gaps", p, i+1)
		}
	}

	var version int
	if err := db.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&version); err != nil {
		return err
	}
	switch {
	case version > len(paths):
		return fmt.Errorf("database is at schema version %d but this build only knows %d migrations; refusing to run an older build against it", version, len(paths))
	case version == len(paths):
		return nil
	case version > 0:
		backup := filepath.Join(filepath.Dir(dbPath), "backups", fmt.Sprintf("app-v%d-%s.db", version, time.Now().UTC().Format("20060102T150405Z")))
		if err := os.MkdirAll(filepath.Dir(backup), 0o755); err != nil {
			return err
		}
		if _, err := db.ExecContext(ctx, `VACUUM INTO ?`, backup); err != nil {
			return fmt.Errorf("backup before migrating: %w", err)
		}
		log.Printf("backed up schema version %d to %s", version, backup)
	}

	for i := version; i < len(paths); i++ {
		sqlText, err := fs.ReadFile(fsys, paths[i])
		if err != nil {
			return err
		}
		if err := runMigration(ctx, db, string(sqlText), i+1); err != nil {
			return fmt.Errorf("migration %s: %w", paths[i], err)
		}
		log.Printf("applied %s", paths[i])
	}
	return nil
}

func runMigration(ctx context.Context, db *sql.DB, sqlText string, version int) (err error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, tx.Rollback())
		}
	}()
	if _, err = tx.ExecContext(ctx, sqlText); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, fmt.Sprintf(`PRAGMA user_version = %d`, version)); err != nil {
		return err
	}
	return tx.Commit()
}
