package main

import (
	"os"
	"os/exec"
	"os/signal"
	"syscall"
)

const suffix = ""

func browser(url string) { _ = exec.Command("xdg-open", url).Start() }
func prepare()           { child.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGTERM} }
func run() {
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGINT, syscall.SIGTERM, syscall.SIGHUP)
	go func() { <-signals; _ = child.Process.Signal(syscall.SIGTERM) }()
	_ = child.Wait()
	_ = syscall.Kill(-child.Process.Pid, syscall.SIGTERM)
}
