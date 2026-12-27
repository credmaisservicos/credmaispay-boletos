package documentaccess

import (
	"context"
	"errors"
	"net/http"
	"regexp"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

var documentIDPattern = regexp.MustCompile(`(?i)^[0-9a-f-]{36}$`)

var ErrNotFound = errors.New("application document not found")
var ErrGone = errors.New("application document removed")

type Document struct {
	ObjectPath string
	Type       string
	Removed    bool
}

type Store interface {
	ReadAndAudit(context.Context, auth.AccessToken, http.Header, string) (Document, error)
}

type Storage interface {
	CreateSignedURL(context.Context, string, int) (string, error)
}

type Handler struct {
	store   Store
	storage Storage
}

func NewHandler(store Store, storage Storage) *Handler {
	return &Handler{store: store, storage: storage}
}

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	id := chi.URLParam(request, "id")
	if !documentIDPattern.MatchString(id) {
		writeText(w, http.StatusNotFound, "Documento não encontrado.", "")
		return
	}
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}
	if h.store == nil || h.storage == nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "")
		return
	}
	document, err := h.store.ReadAndAudit(request.Context(), principal, request.Header, id)
	if errors.Is(err, ErrNotFound) {
		writeText(w, http.StatusNotFound, "Documento não encontrado.", "")
		return
	}
	if errors.Is(err, ErrGone) {
		writeText(w, http.StatusGone, "Arquivo removido pela política de retenção. O histórico foi preservado.", "no-store, private")
		return
	}
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Não foi possível registrar o acesso ao documento.", "no-store, private")
		return
	}
	signedURL, err := h.storage.CreateSignedURL(request.Context(), document.ObjectPath, 60)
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

func (s *PostgreSQLStore) ReadAndAudit(ctx context.Context, principal auth.AccessToken, headers http.Header, id string) (Document, error) {
	if s.pool == nil {
		return Document{}, errors.New("application document database is unavailable")
	}
	tx, err := database.BeginAuthenticated(ctx, s.pool, principal, headers)
	if err != nil {
		return Document{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()

	var objectPath, documentType pgtype.Text
	var storageRemovedAt pgtype.Timestamptz
	err = tx.QueryRow(ctx, "select object_path, document_type, storage_removed_at from public.application_documents where id=$1::uuid", id).
		Scan(&objectPath, &documentType, &storageRemovedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Document{}, ErrNotFound
		}
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) && databaseError.Code == "22P02" {
			return Document{}, ErrNotFound
		}
		return Document{}, ErrNotFound
	}
	if !objectPath.Valid || !documentType.Valid || documentType.String == "prescription" {
		return Document{}, ErrNotFound
	}
	if storageRemovedAt.Valid {
		return Document{}, ErrGone
	}
	if _, err := tx.Exec(ctx, "select public.audit_document_access($1::uuid)", id); err != nil {
		return Document{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Document{}, err
	}
	return Document{ObjectPath: objectPath.String, Type: documentType.String}, nil
}

func writeText(w http.ResponseWriter, status int, body, cacheControl string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	if cacheControl != "" {
		w.Header().Set("Cache-Control", cacheControl)
	}
	w.WriteHeader(status)
	_, _ = w.Write([]byte(body))
}
