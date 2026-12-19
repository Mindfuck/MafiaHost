package main

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const restartExit = 42
const updatePrefix = ".mafia-update-"

func packageDir(file string) string {
	root := filepath.Dir(file)
	if runtime.GOOS == "darwin" {
		return filepath.Dir(filepath.Dir(root))
	}
	return root
}
func stageParent(dir string) string {
	if runtime.GOOS == "darwin" {
		return filepath.Dir(dir)
	}
	return dir
}
func unpack(archive, dest, prefix, digest string) error {
	f, err := os.Open(archive)
	if err != nil {
		return err
	}
	defer f.Close()
	h := sha256.New()
	size, err := io.Copy(h, f)
	if err != nil || hex.EncodeToString(h.Sum(nil)) != digest {
		return errors.New("checksum mismatch")
	}
	z, err := zip.NewReader(f, size)
	if err != nil {
		return err
	}
	if len(z.File) > 5000 {
		return errors.New("too many files")
	}
	if err = os.Mkdir(dest, 0755); err != nil {
		return err
	}
	root, err := os.OpenRoot(dest)
	if err != nil {
		return err
	}
	defer root.Close()
	remaining := uint64(1024 * 1024 * 1024)
	for _, entry := range z.File {
		if !strings.HasPrefix(entry.Name, prefix+"/") {
			return errors.New("unexpected package root")
		}
		name := strings.TrimSuffix(strings.TrimPrefix(entry.Name, prefix+"/"), "/")
		if name == "" && entry.FileInfo().IsDir() {
			continue
		}
		if !fs.ValidPath(name) || name == "." || strings.ContainsAny(name, "\\:") || !filepath.IsLocal(name) {
			return errors.New("invalid file path")
		}
		if entry.FileInfo().IsDir() {
			continue
		}
		if !entry.Mode().IsRegular() || entry.UncompressedSize64 > remaining {
			return errors.New("invalid archive entry")
		}
		remaining -= entry.UncompressedSize64
		rel := filepath.FromSlash(name)
		if err := root.MkdirAll(filepath.Dir(rel), 0755); err != nil {
			return err
		}
		mode := fs.FileMode(0644)
		if entry.Mode()&0111 != 0 {
			mode = 0755
		}
		out, err := root.OpenFile(rel, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
		if err != nil {
			return err
		}
		in, err := entry.Open()
		if err != nil {
			out.Close()
			return err
		}
		n, err := io.Copy(out, io.LimitReader(in, int64(entry.UncompressedSize64)+1))
		in.Close()
		closed := out.Close()
		if err != nil || closed != nil || uint64(n) != entry.UncompressedSize64 {
			return errors.New("incomplete archive entry")
		}
	}
	return nil
}

// Prepare on the same filesystem as the installed application. No files
// in the running installation are touched by the preparation command.
func stageUpdate(file, dir, digest string) error {
	if filepath.Dir(dir) != stageParent(packageDir(file)) || !strings.HasPrefix(filepath.Base(dir), updatePrefix) {
		return errors.New("invalid staging directory")
	}
	prefix := "MafiaHost"
	required := []string{"MafiaHost" + suffix, "bin/mafia-server" + suffix, "bin/livekit-server" + suffix, "bin/cloudflared" + suffix, "client/dist/index.html"}
	if runtime.GOOS == "darwin" {
		prefix += ".app"
		required = []string{"Contents/MacOS/MafiaHost", "Contents/Helpers/mafia-server", "Contents/Helpers/livekit-server", "Contents/Helpers/cloudflared", "Contents/Resources/client/dist/index.html"}
	}
	dest := filepath.Join(dir, prefix)
	path := filepath.Join(dir, "release.zip")
	if err := unpack(path, dest, prefix, digest); err != nil {
		return err
	}
	for i, name := range required {
		info, err := os.Stat(filepath.Join(dest, name))
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 || (runtime.GOOS != "windows" && i < 4 && info.Mode()&0111 == 0) {
			return fmt.Errorf("missing component %s", name)
		}
	}
	if runtime.GOOS == "darwin" {
		if err := exec.Command("/usr/bin/codesign", "--verify", "--deep", "--strict", dest).Run(); err != nil {
			return err
		}
	}
	if runtime.GOOS == "windows" {
		// An independent copy can replace the launcher once the old job exits.
		current, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		if err = os.WriteFile(filepath.Join(dir, "MafiaSwap.exe"), current, 0700); err != nil {
			return err
		}
	}
	if err := os.Remove(path); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(dir, "prepared"), []byte(digest), 0600); err != nil {
		return err
	}
	// Validate destinations before asking the running server to stop.
	_, err := updatePlan(dir, packageDir(file))
	return err
}

func move(from, to string) error {
	for i := 0; ; i++ {
		err := os.Rename(from, to)
		if err == nil || runtime.GOOS != "windows" || i == 40 || errors.Is(err, fs.ErrNotExist) {
			return err
		}
		time.Sleep(200 * time.Millisecond)
	}
}

