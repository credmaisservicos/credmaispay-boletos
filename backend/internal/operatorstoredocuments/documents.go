package operatorstoredocuments

import (
	"context"
	"errors"
	"net/http"
	"regexp"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

var requestIDPattern = regexp.MustCompile(`(?i)^[0-9a-f-]{36}$`)

var ErrNotFound = errors.New("store signup document not found")
var ErrForbidden = errors.New("store signup document access forbidden")

type Store interface {
	AuditAndGetPath(context.Context, auth.AccessToken, http.Header, string) (string, error)
}

type Storage interface {
	CreateStoreRegistrationSignedURL(context.Context, string, int) (string, error)
}

type Handler struct {
	store   Store
	storage Storage
}

func NewHandler(store Store, storage Storage) *Handler {
	return &Handler{store: store, storage: storage}
}

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}
	id := chi.URLParam(request, "id")
	if !requestIDPattern.MatchString(id) {
		writeText(w, http.StatusNotFound, "Cadastro não encontrado.", "")
		return
	}
	if h.store == nil || h.storage == nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "no-store")
		return
	}
	path, err := h.store.AuditAndGetPath(request.Context(), principal, request.Header, id)
	if errors.Is(err, ErrForbidden) {
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}
	if errors.Is(err, ErrNotFound) {
		writeText(w, http.StatusNotFound, "Documento não encontrado.", "")
		return
	}
	if err != nil || path == "" {
		writeText(w, http.StatusNotFound, "Documento não encontrado.", "")
		return
	}
	signedURL, err := h.storage.CreateStoreRegistrationSignedURL(request.Context(), path, 60)
	if err != nil || signedURL == "" {
		writeText(w, http.StatusNotFound, "Arquivo indisponível.", "")
		return
	}
	w.Header().Set("Location", signedURL)
	w.Header().Set("Cache-Control", "no-store, private")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.WriteHeader(http.StatusFound)
}

type PostgreSQLStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLStore(pool *pgxpool.Pool) *PostgreSQLStore {
	return &PostgreSQLStore{pool: pool}
}

func (s *PostgreSQLStore) AuditAndGetPath(ctx context.Context, principal auth.AccessToken, headers http.Header, id string) (string, error) {
	if s.pool == nil {
		return "", errors.New("operator document database is unavailable")
	}
	tx, err := database.BeginAuthenticated(ctx, s.pool, principal, headers)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var path string
	err = tx.QueryRow(ctx, "select public.audit_store_signup_document_access($1::uuid)", id).Scan(&path)
	if err != nil {
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) {
			switch databaseError.Code {
			case "42501":
				return "", ErrForbidden
			case "P0002", "22P02":
				return "", ErrNotFound
			}
		}
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	return path, nil
}

func writeText(w http.ResponseWriter, status int, body, cacheControl string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	if cacheControl != "" {
		w.Header().Set("Cache-Control", cacheControl)
	}
	w.WriteHeader(status)
	_, _ = w.Write([]byte(body))
}
