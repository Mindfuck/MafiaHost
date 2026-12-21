package main

import (
	"os"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Query the linked executable via the same icon resources Windows Explorer uses.
func TestLauncherIcon(t *testing.T) {
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	path, err := windows.UTF16PtrFromString(exe)
	if err != nil {
		t.Fatal(err)
	}
	extract := windows.NewLazySystemDLL("shell32.dll").NewProc("ExtractIconExW")
	count, _, err := extract.Call(uintptr(unsafe.Pointer(path)), uintptr(^uint32(0)), 0, 0, 0)
	if count == 0 || uint32(count) == ^uint32(0) {
		t.Fatalf("missing application icon: count=%d err=%v", count, err)
	}
}
