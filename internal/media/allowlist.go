// Package media owns the MIME allowlist for the Decisions API: which block type
// each MIME maps to, its per-file byte cap, and the extension fallback table.
package media

import (
	"fmt"
	"path/filepath"
	"strings"
)

const (
	BlockDocument = "document"
	BlockImage    = "image"
	BlockAudio    = "audio"
	BlockVideo    = "video"

	// MB is a decimal megabyte, matching the limits as Google states them
	// (50 MB PDF, 100 MB request inline data). 50 MB means 50,000,000 bytes.
	MB = 1_000_000

	MaxPDFBytes         int64 = 50 * MB
	MaxOtherFileBytes   int64 = 100 * MB
	MaxRequestBodyBytes int64 = 110 * MB
)

// TypeInfo describes one MIME type the upstream API accepts.
type TypeInfo struct {
	MIME     string
	Block    string
	MaxBytes int64
	Name     string // human label used in size messages, e.g. "PDF"
}

var allowed = buildAllowed()

func buildAllowed() map[string]TypeInfo {
	entries := []TypeInfo{
		{"application/pdf", BlockDocument, MaxPDFBytes, "PDF"},

		{"image/png", BlockImage, MaxOtherFileBytes, "PNG"},
		{"image/jpeg", BlockImage, MaxOtherFileBytes, "JPEG"},
		{"image/webp", BlockImage, MaxOtherFileBytes, "WebP"},
		{"image/heic", BlockImage, MaxOtherFileBytes, "HEIC"},
		{"image/heif", BlockImage, MaxOtherFileBytes, "HEIF"},
		{"image/gif", BlockImage, MaxOtherFileBytes, "GIF"},
		{"image/bmp", BlockImage, MaxOtherFileBytes, "BMP"},
		{"image/tiff", BlockImage, MaxOtherFileBytes, "TIFF"},

		{"audio/wav", BlockAudio, MaxOtherFileBytes, "WAV"},
		{"audio/mp3", BlockAudio, MaxOtherFileBytes, "MP3"},
		{"audio/mpeg", BlockAudio, MaxOtherFileBytes, "MP3"},
		{"audio/aiff", BlockAudio, MaxOtherFileBytes, "AIFF"},
		{"audio/aac", BlockAudio, MaxOtherFileBytes, "AAC"},
		{"audio/ogg", BlockAudio, MaxOtherFileBytes, "OGG"},
		{"audio/flac", BlockAudio, MaxOtherFileBytes, "FLAC"},
		{"audio/m4a", BlockAudio, MaxOtherFileBytes, "M4A"},
		{"audio/opus", BlockAudio, MaxOtherFileBytes, "Opus"},
		{"audio/webm", BlockAudio, MaxOtherFileBytes, "WebM"},
		{"audio/l16", BlockAudio, MaxOtherFileBytes, "L16"},
		{"audio/alaw", BlockAudio, MaxOtherFileBytes, "A-law"},
		{"audio/mulaw", BlockAudio, MaxOtherFileBytes, "mu-law"},

		{"video/mp4", BlockVideo, MaxOtherFileBytes, "MP4"},
		{"video/mpeg", BlockVideo, MaxOtherFileBytes, "MPEG"},
		{"video/mov", BlockVideo, MaxOtherFileBytes, "MOV"},
		{"video/avi", BlockVideo, MaxOtherFileBytes, "AVI"},
		{"video/webm", BlockVideo, MaxOtherFileBytes, "WebM"},
		{"video/wmv", BlockVideo, MaxOtherFileBytes, "WMV"},
		{"video/x-flv", BlockVideo, MaxOtherFileBytes, "FLV"},
		{"video/3gpp", BlockVideo, MaxOtherFileBytes, "3GPP"},
	}
	m := make(map[string]TypeInfo, len(entries))
	for _, e := range entries {
		m[e.MIME] = e
	}
	return m
}

// extMIMEs maps a lowercase extension to the MIME types that may declare it.
// Every value must exist in allowed (enforced by TestTableConsistency).
var extMIMEs = map[string][]string{
	"pdf":  {"application/pdf"},
	"png":  {"image/png"},
	"jpg":  {"image/jpeg"},
	"jpeg": {"image/jpeg"},
	"webp": {"image/webp"},
	"heic": {"image/heic"},
	"heif": {"image/heif"},
	"gif":  {"image/gif"},
	"bmp":  {"image/bmp"},
	"tif":  {"image/tiff"},
	"tiff": {"image/tiff"},

	"wav":   {"audio/wav"},
	"mp3":   {"audio/mpeg", "audio/mp3"},
	"aiff":  {"audio/aiff"},
	"aif":   {"audio/aiff"},
	"aac":   {"audio/aac"},
	"ogg":   {"audio/ogg"},
	"flac":  {"audio/flac"},
	"m4a":   {"audio/m4a"},
	"opus":  {"audio/opus"},
	"webm":  {"video/webm", "audio/webm"},
	"l16":   {"audio/l16"},
	"alaw":  {"audio/alaw"},
	"mulaw": {"audio/mulaw"},

	"mp4":  {"video/mp4"},
	"mpeg": {"video/mpeg"},
	"mpg":  {"video/mpeg"},
	"mov":  {"video/mov"},
	"avi":  {"video/avi"},
	"wmv":  {"video/wmv"},
	"flv":  {"video/x-flv"},
	"3gp":  {"video/3gpp"},
	"3gpp": {"video/3gpp"},
}

