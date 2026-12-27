package operatoridentitydocuments

import (
	"context"
	"errors"
	"net/http"
	"regexp"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

var captureIDPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
var artifactPattern = regexp.MustCompile(`^(document|document-back|frame-0|frame-1|frame-2)$`)

var ErrNotFound = errors.New("contract identity artifact not found")
var ErrForbidden = errors.New("contract identity artifact access forbidden")

type Store interface {
	AuthorizeAndAudit(context.Context, auth.AccessToken, http.Header, string, string) (string, error)
}

type Storage interface {
	CreateContractIdentitySignedURL(context.Context, string, int) (string, error)
}

type Handler struct {
	store   Store
	storage Storage
}

func NewHandler(store Store, storage Storage) *Handler {
	return &Handler{store: store, storage: storage}
}

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	w.Header().Set("Cache-Control", "no-store, private")
	w.Header().Set("Referrer-Policy", "no-referrer")
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeText(w, http.StatusForbidden, "Acesso negado.")
		return
	}
	id, artifact := chi.URLParam(request, "id"), chi.URLParam(request, "artifact")
	if !captureIDPattern.MatchString(id) || !artifactPattern.MatchString(artifact) {
		writeText(w, http.StatusNotFound, "Arquivo indisponível.")
		return
	}
	if h.store == nil || h.storage == nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.")
		return
	}
	path, err := h.store.AuthorizeAndAudit(request.Context(), principal, request.Header, id, artifact)
	if errors.Is(err, ErrForbidden) {
		writeText(w, http.StatusForbidden, "Acesso negado.")
		return
	}
	if errors.Is(err, ErrNotFound) || err == nil && path != id+"/"+artifact {
		writeText(w, http.StatusNotFound, "Arquivo indisponível.")
		return
	}
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.")
		return
	}
	signedURL, err := h.storage.CreateContractIdentitySignedURL(request.Context(), path, 60)
	if err != nil || signedURL == "" {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.")
		return
	}
	w.Header().Set("Location", signedURL)
	w.WriteHeader(http.StatusFound)
}

type PostgreSQLStore struct{ pool *pgxpool.Pool }

func NewPostgreSQLStore(pool *pgxpool.Pool) *PostgreSQLStore {
	return &PostgreSQLStore{pool: pool}
}

func (s *PostgreSQLStore) AuthorizeAndAudit(ctx context.Context, principal auth.AccessToken, headers http.Header, id, artifact string) (string, error) {
	if s.pool == nil {
		return "", errors.New("contract identity database is unavailable")
	}
	tx, err := database.BeginAuthenticated(ctx, s.pool, principal, headers)
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var path pgtype.Text
	err = tx.QueryRow(ctx, "select public.open_contract_identity_review_artifact($1::uuid, $2::text)", id, artifact).Scan(&path)
	if err != nil {
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) {
			switch databaseError.Code {
			case "42501":
				return "", ErrForbidden
			case "22P02":
				return "", ErrNotFound
			}
		}
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	if !path.Valid {
		return "", nil
	}
	return path.String, nil
}

func writeText(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(message))
}
