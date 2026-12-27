package customerdocuments

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var tokenPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)

type Handler struct{ pool *pgxpool.Pool }

func NewHandler(pool *pgxpool.Pool) *Handler { return &Handler{pool: pool} }

type overview struct {
	CPF     string `json:"cpf"`
	Name    string `json:"name"`
	Support *struct {
		LegalName *string `json:"legal_name"`
	} `json:"support"`
	Purchases []purchase `json:"purchases"`
}
type contract struct {
	Status     string  `json:"status"`
	AcceptedAt *string `json:"accepted_at"`
}
type installment struct {
	Number       int     `json:"number"`
	DueOn        string  `json:"due_on"`
	Amount       int64   `json:"amount_cents"`
	PaidAmount   *int64  `json:"paid_amount_cents"`
	Updated      *int64  `json:"updated_cents"`
	Status       string  `json:"status"`
	PaidAt       *string `json:"paid_at"`
	Renegotiated bool    `json:"renegotiated"`
}
type agreementInstallment struct {
	Number     int     `json:"number"`
	IsEntry    bool    `json:"is_entry"`
	DueOn      string  `json:"due_on"`
	Amount     int64   `json:"amount_cents"`
	Updated    *int64  `json:"updated_cents"`
	Status     string  `json:"status"`
	PaidAt     *string `json:"paid_at"`
	PaidAmount *int64  `json:"paid_amount_cents"`
}
type agreement struct {
	Installments []agreementInstallment `json:"installments"`
}
type bundle struct {
	ID         string `json:"id"`
	PaidAt     string `json:"paid_at"`
	PaidAmount int64  `json:"paid_amount_cents"`
	Items      []struct {
		Number int   `json:"number"`
		Amount int64 `json:"amount_cents"`
	} `json:"items"`
}
type purchase struct {
	SaleID            string        `json:"sale_id"`
	Protocol          string        `json:"protocol"`
	Product           string        `json:"product"`
	Store             string        `json:"store"`
	CreatedAt         string        `json:"created_at"`
	Status            string        `json:"status"`
	SaleAmount        int64         `json:"sale_amount_cents"`
	Entry             int64         `json:"entry_cents"`
	EntryStatus       string        `json:"entry_status"`
	EntryPaidAt       *string       `json:"entry_paid_at"`
	EntryChargeMethod *string       `json:"entry_charge_method"`
	InstallmentCount  int           `json:"installment_count"`
	TotalInstallments int64         `json:"total_installments_cents"`
	Contract          *contract     `json:"contract"`
	Installments      []installment `json:"installments"`
	Agreement         *agreement    `json:"agreement"`
	Bundles           []bundle      `json:"bundle_receipts"`
}

func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	token, ok := bearerToken(r)
	if !ok {
		writeText(w, http.StatusUnauthorized, "Entre no app para baixar seus documentos.")
		return
	}
	if h.pool == nil {
		writeText(w, http.StatusServiceUnavailable, "Documentos indisponíveis.")
		return
	}
	tx, err := h.pool.Begin(r.Context())
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Documentos indisponíveis.")
		return
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err = tx.Exec(r.Context(), "SET LOCAL ROLE authenticated"); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Documentos indisponíveis.")
		return
	}
	var raw json.RawMessage
	err = tx.QueryRow(r.Context(), "select public.customer_overview($1::text)", token).Scan(&raw)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeText(w, http.StatusUnauthorized, "Entre no app para baixar seus documentos.")
		} else {
			writeText(w, http.StatusServiceUnavailable, "Documentos indisponíveis.")
		}
		return
	}
	var data overview
	if len(raw) == 0 || string(raw) == "null" {
		writeText(w, http.StatusUnauthorized, "Entre no app para baixar seus documentos.")
		return
	}
	if json.Unmarshal(raw, &data) != nil {
		writeText(w, http.StatusServiceUnavailable, "Documentos indisponíveis.")
		return
	}
	if data.Purchases == nil {
		data.Purchases = []purchase{}
	}
	for index := range data.Purchases {
		data.Purchases[index].Product = normalizeProduct(data.Purchases[index].Product)
	}
	if err := tx.Commit(r.Context()); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Documentos indisponíveis.")
		return
	}
	doc, status, message := makeDocument(data, r.URL.Query(), time.Now())
	if status != http.StatusOK {
		writeText(w, status, message)
		return
	}
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", `attachment; filename="`+doc.filename+`"`)
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(doc.pdf)
}

