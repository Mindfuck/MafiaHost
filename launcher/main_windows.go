package main

import (
	_ "embed"
	"github.com/energye/systray"
	"golang.org/x/sys/windows"
	"log"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

const suffix = ".exe"

// Explorer reads PE resources, while the tray uses the embedded ICO below.
//
//go:generate go run github.com/akavel/rsrc@v0.10.2 -arch amd64 -ico hat.ico -o icon_windows_amd64.syso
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
		systray.SetTooltip(localLabel("Мафія", "Mafia"))
		systray.SetOnClick(func(menu systray.IMenu) { openPanel() })
		systray.SetOnRClick(func(menu systray.IMenu) { menu.ShowMenu() })
		systray.CreateMenu()
		systray.AddMenuItem(localLabel("Відкрити панель", "Open panel"), "").Click(openPanel)
		systray.AddMenuItem(localLabel("Вийти", "Quit"), "").Click(systray.Quit)
		go func() { waitForServer(); systray.Quit() }()
	}, func() { /* The job handle closes at process exit, after the installer starts. */ })
}

func finishUpdate(file, dir string) error {
	cmd := exec.Command(filepath.Join(dir, "MafiaSwap.exe"), "--apply-update", file)
	cmd.Dir = filepath.Dir(file)
	cmd.Env = append(cmd.Environ(), "MAFIA_RESTART_ADDR="+addr)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_BREAKAWAY_FROM_JOB | windows.CREATE_NO_WINDOW}
	return cmd.Start()
}
