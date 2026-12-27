package customercontracts

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/text/unicode/norm"
)

var saleIDPattern = regexp.MustCompile(`(?i)^[0-9a-f-]{36}$`)
var customerTokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
var contractHeadingPrefix = regexp.MustCompile(`^\d+\.\s+`)

type Contract struct {
	Body              string  `json:"body"`
	SHA256            string  `json:"sha256"`
	Version           int     `json:"version"`
	Status            string  `json:"status"`
	AcceptedAt        *string `json:"accepted_at"`
	AcceptedName      *string `json:"accepted_name"`
	AcceptedPDFSHA256 *string `json:"accepted_pdf_sha256"`
	AcceptedPDFPath   *string `json:"accepted_pdf_path"`
}

type Store interface {
	Get(context.Context, string, string) (*Contract, error)
}

type Auditor interface {
	Audit(context.Context, string, string) error
}

type ContractStorage interface {
	DownloadSaleContract(context.Context, string) (io.ReadCloser, error)
}

type Handler struct {
	store   Store
	auditor Auditor
	storage ContractStorage
}

func NewHandler(store Store, auditor Auditor, privateStorage ContractStorage) *Handler {
	return &Handler{store: store, auditor: auditor, storage: privateStorage}
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	saleID := chiParam(r, "saleId")
	if !customerTokenPattern.MatchString(token) || !saleIDPattern.MatchString(saleID) {
		writeText(w, http.StatusUnauthorized, "Entre no app para baixar o contrato.")
		return
	}
	if h.store == nil {
		writeText(w, http.StatusServiceUnavailable, "Servi\u00e7o indispon\u00edvel.")
		return
	}
	contract, err := h.store.Get(r.Context(), token, saleID)
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Servi\u00e7o indispon\u00edvel.")
		return
	}
	if contract == nil {
		writeText(w, http.StatusNotFound, "Contrato n\u00e3o encontrado.")
		return
	}
	if h.auditor == nil {
		writeText(w, http.StatusServiceUnavailable, "N\u00e3o foi poss\u00edvel registrar o acesso ao contrato.")
		return
	}
	if err := h.auditor.Audit(r.Context(), token, saleID); err != nil {
		if errors.Is(err, ErrNotFound) {
			writeText(w, http.StatusNotFound, "N\u00e3o foi poss\u00edvel registrar o acesso ao contrato.")
		} else {
			writeText(w, http.StatusServiceUnavailable, "N\u00e3o foi poss\u00edvel registrar o acesso ao contrato.")
		}
		return
	}
	var acceptedPDF []byte
	if contract.AcceptedPDFPath != nil && *contract.AcceptedPDFPath != "" && h.storage != nil {
		file, err := h.storage.DownloadSaleContract(r.Context(), *contract.AcceptedPDFPath)
		if err == nil {
			defer file.Close()
			acceptedPDF, err = io.ReadAll(io.LimitReader(file, 524289))
			if err != nil || len(acceptedPDF) > 524288 {
				acceptedPDF = nil
			}
		}
	}
	pdf, digest, err := renderResponse(*contract, acceptedPDF)
	if err != nil {
		writeText(w, http.StatusInternalServerError, err.Error())
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", `attachment; filename="contrato-credmaispay.pdf"`)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Contract-PDF-SHA256", digest)
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(pdf)
}

var ErrNotFound = errors.New("contract not found")

type PostgreSQLStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLStore(pool *pgxpool.Pool) *PostgreSQLStore { return &PostgreSQLStore{pool: pool} }

func (s *PostgreSQLStore) Get(ctx context.Context, token, saleID string) (*Contract, error) {
	if s.pool == nil {
		return nil, errors.New("customer contract database is unavailable")
	}
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "SET LOCAL ROLE authenticated"); err != nil {
		return nil, err
	}
	var raw json.RawMessage
	err = tx.QueryRow(ctx, "select public.customer_contract($1::text, $2::uuid)", token, saleID).Scan(&raw)
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "22P02" {
		return nil, nil
	}
	if errors.Is(err, pgx.ErrNoRows) || err == nil && (len(raw) == 0 || string(raw) == "null") {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var contract Contract
	if err := json.Unmarshal(raw, &contract); err != nil || contract.SHA256 == "" || contract.Version < 1 || contract.Status == "" {
		return nil, errors.New("customer contract returned an invalid response")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return &contract, nil
}

type RESTAuditor struct {
	endpoint string
	key      string
	client   *http.Client
}

func NewRESTAuditor(baseURL, serviceKey string, client *http.Client) (*RESTAuditor, error) {
	base, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil || (base.Scheme != "https" && base.Scheme != "http") || base.Host == "" || base.User != nil || base.RawQuery != "" || base.Fragment != "" || strings.TrimSpace(serviceKey) == "" {
		return nil, errors.New("invalid Supabase audit configuration")
	}
	base.Path = strings.TrimRight(base.Path, "/") + "/rest/v1/rpc/audit_customer_contract_access"
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	}
	return &RESTAuditor{endpoint: base.String(), key: serviceKey, client: client}, nil
}

