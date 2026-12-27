package customerdocuments

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestDocumentsPreserveSettlementAndReceiptEligibility(t *testing.T) {
	accepted := "2026-11-01T14:00:00Z"
	base := purchase{SaleID: "sale-1", Protocol: "QA-1", Product: "Produto QA", Store: "Loja QA", CreatedAt: "2026-11-01T12:00:00Z", Status: "active", SaleAmount: 15000, InstallmentCount: 1, TotalInstallments: 15000, Contract: &contract{Status: "accepted", AcceptedAt: &accepted}, Installments: []installment{{Number: 1, DueOn: "2026-11-20", Amount: 15000, Status: "paid"}}}
	data := overview{CPF: "00000000000", Name: "Cliente QA", Purchases: []purchase{base}}
	for _, tc := range []struct {
		name, kind string
		purchase   purchase
		status     int
	}{
		{name: "receipt accepted", kind: "compra", purchase: base, status: http.StatusOK},
		{name: "receipt cancelled", kind: "compra", purchase: func() purchase { p := base; p.Status = "cancelled"; return p }(), status: http.StatusConflict},
		{name: "payoff paid", kind: "quitacao", purchase: base, status: http.StatusOK},
		{name: "payoff open entry", kind: "quitacao", purchase: func() purchase { p := base; p.Entry = 100; p.EntryStatus = "pending"; return p }(), status: http.StatusConflict},
		{name: "payoff store pix entry", kind: "quitacao", purchase: func() purchase {
			p := base
			p.Entry = 100
			p.EntryStatus = "pending"
			method := "store_pix"
			p.EntryChargeMethod = &method
			return p
		}(), status: http.StatusOK},
	} {
		t.Run(tc.name, func(t *testing.T) {
			data.Purchases = []purchase{tc.purchase}
			doc, status, message := makeDocument(data, url.Values{"tipo": {tc.kind}, "compra": {tc.purchase.SaleID}}, time.Date(2026, 12, 27, 0, 0, 0, 0, time.UTC))
			if status != tc.status {
				t.Fatalf("status=%d want=%d message=%q", status, tc.status, message)
			}
			if status == 200 {
				if !strings.HasPrefix(string(doc.pdf), "%PDF-") {
					t.Fatal("missing PDF header")
				}
				if !strings.HasSuffix(string(doc.pdf), "%%EOF") {
					t.Fatal("missing PDF trailer")
				}
				if doc.filename == "" {
					t.Fatal("missing download filename")
				}
			}
		})
	}
}

func TestDocumentsReceiptAndBrazilYear(t *testing.T) {
	paidAt := "2026-12-31T22:30:00-03:00"
	p := purchase{SaleID: "sale-2", Protocol: "QA-2", Product: "Produto", Store: "Loja", CreatedAt: "2026-12-01", InstallmentCount: 1, Installments: []installment{{Number: 1, DueOn: "2026-12-31", Amount: 5000, Status: "paid", PaidAt: &paidAt}}}
	o := overview{CPF: "12345678900", Name: "Ana", Purchases: []purchase{p}}
	doc, status, _ := makeDocument(o, url.Values{"tipo": {"extrato"}, "ano": {"2026"}}, time.Date(2027, 1, 1, 1, 0, 0, 0, time.UTC))
	if status != 200 || doc.filename != "extrato-2026.pdf" || !strings.Contains(string(doc.pdf), "50,00") {
		t.Fatalf("Brazil-local year document status=%d filename=%q", status, doc.filename)
	}
	doc, status, _ = makeDocument(o, url.Values{"tipo": {"recibo"}, "compra": {"sale-2"}, "parcela": {"1"}}, time.Now())
	if status != 200 || doc.filename != "recibo-QA-2-parcela-1.pdf" {
		t.Fatalf("installment receipt status=%d filename=%q", status, doc.filename)
	}
}

func TestLegacyProductAndWinAnsiEncoding(t *testing.T) {
	if got := normalizeProduct("Compra no credi\u00c3\u00a1rio"); got != "Compra no crediário" {
		t.Fatalf("legacy product normalized to %q", got)
	}
	got := encodePDF("X \u2014 (\\)")
	want := []byte{'X', ' ', 0x97, ' ', '\\', '(', '\\', '\\', '\\', ')'}
	if !bytes.Equal(got, want) {
		t.Fatalf("WinAnsi PDF encoding = %v, want %v", got, want)
	}
}

func TestHandlerRequiresOneValidCustomerBearer(t *testing.T) {
	h := NewHandler(nil)
	for _, tc := range []struct {
		auth   []string
		status int
	}{{nil, 401}, {[]string{"Bearer invalid"}, 401}, {[]string{"Bearer " + strings.Repeat("A", 43), "Bearer " + strings.Repeat("A", 43)}, 401}, {[]string{"Bearer " + strings.Repeat("A", 43)}, 503}} {
		r := httptest.NewRequest(http.MethodGet, "/api/cliente/documento?tipo=nada-consta", nil)
		for _, value := range tc.auth {
			r.Header.Add("Authorization", value)
		}
		w := httptest.NewRecorder()
		h.Get(w, r)
		if w.Code != tc.status {
			t.Fatalf("authorization %q => %d want %d", tc.auth, w.Code, tc.status)
		}
	}
}
