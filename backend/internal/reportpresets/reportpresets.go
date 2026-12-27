package reportpresets

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf16"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	ErrForbidden = errors.New("report preset action is forbidden")
	ErrInvalid   = errors.New("report preset action is invalid")
	uuidPattern  = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
)

type Input struct {
	Operation  string          `json:"operation"`
	ID         string          `json:"id,omitempty"`
	Title      string          `json:"title,omitempty"`
	Definition json.RawMessage `json:"definition,omitempty"`
}

type Service interface {
	Manage(context.Context, auth.AccessToken, http.Header, Input) (string, error)
}

type Handler struct{ service Service }

func NewHandler(service Service) *Handler { return &Handler{service: service} }

func (h *Handler) Post(w http.ResponseWriter, r *http.Request) {
	principal, ok := auth.UserFromContext(r.Context())
	if !ok {
		writeError(w, http.StatusForbidden)
		return
	}
	if h.service == nil {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	var input Input
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		writeError(w, http.StatusBadRequest)
		return
	}
	var extra any
	if err := decoder.Decode(&extra); !errors.Is(err, io.EOF) || !input.valid() {
		writeError(w, http.StatusBadRequest)
		return
	}
	id, err := h.service.Manage(r.Context(), principal, r.Header, input)
	if errors.Is(err, ErrForbidden) {
		writeError(w, http.StatusForbidden)
		return
	}
	if errors.Is(err, ErrInvalid) {
		writeError(w, http.StatusBadRequest)
		return
	}
	if err != nil || !uuidPattern.MatchString(id) {
		writeError(w, http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if input.Operation == "delete" {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(struct {
		ID string `json:"id"`
	}{ID: id})
}

func (input Input) valid() bool {
	switch input.Operation {
	case "save":
		return validTitle(input.Title) && validDefinition(input.Definition) && input.ID == ""
	case "rename", "duplicate":
		return uuidPattern.MatchString(input.ID) && validTitle(input.Title) && len(input.Definition) == 0
	case "delete":
		return uuidPattern.MatchString(input.ID) && input.Title == "" && len(input.Definition) == 0
	default:
		return false
	}
}

func validTitle(title string) bool {
	count := len(utf16.Encode([]rune(strings.TrimSpace(title))))
	return count >= 2 && count <= 80
}

func validDefinition(raw json.RawMessage) bool {
	if len(raw) == 0 || len(raw) > 8<<10 {
		return false
	}
	var object map[string]json.RawMessage
	if json.Unmarshal(raw, &object) != nil || len(object) != 6 {
		return false
	}
	var definition struct {
		Base   string   `json:"base"`
		De     string   `json:"de"`
		Ate    string   `json:"ate"`
		Loja   string   `json:"loja"`
		Status string   `json:"status"`
		C      []string `json:"c"`
	}
	for _, key := range []string{"base", "de", "ate", "loja", "status", "c"} {
		if _, ok := object[key]; !ok {
			return false
		}
	}
	if json.Unmarshal(raw, &definition) != nil || definition.Base == "" || len(definition.C) == 0 || len(definition.C) > 100 {
		return false
	}
	for _, column := range definition.C {
		if column == "" {
			return false
		}
	}
	return true
}

type PostgreSQLStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLStore(pool *pgxpool.Pool) *PostgreSQLStore { return &PostgreSQLStore{pool: pool} }

func (s *PostgreSQLStore) Manage(ctx context.Context, principal auth.AccessToken, headers http.Header, input Input) (string, error) {
	if s == nil || s.pool == nil {
		return "", errors.New("report preset database is unavailable")
	}
	tx, err := database.BeginAuthenticated(ctx, s.pool, principal, headers)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var id string
	var recordID, title, definition any
	if input.ID != "" {
		recordID = input.ID
	}
	if input.Title != "" {
		title = input.Title
	}
	if len(input.Definition) != 0 {
		definition = input.Definition
	}
	if err := tx.QueryRow(ctx, `select public.manage_report_preset($1,$2::uuid,$3,$4::jsonb)`, input.Operation, recordID, title, definition).Scan(&id); err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) {
			if pgErr.Code == "42501" {
				return "", ErrForbidden
			}
			if pgErr.Code == "22023" {
				return "", ErrInvalid
			}
		}
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", errors.New("could not commit report preset action")
	}
	return id, nil
}

func writeError(w http.ResponseWriter, status int) {
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
}