type replacement struct{ from, to, backup string }

// Only package files are replaced. Existing data, custom themes, music
// and files not shipped by the new version stay where they are.
func replaceFiles(plan []replacement, launch func() error) (err error) {
	var changed []replacement
	defer func() {
		if err == nil {
			return
		}
		for i := len(changed) - 1; i >= 0; i-- {
			p := changed[i]
			if e := move(p.to, p.from); e != nil && !errors.Is(e, fs.ErrNotExist) {
				err = errors.Join(err, e)
			}
			if p.backup != "" {
				if e := move(p.backup, p.to); e != nil {
					err = errors.Join(err, e)
				}
			}
		}
	}()
	for _, p := range plan {
		if err = os.MkdirAll(filepath.Dir(p.to), 0755); err != nil {
			return err
		}
		if info, e := os.Lstat(p.to); e == nil {
			if runtime.GOOS != "darwin" && !info.Mode().IsRegular() {
				return errors.New("unexpected destination file")
			}
			if err = os.MkdirAll(filepath.Dir(p.backup), 0700); err != nil {
				return err
			}
			if err = move(p.to, p.backup); err != nil {
				return err
			}
		} else if errors.Is(e, fs.ErrNotExist) {
			p.backup = ""
		} else {
			return e
		}
		changed = append(changed, p)
		if err = move(p.from, p.to); err != nil {
			return err
		}
	}
	return launch()
}

func updatePlan(dir, dest string) ([]replacement, error) {
	if filepath.Dir(dir) != stageParent(dest) || !strings.HasPrefix(filepath.Base(dir), updatePrefix) {
		return nil, errors.New("invalid update directory")
	}
	if _, err := os.Stat(filepath.Join(dir, "prepared")); err != nil {
		return nil, err
	}
	if runtime.GOOS == "darwin" {
		return []replacement{{filepath.Join(dir, "MafiaHost.app"), dest, filepath.Join(dir, "previous.app")}}, nil
	}
	src := filepath.Join(dir, "MafiaHost")
	list := []replacement{}
	err := filepath.WalkDir(src, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		if !d.Type().IsRegular() {
			return errors.New("unexpected file type")
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		head, _, _ := strings.Cut(filepath.ToSlash(rel), "/")
		switch head {
		case "MafiaHost" + suffix, "client", "bin", "licenses", "README.md", "LICENSE", "THIRD_PARTY.md":
		default:
			return errors.New("unexpected component")
		}
		// Don't traverse local symlinks into unrelated directories.
		for parent := filepath.Dir(rel); parent != "."; parent = filepath.Dir(parent) {
			info, e := os.Lstat(filepath.Join(dest, parent))
			if e == nil && (!info.IsDir() || info.Mode()&os.ModeSymlink != 0) {
				return errors.New("unexpected destination")
			}
			if e != nil && !errors.Is(e, fs.ErrNotExist) {
				return e
			}
		}
		list = append(list, replacement{path, filepath.Join(dest, rel), filepath.Join(dir, "previous", rel)})
		return nil
	})
	return list, err
}

func applyUpdate(file, dir string) error {
	dest := packageDir(file)
	plan, err := updatePlan(dir, dest)
	if err != nil {
		return err
	}
	launch := func() error {
		cmd := exec.Command(file)
		cmd.Dir = stageParent(dest)
		cmd.Env = append(os.Environ(), "MAFIA_RESTART_DIR="+dir)
		if err := cmd.Start(); err != nil {
			return err
		}
		exited := make(chan error, 1)
		go func() { exited <- cmd.Wait() }()
		for i := 0; i < 180; i++ {
			if _, err := os.Stat(filepath.Join(dir, "started")); err == nil {
				return nil
			}
			select {
			case <-exited:
				return errors.New("new launcher exited before startup")
			case <-time.After(250 * time.Millisecond):
			}
		}
		// Don't replace a running program's files on a slow startup.
		log.Print("Startup not confirmed. Backup kept in ", dir)
		return nil
	}
	if err = replaceFiles(plan, launch); err != nil {
		log.Print("Installation rolled back: ", err)
		cmd := exec.Command(file)
		cmd.Dir = stageParent(dest)
		if e := cmd.Start(); e != nil {
			return errors.Join(err, e)
		}
		return err
	}
	if _, e := os.Stat(filepath.Join(dir, "started")); e == nil {
		_ = os.RemoveAll(dir)
	}
	return nil
}

// On Windows the installer cannot delete its own running executable.
func cleanupInstaller(dir string) {
	for i := 0; i < 15; i++ {
		time.Sleep(time.Second)
		if err := os.Remove(filepath.Join(dir, "MafiaSwap.exe")); err == nil || errors.Is(err, fs.ErrNotExist) {
			_ = os.Remove(dir)
			return
		}
	}
}
