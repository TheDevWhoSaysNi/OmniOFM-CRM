package main

// Video compression for vault uploads (Ryan, 2026-11-30): large videos are shrunk with FFmpeg before they are stored.
// Max 1080p-class size, H.264 + AAC MP4. If FFmpeg is missing, fails, or the result is not smaller, the original is used.

import (
	"context"
	"io"
	"log"
	"os"
	"os/exec"
	"strconv"
	"time"
)

// compressAbove: only videos bigger than this are compressed (default 50 MB, set VIDEO_COMPRESS_ABOVE_MB to change).
var compressAbove = func() int64 {
	if mb, err := strconv.Atoi(os.Getenv("VIDEO_COMPRESS_ABOVE_MB")); err == nil && mb > 0 {
		return int64(mb) << 20
	}
	return 50 << 20
}()

// compressVideo reads a video from in and returns an open temp file with the compressed MP4 and its size.
// The caller must close and delete the file (cleanup). ok=false means "keep the original".
func compressVideo(ctx context.Context, in io.Reader) (out *os.File, size int64, cleanup func(), ok bool) {
	var rm func() // removes the temp files
	ff, err := exec.LookPath("ffmpeg")
	if err != nil {
		return nil, 0, nil, false
	}
	src, err := os.CreateTemp("", "crm-in-*")
	if err != nil {
		return nil, 0, nil, false
	}
	dst := src.Name() + ".mp4"
	rm = func() { os.Remove(src.Name()); os.Remove(dst) }
	if _, err := io.Copy(src, in); err != nil {
		src.Close()
		rm()
		return nil, 0, nil, false
	}
	src.Close()

	ctx, cancel := context.WithTimeout(ctx, 8*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, ff, "-y", "-i", src.Name(),
		"-vf", "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
		"-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", dst)
	if err := cmd.Run(); err != nil {
		log.Printf("ffmpeg compress failed: %v", err)
		rm()
		return nil, 0, nil, false
	}
	f, err := os.Open(dst)
	if err != nil {
		rm()
		return nil, 0, nil, false
	}
	st, err := f.Stat()
	orig, _ := os.Stat(src.Name())
	if err != nil || orig == nil || st.Size() >= orig.Size() {
		f.Close()
		rm()
		return nil, 0, nil, false
	}
	return f, st.Size(), func() { f.Close(); rm() }, true
}