type document struct {
	filename string
	pdf      []byte
}

func normalizeProduct(value string) string {
	if value == "Compra no credi\u00c3\u00a1rio" {
		return "Compra no crediário"
	}
	return value
}

func makeDocument(o overview, q url.Values, now time.Time) (document, int, string) {
	kind := q.Get("tipo")
	support := "CredCompras"
	if o.Support != nil && o.Support.LegalName != nil {
		support = *o.Support.LegalName
	}
	footer := support + " · documento gerado em " + day(now.UTC().Format(time.RFC3339))
	find := func(id string) *purchase {
		for i := range o.Purchases {
			if o.Purchases[i].SaleID == id {
				return &o.Purchases[i]
			}
		}
		return nil
	}
	respond := func(title, body, filename string) (document, int, string) {
		return document{filename, textPdf(title, body, footer)}, 200, ""
	}
	if kind == "compra" {
		p := find(q.Get("compra"))
		if p == nil {
			return document{}, 404, "Compra não encontrada."
		}
		accepted := purchaseReceiptDate(*p)
		if accepted == nil {
			return document{}, 409, "O comprovante exige uma compra vigente e contrato aceito."
		}
		entry := "Sem entrada"
		if p.Entry > 0 {
			entry = "Entrada prevista: " + money(p.Entry)
			if p.EntryStatus == "paid" {
				entry += " · pagamento registrado"
			} else {
				entry += " · aguarda confirmação no sistema"
			}
		}
		body := strings.Join([]string{"Compra: " + p.Product + " · Protocolo " + p.Protocol, "Loja: " + p.Store, "Contato responsável: " + o.Name, "Venda registrada em " + day(p.CreatedAt) + " · Aceite em " + day(*accepted), "", "Valor da compra antes dos acréscimos do parcelamento: " + money(p.SaleAmount), entry, fmt.Sprintf("Parcelas contratadas: %d · Total parcelado: %s", p.InstallmentCount, money(p.TotalInstallments)), "Total da compra com parcelamento: " + money(p.Entry+p.TotalInstallments), "", "Consulte os vencimentos e os recibos de cada pagamento no app da CredCompras."}, "\n")
		return respond("Comprovante de compra no crediário", body, "compra-"+p.SaleID+".pdf")
	}
	if kind == "recibo" && q.Has("lote") {
		p := find(q.Get("compra"))
		var b *bundle
		if p != nil {
			for i := range p.Bundles {
				if p.Bundles[i].ID == q.Get("lote") {
					b = &p.Bundles[i]
					break
				}
			}
		}
		if p == nil || b == nil {
			return document{}, 404, "Pagamento não encontrado."
		}
		lines := []string{"Compra: " + p.Product + " · Protocolo " + p.Protocol, "Cliente: " + o.Name + " · CPF " + cpfText(o.CPF), "Pagamento registrado em " + day(b.PaidAt) + " · Total " + money(b.PaidAmount), ""}
		for _, item := range b.Items {
			lines = append(lines, fmt.Sprintf("Parcela %d: %s", item.Number, money(item.Amount)))
		}
		return respond("Recibo de Pix de várias parcelas", strings.Join(lines, "\n"), "recibo-lote-"+b.ID+".pdf")
	}
	if kind == "recibo" && (q.Has("entrada") || q.Has("acordo")) {
		p := find(q.Get("compra"))
		if p == nil {
			return document{}, 404, "Pagamento não encontrado."
		}
		var number int
		var due, paidAt *string
		var amount int64
		what := "à entrada"
		if q.Has("acordo") {
			numberValue := numericParam(q.Get("acordo"))
			number = int(numberValue)
			var found *agreementInstallment
			if p.Agreement != nil {
				for i := range p.Agreement.Installments {
					item := &p.Agreement.Installments[i]
					if float64(item.Number) == numberValue && item.Status == "paid" {
						found = item
						break
					}
				}
			}
			if found == nil {
				return document{}, 404, "Pagamento não encontrado."
			}
			amount = paidAmount(found.PaidAmount, found.Amount)
			due, paidAt = &found.DueOn, found.PaidAt
			if found.IsEntry {
				what = "à entrada do acordo de renegociação"
			} else {
				what = fmt.Sprintf("à parcela %d do acordo de renegociação", found.Number)
			}
		} else {
			if p.EntryStatus != "paid" || p.Entry <= 0 {
				return document{}, 404, "Pagamento não encontrado."
			}
			amount = p.Entry
			paidAt = p.EntryPaidAt
		}
		return respond("Recibo de pagamento", fmt.Sprintf("Recebemos de %s, CPF %s, o valor de %s referente %s da compra \"%s\" na %s (protocolo %s).\n\n%sPagamento registrado em: %s\n\nEste recibo foi gerado a partir do registro de pagamento no sistema CredCompras.", o.Name, cpfText(o.CPF), money(amount), what, p.Product, p.Store, p.Protocol, dueLine(due), dateOrDash(paidAt)), fmt.Sprintf("recibo-%s-%s.pdf", p.Protocol, func() string {
			if q.Has("acordo") {
				return "acordo-" + strconv.Itoa(number)
			}
			return "entrada"
		}()))
	}
	if kind == "recibo" {
		p := find(q.Get("compra"))
		nValue := numericParam(q.Get("parcela"))
		var item *installment
		if p != nil {
			for i := range p.Installments {
				if float64(p.Installments[i].Number) == nValue && p.Installments[i].Status == "paid" {
					item = &p.Installments[i]
					break
				}
			}
		}
		if p == nil || item == nil {
			return document{}, 404, "Pagamento não encontrado."
		}
		return respond("Recibo de pagamento", fmt.Sprintf("Recebemos de %s, CPF %s, o valor de %s referente à parcela %d de %d da compra \"%s\" na %s (protocolo %s).\n\nVencimento: %s\nPagamento registrado em: %s\n\nEste recibo foi gerado a partir do registro de pagamento no sistema CredCompras.", o.Name, cpfText(o.CPF), money(paidAmount(item.PaidAmount, item.Amount)), item.Number, p.InstallmentCount, p.Product, p.Store, p.Protocol, day(item.DueOn), dateOrDash(item.PaidAt)), fmt.Sprintf("recibo-%s-parcela-%d.pdf", p.Protocol, item.Number))
	}
	if kind == "quitacao" {
		p := find(q.Get("compra"))
		if p == nil {
			return document{}, 404, "Compra não encontrada."
		}
		if p.Status == "cancelled" || outstanding(*p) != 0 {
			return document{}, 409, "A declaração de quitação fica disponível quando o saldo desta compra for zero."
		}
		paidInst := []installment{}
		paidAgree := []agreementInstallment{}
		var paid int64
		for _, i := range p.Installments {
			if i.Status == "paid" {
				paidInst = append(paidInst, i)
				paid += paidAmount(i.PaidAmount, i.Amount)
			}
		}
		if p.Agreement != nil {
			for _, i := range p.Agreement.Installments {
				if i.Status == "paid" {
					paidAgree = append(paidAgree, i)
					paid += paidAmount(i.PaidAmount, i.Amount)
				}
			}
		}
		entry := int64(0)
		if p.EntryStatus == "paid" {
			entry = p.Entry
		}
		agreeCount := ""
		if len(paidAgree) > 0 {
			agreeCount = fmt.Sprintf(" · parcelas do acordo pagas: %d", len(paidAgree))
		}
		body := fmt.Sprintf("Declaramos, para os devidos fins, que %s, CPF %s, quitou integralmente a compra \"%s\" realizada na %s em %s, protocolo %s, no crediário administrado pela %s.\n\n%sParcelas pagas: %d%s\nTotal pago nas parcelas: %s\n\nNada mais é devido em relação a esta compra.", o.Name, cpfText(o.CPF), p.Product, p.Store, day(p.CreatedAt), p.Protocol, support, entryLine(entry), len(paidInst), agreeCount, money(paid))
		return respond("Declaração de quitação", body, "quitacao-"+p.Protocol+".pdf")
	}
	if kind == "nada-consta" {
		var purchases []purchase
		for _, p := range o.Purchases {
			if p.Status != "cancelled" {
				purchases = append(purchases, p)
			}
		}
		if len(purchases) == 0 {
			return document{}, 409, "A declaração de nada consta fica disponível quando todas as compras estiverem quitadas."
		}
		for _, p := range purchases {
			if outstanding(p) != 0 {
				return document{}, 409, "A declaração de nada consta fica disponível quando todas as compras estiverem quitadas."
			}
		}
		lines := make([]string, 0, len(purchases))
		for _, p := range purchases {
			lines = append(lines, fmt.Sprintf("%s  %s  %s  %s", p.Protocol, p.Product, p.Store, day(p.CreatedAt)))
		}
		body := fmt.Sprintf("Declaramos, para os devidos fins, que até a data de emissão deste documento não constam valores em aberto em nome de %s, CPF %s, no crediário administrado pela %s.\n\nCompras quitadas:\n%s\n\nNada mais é devido em relação a estas compras.", o.Name, cpfText(o.CPF), support, strings.Join(lines, "\n"))
		return respond("Declaração de nada consta", body, "nada-consta.pdf")
	}
	if kind == "extrato" {
		year := now.Year()
		if raw := q.Get("ano"); raw != "" {
			if parsed, err := strconv.ParseFloat(raw, 64); err == nil && parsed != 0 && !math.IsNaN(parsed) {
				year = int(parsed)
			}
		}
		rows := []struct {
			at    time.Time
			text  string
			cents int64
		}{}
		for _, p := range o.Purchases {
			for _, i := range p.Installments {
				if i.Status == "paid" && i.PaidAt != nil && brYear(*i.PaidAt) == year {
					v := paidAmount(i.PaidAmount, i.Amount)
					at, _ := parseDate(*i.PaidAt)
					rows = append(rows, struct {
						at    time.Time
						text  string
						cents int64
					}{at, fmt.Sprintf("%s  %s  parcela %d/%d  %s", day(*i.PaidAt), p.Protocol, i.Number, p.InstallmentCount, money(v)), v})
				}
			}
			if p.Agreement != nil {
				for _, i := range p.Agreement.Installments {
					if i.Status == "paid" && i.PaidAt != nil && brYear(*i.PaidAt) == year {
						v := paidAmount(i.PaidAmount, i.Amount)
						at, _ := parseDate(*i.PaidAt)
						rows = append(rows, struct {
							at    time.Time
							text  string
							cents int64
						}{at, fmt.Sprintf("%s  %s  acordo %d  %s", day(*i.PaidAt), p.Protocol, i.Number, money(v)), v})
					}
				}
			}
		}
		sort.SliceStable(rows, func(i, j int) bool { return rows[i].at.Before(rows[j].at) })
		lines := make([]string, len(rows))
		var total int64
		for i, r := range rows {
			lines[i] = r.text
			total += r.cents
		}
		payments := "Nenhum pagamento registrado neste ano."
		if len(lines) > 0 {
			payments = strings.Join(lines, "\n")
		}
		body := fmt.Sprintf("Cliente: %s · CPF %s\n\n%s\n\nTotal pago em %d: %s\n\nUse este extrato para controle e, se precisar, para a declaração de imposto de renda.", o.Name, cpfText(o.CPF), payments, year, money(total))
		return respond(fmt.Sprintf("Extrato de pagamentos %d", year), body, fmt.Sprintf("extrato-%d.pdf", year))
	}
	return document{}, 400, "Documento inválido."
}

