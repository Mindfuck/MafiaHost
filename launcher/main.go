package main

import (
	"crypto/rand"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
)

var addr string
var child *exec.Cmd
var updating atomic.Bool

func waitForServer() {
	_ = child.Wait()
	if child.ProcessState != nil && child.ProcessState.ExitCode() == restartExit {
		updating.Store(true)
	}
}

func freePort(n int) string {
	for ; n < 65536; n++ {
		l, err := net.Listen("tcp", fmt.Sprintf(":%d", n))
		if err == nil {
			l.Close()
			return strconv.Itoa(n)
		}
	}
	log.Fatal("No free ports")
	return ""
}

func localLabel(uk, en string) string {
	if os.Getenv("MAFIA_LANG") == "en" {
		return en
	}
	return uk
}

func openPanel() {
	if os.Getenv("NO_BROWSER") == "" {
		browser(addr + "/setup" + localLabel("", "?lang=en"))
	}
}

func main() {
	file, err := os.Executable()
	if err != nil {
		log.Fatal(err)
	}
	if len(os.Args) == 3 && os.Args[1] == "--prepare-update" {
		if err := stageUpdate(file, os.Getenv("MAFIA_UPDATE_DIR"), os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if runtime.GOOS == "windows" && len(os.Args) == 3 && os.Args[1] == "--apply-update" && filepath.Base(file) == "MafiaSwap.exe" {
		if err := applyUpdate(os.Args[2], filepath.Dir(file)); err != nil {
			log.Fatal(err)
		}
		return
	}
	parent := stageParent(packageDir(file))
	stage := filepath.Join(parent, updatePrefix+rand.Text())
	previous := os.Getenv("MAFIA_RESTART_DIR")
	oldAddr := os.Getenv("MAFIA_RESTART_ADDR")
	os.Unsetenv("MAFIA_RESTART_DIR")
	os.Unsetenv("MAFIA_RESTART_ADDR")
	restarting := filepath.Dir(previous) == parent && strings.HasPrefix(filepath.Base(previous), updatePrefix)
	root := filepath.Dir(file)
	binDir := filepath.Join(root, "bin")
	dataDir := os.Getenv("DATA_DIR")
	if runtime.GOOS == "darwin" {
		// Keep the signed .app read-only, even when launched from Downloads.
		contents := filepath.Dir(root)
		root = filepath.Join(contents, "Resources")
		binDir = filepath.Join(contents, "Helpers")
		if dataDir == "" {
			configDir, err := os.UserConfigDir()
			if err != nil {
				log.Fatal(err)
			}
			dataDir = filepath.Join(configDir, "MafiaHost")
		}
	}
	if dataDir == "" {
		dataDir = filepath.Join(root, "data")
	}
	if err = os.Chdir(root); err != nil {
		log.Fatal(err)
	}
	if err = os.MkdirAll(dataDir, 0700); err != nil {
		log.Fatal(err)
	}
	output, err := os.OpenFile(filepath.Join(dataDir, "launcher.log"), os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0600)
	if err != nil {
		log.Fatal(err)
	}
	defer output.Close()
	log.SetOutput(output)
	port := freePort(3000)
	addr = "http://127.0.0.1:" + port
	child = exec.Command(filepath.Join(binDir, "mafia-server"+suffix))
	child.Env = append(os.Environ(), "PORT="+port, "LIVEKIT_PORT="+freePort(7880),
		"MAFIA_LAUNCHER="+file, "MAFIA_UPDATE_DIR="+stage, "MAFIA_PORTABLE=1", "MAFIA_BIN_DIR="+binDir, "DATA_DIR="+dataDir)
	child.Stdout = output
	child.Stderr = output
	prepare()
	if err = child.Start(); err != nil {
		log.Fatal(err)
	}
	go func() {
		h := http.Client{Timeout: time.Second}
		for i := 0; i < 100; i++ {
			resp, e := h.Get(addr + "/api/health")
			if e == nil {
				resp.Body.Close()
				if resp.StatusCode == 200 {
					if restarting {
						if f, e := os.OpenFile(filepath.Join(previous, "started"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600); e == nil {
							f.Close()
						}
						if runtime.GOOS == "windows" {
							go cleanupInstaller(previous)
						}
					}
					if !restarting || oldAddr != addr {
						openPanel()
					}
					return
				}
			}
			time.Sleep(150 * time.Millisecond)
		}
		log.Println("Startup timed out")
		if restarting {
			_ = child.Process.Kill()
		}
	}()
	run()
	if updating.Load() {
		if err := finishUpdate(file, stage); err != nil {
			log.Printf("Update failed: %v", err)
		}
	}
}