// NormalizeDeclaredType lowercases a Content-Type header value and drops any
// parameters (e.g. "; charset=utf-8").
func NormalizeDeclaredType(contentType string) string {
	if i := strings.IndexByte(contentType, ';'); i >= 0 {
		contentType = contentType[:i]
	}
	return strings.ToLower(strings.TrimSpace(contentType))
}

// Lookup returns the TypeInfo for an exact, normalized MIME type.
func Lookup(mime string) (TypeInfo, bool) {
	info, ok := allowed[mime]
	return info, ok
}

// Extension returns the lowercase extension of a filename without the dot.
func Extension(filename string) string {
	// filepath.Ext treats a leading dot in ".pdf" as an empty extension; that is
	// correct because dotfiles without a name are not real file extensions.
	return strings.ToLower(strings.TrimPrefix(filepath.Ext(filename), "."))
}

// MIMEForExtension is the client-side fallback: the canonical MIME for an
// extension, if the extension is supported.
func MIMEForExtension(filename string) (string, bool) {
	mimes, ok := extMIMEs[Extension(filename)]
	if !ok || len(mimes) == 0 {
		return "", false
	}
	return mimes[0], true
}

// Rejection explains why a file's declared type / extension pair is not valid.
type Rejection struct {
	Declared string
	Ext      string
	Mismatch bool
}

func (r *Rejection) Error() string {
	if r.Mismatch {
		return fmt.Sprintf("The declared Content-Type %q does not match the file extension %q. Nothing was uploaded.", r.Declared, dotted(r.Ext))
	}
	if r.Declared == "" {
		return fmt.Sprintf("The file part has no Content-Type and its extension %q is not supported. Nothing was uploaded.", dotted(r.Ext))
	}
	return fmt.Sprintf("The declared Content-Type %q with file extension %q is not supported. Nothing was uploaded.", r.Declared, dotted(r.Ext))
}

func dotted(ext string) string {
	if ext == "" {
		return "(none)"
	}
	return "." + ext
}

// Resolve validates the declared MIME type (from the multipart part's
// Content-Type) against the filename extension. Both must be supported and
// must agree, so a hostile caller cannot smuggle a .docx behind application/pdf.
func Resolve(contentType, filename string) (TypeInfo, error) {
	declared := NormalizeDeclaredType(contentType)
	ext := Extension(filename)

	info, ok := allowed[declared]
	if !ok {
		return TypeInfo{}, &Rejection{Declared: declared, Ext: ext}
	}
	mimes, ok := extMIMEs[ext]
	if !ok {
		return TypeInfo{}, &Rejection{Declared: declared, Ext: ext, Mismatch: true}
	}
	for _, m := range mimes {
		if m == declared {
			return info, nil
		}
	}
	return TypeInfo{}, &Rejection{Declared: declared, Ext: ext, Mismatch: true}
}

// FormatSize renders bytes as megabytes: whole amounts without a decimal
// ("50 MB") and everything else with one ("61.4 MB"), matching the PRD copy.
func FormatSize(bytes int64) string {
	if bytes%MB == 0 {
		return fmt.Sprintf("%d MB", bytes/MB)
	}
	return fmt.Sprintf("%.1f MB", float64(bytes)/float64(MB))
}

// OversizeMessage builds the 413 / browser rejection copy: the actual size and
// the cap for this file's type, keeping the PRD's wording for PDFs.
func OversizeMessage(info TypeInfo, actualBytes int64) string {
	if info.MIME == "application/pdf" {
		return fmt.Sprintf("This PDF is %s. The limit for a PDF is %s.\n\nSplit it into two PDFs and run each one separately. Nothing was uploaded.",
			FormatSize(actualBytes), FormatSize(info.MaxBytes))
	}
	return fmt.Sprintf("This %s is %s. The limit for %s %s is %s.\n\nReduce the file size and try again. Nothing was uploaded.",
		info.Name, FormatSize(actualBytes), article(info.Name), info.Name, FormatSize(info.MaxBytes))
}

// article picks "a" or "an" from the pronunciation of the first letter, which
// is what these abbreviations use: "an MP3", "a PDF", "an L16".
func article(name string) string {
	if name == "" {
		return "a"
	}
	switch name[0] {
	case 'A', 'E', 'F', 'H', 'I', 'L', 'M', 'N', 'O', 'R', 'S', 'X':
		return "an"
	default:
		return "a"
	}
}
