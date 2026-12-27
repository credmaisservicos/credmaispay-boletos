package operatorattachments

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/auth"
	"github.com/credmaisservicos/credmaispay-boletos/backend/internal/database"
	db "github.com/credmaisservicos/credmaispay-boletos/backend/internal/operatorattachments/db"
)

var (
	attachmentIDPattern = regexp.MustCompile(`(?i)^[0-9a-f-]{36}$`)
	legacyCPFObjectPath  = regexp.MustCompile(`^\d{11}/`)
)

type Storage interface {
	CreateSignedURL(context.Context, string, int) (string, error)
	Download(context.Context, string) (io.ReadCloser, error)
}

type Handler struct {
	pool    *pgxpool.Pool
	storage Storage
}

func NewHandler(pool *pgxpool.Pool, storage Storage) *Handler {
	return &Handler{pool: pool, storage: storage}
}

func (h *Handler) Get(w http.ResponseWriter, request *http.Request) {
	principal, ok := auth.UserFromContext(request.Context())
	if !ok {
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}

	tx, err := database.BeginAuthenticated(request.Context(), h.pool, principal, request.Header)
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "no-store")
		return
	}
	defer rollback(tx)
	queries := db.New(tx)
	accessAllowed, err := queries.OperatorAttachmentAccessGate(request.Context())
	if err != nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "no-store")
		return
	}
	if !accessAllowed {
		writeText(w, http.StatusForbidden, "Acesso negado.", "")
		return
	}

	id := chi.URLParam(request, "id")
	if !attachmentIDPattern.MatchString(id) {
		writeText(w, http.StatusBadRequest, "Arquivo inválido.", "")
		return
	}
	visible, err := queries.VisibleCustomerAttachment(request.Context(), id)
	if err != nil {
		writeText(w, http.StatusNotFound, "Arquivo não encontrado.", "")
		return
	}
	if visible.StorageRemovedAt.Valid {
		writeText(w, http.StatusGone, "Arquivo removido pela política de retenção. O histórico foi preservado.", "no-store, private")
		return
	}
	if h.storage == nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "no-store")
		return
	}

	var attachmentID pgtype.UUID
	if err := attachmentID.Scan(id); err != nil {
		writeText(w, http.StatusNotFound, "Arquivo não encontrado.", "")
		return
	}
	data, err := queries.OperatorCustomerAttachmentAccess(request.Context(), db.OperatorCustomerAttachmentAccessParams{
		AttachmentID: attachmentID,
		RequestID:    visible.RequestID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		writeText(w, http.StatusNotFound, "Arquivo não encontrado.", "")
		return
	}
	if err != nil {
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) && databaseError.Code == "P0A01" {
			writeText(w, http.StatusServiceUnavailable, "Não foi possível registrar o acesso ao arquivo.", "no-store")
			return
		}
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "no-store")
		return
	}
	var attachment struct {
		ObjectPath       string     `json:"object_path"`
		MIMEType         string     `json:"mime_type"`
		StorageRemovedAt *string    `json:"storage_removed_at"`
	}
	if err := json.Unmarshal(data, &attachment); err != nil || attachment.ObjectPath == "" || attachment.MIMEType == "" {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "no-store")
		return
	}
	if attachment.StorageRemovedAt != nil {
		writeText(w, http.StatusGone, "Arquivo removido pela política de retenção. O histórico foi preservado.", "no-store, private")
		return
	}
	if err := tx.Commit(request.Context()); err != nil {
		writeText(w, http.StatusServiceUnavailable, "Arquivo indisponível.", "no-store")
		return
	}

	if legacyCPFObjectPath.MatchString(attachment.ObjectPath) {
		body, err := h.storage.Download(request.Context(), attachment.ObjectPath)
		if err != nil {
			writeText(w, http.StatusInternalServerError, "Não foi possível abrir o arquivo.", "")
			return
		}
		defer body.Close()
		w.Header().Set("Content-Type", attachment.MIMEType)
		w.Header().Set("Cache-Control", "no-store, private")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		_, _ = io.Copy(w, body)
		return
	}

	signedURL, err := h.storage.CreateSignedURL(request.Context(), attachment.ObjectPath, 120)
	if err != nil {
		writeText(w, http.StatusInternalServerError, "Não foi possível abrir o arquivo.", "")
		return
	}
	w.Header().Set("Location", signedURL)
	w.Header().Set("Cache-Control", "no-store, private")
	w.WriteHeader(http.StatusFound)
}

func WriteAccessDenied(w http.ResponseWriter) {
	writeText(w, http.StatusForbidden, "Acesso negado.", "")
}

func rollback(tx pgx.Tx) {
	_ = tx.Rollback(context.Background())
}

func writeText(w http.ResponseWriter, status int, body, cacheControl string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	if cacheControl != "" {
		w.Header().Set("Cache-Control", cacheControl)
	}
	w.WriteHeader(status)
	_, _ = io.WriteString(w, body)
}
