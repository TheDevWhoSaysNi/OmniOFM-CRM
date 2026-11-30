package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// Makes a high-bitrate 4K clip, compresses it, and checks the result is a smaller playable MP4 within 1920 px.
func TestCompressVideo(t *testing.T) {
	if _, err := exec.LookPath("ffmpeg"); err != nil {
		t.Skip("ffmpeg not installed")
	}
	dir := t.TempDir()
	src := filepath.Join(dir, "big.mp4")
	if out, err := exec.Command("ffmpeg", "-y", "-f", "lavfi", "-i", "testsrc2=size=3840x2160:rate=30", "-t", "3",
		"-c:v", "libx264", "-crf", "8", "-pix_fmt", "yuv420p", src).CombinedOutput(); err != nil {
		t.Fatalf("make clip: %v %s", err, out)
	}
	in, _ := os.Open(src)
	defer in.Close()
	orig, _ := os.Stat(src)

	out, size, cleanup, ok := compressVideo(context.Background(), in)
	if !ok {
		t.Fatal("expected compression")
	}
	defer cleanup()
	if size >= orig.Size() {
		t.Fatalf("not smaller: %d >= %d", size, orig.Size())
	}
	probe, err := exec.Command("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,codec_name",
		"-of", "csv=p=0", out.Name()).Output()
	if err != nil {
		t.Fatalf("output not playable: %v", err)
	}
	t.Logf("original %d bytes -> %d bytes, stream: %s", orig.Size(), size, probe)
	if string(probe) != "h264,1920,1080\n" {
		t.Fatalf("unexpected stream %q", probe)
	}
}
