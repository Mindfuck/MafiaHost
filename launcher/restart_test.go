//go:build linux || windows

package main

import (
	"archive/zip"
	"crypto/sha256"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

// Run the test executable as a stand-in game server. The actual launcher,
// staging, file replacement and restart paths all run on the native OS.
func TestMain(m *testing.M) {
	if os.Getenv("MAFIA_TEST_SERVER") != "1" {
		os.Exit(m.Run())
	}
	if _, err := os.Stat("data/keep"); err != nil {
		log.Fatal(err)
	}
	if _, err := os.Stat("client/dist/index.html"); err == nil {
		go func() {
			for i := 0; i < 150; i++ {
				if _, err := os.Stat("data/stop"); err == nil {
					os.Exit(0)
				}
				time.Sleep(200 * time.Millisecond)
			}
			os.Exit(1)
		}()
		log.Fatal(http.ListenAndServe("127.0.0.1:"+os.Getenv("PORT"), http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			fmt.Fprint(w, "ok")
		})))
	}
	dir := os.Getenv("MAFIA_UPDATE_DIR")
	if err := os.Mkdir(dir, 0700); err != nil {
		log.Fatal(err)
	}
	if err := os.Rename("fixture.zip", filepath.Join(dir, "release.zip")); err != nil {
		log.Fatal(err)
	}
	cmd := exec.Command(os.Getenv("MAFIA_LAUNCHER"), "--prepare-update", os.Getenv("MAFIA_TEST_DIGEST"))
	if b, err := cmd.CombinedOutput(); err != nil {
		log.Fatalf("prepare: %v %s", err, b)
	}
	os.Exit(restartExit)
}

func TestNativeRestart(t *testing.T) {
	root := t.TempDir()
	path := func(rel string) string { return filepath.Join(root, rel) }
	check := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	launcher := "MafiaHost" + suffix
	server := "bin/mafia-server" + suffix
	build := exec.Command("go", "build", "-o", path(launcher), ".")
	if b, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build: %v %s", err, b)
	}
	check(os.Mkdir(path("bin"), 0755))
	check(os.Mkdir(path("data"), 0700))
	check(os.WriteFile(path("data/keep"), []byte("ok"), 0600))
	self, err := os.Executable()
	check(err)
	binary, err := os.ReadFile(self)
	check(err)
	check(os.WriteFile(path(server), binary, 0755))
	f, err := os.Create(path("fixture.zip"))
	check(err)
	hash := sha256.New()
	z := zip.NewWriter(io.MultiWriter(f, hash))
	for _, name := range []string{launcher, server, "bin/livekit-server" + suffix, "bin/cloudflared" + suffix, "client/dist/index.html"} {
		header := zip.FileHeader{Name: "MafiaHost/" + name}
		header.SetMode(0755)
		w, err := z.CreateHeader(&header)
		check(err)
		b := []byte("fixture")
		if name == server || name == launcher {
			b, err = os.ReadFile(path(name))
			check(err)
		}
		_, err = w.Write(b)
		check(err)
	}
	check(z.Close())
	check(f.Close())
	cmd := exec.Command(path(launcher))
	cmd.Env = append(os.Environ(), "MAFIA_TEST_SERVER=1", "NO_BROWSER=1", "DATA_DIR="+path("data"), fmt.Sprintf("MAFIA_TEST_DIGEST=%x", hash.Sum(nil)))
	check(cmd.Run())
	ok := false
	for i := 0; i < 200; i++ {
		time.Sleep(100 * time.Millisecond)
		dirs, err := filepath.Glob(path(updatePrefix + "*"))
		check(err)
		if _, err := os.Stat(path("client/dist/index.html")); err == nil && len(dirs) == 0 {
			ok = true
			break
		}
	}
	check(os.WriteFile(path("data/stop"), nil, 0600))
	time.Sleep(900 * time.Millisecond)
	if !ok {
		b, _ := os.ReadFile(path("data/launcher.log"))
		t.Fatalf("restart not confirmed: %s", b)
	}
}