func (a *RESTAuditor) Audit(ctx context.Context, token, saleID string) error {
	body, err := json.Marshal(struct {
		Token   string `json:"p_token"`
		Sale    string `json:"p_sale_id"`
		Channel string `json:"p_channel"`
	}{Token: token, Sale: saleID, Channel: "customer_session"})
	if err != nil {
		return errors.New("could not encode contract audit")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.endpoint, bytes.NewReader(body))
	if err != nil {
		return errors.New("could not create contract audit request")
	}
	req.Header.Set("apikey", a.key)
	req.Header.Set("Authorization", "Bearer "+a.key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	response, err := a.client.Do(req)
	if err != nil {
		return errors.New("contract audit request failed")
	}
	defer response.Body.Close()
	if response.StatusCode >= 200 && response.StatusCode < 300 {
		return nil
	}
	var problem struct {
		Code string `json:"code"`
	}
	_ = json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&problem)
	if problem.Code == "P0002" {
		return ErrNotFound
	}
	return fmt.Errorf("contract audit refused with status %d", response.StatusCode)
}

func renderResponse(contract Contract, accepted []byte) ([]byte, string, error) {
	if contract.Status == "accepted" && contract.AcceptedPDFSHA256 != nil && *contract.AcceptedPDFSHA256 != "" && len(accepted) == 0 {
		return nil, "", errors.New("N\u00e3o foi poss\u00edvel localizar o PDF original do contrato.")
	}
	pdf := accepted
	if len(pdf) == 0 {
		pdf = renderContract(contract)
	}
	digestBytes := sha256.Sum256(pdf)
	digest := hex.EncodeToString(digestBytes[:])
	if contract.Status == "accepted" && contract.AcceptedPDFSHA256 != nil && *contract.AcceptedPDFSHA256 != "" && digest != *contract.AcceptedPDFSHA256 {
		return nil, "", errors.New("N\u00e3o foi poss\u00edvel conferir a integridade do contrato.")
	}
	return pdf, digest, nil
}

var winAnsi = map[rune]byte{0x20ac: 0x80, 0x201a: 0x82, 0x201e: 0x84, 0x2026: 0x85, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2122: 0x99}

func renderContract(contract Contract) []byte {
	acceptance := "\n\nSITUA\u00c7\u00c3O: aguardando aceite do cliente pelo link da compra.\nC\u00f3digo de integridade do texto (SHA-256): " + contract.SHA256 + "."
	if contract.Status == "accepted" && contract.AcceptedAt != nil && *contract.AcceptedAt != "" {
		acceptance = "\n\nACEITE ELETR\u00d4NICO\nAceito em " + brazilTime(*contract.AcceptedAt)
		if contract.AcceptedName != nil && *contract.AcceptedName != "" {
			acceptance += " por " + *contract.AcceptedName
		}
		acceptance += ".\nVers\u00e3o do modelo: " + fmt.Sprint(contract.Version) + ". C\u00f3digo de integridade do texto (SHA-256): " + contract.SHA256 + "."
	}
	return styledPDF("Termo de aceite do credi\u00e1rio", contract.Body+acceptance, "CredCompras \u00b7 SHA-256 "+contract.SHA256[:min(16, len(contract.SHA256))]+"\u2026")
}

func brazilTime(value string) string {
	timestamp, err := time.Parse(time.RFC3339Nano, value)
	if err != nil {
		return value
	}
	zone, err := time.LoadLocation("America/Sao_Paulo")
	if err != nil {
		zone = time.FixedZone("BRT", -3*60*60)
	}
	return timestamp.In(zone).Format("02/01/2006, 15:04")
}

