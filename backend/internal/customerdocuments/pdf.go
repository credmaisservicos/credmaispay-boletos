package customerdocuments

import (
	"bytes"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

var winAnsi = map[string]byte{"€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99}
var narrow = regexp.MustCompile(`[il.,:;'!|]`)
var wide = regexp.MustCompile(`[mwMW]`)
var upper = regexp.MustCompile(`[A-Z]`)

func textPdf(title, body, footer string) []byte {
	const pageWidth, pageHeight, margin, size, leading = 595, 842, 56, 10, 14
	perPage := (pageHeight - margin*2 - 40) / leading
	pages := [][]string{}
	lines := []string{}
	for _, paragraph := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		if strings.TrimSpace(paragraph) == "" {
			lines = append(lines, "")
			continue
		}
		line := ""
		for _, word := range strings.Fields(paragraph) {
			next := word
			if line != "" {
				next = line + " " + word
			}
			if textWidth(next, size) > pageWidth-2*margin && line != "" {
				lines = append(lines, line)
				line = word
			} else {
				line = next
			}
		}
		lines = append(lines, line)
	}
	for start := 0; start < len(lines); start += perPage {
		end := start + perPage
		if end > len(lines) {
			end = len(lines)
		}
		pages = append(pages, lines[start:end])
	}
	if len(pages) == 0 {
		pages = append(pages, []string{})
	}
	type object []byte
	objects := []object{nil, nil}
	add := func(value []byte) int { objects = append(objects, value); return len(objects) }
	font := add([]byte("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"))
	bold := add([]byte("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"))
	refs := []int{}
	for pageIndex, lines := range pages {
		var parts bytes.Buffer
		text := func(x, y int, fontName string, fontSize int, value string) {
			fmt.Fprintf(&parts, "BT /%s %d Tf %d %d Td (", fontName, fontSize, x, y)
			parts.Write(encodePDF(value))
			parts.WriteString(") Tj ET\n")
		}
		y := pageHeight - margin
		if pageIndex == 0 {
			text(margin, y, "F2", 14, title)
			y -= 28
		}
		for _, line := range lines {
			text(margin, y, "F1", size, line)
			y -= leading
		}
		text(margin, margin-20, "F1", 8, fmt.Sprintf("%s · página %d de %d", footer, pageIndex+1, len(pages)))
		stream := add(append([]byte(fmt.Sprintf("<< /Length %d >>\nstream\n", parts.Len())), append(parts.Bytes(), []byte("\nendstream")...)...))
		refs = append(refs, add([]byte(fmt.Sprintf("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> /Contents %d 0 R >>", pageWidth, pageHeight, font, bold, stream))))
	}
	objects[0] = []byte("<< /Type /Catalog /Pages 2 0 R >>")
	refText := make([]string, len(refs))
	for i, ref := range refs {
		refText[i] = fmt.Sprintf("%d 0 R", ref)
	}
	objects[1] = []byte(fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d >>", strings.Join(refText, " "), len(refs)))
	var out bytes.Buffer
	out.WriteString("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n")
	offsets := make([]int, len(objects))
	for i, obj := range objects {
		offsets[i] = out.Len()
		fmt.Fprintf(&out, "%d 0 obj\n", i+1)
		out.Write(obj)
		out.WriteString("\nendobj\n")
	}
	xref := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n0000000000 65535 f \n", len(objects)+1)
	for _, offset := range offsets {
		fmt.Fprintf(&out, "%010d 00000 n \n", offset)
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF", len(objects)+1, xref)
	return out.Bytes()
}

func encodePDF(value string) []byte {
	value = norm.NFC.String(value)
	var out []byte
	for index := 0; index < len(value); {
		matched := false
		for text, b := range winAnsi {
			if strings.HasPrefix(value[index:], text) {
				if b == '(' || b == ')' || b == '\\' {
					out = append(out, '\\')
				}
				out = append(out, b)
				index += len(text)
				matched = true
				break
			}
		}
		if matched {
			continue
		}
		r, n := utf8.DecodeRuneInString(value[index:])
		var b byte
		if r < 256 {
			b = byte(r)
		} else {
			b = '?'
		}
		if b == '(' || b == ')' || b == '\\' {
			out = append(out, '\\')
		}
		out = append(out, b)
		index += n
	}
	return out
}
func textWidth(value string, size int) float64 {
	width := 0
	for _, r := range value {
		switch {
		case narrow.MatchString(string(r)):
			width += 260
		case wide.MatchString(string(r)):
			width += 820
		case upper.MatchString(string(r)):
			width += 640
		case strings.ContainsRune(" \t\r\n", r):
			width += 278
		default:
			width += 540
		}
	}
	return float64(width*size) / 1000
}
