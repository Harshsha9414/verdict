package media

import (
	"errors"
	"strings"
	"testing"
)

func TestAllowlistCountsAndBlocks(t *testing.T) {
	byBlock := map[string]int{}
	for mime, info := range allowed {
		if info.MIME != mime {
			t.Errorf("entry %q has MIME %q", mime, info.MIME)
		}
		byBlock[info.Block]++
		if info.Name == "" {
			t.Errorf("entry %q has no display name", mime)
		}
	}
	want := map[string]int{BlockDocument: 1, BlockImage: 8, BlockAudio: 13, BlockVideo: 8}
	for block, n := range want {
		if byBlock[block] != n {
			t.Errorf("block %s has %d types, want %d", block, byBlock[block], n)
		}
	}
	if info, _ := Lookup("application/pdf"); info.MaxBytes != 50*MB {
		t.Errorf("PDF cap = %d, want 50 MB", info.MaxBytes)
	}
	for mime, info := range allowed {
		if mime != "application/pdf" && info.MaxBytes != 100*MB {
			t.Errorf("%s cap = %d, want 100 MB", mime, info.MaxBytes)
		}
	}
}

func TestNormalizeDeclaredType(t *testing.T) {
	cases := map[string]string{
		"application/pdf":                   "application/pdf",
		"  Application/PDF ; charset=utf-8": "application/pdf",
		"image/HEIC;foo=bar":                "image/heic",
		"":                                  "",
	}
	for in, want := range cases {
		if got := NormalizeDeclaredType(in); got != want {
			t.Errorf("NormalizeDeclaredType(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestResolveEveryExtensionPair(t *testing.T) {
	for ext, mimes := range extMIMEs {
		for _, mime := range mimes {
			info, err := Resolve(mime, "upload."+ext)
			if err != nil {
				t.Errorf("Resolve(%q, upload.%s) error: %v", mime, ext, err)
				continue
			}
			if info.MIME != mime {
				t.Errorf("Resolve(%q, upload.%s) MIME = %q", mime, ext, info.MIME)
			}
			upper, err := Resolve(mime, "UPLOAD."+strings.ToUpper(ext))
			if err != nil || upper.MIME != mime {
				t.Errorf("uppercase extension Resolve(%q, UPLOAD.%s) = %v, %v", mime, strings.ToUpper(ext), upper, err)
			}
		}
	}
}

func TestExtensionTablePointsAtRealTypes(t *testing.T) {
	for ext, mimes := range extMIMEs {
		if len(mimes) == 0 {
			t.Errorf("extension %q has no MIME types", ext)
		}
		for _, m := range mimes {
			if _, ok := allowed[m]; !ok {
				t.Errorf("extension %q maps to %q which is not in the allowlist", ext, m)
			}
		}
	}
}

func TestMIMEForExtension(t *testing.T) {
	cases := []struct {
		filename string
		want     string
		ok       bool
	}{
		{"lease.pdf", "application/pdf", true},
		{"LEASE.PDF", "application/pdf", true},
		{"photo.heic", "image/heic", true},
		{"photo.jpeg", "image/jpeg", true},
		{"photo.jpg", "image/jpeg", true},
		{"clip.mov", "video/mov", true},
		{"memo.mp3", "audio/mpeg", true},
		{"clip.webm", "video/webm", true},
		{"doc.docx", "", false},
		{"movie.mkv", "", false},
		{"table.csv", "", false},
		{"noext", "", false},
	}
	for _, tc := range cases {
		mime, ok := MIMEForExtension(tc.filename)
		if mime != tc.want || ok != tc.ok {
			t.Errorf("MIMEForExtension(%q) = (%q, %v), want (%q, %v)", tc.filename, mime, ok, tc.want, tc.ok)
		}
	}
}

func TestResolve(t *testing.T) {
	okCases := []struct {
		contentType string
		filename    string
		wantMIME    string
		wantBlock   string
	}{
		{"application/pdf", "lease.pdf", "application/pdf", BlockDocument},
		{"Application/PDF; charset=binary", "lease.pdf", "application/pdf", BlockDocument},
		{"image/heic", "IMG_0001.HEIC", "image/heic", BlockImage},
		{"audio/mpeg", "memo.mp3", "audio/mpeg", BlockAudio},
		{"audio/mp3", "memo.mp3", "audio/mp3", BlockAudio},
		{"audio/webm", "clip.webm", "audio/webm", BlockAudio},
		{"video/webm", "clip.webm", "video/webm", BlockVideo},
		{"video/mp4", "clip.mp4", "video/mp4", BlockVideo},
	}
	for _, tc := range okCases {
		info, err := Resolve(tc.contentType, tc.filename)
		if err != nil {
			t.Errorf("Resolve(%q, %q) error: %v", tc.contentType, tc.filename, err)
			continue
		}
		if info.MIME != tc.wantMIME || info.Block != tc.wantBlock {
			t.Errorf("Resolve(%q, %q) = %s/%s, want %s/%s", tc.contentType, tc.filename, info.MIME, info.Block, tc.wantMIME, tc.wantBlock)
		}
	}

	rejectCases := []struct {
		contentType string
		filename    string
		mismatch    bool
	}{
		{"application/octet-stream", "lease.pdf", false},
		{"application/vnd.openxmlformats-officedocument.wordprocessingml.document", "lease.docx", false},
		{"application/pdf", "lease.docx", true},
		{"image/png", "photo.docx", true},
		{"video/quicktime", "clip.mov", false},
		{"video/x-matroska", "clip.mkv", false},
		{"", "lease.pdf", false},
		{"application/pdf", "lease", true},
	}
	for _, tc := range rejectCases {
		_, err := Resolve(tc.contentType, tc.filename)
		if err == nil {
			t.Errorf("Resolve(%q, %q) should have failed", tc.contentType, tc.filename)
			continue
		}
		var rej *Rejection
		if !errors.As(err, &rej) {
			t.Errorf("Resolve(%q, %q) error type = %T, want *Rejection", tc.contentType, tc.filename, err)
		} else if rej.Mismatch != tc.mismatch {
			t.Errorf("Resolve(%q, %q) mismatch = %v, want %v", tc.contentType, tc.filename, rej.Mismatch, tc.mismatch)
		}
	}
}

func TestOversizeMessages(t *testing.T) {
	pdf, _ := Lookup("application/pdf")
	got := OversizeMessage(pdf, 61_400_000)
	want := "This PDF is 61.4 MB. The limit for a PDF is 50 MB.\n\nSplit it into two PDFs and run each one separately. Nothing was uploaded."
	if got != want {
		t.Errorf("PDF oversize message:\n got %q\nwant %q", got, want)
	}

	mp4, _ := Lookup("video/mp4")
	got = OversizeMessage(mp4, 130_200_000)
	want = "This MP4 is 130.2 MB. The limit for an MP4 is 100 MB.\n\nReduce the file size and try again. Nothing was uploaded."
	if got != want {
		t.Errorf("MP4 oversize message:\n got %q\nwant %q", got, want)
	}
	if !strings.Contains(FormatSize(50*MB), "50 MB") {
		t.Errorf("FormatSize(50 MB) = %q", FormatSize(50*MB))
	}
}