func purchaseReceiptDate(p purchase) *string {
	if p.Contract == nil || p.Contract.Status != "accepted" || p.Contract.AcceptedAt == nil || p.Status != "active" && p.Status != "paid" {
		return nil
	}
	if _, err := parseDate(*p.Contract.AcceptedAt); err != nil {
		return nil
	}
	for _, n := range []int64{p.SaleAmount, p.Entry, p.TotalInstallments, p.Entry + p.TotalInstallments} {
		if n < 0 || n > 9007199254740991 {
			return nil
		}
	}
	if p.SaleAmount <= 0 {
		return nil
	}
	return p.Contract.AcceptedAt
}
func outstanding(p purchase) int64 {
	if p.Status == "cancelled" {
		return 0
	}
	var sum int64
	method := "customer_pix"
	if p.EntryChargeMethod != nil {
		method = *p.EntryChargeMethod
	}
	if p.Entry > 0 && p.EntryStatus == "pending" && method != "store_pix" {
		sum += p.Entry
	}
	for _, i := range p.Installments {
		if i.Status != "paid" && i.Status != "cancelled" && !i.Renegotiated {
			v := i.Amount
			if i.Updated != nil {
				v = *i.Updated
			}
			sum += v
		}
	}
	if p.Agreement != nil {
		for _, i := range p.Agreement.Installments {
			if i.Status == "open" {
				v := i.Amount
				if i.Updated != nil {
					v = *i.Updated
				}
				sum += v
			}
		}
	}
	return sum
}
func paidAmount(v *int64, fallback int64) int64 {
	if v != nil {
		return *v
	}
	return fallback
}
func numericParam(value string) float64 {
	if strings.TrimSpace(value) == "" {
		return 0
	}
	number, err := strconv.ParseFloat(strings.TrimSpace(value), 64)
	if err != nil {
		return math.NaN()
	}
	return number
}
func cpfText(v string) string {
	return regexp.MustCompile(`(\d{3})(\d{3})(\d{3})(\d{2})`).ReplaceAllString(v, "$1.$2.$3-$4")
}
func money(c int64) string {
	negative := ""
	if c < 0 {
		negative = "-"
		c = -c
	}
	whole := strconv.FormatInt(c/100, 10)
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "." + whole[i:]
	}
	return negative + "R$\u00a0" + whole + "," + fmt.Sprintf("%02d", c%100)
}
func parseDate(v string) (time.Time, error) {
	if len(v) == 10 {
		return time.Parse("2006-01-02", v)
	}
	return time.Parse(time.RFC3339Nano, v)
}
func day(v string) string {
	parsed, err := parseDate(v)
	if err != nil {
		return "Invalid Date"
	}
	if len(v) == 10 {
		parsed = time.Date(parsed.Year(), parsed.Month(), parsed.Day(), 12, 0, 0, 0, time.FixedZone("BRT", -3*3600))
	}
	return parsed.In(time.FixedZone("BRT", -3*3600)).Format("02/01/2006")
}
func brYear(v string) int {
	parsed, err := parseDate(v)
	if err != nil {
		return 0
	}
	return parsed.In(time.FixedZone("BRT", -3*3600)).Year()
}
func dateOrDash(v *string) string {
	if v == nil {
		return "—"
	}
	return day(*v)
}
func dueLine(v *string) string {
	if v == nil {
		return ""
	}
	return "Vencimento: " + day(*v) + "\n"
}
func entryLine(c int64) string {
	if c == 0 {
		return ""
	}
	return "Entrada paga: " + money(c) + "\n"
}
func bearerToken(r *http.Request) (string, bool) {
	values := r.Header.Values("Authorization")
	if len(values) != 1 || !strings.HasPrefix(values[0], "Bearer ") {
		return "", false
	}
	token := strings.TrimSpace(strings.TrimPrefix(values[0], "Bearer "))
	return token, tokenPattern.MatchString(token)
}
func writeText(w http.ResponseWriter, status int, value string) {
	w.Header().Set("Content-Type", "text/plain;charset=UTF-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(value))
}
