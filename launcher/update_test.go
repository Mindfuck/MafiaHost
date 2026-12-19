package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

func TestUnpack(t *testing.T) {
	for _, tc := range []struct {
		name           string
		mode           os.FileMode
		badHash, valid bool
	}{
		{"MafiaHost/bin/app", 0755, false, true},
		{"MafiaHost/bin/app", 0755, true, false},
		{"MafiaHost/../outside", 0644, false, false},
		{"Other/file", 0644, false, false},
		{"MafiaHost/link", os.ModeSymlink | 0777, false, false},
		{"MafiaHost/..\\outside", 0644, false, false},
	} {
		dir := t.TempDir()
		archive := filepath.Join(dir, "release.zip")
		var data bytes.Buffer
		z := zip.NewWriter(&data)
		header := zip.FileHeader{Name: tc.name}
		header.SetMode(tc.mode)
		w, err := z.CreateHeader(&header)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write([]byte("file")); err != nil {
			t.Fatal(err)
		}
		if err = z.Close(); err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(archive, data.Bytes(), 0600); err != nil {
			t.Fatal(err)
		}
		digest := fmt.Sprintf("%x", sha256.Sum256(data.Bytes()))
		if tc.badHash {
			digest = "bad"
		}
		err = unpack(archive, filepath.Join(dir, "output"), "MafiaHost", digest)
		if (err == nil) != tc.valid {
			t.Fatalf("%s: %v", tc.name, err)
		}
		if _, err = os.Stat(filepath.Join(dir, "outside")); !os.IsNotExist(err) {
			t.Fatal("archive escaped")
		}
	}
}
func TestRollback(t *testing.T) {
	dir := t.TempDir()
	path := func(name string) string { return filepath.Join(dir, name) }
	for _, name := range []string{"old", "new", "extra", "user-data"} {
		if err := os.WriteFile(path(name), []byte(name), 0600); err != nil {
			t.Fatal(err)
		}
	}
	plan := []replacement{{path("new"), path("old"), path("backup")}, {path("extra"), path("installed"), path("before")}}
	fail := errors.New("could not start")
	if err := replaceFiles(plan, func() error { return fail }); !errors.Is(err, fail) {
		t.Fatal(err)
	}
	for _, name := range []string{"old", "new", "extra", "user-data"} {
		if b, err := os.ReadFile(path(name)); err != nil || string(b) != name {
			t.Fatalf("restore %s: %v", name, err)
		}
	}
	if _, err := os.Stat(path("installed")); !os.IsNotExist(err) {
		t.Fatal("unexpected file")
	}
	if err := replaceFiles(plan, func() error { return nil }); err != nil {
		t.Fatal(err)
	}
	if b, err := os.ReadFile(path("old")); err != nil || string(b) != "new" {
		t.Fatal("not replaced")
	}
}
