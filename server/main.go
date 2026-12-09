// Command server serves the built map (dist/) and a small key-value API backed by SQLite, so the
// progress the site keeps in localStorage follows you between devices (src/sync.ts).
//
//	server               run the web server
//	server update-check  deploy through Coolify when the fork has new commits (see update_check.go)
//
// Settings come from the environment: ADDR (:8080), DATA_DIR (/data), WEB_ROOT (/srv/www).
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

// commit is set at build time with -ldflags "-X main.commit=...".
var commit string

func main() {
	log.SetFlags(0)
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	built := env("SOURCE_COMMIT", commit)
	if len(os.Args) > 1 && os.Args[1] == "update-check" {
		if err := updateCheck(ctx, built); err != nil {
			log.Fatal(err)
		}
		return
	}
	if err := serve(ctx, built); err != nil {
		log.Fatal(err)
	}
}

func serve(ctx context.Context, built string) error {
	store, err := openStore(ctx, filepath.Join(env("DATA_DIR", "/data"), "app.db"))
	if err != nil {
		return err
	}
	defer store.Close()

	mux := http.NewServeMux()
	(&api{store: store, commit: built}).routes(mux)
	mux.Handle("/", staticHandler(env("WEB_ROOT", "/srv/www")))

	srv := &http.Server{
		Addr:              env("ADDR", ":8080"),
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}
	errc := make(chan error, 1)
	go func() { errc <- srv.ListenAndServe() }()
	log.Printf("listening on %s (commit %q)", srv.Addr, built)

	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func mustEnv(key string) string {
	v := os.Getenv(key)
	if v == "" {
		log.Fatalf("%s is not set", key)
	}
	return v
}
