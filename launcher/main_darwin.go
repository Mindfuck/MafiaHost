package main

import (
	_ "embed"
	"os"
	"os/exec"
	"os/signal"
	"syscall"
	"time"

	"github.com/energye/systray"
)

const suffix = ""

//go:embed hat.png
var icon []byte

func browser(url string) { _ = exec.Command("/usr/bin/open", url).Run() }
func prepare()           { child.SysProcAttr = &syscall.SysProcAttr{Setpgid: true} }

func run() {
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP)
	stopped := make(chan struct{})
	systray.Run(func() {
		systray.SetTemplateIcon(icon, icon)
		systray.SetTooltip(localLabel("Мафія", "Mafia"))
		systray.CreateMenu()
		systray.AddMenuItem(localLabel("Відкрити панель", "Open panel"), "").Click(func() { go openPanel() })
		systray.AddMenuItem(localLabel("Вийти", "Quit"), "").Click(systray.Quit)
		go func() {
			waitForServer()
			close(stopped)
			systray.Quit()
		}()
		go func() { <-signals; systray.Quit() }()
	}, func() {
		// Let the game server shut down its services first, then clean up its group.
		_ = child.Process.Signal(syscall.SIGTERM)
		select {
		case <-stopped:
		case <-time.After(3 * time.Second):
		}
		_ = syscall.Kill(-child.Process.Pid, syscall.SIGTERM)
	})
}
