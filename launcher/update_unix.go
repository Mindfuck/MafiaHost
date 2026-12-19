//go:build !windows

package main

import "os"

func finishUpdate(file, dir string) error {
	if err := os.Chdir(stageParent(packageDir(file))); err != nil {
		return err
	}
	os.Setenv("MAFIA_RESTART_ADDR", addr)
	return applyUpdate(file, dir)
}
