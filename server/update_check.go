package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
)

// updateCheck is run nightly by a Coolify scheduled task (`server update-check`). When the fork's
// branch has moved past the commit this build came from, it asks Coolify to deploy. Coolify can't
// receive GitHub webhooks here (it is only reachable on the LAN and tailnet), so it polls instead.
func updateCheck(ctx context.Context, built string) error {
	repo := env("UPDATE_REPO", "eivee/gta6")
	branch := env("UPDATE_BRANCH", "main")
	coolify := strings.TrimRight(mustEnv("COOLIFY_API_URL"), "/")
	token := mustEnv("COOLIFY_API_TOKEN")
	app := env("GTA6_APP_UUID", env("COOLIFY_RESOURCE_UUID", ""))
	if app == "" {
		return fmt.Errorf("set GTA6_APP_UUID to the Coolify application's uuid")
	}
	if built == "" {
		return fmt.Errorf("this build doesn't know its commit (SOURCE_COMMIT was empty), so it can't tell whether it is current")
	}

	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	head, err := githubHead(ctx, repo, branch)
	if err != nil {
		return err
	}
	if head == built {
		log.Printf("up to date at %s", built)
		return nil
	}
	log.Printf("%s/%s is at %s, this build is %s: starting a deploy", repo, branch, head, built)

	body, _ := json.Marshal(map[string]string{"uuid": app})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, coolify+"/api/v1/deploy", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	if res.StatusCode/100 != 2 {
		return fmt.Errorf("coolify deploy: %s: %s", res.Status, out)
	}
	log.Printf("coolify: %s", bytes.TrimSpace(out))
	return nil
}

func githubHead(ctx context.Context, repo, branch string) (string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("https://api.github.com/repos/%s/commits/%s", repo, branch), nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/vnd.github.sha")
	req.Header.Set("User-Agent", "gta6-update-check")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	out, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("github %s@%s: %s: %s", repo, branch, res.Status, out)
	}
	return strings.TrimSpace(string(out)), nil
}