func styledPDF(title, body, footer string) []byte {
	const pageWidth, pageHeight, margin, size, leading = 595, 842, 56, 10, 16
	perPage := (pageHeight - margin*2 - 88) / leading
	pages := [][]string{}
	lines := []string{}
	for _, paragraph := range strings.Split(strings.ReplaceAll(body, "\r\n", "\n"), "\n") {
		lines = append(lines, wrapParagraph(paragraph, pageWidth-2*margin, size)...)
	}
	for len(lines) > 0 {
		end := min(perPage, len(lines))
		if end < len(lines) && isContractHeading(lines[end-1]) {
			end--
		}
		if end == 0 {
			end = min(perPage, len(lines))
		}
		pages = append(pages, append([]string(nil), lines[:end]...))
		lines = lines[end:]
	}
	if len(pages) == 0 {
		pages = [][]string{{}}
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
		parts.WriteString("0.03 0.4 0.95 rg\n")
		text(margin, y, "F2", 16, "CredCompras")
		fmt.Fprintf(&parts, "0.03 0.4 0.95 RG 1 w %d %d m %d %d l S\n0.08 0.1 0.14 rg\n", margin, y-14, pageWidth-margin, y-14)
		y -= 46
		pageTitle := title
		if pageIndex == 0 {
			text(margin, y, "F2", 20, pageTitle)
		} else {
			text(margin, y, "F2", 12, pageTitle+" - continua\u00e7\u00e3o")
		}
		y -= 30
		for _, line := range lines {
			face, fontSize := "F1", size
			if isContractHeading(line) {
				face, fontSize = "F2", 11
			}
			text(margin, y, face, fontSize, line)
			y -= leading
		}
		fmt.Fprintf(&parts, "0.85 0.87 0.9 RG 0.5 w %d %d m %d %d l S\n0.35 0.39 0.45 rg\n", margin, margin-4, pageWidth-margin, margin-4)
		text(margin, margin-20, "F1", 8, fmt.Sprintf("%s \u00b7 p\u00e1gina %d de %d", footer, pageIndex+1, len(pages)))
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
	for i, object := range objects {
		offsets[i] = out.Len()
		fmt.Fprintf(&out, "%d 0 obj\n", i+1)
		out.Write(object)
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

func wrapParagraph(paragraph string, maxWidth, fontSize int) []string {
	if strings.TrimSpace(paragraph) == "" {
		return []string{""}
	}
	lines := []string{}
	line := ""
	for _, word := range strings.Fields(paragraph) {
		next := word
		if line != "" {
			next = line + " " + word
		}
		if textWidth(next, fontSize) > float64(maxWidth) && line != "" {
			lines = append(lines, line)
			line = word
		} else {
			line = next
		}
	}
	return append(lines, line)
}

func textWidth(value string, size int) float64 {
	width := 0
	for _, r := range value {
		switch {
		case strings.ContainsRune("il.,:;'!|", r):
			width += 260
		case strings.ContainsRune("mwMW", r):
			width += 820
		case r >= 'A' && r <= 'Z':
			width += 640
		case unicode.IsSpace(r):
			width += 278
		default:
			width += 540
		}
	}
	return float64(width*size) / 1000
}

func isContractHeading(line string) bool {
	if strings.HasPrefix(line, "ACEITE ELETR\u00d4NICO") || strings.HasPrefix(line, "SITUA\u00c7\u00c3O:") {
		return true
	}
	if !contractHeadingPrefix.MatchString(line) {
		return false
	}
	for _, r := range line {
		if r >= 'a' && r <= 'z' {
			return false
		}
	}
	return true
}

func encodePDF(value string) []byte {
	out := []byte{}
	for _, r := range norm.NFC.String(value) {
		b := byte('?')
		if mapped, ok := winAnsi[r]; ok {
			b = mapped
		} else if r <= 255 {
			b = byte(r)
		}
		if b == '(' || b == ')' || b == '\\' {
			out = append(out, '\\')
		}
		out = append(out, b)
	}
	return out
}

func writeText(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(status)
	_, _ = io.WriteString(w, message)
}

// chiParam is set by the Chi router and keeps this package's HTTP tests simple.
func chiParam(r *http.Request, name string) string {
	return chi.URLParam(r, name)
}
