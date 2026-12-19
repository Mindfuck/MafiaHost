package main

import (
	_ "embed"
	"github.com/energye/systray"
	"golang.org/x/sys/windows"
	"log"
	"os/exec"
	"syscall"
	"unsafe"
)

const suffix = ".exe"

//go:embed hat.ico
var icon []byte
var job windows.Handle

func browser(url string) {
	opener := exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url)
	opener.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_BREAKAWAY_FROM_JOB}
	_ = opener.Run()
}
func prepare() {
	// Attach this launcher before spawning so every descendant inherits the job.
	var e error
	job, e = windows.CreateJobObject(nil, nil)
	if e != nil {
		log.Fatal(e)
	}
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | windows.JOB_OBJECT_LIMIT_BREAKAWAY_OK
	if _, e = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); e != nil {
		log.Fatal(e)
	}
	if e = windows.AssignProcessToJobObject(job, windows.CurrentProcess()); e != nil {
		log.Fatal(e)
	}
	child.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
}
func run() {
	systray.Run(func() {
		systray.SetIcon(icon)
		systray.SetTooltip("MafiaHost")
		systray.SetOnClick(func(menu systray.IMenu) { openPanel() })
		systray.SetOnRClick(func(menu systray.IMenu) { menu.ShowMenu() })
		systray.CreateMenu()
		systray.AddMenuItem("Відкрити панель", "").Click(openPanel)
		systray.AddMenuItem("Вийти", "").Click(systray.Quit)
		go func() { _ = child.Wait(); systray.Quit() }()
	}, func() { _ = windows.CloseHandle(job) })
}
