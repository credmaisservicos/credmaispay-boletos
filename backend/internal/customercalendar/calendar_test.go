package customercalendar

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestCalendarKeepsCustomerPaymentRulesAndICSShape(t *testing.T) {
	allowed := true
	denied := false
	handler := NewHandler(nil, "credcompras.com")
	handler.now = func() time.Time {
		return time.Date(2026, time.December, 27, 12, 0, 0, 0, time.FixedZone("UTC-3", -3*60*60))
	}
	amount := int64(15000)
	updated := int64(19999)
	overview := customerOverview{Today: "2026-12-27", Purchases: []purchase{
		{SaleID: "sale-a", Product: "Produto, A", Status: "active", InstallmentCount: 2, ContractPaymentAllowed: &allowed, Installments: []installment{
			{Number: 1, DueOn: "2026-12-28", AmountCents: amount, Status: "open"},
			{Number: 2, DueOn: "2026-12-26", AmountCents: amount, Status: "open"},
			{Number: 3, DueOn: "2026-12-29", AmountCents: amount, Status: "paid"},
			{Number: 4, DueOn: "2026-12-29", AmountCents: amount, Status: "open", Renegotiated: true},
		}, Agreement: &agreement{Installments: []agreementInstallment{
			{Number: 1, IsEntry: true, DueOn: "2026-12-30", AmountCents: amount, Status: "open", UpdatedCents: &updated},
			{Number: 2, DueOn: "2026-12-31", AmountCents: amount, Status: "paid"},
		}}},
		{SaleID: "sale-denied", Product: "Produto B", Status: "active", ContractPaymentAllowed: &denied, InstallmentCount: 1, Installments: []installment{{Number: 1, DueOn: "2026-12-28", AmountCents: amount, Status: "open"}}},
		{SaleID: "sale-cancelled", Product: "Produto C", Status: "cancelled", ContractPaymentAllowed: &allowed, InstallmentCount: 1, Installments: []installment{{Number: 1, DueOn: "2026-12-28", AmountCents: amount, Status: "open"}}},
	}}
	body, err := handler.calendar(overview)
	if err != nil {
		t.Fatal("build customer calendar")
	}
	text := string(body)
	for _, expected := range []string{
		"PRODID:-//CredCompras//Crediario//PT",
		"X-WR-CALNAME:CredCompras - vencimentos",
		"UID:sale-a-Parcela 1/2@credmaispay",
		"DTSTAMP:20261227T150000Z",
		"DTSTART;VALUE=DATE:20261228",
		"SUMMARY:Vencimento CredCompras: R$\u00a0150,00",
		"DESCRIPTION:Parcela 1/2 · Produto\\, A. Pague pelo app: https://credcompras.com/cliente",
		"UID:sale-a-Entrada do acordo@credmaispay",
		"SUMMARY:Vencimento CredCompras: R$\u00a0199,99",
	} {
		if !strings.Contains(text, expected) {
			t.Errorf("calendar does not contain %q: %s", expected, text)
		}
	}
	for _, excluded := range []string{"Parcela 2/2", "Parcela 3/2", "Parcela 4/2", "sale-denied", "sale-cancelled"} {
		if strings.Contains(text, excluded) {
			t.Errorf("calendar unexpectedly contains %q: %s", excluded, text)
		}
	}
	if strings.Count(text, "BEGIN:VEVENT") != 2 || !strings.HasSuffix(text, "END:VCALENDAR") || strings.Contains(text, "\n") && !strings.Contains(text, "\r\n") {
		t.Fatalf("unexpected calendar event count or line endings: %q", text)
	}
}

func TestCalendarUsesAcceptedContractFallbackAndRejectsInvalidDates(t *testing.T) {
	handler := NewHandler(nil, "")
	if got := normalizeLegacyProductName("Compra no crediÃ¡rio"); got != "Compra no crediário" {
		t.Fatalf("legacy default product = %q", got)
	}
	if got := normalizeLegacyProductName("Produto personalizado"); got != "Produto personalizado" {
		t.Fatalf("custom product changed to %q", got)
	}
	body, err := handler.calendar(customerOverview{Today: "2026-12-27", Purchases: []purchase{
		{SaleID: "sale-accepted", Product: "Accepted", Status: "active", InstallmentCount: 1, Contract: &contract{Status: "accepted"}, Installments: []installment{{Number: 1, DueOn: "2026-12-27", AmountCents: 100, Status: "scheduled"}}},
	}})
	if err != nil || !strings.Contains(string(body), "UID:sale-accepted-Parcela 1/1@credmaispay") || !strings.Contains(string(body), "Pague pelo app: /cliente") {
		t.Fatalf("accepted-contract fallback or relative link changed: %q, %v", body, err)
	}
	if _, err := handler.calendar(customerOverview{Today: "2026-12-27", Purchases: []purchase{{SaleID: "sale", Product: "Produto", Status: "active", ContractPaymentAllowed: ptr(true), Installments: []installment{{Number: 1, DueOn: "not-a-date", Status: "open"}}}}}); err == nil {
		t.Fatal("malformed database date was accepted")
	}
}

func TestCustomerCalendarRequiresOneBearerToken(t *testing.T) {
	handler := NewHandler(nil, "")
	for _, test := range []struct {
		name   string
		auth   []string
		status int
	}{
		{name: "missing bearer", status: http.StatusUnauthorized},
		{name: "invalid token", auth: []string{"Bearer invalid"}, status: http.StatusUnauthorized},
		{name: "duplicate bearer", auth: []string{"Bearer " + strings.Repeat("A", 43), "Bearer " + strings.Repeat("A", 43)}, status: http.StatusUnauthorized},
		{name: "valid bearer with unavailable pool", auth: []string{"Bearer " + strings.Repeat("A", 43)}, status: http.StatusServiceUnavailable},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodGet, "/api/cliente/calendario", nil)
			for _, value := range test.auth {
				request.Header.Add("Authorization", value)
			}
			recorder := httptest.NewRecorder()
			handler.Get(recorder, request)
			if recorder.Code != test.status {
				t.Fatalf("status = %d, want %d", recorder.Code, test.status)
			}
			if test.status == http.StatusUnauthorized && recorder.Body.String() != "Entre no app para baixar o calendário." {
				t.Fatalf("unauthorized body = %q", recorder.Body.String())
			}
		})
	}
}

func ptr(value bool) *bool { return &value }
