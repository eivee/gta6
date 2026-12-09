package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"
)

const (
	maxKeyLen   = 256
	maxBodySize = 8 << 20 // the "found" list for every location is a few hundred KB
)

type api struct {
	store  *Store
	commit string
}

func (a *api) routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/kv", a.list)
	mux.HandleFunc("PUT /api/kv/{key}", a.put)
	mux.HandleFunc("GET /api/version", a.version)
	mux.HandleFunc("GET /healthz", a.health)
}

// GET /api/kv: {"entries": {"<key>": {"value": "<string or null>", "updated_at": <ms>}}}
func (a *api) list(w http.ResponseWriter, r *http.Request) {
	entries, err := a.store.All(r.Context())
	if err != nil {
		serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"entries": entries})
}

// PUT /api/kv/{key} with {"value": "<string or null>", "updated_at": <ms>}. Answers with what is
// stored afterwards, which is a newer value from another device if that one won.
func (a *api) put(w http.ResponseWriter, r *http.Request) {
	key := r.PathValue("key")
	if key == "" || len(key) > maxKeyLen {
		http.Error(w, "key must be 1 to 256 bytes", http.StatusBadRequest)
		return
	}
	var e Entry
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodySize))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&e); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			http.Error(w, "body too large", http.StatusRequestEntityTooLarge)
			return
		}
		http.Error(w, "body must be {\"value\": string|null, \"updated_at\": ms}", http.StatusBadRequest)
		return
	}
	if e.UpdatedAt <= 0 {
		http.Error(w, "updated_at must be a positive millisecond timestamp", http.StatusBadRequest)
		return
	}
	cur, err := a.store.Put(r.Context(), key, e)
	if err != nil {
		serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, cur)
}

func (a *api) version(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"commit": a.commit})
}

func (a *api) health(w http.ResponseWriter, r *http.Request) {
	if err := a.store.Ping(r.Context()); err != nil {
		http.Error(w, "database unavailable", http.StatusServiceUnavailable)
		return
	}
	w.Write([]byte("ok\n"))
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("write response: %v", err)
	}
}

func serverError(w http.ResponseWriter, err error) {
	log.Printf("%s: %v", time.Now().UTC().Format(time.RFC3339), err)
	http.Error(w, "internal error", http.StatusInternalServerError)
}
