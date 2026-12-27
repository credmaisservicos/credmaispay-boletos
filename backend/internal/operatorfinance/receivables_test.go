package operatorfinance

import (
	"net/url"
	"strings"
	"testing"
)

func TestParseReceivablesInputNormalizesFilters(t *testing.T) {
	values := url.Values{
		"today":  {"2026-12-27"},
		"store":  {"123e4567-e89b-12d3-a456-426614174001"},
		"filter": {"recebimentos:pagos"},
		"q":      {"  " + strings.Repeat("á", 101) + "  "},
		"page":   {"1000001"},
		"from":   {"2027-01-31"},
		"to":     {"2027-01-01"},
	}
	got, ok := parseReceivablesInput(values)
	if !ok {
		t.Fatal("valid receivables filters were rejected")
	}
	if got.today != "2026-12-27" || got.store == nil || *got.store != "123e4567-e89b-12d3-a456-426614174001" || got.filter != "recebimentos:pagos" || got.page != 1_000_000 || got.from == nil || *got.from != "2027-01-01" || got.to == nil || *got.to != "2027-01-31" || len([]rune(got.query)) != 100 {
		t.Fatalf("unexpected normalized filters: %+v", got)
	}
}

func TestParseReceivablesInputRejectsInvalidAndRepeatedParameters(t *testing.T) {
	valid := url.Values{"today": {"2026-12-27"}, "filter": {"recebimentos:pagos"}}
	for name, values := range map[string]url.Values{
		"missing today":   {"filter": {"recebimentos:pagos"}},
		"invalid date":    {"today": {"2026-02-30"}, "filter": {"recebimentos:pagos"}},
		"unknown filter":  {"today": {"2026-12-27"}, "filter": {"recebimentos:all"}},
		"repeated filter": {"today": {"2026-12-27"}, "filter": {"recebimentos:pagos", "recebimentos:atrasados"}},
		"invalid store":   {"today": {"2026-12-27"}, "filter": {"recebimentos:pagos"}, "store": {"not-a-uuid"}},
		"invalid page":    {"today": {"2026-12-27"}, "filter": {"recebimentos:pagos"}, "page": {"2.5"}},
		"invalid period":  {"today": {"2026-12-27"}, "filter": {"recebimentos:pagos"}, "from": {"2026-02-30"}},
	} {
		t.Run(name, func(t *testing.T) {
			if _, ok := parseReceivablesInput(values); ok {
				t.Fatal("invalid filters were accepted")
			}
		})
	}
	if _, ok := parseReceivablesInput(valid); !ok {
		t.Fatal("baseline valid filters were rejected")
	}
}
