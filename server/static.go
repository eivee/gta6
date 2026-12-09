package main

import (
	"errors"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"
)

func init() {
	// Go's built-in table depends on the OS's mime.types, which Alpine doesn't ship. MapLibre's worker
	// is a module script: browsers refuse to run it unless it is served as JavaScript.
	for ext, typ := range map[string]string{
		".mjs":  "text/javascript; charset=utf-8",
		".js":   "text/javascript; charset=utf-8",
		".json": "application/json",
		".webp": "image/webp",
		".avif": "image/avif",
		".svg":  "image/svg+xml",
		".wasm": "application/wasm",
		".xml":  "application/xml",
		".txt":  "text/plain; charset=utf-8",
	} {
		if err := mime.AddExtensionType(ext, typ); err != nil {
			panic(err)
		}
	}
}

// staticHandler serves the built site the way GitHub Pages does: a file, a folder's index.html
// (redirecting /a/b to /a/b/ so relative links work), /a/b.html for /a/b, and 404.html otherwise.
func staticHandler(root string) http.Handler {
	fsys := os.DirFS(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		name := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if name == "" {
			name = "."
		}

		if info, err := fs.Stat(fsys, name); err == nil {
			if !info.IsDir() {
				serveFile(w, r, fsys, name, http.StatusOK)
				return
			}
			if _, err := fs.Stat(fsys, path.Join(name, "index.html")); err == nil {
				if !strings.HasSuffix(r.URL.Path, "/") {
					target := r.URL.Path + "/"
					if r.URL.RawQuery != "" {
						target += "?" + r.URL.RawQuery
					}
					http.Redirect(w, r, target, http.StatusMovedPermanently)
					return
				}
				serveFile(w, r, fsys, path.Join(name, "index.html"), http.StatusOK)
				return
			}
		}
		if name != "." && !strings.HasSuffix(name, ".html") {
			if _, err := fs.Stat(fsys, name+".html"); err == nil {
				serveFile(w, r, fsys, name+".html", http.StatusOK)
				return
			}
		}
		serveFile(w, r, fsys, "404.html", http.StatusNotFound)
	})
}

func serveFile(w http.ResponseWriter, r *http.Request, fsys fs.FS, name string, status int) {
	f, err := fsys.Open(name)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			http.NotFound(w, r)
			return
		}
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}

	h := w.Header()
	switch ext := path.Ext(name); {
	case strings.HasPrefix(name, "assets/"):
		h.Set("Cache-Control", "public, max-age=31536000, immutable") // content-hashed names
	case ext == ".html", name == "sw.js", ext == ".json", ext == ".xml":
		h.Set("Cache-Control", "no-cache")
	default:
		h.Set("Cache-Control", "public, max-age=86400")
	}
	if ext := path.Ext(name); ext == ".json" || strings.HasPrefix(mime.TypeByExtension(ext), "image/") {
		h.Set("Access-Control-Allow-Origin", "*") // the data is meant to be reused, as on GitHub Pages
	}

	if status != http.StatusOK {
		if typ := mime.TypeByExtension(path.Ext(name)); typ != "" {
			h.Set("Content-Type", typ)
		}
		w.WriteHeader(status)
		if r.Method != http.MethodHead {
			_, _ = io.Copy(w, f)
		}
		return
	}
	rs, ok := f.(io.ReadSeeker)
	if !ok {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	http.ServeContent(w, r, name, info.ModTime(), rs)
}
